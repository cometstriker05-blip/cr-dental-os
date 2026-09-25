"""
Practice reports for the owner and doctors, plus CSV exports so the clinic's
data is never locked in (and the accountant gets what they need).
"""
import csv
import io
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app import models
from app.auth import require_roles
from app.clock import clinic_today, clinic_day_bounds_utc, utc_to_clinic

router = APIRouter(prefix="/api/reports", tags=["reports"])

REPORT_ROLES = (models.UserRole.ADMIN, models.UserRole.DOCTOR)
EXPORT_ROLES = (models.UserRole.ADMIN,)


def _period(date_from: Optional[date], date_to: Optional[date]):
    today = clinic_today()
    start = date_from or today.replace(day=1)
    end = date_to or today
    if end < start:
        raise HTTPException(status_code=400, detail="The end date is before the start date")
    if (end - start).days > 1100:
        raise HTTPException(status_code=400, detail="Pick a period of three years or less")
    return start, end


@router.get("/summary")
def report_summary(
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*REPORT_ROLES)),
):
    start, end = _period(date_from, date_to)
    start_utc, _ = clinic_day_bounds_utc(start)
    _, end_utc = clinic_day_bounds_utc(end)
    appt_start, appt_end = datetime.combine(start, time.min), datetime.combine(end + timedelta(days=1), time.min)

    # --- Collections (money actually received) ---
    payments = (
        db.query(models.Payment.amount, models.Payment.method, models.Payment.paid_at, models.Payment.invoice_id)
        .filter(models.Payment.paid_at >= start_utc, models.Payment.paid_at < end_utc)
        .all()
    )
    collected = round(sum(p.amount for p in payments), 2)
    by_method: dict = defaultdict(float)
    by_day: dict = defaultdict(float)
    for p in payments:
        by_method[p.method] += p.amount
        by_day[utc_to_clinic(p.paid_at).date().isoformat()] += p.amount

    # Trend: daily for periods up to ~2 months, otherwise monthly.
    days = (end - start).days + 1
    trend = []
    if days <= 62:
        for i in range(days):
            d = start + timedelta(days=i)
            trend.append({"label": d.isoformat(), "value": round(by_day.get(d.isoformat(), 0.0), 2)})
        granularity = "day"
    else:
        by_month: dict = defaultdict(float)
        for k, v in by_day.items():
            by_month[k[:7]] += v
        cursor = start.replace(day=1)
        while cursor <= end:
            key = cursor.strftime("%Y-%m")
            trend.append({"label": key, "value": round(by_month.get(key, 0.0), 2)})
            cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)
        granularity = "month"

    # --- Billing (work invoiced) ---
    invoices = db.query(models.Invoice).filter(
        models.Invoice.created_at >= start_utc, models.Invoice.created_at < end_utc
    ).all()
    invoiced = round(sum(i.total for i in invoices), 2)
    discounts = round(sum(i.discount or 0 for i in invoices), 2)
    by_treatment: dict = defaultdict(lambda: {"count": 0, "amount": 0.0})
    for inv in invoices:
        for it in inv.items:
            key = _treatment_key(it.description)
            by_treatment[key]["count"] += it.quantity
            by_treatment[key]["amount"] += it.quantity * it.unit_price
    treatments = sorted(
        ({"name": k, "count": v["count"], "amount": round(v["amount"], 2)} for k, v in by_treatment.items()),
        key=lambda x: -x["amount"],
    )[:10]

    # --- Appointments & doctors ---
    appts = db.query(models.Appointment).filter(
        models.Appointment.start_time >= appt_start, models.Appointment.start_time < appt_end
    ).all()
    status_count: dict = defaultdict(int)
    for a in appts:
        status_count[a.status.value] += 1
    past = [a for a in appts if a.status in (models.AppointmentStatus.COMPLETED, models.AppointmentStatus.NO_SHOW)]
    no_show_rate = round(100 * status_count["no_show"] / len(past), 1) if past else 0.0

    doctors = {u.id: u.name for u in db.query(models.User).filter(models.User.role == models.UserRole.DOCTOR)}
    invoice_doctor = {}
    appt_ids = {i.appointment_id for i in invoices if i.appointment_id}
    if appt_ids:
        for aid, did in db.query(models.Appointment.id, models.Appointment.doctor_id).filter(models.Appointment.id.in_(appt_ids)):
            invoice_doctor[aid] = did
    per_doctor: dict = defaultdict(lambda: {"visits": 0, "no_shows": 0, "invoiced": 0.0})
    for a in appts:
        if a.status == models.AppointmentStatus.COMPLETED:
            per_doctor[a.doctor_id]["visits"] += 1
        elif a.status == models.AppointmentStatus.NO_SHOW:
            per_doctor[a.doctor_id]["no_shows"] += 1
    for inv in invoices:
        did = invoice_doctor.get(inv.appointment_id)
        if did:
            per_doctor[did]["invoiced"] += inv.total
    doctor_rows = sorted(
        ({"name": doctors.get(did, "Former doctor"), "visits": v["visits"], "no_shows": v["no_shows"], "invoiced": round(v["invoiced"], 2)}
         for did, v in per_doctor.items()),
        key=lambda x: -x["invoiced"],
    )

    # --- Patients ---
    new_patients = db.query(models.Patient).filter(
        models.Patient.created_at >= start_utc, models.Patient.created_at < end_utc
    ).count()
    seen_ids = {a.patient_id for a in appts if a.status == models.AppointmentStatus.COMPLETED}
    new_ids = {p for (p,) in db.query(models.Patient.id).filter(
        models.Patient.created_at >= start_utc, models.Patient.created_at < end_utc)}
    returning = len(seen_ids - new_ids)

    # --- Outstanding, by age (as of today, not the period) ---
    aging = {"0_30": 0.0, "31_60": 0.0, "61_90": 0.0, "90_plus": 0.0}
    today = clinic_today()
    for inv in db.query(models.Invoice).filter(
        models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID])
    ):
        due = max(0.0, inv.total - inv.amount_paid)
        age = (today - utc_to_clinic(inv.created_at).date()).days if inv.created_at else 0
        bucket = "0_30" if age <= 30 else "31_60" if age <= 60 else "61_90" if age <= 90 else "90_plus"
        aging[bucket] += due

    return {
        "period": {"from": start.isoformat(), "to": end.isoformat(), "days": days},
        "collected": collected,
        "collected_by_method": {k: round(v, 2) for k, v in sorted(by_method.items(), key=lambda kv: -kv[1])},
        "trend": trend,
        "trend_granularity": granularity,
        "invoiced": invoiced,
        "discounts": discounts,
        "invoice_count": len(invoices),
        "average_invoice": round(invoiced / len(invoices), 2) if invoices else 0.0,
        "treatments": treatments,
        "appointments": {
            "total": len(appts),
            "completed": status_count["completed"],
            "no_show": status_count["no_show"],
            "cancelled": status_count["cancelled"],
            "no_show_rate": no_show_rate,
        },
        "doctors": doctor_rows,
        "patients": {"new": new_patients, "returning": returning, "seen": len(seen_ids)},
        "outstanding_aging": {k: round(v, 2) for k, v in aging.items()},
    }


