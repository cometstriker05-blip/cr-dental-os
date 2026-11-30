"""
Phone bookings that wait for the patient's WhatsApp form and the desk's confirmation,
the public form itself, the WhatsApp log, and Meta's webhook.
"""
import os
from datetime import date, datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models, plan, tenancy, whatsapp
from app.auth import require_roles
from app.database import get_db
from app.routers.appointments_router import _check_conflict

router = APIRouter(tags=["requests"])
DESK = require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)
STAFF = require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
S = models.AppointmentStatus


def _slug(db: Session) -> Optional[str]:
    t = tenancy.current(db)
    return t.slug if t else None


def _digits(phone: str) -> str:
    d = "".join(ch for ch in phone or "" if ch.isdigit())
    return d[-10:]


def _msg_out(m: models.WaMessage) -> dict:
    meta = m.meta or {}
    return {"id": m.id, "direction": m.direction, "kind": m.kind, "body": m.body, "status": m.status,
            "error": m.error, "created_at": m.created_at.isoformat() + "Z" if m.created_at else None, "meta": meta,
            "manual_url": meta.get("manual_url"), "manual_text": meta.get("manual_text"), "phone": m.phone}


# --- the desk -----------------------------------------------------------------

class NewRequest(BaseModel):
    name: str = Field(min_length=1)
    phone: str = Field(min_length=6)
    start_time: datetime
    duration: int = 30
    doctor_id: str
    reason: Optional[str] = None
    send_form: bool = True


