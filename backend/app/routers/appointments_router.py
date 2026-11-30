from datetime import datetime, timedelta
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import and_

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_now

router = APIRouter(prefix="/api/appointments", tags=["appointments"])


def _check_conflict(db: Session, doctor_id: str, chair_id: Optional[str],
                     start_time: datetime, end_time: datetime,
                     exclude_id: Optional[str] = None):
    """Prevent double-booking a doctor or chair for overlapping time ranges."""
    q = db.query(models.Appointment).filter(
        models.Appointment.status.notin_(
            [models.AppointmentStatus.CANCELLED, models.AppointmentStatus.NO_SHOW]
        ),
        models.Appointment.start_time < end_time,
        models.Appointment.end_time > start_time,
    )
    if exclude_id:
        q = q.filter(models.Appointment.id != exclude_id)

    doctor_conflict = q.filter(models.Appointment.doctor_id == doctor_id).first()
    if doctor_conflict:
        raise HTTPException(status_code=409, detail=_conflict_message(db, doctor_conflict, "The doctor"))

    if chair_id:
        chair_conflict = q.filter(models.Appointment.chair_id == chair_id).first()
        if chair_conflict:
            raise HTTPException(status_code=409, detail=_conflict_message(db, chair_conflict, "That chair"))


def _conflict_message(db: Session, clash: models.Appointment, who: str) -> str:
    patient = db.query(models.Patient).filter(models.Patient.id == clash.patient_id).first()
    def hhmm(t):
        return t.strftime("%I:%M %p").lstrip("0").lower()
    span = f"{hhmm(clash.start_time)}–{hhmm(clash.end_time)}"
    return f"{who} is already booked {span}" + (f" with {patient.full_name}" if patient else "") + ". Pick another time."


@router.post("", response_model=schemas.AppointmentDetailOut)
def create_appointment(
    payload: schemas.AppointmentCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
    ),
):
    if payload.end_time <= payload.start_time:
        raise HTTPException(status_code=400, detail="The appointment must end after it starts")

    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    doctor = db.query(models.User).filter(
        models.User.id == payload.doctor_id, models.User.role == models.UserRole.DOCTOR
    ).first()
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found")

    _check_conflict(db, payload.doctor_id, payload.chair_id, payload.start_time, payload.end_time)

    appt = models.Appointment(**payload.model_dump())
    db.add(appt)
    db.flush()  # assigns defaults (id, status) before the reminders reference it
    _schedule_reminder_calls(db, appt)
    db.commit()  # appointment + its reminder calls land together
    return _with_names(db, [appt], patients={patient.id: patient}, doctors={doctor.id: doctor.name})[0]


def _schedule_reminder_calls(db: Session, appt: "models.Appointment") -> None:
    """Queue the default 24h-before and same-day reminder calls, per the AI
    Voice Receptionist requirement. Skipped if the run_at would already be
    in the past (e.g. an appointment booked 2 hours from now)."""
    now = clinic_now()
    candidates = [
        (models.VoiceCallPurpose.REMINDER_24H, appt.start_time - timedelta(hours=24)),
        (models.VoiceCallPurpose.REMINDER_SAME_DAY, appt.start_time.replace(hour=8, minute=0, second=0, microsecond=0)),
    ]
    for purpose, run_at in candidates:
        if run_at > now:
            db.add(models.CallSchedule(
                patient_id=appt.patient_id,
                appointment_id=appt.id,
                purpose=purpose,
                run_at=run_at,
                status=models.CallScheduleStatus.PENDING,
            ))


def _cancel_pending_schedules(db: Session, appointment_id: str) -> None:
    db.query(models.CallSchedule).filter(
        models.CallSchedule.appointment_id == appointment_id,
        models.CallSchedule.status == models.CallScheduleStatus.PENDING,
    ).update({"status": models.CallScheduleStatus.CANCELLED}, synchronize_session=False)


def _alerts(p) -> Optional[str]:
    """Allergies and medical history in one short line, or None when there's nothing to flag."""
    if not p:
        return None
    parts = []
    for v in (p.allergies, p.medical_history):
        v = (v or "").strip()
        if v and v.lower() not in {"none", "nil", "no", "na", "n/a", "-"}:
            parts.append(v)
    return "; ".join(parts)[:200] or None


