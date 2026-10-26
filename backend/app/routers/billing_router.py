import os
import re
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.enrich import contains_pattern
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_today, clinic_day_bounds_utc

router = APIRouter(prefix="/api/billing", tags=["billing"])

BILLING_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)
INVOICE_PREFIX = os.getenv("INVOICE_PREFIX", "INV")


def _financial_year(d: date) -> str:
    """Indian financial year label, April to March: 2026-09-24 -> '26-27'."""
    start = d.year if d.month >= 4 else d.year - 1
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


def _generate_invoice_number(db: Session) -> str:
    """
    Sequential per financial year: INV/26-27/0001, INV/26-27/0002, ... (prefix from INVOICE_PREFIX)
    Sequential, gap-free numbering is what accountants and GST records expect;
    older random INV-YYYYMMDD-#### numbers keep working alongside.
    """
    tenant = db.info.get("tenant")  # each clinic has its own numbering prefix
    clinic_prefix = (tenant.invoice_prefix if tenant is not None else None) or INVOICE_PREFIX
    prefix = f"{clinic_prefix}/{_financial_year(clinic_today())}/"
    existing = db.query(models.Invoice.invoice_number).filter(
        models.Invoice.invoice_number.like(f"{prefix}%")
    ).all()
    highest = 0
    for (number,) in existing:
        m = re.fullmatch(re.escape(prefix) + r"(\d+)", number)
        if m:
            highest = max(highest, int(m.group(1)))
    return f"{prefix}{highest + 1:04d}"


def _recalc_invoice(invoice: models.Invoice):
    # Only derive the total when there are line items to derive it FROM.
    #
    # Not every invoice has them: rows created outside the API carry their total
    # on the invoice itself. Recomputing those from an empty item list silently
    # rewrote the total to 0 — and because add_payment() calls this, simply
    # recording a payment against such an invoice destroyed the amount owed.
    if invoice.items:
        subtotal = sum(item.quantity * item.unit_price for item in invoice.items)
        tax_total = sum(
            item.quantity * item.unit_price * ((item.tax_percent or 0) / 100) for item in invoice.items
        )
        invoice.subtotal = round(subtotal, 2)
        invoice.tax_total = round(tax_total, 2)
        invoice.total = round(max(0.0, subtotal + tax_total - (invoice.discount or 0)), 2)

    invoice.amount_paid = round(sum(p.amount for p in invoice.payments), 2)

    # Settled first: an invoice with nothing left owed is PAID, including a
    # zero-total one. Testing amount_paid <= 0 first left those stuck on UNPAID
    # forever, with no way to clear them (the pay box only shows when a balance
    # remains). The epsilon absorbs float noise from the tax rounding above.
    if invoice.amount_paid >= invoice.total - 0.005:
        invoice.status = models.InvoiceStatus.PAID
    elif invoice.amount_paid <= 0:
        invoice.status = models.InvoiceStatus.UNPAID
    else:
        invoice.status = models.InvoiceStatus.PARTIALLY_PAID


def _out(db: Session, invoices: List[models.Invoice], patients=None) -> List[schemas.InvoiceOut]:
    if patients is None:
        patients = {
            p.id: p for p in db.query(models.Patient).filter(models.Patient.id.in_({i.patient_id for i in invoices}))
        } if invoices else {}
    out = []
    for inv in invoices:
        p = patients.get(inv.patient_id)
        data = schemas.InvoiceOut.model_validate(inv)
        data.patient_name = p.full_name if p else None
        data.patient_phone = p.phone if p else None
        out.append(data)
    return out


def _add_payment(db: Session, invoice: models.Invoice, payload: schemas.PaymentCreate, user: models.User):
    remaining = round(invoice.total - invoice.amount_paid, 2)
    if remaining <= 0.005:
        raise HTTPException(status_code=400, detail="This invoice is already fully paid")
    if payload.amount > remaining + 0.01:
        raise HTTPException(status_code=400, detail=f"Payment is more than the balance due (₹{remaining:,.2f})")
    # Appending to the loaded collection keeps the totals in memory — no reload round trip.
    invoice.payments.append(models.Payment(recorded_by=user.id, **payload.model_dump()))
    _recalc_invoice(invoice)


