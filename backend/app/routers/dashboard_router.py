from datetime import datetime, time, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import case, extract, func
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

    outstanding_invoices = (
        db.query(models.Invoice.total, models.Invoice.amount_paid)
        .filter(models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]))
        .all()
    )
    balances = [max(0.0, t - p) for t, p in outstanding_invoices]
    outstanding_total = round(sum(balances), 2)

    month_start_utc, _ = clinic_day_bounds_utc(today.replace(day=1))
    patients_total, new_patients_this_month = db.query(
        func.count(models.Patient.id),
        func.coalesce(func.sum(case((models.Patient.created_at >= month_start_utc, 1), else_=0)), 0),
    ).one()

    # One pass over recent payments covers today, this month and the 7-day trend.
    trend_first_day = today - timedelta(days=6)
    trend_start_utc, _ = clinic_day_bounds_utc(trend_first_day)
    buckets: dict[str, float] = {(trend_first_day + timedelta(days=i)).isoformat(): 0.0 for i in range(7)}
    revenue_today = revenue_this_month = 0.0
    for paid_at, amount in (
        db.query(models.Payment.paid_at, models.Payment.amount)
        .filter(models.Payment.paid_at >= min(month_start_utc, trend_start_utc), models.Payment.paid_at < pay_end_utc)
        .all()
    ):
        if paid_at is None:
            continue
        if paid_at >= month_start_utc:
            revenue_this_month += amount
        if paid_at >= pay_start_utc:
            revenue_today += amount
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

    from app.routers.appointments_router import _with_names
    today_schedule = _with_names(db, sorted(todays_appts, key=lambda a: a.start_time))

    return schemas.DashboardSummary(
        today_schedule=today_schedule,
        attention=_attention(db, now),
        todays_appointments=len(todays_appts),
        checked_in_today=checked_in_today,
        revenue_today=round(revenue_today or 0, 2),
        outstanding_total=outstanding_total,
        outstanding_count=len([b for b in balances if b > 0.005]),
        patients_total=patients_total,
        new_patients_this_month=new_patients_this_month,
        revenue_this_month=round(revenue_this_month or 0, 2),
        upcoming_appointments=[],
        revenue_trend=revenue_trend,
        appointment_status_breakdown=appointment_status_breakdown,
    )


def _attention(db: Session, now: datetime) -> schemas.AttentionDigest:
    """What the front desk should act on today, in one call."""
    today = now.date()
    open_lab = [models.LabCaseStatus.SUBMITTED, models.LabCaseStatus.IN_PROGRESS, models.LabCaseStatus.QUALITY_CHECK]
    cases = db.query(models.LabCase).filter(
        models.LabCase.status.in_(open_lab + [models.LabCaseStatus.READY])
    ).all()
    patients = {
        p.id: p for p in db.query(models.Patient).filter(models.Patient.id.in_({c.patient_id for c in cases}))
    } if cases else {}

    def lab_item(c, detail):
        p = patients.get(c.patient_id)
        return schemas.AttentionItem(
            id=c.id, title=f"{p.full_name if p else 'Patient'} · {c.case_type.value}",
            detail=detail, patient_id=c.patient_id, phone=p.phone if p else None,
        )

    lab_ready = [lab_item(c, c.external_lab_name or "Ready to fit") for c in cases if c.status == models.LabCaseStatus.READY]
    lab_overdue = [
        lab_item(c, f"Due {c.expected_delivery:%d %b} · {c.external_lab_name or 'lab'}")
        for c in cases
        if c.status in open_lab and c.expected_delivery and c.expected_delivery < today
    ]
    low_stock = [
        schemas.AttentionItem(id=i.id, title=i.name, detail=f"{i.quantity_on_hand:g} {i.unit} left (reorder at {i.reorder_threshold:g})")
        for i in db.query(models.InventoryItem).all()
        if i.reorder_threshold and i.quantity_on_hand <= i.reorder_threshold
    ]
    waitlist = db.query(models.WaitlistEntry).filter(models.WaitlistEntry.status == models.WaitlistStatus.WAITING).count()

    from app.routers.reminders_router import recall_due
    try:
        recall = len(recall_due(months=6, db=db, current_user=None))
    except Exception:
        recall = 0

    birthdays = [
        schemas.AttentionItem(
            id=p.id, title=p.full_name,
            detail=f"Turns {today.year - p.date_of_birth.year} today",
            patient_id=p.id, phone=p.phone,
        )
        for p in db.query(models.Patient).filter(
            extract("month", models.Patient.date_of_birth) == today.month,
            extract("day", models.Patient.date_of_birth) == today.day,
        ).limit(10).all()
    ]
    return schemas.AttentionDigest(
        lab_ready=lab_ready[:8], lab_overdue=lab_overdue[:8], low_stock=low_stock[:8],
        waitlist_waiting=waitlist, recall_due=recall, birthdays=birthdays[:10],
    )