def _treatment_key(description: str) -> str:
    """Groups 'Root canal (tooth 36)' and 'Root canal (tooth 46)' together."""
    base = (description or "Other").split("(")[0].strip()
    return base[:1].upper() + base[1:] if base else "Other"


# ---------------------------------------------------------------------------
# CSV exports
# ---------------------------------------------------------------------------

def _csv_response(filename: str, header: list, rows) -> StreamingResponse:
    buf = io.StringIO()
    buf.write("﻿")  # Excel opens UTF-8 (₹, Tamil names) correctly with a BOM
    writer = csv.writer(buf)
    writer.writerow(header)
    for row in rows:
        writer.writerow(row)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/patients.csv")
def export_patients(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*EXPORT_ROLES)),
):
    rows = (
        [p.full_name, p.phone, p.email or "", p.date_of_birth or "", p.gender or "", p.address or "",
         p.allergies or "", p.medical_history or "", p.current_medications or "",
         utc_to_clinic(p.created_at).date() if p.created_at else ""]
        for p in db.query(models.Patient).order_by(models.Patient.full_name).all()
    )
    return _csv_response(
        f"patients-{clinic_today()}.csv",
        ["Name", "Phone", "Email", "Date of birth", "Gender", "Address", "Allergies", "Medical history", "Medications", "Registered"],
        rows,
    )


@router.get("/export/invoices.csv")
def export_invoices(
    date_from: Optional[date] = Query(None),
    date_to: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*EXPORT_ROLES)),
):
    start, end = _period(date_from, date_to)
    start_utc, _ = clinic_day_bounds_utc(start)
    _, end_utc = clinic_day_bounds_utc(end)
    invoices = (
        db.query(models.Invoice)
        .filter(models.Invoice.created_at >= start_utc, models.Invoice.created_at < end_utc)
        .order_by(models.Invoice.created_at)
        .all()
    )
    names = {p.id: p.full_name for p in db.query(models.Patient).filter(
        models.Patient.id.in_({i.patient_id for i in invoices}))} if invoices else {}
    rows = (
        [utc_to_clinic(i.created_at).date(), i.invoice_number, names.get(i.patient_id, ""),
         "; ".join(it.description for it in i.items), i.subtotal, i.tax_total, i.discount or 0, i.total,
         i.amount_paid, round(max(0.0, i.total - i.amount_paid), 2), i.status.value,
         "; ".join(sorted({p.method for p in i.payments}))]
        for i in invoices
    )
    return _csv_response(
        f"invoices-{start}-to-{end}.csv",
        ["Date", "Invoice", "Patient", "Items", "Subtotal", "GST", "Discount", "Total", "Paid", "Balance", "Status", "Payment methods"],
        rows,
    )
