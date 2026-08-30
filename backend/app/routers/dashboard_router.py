from datetime import datetime, time, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=schemas.DashboardSummary)
def summary(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    today_start = datetime.combine(datetime.utcnow().date(), time.min)
    today_end = today_start + timedelta(days=1)

    todays_appts = (
        db.query(models.Appointment)
        .filter(models.Appointment.start_time >= today_start, models.Appointment.start_time < today_end)
        .all()
    )
    checked_in_today = sum(1 for a in todays_appts if a.checked_in_at is not None)

    todays_payments = (
        db.query(models.Payment)
        .filter(models.Payment.paid_at >= today_start, models.Payment.paid_at < today_end)
        .all()
    )
    revenue_today = round(sum(p.amount for p in todays_payments), 2)

    outstanding_invoices = (
        db.query(models.Invoice)
        .filter(
            models.Invoice.status.in_(
                [models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]
            )
        )
        .all()
    )
    # Clamped per invoice so an overpaid one can't net off real outstanding debt.
    outstanding_total = round(sum(max(0.0, i.total - i.amount_paid) for i in outstanding_invoices), 2)

    patients_total = db.query(models.Patient).count()

    upcoming = (
        db.query(models.Appointment)
        .filter(
            models.Appointment.start_time >= datetime.utcnow(),
            models.Appointment.status.notin_(
                [models.AppointmentStatus.CANCELLED, models.AppointmentStatus.NO_SHOW]
            ),
        )
        .order_by(models.Appointment.start_time.asc())
        .limit(10)
        .all()
    )

    # 7-day revenue trend (oldest -> newest, including today)
    trend_start = today_start - timedelta(days=6)
    trend_payments = (
        db.query(models.Payment)
        .filter(models.Payment.paid_at >= trend_start, models.Payment.paid_at < today_end)
        .all()
    )
    buckets: dict[str, float] = {}
    for i in range(7):
        day_key = (trend_start + timedelta(days=i)).date().isoformat()
        buckets[day_key] = 0.0
    for p in trend_payments:
        if p.paid_at is None:
            continue
        key = p.paid_at.date().isoformat()
        if key in buckets:
            buckets[key] += p.amount
    revenue_trend = [
        schemas.RevenueTrendPoint(date=k, revenue=round(v, 2)) for k, v in buckets.items()
    ]

    # Today's appointment status breakdown
    status_counts: dict[str, int] = {}
    for a in todays_appts:
        key = a.status.value if hasattr(a.status, "value") else str(a.status)
        status_counts[key] = status_counts.get(key, 0) + 1
    appointment_status_breakdown = [
        schemas.StatusCount(status=k, count=v) for k, v in sorted(status_counts.items())
    ]

    return schemas.DashboardSummary(
        todays_appointments=len(todays_appts),
        checked_in_today=checked_in_today,
        revenue_today=revenue_today,
        outstanding_total=outstanding_total,
        patients_total=patients_total,
        upcoming_appointments=upcoming,
        revenue_trend=revenue_trend,
        appointment_status_breakdown=appointment_status_breakdown,
    )
