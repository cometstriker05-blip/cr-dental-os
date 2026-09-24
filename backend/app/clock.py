"""
The clinic's two clocks.

* Appointment times (start/end) and call-schedule run_at values are the clinic's
  local wall-clock time, stored naive — exactly what the front desk typed.
* Audit timestamps (created_at, paid_at, sent_at, ...) are UTC, stored naive.

Anything that compares against an appointment time must use clinic_now(), not
datetime.utcnow(): in Chennai that's a 5h30m difference, which is the gap
between an 8 AM reminder call and a 1:30 PM one.
"""
import os
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

CLINIC_TZ = ZoneInfo(os.getenv("CLINIC_TIMEZONE", "Asia/Kolkata"))


def utc_now() -> datetime:
    """Naive UTC — for audit timestamps."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def clinic_now() -> datetime:
    """Naive clinic-local wall-clock — for comparing with appointment times."""
    return datetime.now(CLINIC_TZ).replace(tzinfo=None)


def clinic_today() -> date:
    return clinic_now().date()


def utc_to_clinic(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc).astimezone(CLINIC_TZ).replace(tzinfo=None)


def clinic_to_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=CLINIC_TZ).astimezone(timezone.utc).replace(tzinfo=None)


def clinic_day_bounds_utc(day: date) -> tuple[datetime, datetime]:
    """[start, end) of a clinic-local calendar day, expressed in naive UTC —
    for filtering UTC audit columns like Payment.paid_at by clinic day."""
    start = datetime.combine(day, time.min)
    return clinic_to_utc(start), clinic_to_utc(start + timedelta(days=1))
