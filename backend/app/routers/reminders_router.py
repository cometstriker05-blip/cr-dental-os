"""
Appointment reminders + patient recalls over SMS/WhatsApp.

Builds on the existing messaging layer (app.notifications + MessageLog) — this
router only adds the clinic-specific composition and the "who is due for a
recall" query. Sending credentials come from Settings -> Integrations (Twilio),
same as everywhere else.
"""
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_now
from app.notifications import send_sms, send_whatsapp, send_email, NotificationError

router = APIRouter(prefix="/api/reminders", tags=["reminders"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)



def _clinic(db: Session):
    from app.routers.clinic_router import get_profile
    p = get_profile(db)
    return p.clinic_name, p.phone or ""


class ReminderRequest(BaseModel):
    channel: models.MessageChannel = models.MessageChannel.WHATSAPP


class RecallDueOut(BaseModel):
    patient_id: str
    full_name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    last_visit: Optional[datetime] = None


def _recipient(patient: models.Patient, channel: models.MessageChannel) -> str:
    """Email goes to the patient's email address; SMS and WhatsApp to their phone."""
    if channel == models.MessageChannel.EMAIL:
        if not (patient.email or "").strip():
            raise HTTPException(status_code=400, detail="Patient has no email address on file")
        return patient.email.strip()
    if not (patient.phone or "").strip():
        raise HTTPException(status_code=400, detail="Patient has no phone number on file")
    return patient.phone


def _deliver(db: Session, channel: models.MessageChannel, to: str, body: str, subject: str = "", template=None) -> None:
    if channel == models.MessageChannel.SMS:
        send_sms(db, to, body)
    elif channel == models.MessageChannel.WHATSAPP:
        send_whatsapp(db, to, body, template=template)
    elif channel == models.MessageChannel.EMAIL:
        send_email(db, to, subject or _clinic(db)[0], body)
    else:
        raise NotificationError(f"Unsupported channel: {channel}")


def _log_and_send(db: Session, patient_id: Optional[str], channel, recipient: str, body: str, subject: str = "", template=None) -> models.MessageLog:
    log = models.MessageLog(
        patient_id=patient_id,
        channel=channel,
        recipient=recipient,
        subject=subject or None,
        body=body,
        status=models.MessageStatus.QUEUED,
    )
    db.add(log)
    db.flush()
    try:
        _deliver(db, channel, recipient, body, subject, template)
        log.status = models.MessageStatus.SENT
        log.sent_at = datetime.utcnow()
    except NotificationError as e:
        log.status = models.MessageStatus.FAILED
        log.error = str(e)
    db.commit()
    return log


@router.post("/appointment/{appointment_id}", response_model=schemas.MessageLogOut)
def send_appointment_reminder(
    appointment_id: str,
    payload: ReminderRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    appt = db.query(models.Appointment).filter(models.Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found")
    patient = db.query(models.Patient).filter(models.Patient.id == appt.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    recipient = _recipient(patient, payload.channel)

    doctor = db.query(models.User).filter(models.User.id == appt.doctor_id).first()
    doctor_last = doctor.name.split(" ")[-1] if doctor and doctor.name else ""
    when = appt.start_time.strftime("%d %b %Y at %I:%M %p")
    clinic_name, clinic_phone = _clinic(db)
    body = (
        f"Hi {patient.full_name}, this is a reminder of your appointment "
        f"{('with Dr. ' + doctor_last + ' ') if doctor_last else ''}at {clinic_name} on {when}. "
        f"Reply YES to confirm" + (f", or call {clinic_phone} to reschedule." if clinic_phone else ".")
    )
    values = {
        "patient_name": patient.full_name,
        "date": appt.start_time.strftime("%d %b %Y"),
        "time": appt.start_time.strftime("%I:%M %p").lstrip("0"),
        "doctor_name": f"Dr. {doctor_last}" if doctor_last else "",
        "clinic_name": clinic_name,
        "clinic_phone": clinic_phone,
    }
    log = _log_and_send(db, patient.id, payload.channel, recipient, body,
                        subject=f"Appointment reminder: {clinic_name}", template=("appointment_reminder", values))
    if log.status == models.MessageStatus.SENT:
        appt.last_reminder_call_at = datetime.utcnow()
        appt.reminder_calls_made = (appt.reminder_calls_made or 0) + 1
        db.commit()
    return log


@router.get("/recall-due", response_model=List[RecallDueOut])
def recall_due(
    months: int = 6,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Patients whose most recent appointment was more than `months` ago and who
    have no upcoming appointment — i.e. due for a recall / check-up."""
    now = clinic_now()
    cutoff = now - timedelta(days=30 * months)

    last_visit = (
        db.query(
            models.Appointment.patient_id.label("pid"),
            func.max(models.Appointment.start_time).label("last"),
        )
        .group_by(models.Appointment.patient_id)
        .subquery()
    )
    rows = (
        db.query(models.Patient, last_visit.c.last)
        .join(last_visit, models.Patient.id == last_visit.c.pid)
        .filter(last_visit.c.last < cutoff)
        .order_by(last_visit.c.last.asc())
        .all()
    )
    return [
        RecallDueOut(patient_id=p.id, full_name=p.full_name, phone=p.phone, email=p.email, last_visit=last)
        for (p, last) in rows
    ]


@router.post("/recall/{patient_id}", response_model=schemas.MessageLogOut)
def send_recall(
    patient_id: str,
    payload: ReminderRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    recipient = _recipient(patient, payload.channel)

    clinic_name, clinic_phone = _clinic(db)
    body = (
        f"Hi {patient.full_name}, it's been a while since your last visit to {clinic_name}. "
        f"A routine dental check-up helps catch problems early. "
        + (f"Call {clinic_phone} to book your appointment." if clinic_phone else "Reply to book your appointment.")
    )
    values = {"patient_name": patient.full_name, "clinic_name": clinic_name, "clinic_phone": clinic_phone}
    return _log_and_send(db, patient.id, payload.channel, recipient, body,
                         subject=f"Time for your check-up: {clinic_name}", template=("recall", values))
