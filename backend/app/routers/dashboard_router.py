from datetime import datetime, time, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user
from app.clock import clinic_now, clinic_day_bounds_utc, utc_to_clinic

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/summary", response_model=schemas.DashboardSummary)
def summary(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    now = clinic_now()
    today = now.date()
    # Appointment times are clinic wall-clock; payment timestamps are UTC.
    today_start = datetime.combine(today, time.min)
    today_end = today_start + timedelta(days=1)
    pay_start_utc, pay_end_utc = clinic_day_bounds_utc(today)

    todays_appts = (
        db.query(models.Appointment)
        .filter(models.Appointment.start_time >= today_start, models.Appointment.start_time < today_end)
        .all()
    )
    checked_in_today = sum(1 for a in todays_appts if a.checked_in_at is not None)

    revenue_today = db.query(func.coalesce(func.sum(models.Payment.amount), 0.0)).filter(
        models.Payment.paid_at >= pay_start_utc, models.Payment.paid_at < pay_end_utc
    ).scalar()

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
    month_start_utc, _ = clinic_day_bounds_utc(today.replace(day=1))
    new_patients_this_month = db.query(models.Patient).filter(models.Patient.created_at >= month_start_utc).count()
    revenue_this_month = db.query(func.coalesce(func.sum(models.Payment.amount), 0.0)).filter(
        models.Payment.paid_at >= month_start_utc
    ).scalar()

    upcoming = (
        db.query(models.Appointment)
        .filter(
            models.Appointment.end_time >= now,
            models.Appointment.status.notin_([
                models.AppointmentStatus.CANCELLED,
                models.AppointmentStatus.NO_SHOW,
                models.AppointmentStatus.COMPLETED,
            ]),
        )
        .order_by(models.Appointment.start_time.asc())
        .limit(8)
        .all()
    )
    people = {
        u.id: u.name for u in db.query(models.User).filter(
            models.User.id.in_({a.doctor_id for a in upcoming})
        )
    }
    patients = {
        p.id: p for p in db.query(models.Patient).filter(
            models.Patient.id.in_({a.patient_id for a in upcoming})
        )
    }
    upcoming_out = [
        schemas.UpcomingAppointment(
            **schemas.AppointmentOut.model_validate(a).model_dump(),
            patient_name=patients[a.patient_id].full_name if a.patient_id in patients else None,
            patient_phone=patients[a.patient_id].phone if a.patient_id in patients else None,
            doctor_name=people.get(a.doctor_id),
        )
        for a in upcoming
    ]

    # 7-day revenue trend by clinic-local day (oldest -> newest, including today)
    trend_first_day = today - timedelta(days=6)
    trend_start_utc, _ = clinic_day_bounds_utc(trend_first_day)
    buckets: dict[str, float] = {(trend_first_day + timedelta(days=i)).isoformat(): 0.0 for i in range(7)}
    for paid_at, amount in (
        db.query(models.Payment.paid_at, models.Payment.amount)
        .filter(models.Payment.paid_at >= trend_start_utc, models.Payment.paid_at < pay_end_utc)
        .all()
    ):
        if paid_at is None:
            continue
        key = utc_to_clinic(paid_at).date().isoformat()
        if key in buckets:
            buckets[key] += amount
    revenue_trend = [schemas.RevenueTrendPoint(date=k, revenue=round(v, 2)) for k, v in buckets.items()]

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
        revenue_today=round(revenue_today or 0, 2),
        outstanding_total=outstanding_total,
        outstanding_count=len([i for i in outstanding_invoices if i.total - i.amount_paid > 0.005]),
        patients_total=patients_total,
        new_patients_this_month=new_patients_this_month,
        revenue_this_month=round(revenue_this_month or 0, 2),
        upcoming_appointments=upcoming_out,
        revenue_trend=revenue_trend,
        appointment_status_breakdown=appointment_status_breakdown,
    )