@router.post("/api/requests")
def create_request(payload: NewRequest, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    """A phone booking: name and phone only. The patient gets a WhatsApp form;
    the slot is held as "booked" until the desk confirms."""
    plan.ensure_tables(db)
    phone = payload.phone.strip()
    if len(_digits(phone)) < 10:
        raise HTTPException(400, "Enter a 10-digit mobile number")
    end = payload.start_time + timedelta(minutes=max(10, payload.duration))
    _check_conflict(db, payload.doctor_id, None, payload.start_time, end)

    tail = _digits(phone)
    known = [p for p in db.query(models.Patient).filter(models.Patient.phone.like(f"%{tail[-4:]}")).all() if _digits(p.phone) == tail]
    name = " ".join(payload.name.split())
    patient = next((p for p in known if p.full_name.strip().lower() == name.lower()), None)
    if not patient:
        patient = models.Patient(full_name=name, phone=phone, chief_complaint=payload.reason)
        db.add(patient)
        db.flush()

    appt = models.Appointment(patient_id=patient.id, doctor_id=payload.doctor_id, start_time=payload.start_time,
                              end_time=end, status=S.SCHEDULED, reason=payload.reason, notes="Phone booking")
    db.add(appt)
    db.flush()
    form = models.IntakeForm(token=plan.new_token(), appointment_id=appt.id, patient_id=patient.id)
    db.add(form)
    db.commit()
    sent = plan.send_booking_form(db, appt, form, _slug(db)) if payload.send_form else None
    return {"appointment_id": appt.id, "patient_id": patient.id, "known_patient": bool(known and patient in known),
            "message": _msg_out(sent) if sent else None, "form_token": form.token}


@router.get("/api/requests")
def list_requests(db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    """Upcoming phone bookings not yet confirmed: waiting for the form, or form in and waiting for the desk."""
    plan.ensure_tables(db)
    today = datetime.combine(date.today(), datetime.min.time())
    rows = (
        db.query(models.IntakeForm, models.Appointment, models.Patient)
        .join(models.Appointment, models.Appointment.id == models.IntakeForm.appointment_id)
        .join(models.Patient, models.Patient.id == models.IntakeForm.patient_id)
        .filter(models.Appointment.status == S.SCHEDULED, models.Appointment.start_time >= today)
        .order_by(models.Appointment.start_time)
        .all()
    )
    doctors = {u.id: u.name for u in db.query(models.User.id, models.User.name).filter(models.User.role == models.UserRole.DOCTOR)}
    out = []
    for f, a, p in rows:
        last = (
            db.query(models.WaMessage).filter(models.WaMessage.patient_id == p.id, models.WaMessage.direction == "out")
            .order_by(models.WaMessage.created_at.desc()).first()
        )
        out.append({
            "appointment_id": a.id, "patient_id": p.id, "patient_name": p.full_name, "phone": p.phone,
            "start_time": a.start_time.isoformat(), "end_time": a.end_time.isoformat(), "reason": a.reason,
            "doctor_id": a.doctor_id, "doctor_name": doctors.get(a.doctor_id), "notes": a.notes,
            "form_token": f.token, "submitted_at": f.submitted_at.isoformat() + "Z" if f.submitted_at else None,
            "filled_by": f.filled_by, "answers": f.answers, "sent_at": f.created_at.isoformat() + "Z",
            "allergies": p.allergies, "medical_history": p.medical_history,
            "last_message": _msg_out(last) if last else None,
            "offered_time": _offered(last),
        })
    return out


@router.post("/api/requests/{appointment_id}/confirm")
def confirm_request(appointment_id: str, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    plan.ensure_tables(db)
    a = db.get(models.Appointment, appointment_id) or _404()
    a.status = S.CONFIRMED
    a.confirmed_at = datetime.utcnow()
    db.commit()
    return {"message": _msg_out(plan.send_confirmed(db, a))}


class Suggest(BaseModel):
    start_time: datetime


@router.post("/api/requests/{appointment_id}/suggest")
def suggest_time(appointment_id: str, payload: Suggest, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    plan.ensure_tables(db)
    a = db.get(models.Appointment, appointment_id) or _404()
    _check_conflict(db, a.doctor_id, a.chair_id, payload.start_time, payload.start_time + (a.end_time - a.start_time), exclude_id=a.id)
    return {"message": _msg_out(plan.send_suggestion(db, a, payload.start_time))}


@router.post("/api/requests/{appointment_id}/resend")
def resend_form(appointment_id: str, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    plan.ensure_tables(db)
    a = db.get(models.Appointment, appointment_id) or _404()
    f = db.query(models.IntakeForm).filter(models.IntakeForm.appointment_id == a.id).first() or _404()
    return {"message": _msg_out(plan.send_booking_form(db, a, f, _slug(db)))}


def _offered(m) -> Optional[str]:
    """The time offered in the last "other time" message, if that was the last thing sent."""
    if not m or m.kind != "suggest":
        return None
    for b in (m.meta or {}).get("buttons", []):
        if b.get("id", "").startswith("move:"):
            return b["id"].split(":", 2)[2]
    return None


def _404():
    raise HTTPException(404, "Not found")


# --- WhatsApp log -------------------------------------------------------------

@router.get("/api/whatsapp/status")
def wa_status(user: models.User = Depends(STAFF)):
    return {"connected": whatsapp.configured(), "mode": "api" if whatsapp.configured() else "manual"}


@router.post("/api/whatsapp/messages/{message_id}/opened")
def wa_opened(message_id: str, db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    """The desk opened the message in its own WhatsApp to send it."""
    plan.ensure_tables(db)
    m = db.get(models.WaMessage, message_id) or _404()
    if m.status == "manual":
        m.status = "opened"
        db.commit()
    return _msg_out(m)


class Agreed(BaseModel):
    start_time: datetime


@router.post("/api/requests/{appointment_id}/agreed")
def suggestion_agreed(appointment_id: str, payload: Agreed, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    """One-tap mode: the patient replied YES to the offered time on WhatsApp."""
    plan.ensure_tables(db)
    a = db.get(models.Appointment, appointment_id) or _404()
    length = a.end_time - a.start_time
    _check_conflict(db, a.doctor_id, a.chair_id, payload.start_time, payload.start_time + length, exclude_id=a.id)
    a.start_time, a.end_time = payload.start_time, payload.start_time + length
    a.status = S.CONFIRMED
    a.confirmed_at = datetime.utcnow()
    db.commit()
    return {"message": _msg_out(plan.send_confirmed(db, a))}


@router.get("/api/whatsapp/messages")
def wa_messages(patient_id: Optional[str] = None, limit: int = Query(100, le=500),
                db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    plan.ensure_tables(db)
    q = db.query(models.WaMessage)
    if patient_id:
        q = q.filter(models.WaMessage.patient_id == patient_id)
    rows = q.order_by(models.WaMessage.created_at.desc()).limit(limit).all()
    names = {}
    ids = {m.patient_id for m in rows if m.patient_id}
    if ids:
        names = {p.id: p.full_name for p in db.query(models.Patient.id, models.Patient.full_name).filter(models.Patient.id.in_(ids))}
    return [{**_msg_out(m), "patient_id": m.patient_id, "patient_name": names.get(m.patient_id), "phone": m.phone} for m in rows]


class Outgoing(BaseModel):
    patient_id: str
    body: str = Field(min_length=1, max_length=4000)


@router.post("/api/whatsapp/messages")
def wa_send(payload: Outgoing, db: Session = Depends(get_db), user: models.User = Depends(DESK)):
    plan.ensure_tables(db)
    p = db.get(models.Patient, payload.patient_id) or _404()
    c = plan.clinic(db)
    m = whatsapp.send(db, patient=p, phone=p.phone, kind="text", body=payload.body,
                      template={"name": "clinic_message", "params": [c.clinic_name, payload.body]})
    return _msg_out(m)


# --- the patient's form (public, opened from WhatsApp) ----------------------------

def _form(db: Session, token: str) -> models.IntakeForm:
    plan.ensure_tables(db)
    f = db.query(models.IntakeForm).filter(models.IntakeForm.token == token).first()
    if not f:
        raise HTTPException(404, "This link isn't valid any more. Please call the clinic.")
    return f


@router.get("/api/public/forms/{token}")
def public_form(token: str, db: Session = Depends(get_db)):
    f = _form(db, token)
    a = db.get(models.Appointment, f.appointment_id)
    p = db.get(models.Patient, f.patient_id)
    d = db.get(models.User, a.doctor_id) if a else None
    c = plan.clinic(db)
    age = None
    if p.date_of_birth:
        t = date.today()
        age = t.year - p.date_of_birth.year - ((t.month, t.day) < (p.date_of_birth.month, p.date_of_birth.day))
    return {
        "clinic": {"name": c.clinic_name, "address": c.address, "phone": c.phone},
        "when": plan.when(a.start_time) if a else None, "start_time": a.start_time.isoformat() if a else None,
        "doctor": d.name if d else None,
        "cancelled": bool(a and a.status in (S.CANCELLED, S.NO_SHOW)),
        "submitted": bool(f.submitted_at),
        "patient": {"name": p.full_name, "age": age, "gender": p.gender, "area": p.address,
                    "reason": a.reason if a else p.chief_complaint,
                    "allergies": p.allergies, "conditions": p.medical_history, "medicines": p.current_medications},
    }


class FormIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    age: Optional[int] = Field(None, ge=0, le=120)
    gender: Optional[str] = None
    area: Optional[str] = Field(None, max_length=300)
    reason: Optional[str] = Field(None, max_length=500)
    conditions: List[str] = []
    allergies: Optional[str] = Field(None, max_length=300)
    medicines: Optional[str] = Field(None, max_length=300)
    pregnant: bool = False
    consent: bool
    desk: bool = False


@router.post("/api/public/forms/{token}")
def submit_form(token: str, payload: FormIn, request: Request, db: Session = Depends(get_db)):
    if not payload.consent:
        raise HTTPException(400, "Please tick the consent box to continue.")
    f = _form(db, token)
    p = db.get(models.Patient, f.patient_id)
    a = db.get(models.Appointment, f.appointment_id)
    p.full_name = " ".join(payload.name.split())
    if payload.age is not None:
        t = date.today()
        if not p.date_of_birth or abs((t.year - p.date_of_birth.year) - payload.age) > 1:
            p.date_of_birth = date(t.year - payload.age, 7, 1)  # age only: mid-year keeps it within a year
    if payload.gender:
        p.gender = payload.gender
    if payload.area:
        p.address = payload.area.strip()
    conditions = [c for c in payload.conditions if c] + (["Pregnant"] if payload.pregnant else [])
    p.medical_history = ", ".join(conditions) or p.medical_history
    if payload.allergies is not None:
        p.allergies = payload.allergies.strip() or None
    if payload.medicines is not None:
        p.current_medications = payload.medicines.strip() or None
    if payload.reason:
        p.chief_complaint = payload.reason.strip()
        if a and not a.reason:
            a.reason = payload.reason.strip()
    # The desk can fill it for someone without a smartphone, but only when signed in.
    by_desk = bool(payload.desk and request.headers.get("authorization"))
    f.answers = payload.model_dump(exclude={"desk"})
    f.filled_by = "desk" if by_desk else "patient"
    f.submitted_at = datetime.utcnow()
    db.commit()
    return {"ok": True}


# --- Meta webhook -----------------------------------------------------------------

@router.get("/api/wa/webhook")
def wa_verify(request: Request):
    q = request.query_params
    if q.get("hub.mode") == "subscribe" and os.getenv("WA_VERIFY_TOKEN") and q.get("hub.verify_token") == os.getenv("WA_VERIFY_TOKEN"):
        return PlainTextResponse(q.get("hub.challenge", ""))
    raise HTTPException(403, "Verification failed")


@router.post("/api/wa/webhook")
async def wa_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if not whatsapp.signature_ok(raw, request.headers.get("x-hub-signature-256")):
        raise HTTPException(401, "Bad signature")
    plan.ensure_tables(db)
    data = await request.json()
    for entry in data.get("entry", []):
        for change in entry.get("changes", []):
            v = change.get("value", {})
            for st in v.get("statuses", []):
                m = db.query(models.WaMessage).filter(models.WaMessage.wa_id == st.get("id")).first()
                if m:
                    m.status = st.get("status")
                    if st.get("errors"):
                        m.error = (st["errors"][0].get("error_data", {}) or {}).get("details") or st["errors"][0].get("title")
            for msg in v.get("messages", []):
                number = msg.get("from", "")
                tail = number[-10:]
                patient = next((p for p in db.query(models.Patient).filter(models.Patient.phone.like(f"%{tail[-4:]}")).all()
                                if _digits(p.phone) == tail), None)
                body, reply_id = None, None
                t = msg.get("type")
                if t == "text":
                    body = msg["text"].get("body")
                elif t == "interactive":
                    r = msg["interactive"].get("button_reply") or msg["interactive"].get("list_reply") or {}
                    body, reply_id = r.get("title"), r.get("id")
                elif t == "button":
                    body, reply_id = msg["button"].get("text"), msg["button"].get("payload")
                else:
                    body = f"[{t}]"
                db.add(models.WaMessage(patient_id=patient.id if patient else None, phone=number, direction="in",
                                        kind="reply" if reply_id else "text", body=body, wa_id=msg.get("id"), status="received"))
                db.commit()
                if reply_id:
                    plan.handle_reply(db, number, reply_id, body or "")
    db.commit()
    return {"ok": True}
