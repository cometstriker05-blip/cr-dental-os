import random
import string
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_now

router = APIRouter(prefix="/api/billing", tags=["billing"])


def _generate_invoice_number(db: Session) -> str:
    today = clinic_now().strftime("%Y%m%d")
    suffix = "".join(random.choices(string.digits, k=4))
    candidate = f"INV-{today}-{suffix}"
    while db.query(models.Invoice).filter(models.Invoice.invoice_number == candidate).first():
        suffix = "".join(random.choices(string.digits, k=4))
        candidate = f"INV-{today}-{suffix}"
    return candidate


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
            item.quantity * item.unit_price * (item.tax_percent / 100) for item in invoice.items
        )
        invoice.subtotal = round(subtotal, 2)
        invoice.tax_total = round(tax_total, 2)
        invoice.total = round(subtotal + tax_total, 2)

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


@router.post("/invoices", response_model=schemas.InvoiceOut)
def create_invoice(
    payload: schemas.InvoiceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)
    ),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    invoice = models.Invoice(
        invoice_number=_generate_invoice_number(db),
        patient_id=payload.patient_id,
        appointment_id=payload.appointment_id,
        status=models.InvoiceStatus.UNPAID,
    )
    for item in payload.items:
        invoice.items.append(models.InvoiceItem(**item.model_dump()))

    db.add(invoice)
    db.flush()
    _recalc_invoice(invoice)
    db.commit()
    db.refresh(invoice)
    return invoice


@router.get("/invoices", response_model=List[schemas.InvoiceOut])
def list_invoices(
    patient_id: str = None,
    status_filter: models.InvoiceStatus = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Invoice)
    if patient_id:
        q = q.filter(models.Invoice.patient_id == patient_id)
    if status_filter:
        q = q.filter(models.Invoice.status == status_filter)
    return q.order_by(models.Invoice.created_at.desc()).all()


@router.get("/invoices/{invoice_id}", response_model=schemas.InvoiceOut)
def get_invoice(
    invoice_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    invoice = db.query(models.Invoice).filter(models.Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return invoice


@router.post("/invoices/{invoice_id}/payments", response_model=schemas.InvoiceOut)
def add_payment(
    invoice_id: str,
    payload: schemas.PaymentCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)
    ),
):
    invoice = db.query(models.Invoice).filter(models.Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    remaining = invoice.total - invoice.amount_paid
    if payload.amount > remaining + 0.01:
        raise HTTPException(status_code=400, detail=f"Payment exceeds outstanding balance of {remaining:.2f}")

    payment = models.Payment(invoice_id=invoice_id, **payload.model_dump())
    db.add(payment)
    db.flush()
    _recalc_invoice(invoice)
    db.commit()
    db.refresh(invoice)
    return invoice


@router.get("/outstanding", response_model=List[schemas.InvoiceOut])
def outstanding_invoices(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return (
        db.query(models.Invoice)
        .filter(
            models.Invoice.status.in_(
                [models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]
            )
        )
        .order_by(models.Invoice.created_at.desc())
        .all()
    )
