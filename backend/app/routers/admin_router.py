from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app import models
from app.auth import require_roles
from app.database import get_db
from app.routers.billing_router import _recalc_invoice
from app.schema_repair import repair, purge_test_data, _status

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _schema(request: Request):
    """The signed-in admin's own clinic; these tools never touch another clinic."""
    tenant = getattr(request.state, "tenant", None)
    return tenant.schema if tenant is not None else None


@router.get("/schema-status")
def schema_status(
    request: Request,
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """Read-only: reports whether production's schema matches what the app expects."""
    return _status(_schema(request))


@router.post("/repair-schema")
def repair_schema(
    request: Request,
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """
    Applies the hardcoded, idempotent schema fixes (missing tables, additive
    columns, missing enum values). Admin-only. Takes no input — the statements
    are fixed in code, so this cannot run arbitrary SQL.
    """
    return repair(_schema(request))


@router.post("/purge-test-data")
def purge(
    request: Request,
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """
    Deletes rows left behind by automated smoke tests — names beginning with
    ZZTEST or DBCHECK only. Admin-only, hardcoded prefixes, no caller input,
    so real clinic records can never be matched.
    """
    return purge_test_data(_schema(request))


@router.post("/recalc-invoices")
def recalc_invoices(
    apply: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """
    Re-derives totals and status for every existing invoice.

    The status rule used to test `amount_paid <= 0` before checking whether
    anything was still owed, so a zero-total invoice was written as UNPAID and
    stayed that way — the pay box only appears when a balance remains, leaving
    no way to clear it from the UI. Fixing the rule only affects invoices
    created or paid from then on; rows already in the table keep the status they
    were written with, so they need this one-time pass.

    Recomputes from the line items and payments that are already stored, so it
    invents nothing and is safe to run repeatedly.

    PREVIEW BY DEFAULT — it reports what would change and rolls back. Pass
    ?apply=true to commit. It is a bulk write over financial records, and the
    first version of this endpoint committed straight away: that zeroed the
    total on every invoice with no line items before anyone could see the diff.
    """
    scanned = 0
    changed = []
    for inv in db.query(models.Invoice).all():
        scanned += 1
        before = (inv.total, inv.amount_paid, inv.status)
        _recalc_invoice(inv)
        after = (inv.total, inv.amount_paid, inv.status)
        if before != after:
            changed.append({
                "invoice_number": inv.invoice_number,
                "status": f"{before[2].value} -> {after[2].value}",
                "total": f"{before[0]} -> {after[0]}",
                "amount_paid": f"{before[1]} -> {after[1]}",
            })

    if apply:
        db.commit()
    else:
        db.rollback()
    return {
        "applied": apply,
        "scanned": scanned,
        "changed": len(changed),
        "details": changed,
        "note": None if apply else "Preview only — nothing written. Re-run with ?apply=true to commit.",
    }


@router.post("/set-invoice-total")
def set_invoice_total(
    invoice_number: str,
    total: float,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """
    Writes a known-correct total back onto one invoice, by invoice number.

    For repairing rows whose total was stored on the invoice rather than derived
    from line items. Status is re-derived from the new total and the payments
    already on record; payments themselves are never touched.
    """
    if total < 0:
        raise HTTPException(status_code=400, detail="Total cannot be negative")

    inv = db.query(models.Invoice).filter(models.Invoice.invoice_number == invoice_number).first()
    if not inv:
        raise HTTPException(status_code=404, detail=f"No invoice numbered {invoice_number}")
    if inv.items:
        raise HTTPException(
            status_code=400,
            detail="This invoice has line items, so its total is derived from them. Edit the items instead.",
        )

    before = inv.total
    inv.subtotal = round(total, 2)
    inv.tax_total = 0.0
    inv.total = round(total, 2)
    _recalc_invoice(inv)
    db.commit()
    return {
        "invoice_number": inv.invoice_number,
        "total": f"{before} -> {inv.total}",
        "amount_paid": inv.amount_paid,
        "status": inv.status.value,
    }