@router.post("/invoices", response_model=schemas.InvoiceOut)
def create_invoice(
    payload: schemas.InvoiceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*BILLING_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    gross = sum(i.quantity * i.unit_price * (1 + i.tax_percent / 100) for i in payload.items)
    if payload.discount > gross + 0.005:
        raise HTTPException(status_code=400, detail="Discount can't be more than the invoice amount")

    invoice = None
    for attempt in range(3):
        invoice = models.Invoice(
            invoice_number=_generate_invoice_number(db),
            patient_id=payload.patient_id,
            appointment_id=payload.appointment_id,
            branch_id=patient.branch_id,  # so each branch's collections add up
            status=models.InvoiceStatus.UNPAID,
            discount=round(payload.discount, 2),
            notes=(payload.notes or "").strip() or None,
            created_by=current_user.id,
        )
        for item in payload.items:
            invoice.items.append(models.InvoiceItem(**item.model_dump()))
        db.add(invoice)
        try:
            db.flush()
            break
        except IntegrityError:
            # Two invoices raced for the same number; take the next one.
            db.rollback()
            if attempt == 2:
                raise HTTPException(status_code=409, detail="Couldn't assign an invoice number, please retry")

    _recalc_invoice(invoice)
    if payload.payment:
        _add_payment(db, invoice, payload.payment, current_user)
    db.commit()
    return _out(db, [invoice], patients={patient.id: patient})[0]


@router.get("/invoices", response_model=List[schemas.InvoiceOut])
def list_invoices(
    patient_id: Optional[str] = None,
    status_filter: Optional[models.InvoiceStatus] = None,
    outstanding: bool = False,
    search: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    limit: int = 200,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Invoice)
    if patient_id:
        q = q.filter(models.Invoice.patient_id == patient_id)
    if status_filter:
        q = q.filter(models.Invoice.status == status_filter)
    if outstanding:
        q = q.filter(models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]))
    if search and search.strip():
        like = contains_pattern(search.strip())
        q = q.join(models.Patient, models.Patient.id == models.Invoice.patient_id).filter(or_(
            models.Invoice.invoice_number.ilike(like, escape="\\"),
            models.Patient.full_name.ilike(like, escape="\\"),
            models.Patient.phone.ilike(like, escape="\\"),
        ))
    if date_from:
        q = q.filter(models.Invoice.created_at >= clinic_day_bounds_utc(date_from)[0])
    if date_to:
        q = q.filter(models.Invoice.created_at < clinic_day_bounds_utc(date_to)[1])
    invoices = q.order_by(models.Invoice.created_at.desc()).limit(max(1, min(limit, 1000))).all()
    return _out(db, invoices)


@router.get("/summary", response_model=schemas.BillingSummary)
def billing_summary(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    today = clinic_today()
    day_start, day_end = clinic_day_bounds_utc(today)
    month_start, _ = clinic_day_bounds_utc(today.replace(day=1))

    def paid_between(start, end=None):
        q = db.query(func.coalesce(func.sum(models.Payment.amount), 0.0)).filter(models.Payment.paid_at >= start)
        if end is not None:
            q = q.filter(models.Payment.paid_at < end)
        return round(q.scalar() or 0, 2)

    open_invoices = db.query(models.Invoice).filter(
        models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID])
    ).all()
    balances = [max(0.0, i.total - i.amount_paid) for i in open_invoices]
    by_method = {
        method: round(total or 0, 2)
        for method, total in db.query(models.Payment.method, func.sum(models.Payment.amount))
        .filter(models.Payment.paid_at >= month_start)
        .group_by(models.Payment.method)
        .all()
    }
    invoiced = db.query(func.coalesce(func.sum(models.Invoice.total), 0.0)).filter(
        models.Invoice.created_at >= month_start
    ).scalar()
    return schemas.BillingSummary(
        collected_today=paid_between(day_start, day_end),
        collected_this_month=paid_between(month_start),
        outstanding_total=round(sum(balances), 2),
        outstanding_count=len([b for b in balances if b > 0.005]),
        invoiced_this_month=round(invoiced or 0, 2),
        by_method_this_month=by_method,
    )


@router.get("/invoices/{invoice_id}", response_model=schemas.InvoiceOut)
def get_invoice(
    invoice_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    invoice = db.query(models.Invoice).filter(models.Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return _out(db, [invoice])[0]


@router.post("/invoices/{invoice_id}/payments", response_model=schemas.InvoiceOut)
def add_payment(
    invoice_id: str,
    payload: schemas.PaymentCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*BILLING_ROLES)),
):
    invoice = db.query(models.Invoice).filter(models.Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    _add_payment(db, invoice, payload, current_user)
    db.commit()
    return _out(db, [invoice])[0]


@router.delete("/payments/{payment_id}", response_model=schemas.InvoiceOut)
def void_payment(
    payment_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """Removes a payment recorded by mistake (wrong amount, wrong invoice).
    Admin only; the audit log keeps a record of the request."""
    payment = db.query(models.Payment).filter(models.Payment.id == payment_id).first()
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    invoice = payment.invoice
    invoice.payments.remove(payment)
    db.delete(payment)
    _recalc_invoice(invoice)
    db.commit()
    return _out(db, [invoice])[0]


@router.get("/outstanding", response_model=List[schemas.InvoiceOut])
def outstanding_invoices(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    invoices = (
        db.query(models.Invoice)
        .filter(models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]))
        .order_by(models.Invoice.created_at.desc())
        .all()
    )
    return _out(db, invoices)