def _with_names(db: Session, appts: List[models.Appointment], patients=None, doctors=None) -> List[schemas.AppointmentDetailOut]:
    """Attach patient/doctor names. Callers that already hold the rows pass them in to skip the lookups."""
    if patients is None:
        patients = {
            p.id: p for p in db.query(models.Patient).filter(models.Patient.id.in_({a.patient_id for a in appts}))
        } if appts else {}
    if doctors is None:
        doctors = {
            u.id: u.name for u in db.query(models.User.id, models.User.name).filter(models.User.id.in_({a.doctor_id for a in appts}))
        } if appts else {}
    done_ids = [a.id for a in appts if a.status == models.AppointmentStatus.COMPLETED]
    invoices = {
        row.appointment_id: row for row in db.query(models.Invoice.appointment_id, models.Invoice.id, models.Invoice.status)
        .filter(models.Invoice.appointment_id.in_(done_ids))
    } if done_ids else {}
    out = []
    for a in appts:
        p = patients.get(a.patient_id)
        inv = invoices.get(a.id)
        out.append(schemas.AppointmentDetailOut(
            **schemas.AppointmentOut.model_validate(a).model_dump(),
            patient_name=p.full_name if p else None,
            patient_phone=p.phone if p else None,
            no_show_risk_score=p.no_show_risk_score if p else None,
            doctor_name=doctors.get(a.doctor_id),
            confirmed_at=a.confirmed_at,
            checked_in_at=a.checked_in_at,
            updated_at=a.updated_at,
            patient_dob=p.date_of_birth if p else None,
            patient_gender=p.gender if p else None,
            patient_alerts=_alerts(p),
            invoice_id=inv.id if inv else None,
            invoice_status=(inv.status.value if hasattr(inv.status, "value") else inv.status) if inv else None,
        ))
    return out


@router.get("", response_model=List[schemas.AppointmentDetailOut])
def list_appointments(
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    doctor_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    status_filter: Optional[models.AppointmentStatus] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Appointment)
    if date_from:
        q = q.filter(models.Appointment.start_time >= date_from)
    if date_to:
        q = q.filter(models.Appointment.start_time < date_to)
    if doctor_id:
        q = q.filter(models.Appointment.doctor_id == doctor_id)
    if patient_id:
        q = q.filter(models.Appointment.patient_id == patient_id)
    if status_filter:
        q = q.filter(models.Appointment.status == status_filter)
    return _with_names(db, q.order_by(models.Appointment.start_time.asc()).all())


@router.get("/{appointment_id}", response_model=schemas.AppointmentDetailOut)
def get_appointment(
    appointment_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    appt = db.query(models.Appointment).filter(models.Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    return _with_names(db, [appt])[0]


@router.patch("/{appointment_id}", response_model=schemas.AppointmentDetailOut)
def update_appointment(
    appointment_id: str,
    payload: schemas.AppointmentUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
    ),
):
    appt = db.query(models.Appointment).filter(models.Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")

    data = payload.model_dump(exclude_unset=True)

    new_start = data.get("start_time", appt.start_time)
    new_end = data.get("end_time", appt.end_time)
    new_doctor = data.get("doctor_id", appt.doctor_id)
    new_chair = data.get("chair_id", appt.chair_id)

    if "start_time" in data or "end_time" in data or "doctor_id" in data or "chair_id" in data:
        if new_end <= new_start:
            raise HTTPException(status_code=400, detail="The appointment must end after it starts")
        _check_conflict(db, new_doctor, new_chair, new_start, new_end, exclude_id=appointment_id)

    if data.get("status") == models.AppointmentStatus.CONFIRMED:
        appt.confirmed_at = datetime.utcnow()
    if data.get("status") == models.AppointmentStatus.CHECKED_IN:
        appt.checked_in_at = datetime.utcnow()

    time_changed = "start_time" in data
    new_status = data.get("status")

    for field, value in data.items():
        setattr(appt, field, value)

    if time_changed:
        _cancel_pending_schedules(db, appt.id)
        _schedule_reminder_calls(db, appt)
    if new_status == models.AppointmentStatus.COMPLETED:
        db.add(models.CallSchedule(
            patient_id=appt.patient_id,
            appointment_id=appt.id,
            purpose=models.VoiceCallPurpose.POST_PROCEDURE_FOLLOWUP,
            run_at=clinic_now() + timedelta(days=1),
            status=models.CallScheduleStatus.PENDING,
        ))
    if new_status in (models.AppointmentStatus.CANCELLED, models.AppointmentStatus.NO_SHOW):
        _cancel_pending_schedules(db, appt.id)
    db.commit()  # one round trip for the change and its reminder bookkeeping

    return _with_names(db, [appt])[0]


@router.delete("/{appointment_id}")
def cancel_appointment(
    appointment_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
    ),
):
    appt = db.query(models.Appointment).filter(models.Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    appt.status = models.AppointmentStatus.CANCELLED
    _cancel_pending_schedules(db, appointment_id)
    db.commit()
    return {"ok": True}
