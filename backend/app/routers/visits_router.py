"""
The doctor's visit: a handwriting pad in five bands, read into typed notes by AI,
a prescription, and "Sign and send", which files the notes, closes the visit and
sends the prescription PDF to the patient's WhatsApp.
"""
import json
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models, plan, tenancy
from app.auth import require_roles
from app.database import get_db

router = APIRouter(tags=["visits"])
DOCTOR = require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)
STAFF = require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
S = models.AppointmentStatus


def _out(db: Session, v: models.Visit) -> dict:
    p = db.get(models.Patient, v.patient_id)
    a = db.get(models.Appointment, v.appointment_id) if v.appointment_id else None
    last = None
    if v.signed_at:
        last = (db.query(models.WaMessage).filter(models.WaMessage.kind == "rx", models.WaMessage.patient_id == p.id)
                .order_by(models.WaMessage.created_at.desc()).first())
    return {
        "id": v.id, "appointment_id": v.appointment_id, "patient_id": v.patient_id, "doctor_id": v.doctor_id,
        "complaint": v.complaint, "findings": v.findings, "treatment": v.treatment, "advice": v.advice,
        "next_visit": v.next_visit, "rx": v.rx or [], "ink": v.ink,
        "signed_at": v.signed_at.isoformat() + "Z" if v.signed_at else None, "doc_token": v.doc_token,
        "reason": a.reason if a else None,
        "patient": {"id": p.id, "name": p.full_name, "phone": p.phone, "dob": p.date_of_birth.isoformat() if p.date_of_birth else None,
                    "gender": p.gender, "allergies": p.allergies, "conditions": p.medical_history,
                    "medicines": p.current_medications},
        "rx_message": {"id": last.id, "status": last.status, "error": last.error, "manual_url": (last.meta or {}).get("manual_url"),
                       "manual_text": (last.meta or {}).get("manual_text"), "phone": last.phone} if last else None,
    }


class Start(BaseModel):
    appointment_id: str


@router.post("/api/visits/start")
def start_visit(payload: Start, db: Session = Depends(get_db), user: models.User = Depends(DOCTOR)):
    """Opens (or reopens) the visit for an appointment and puts the patient in the chair."""
    plan.ensure_tables(db)
    a = db.get(models.Appointment, payload.appointment_id)
    if not a:
        raise HTTPException(404, "Appointment not found")
    v = db.query(models.Visit).filter(models.Visit.appointment_id == a.id).first()
    if not v:
        v = models.Visit(appointment_id=a.id, patient_id=a.patient_id,
                         doctor_id=user.id if user.role == models.UserRole.DOCTOR else a.doctor_id,
                         complaint=a.reason)
        db.add(v)
    if a.status in (S.SCHEDULED, S.CONFIRMED, S.CHECKED_IN):
        a.status = S.IN_PROGRESS
    db.commit()
    return {"id": v.id}


@router.get("/api/visits/{visit_id}")
def get_visit(visit_id: str, db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    plan.ensure_tables(db)
    v = db.get(models.Visit, visit_id)
    if not v:
        raise HTTPException(404, "Visit not found")
    return _out(db, v)


@router.get("/api/visits")
def patient_visits(patient_id: str, db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    plan.ensure_tables(db)
    rows = db.query(models.Visit).filter(models.Visit.patient_id == patient_id, models.Visit.signed_at.isnot(None)) \
        .order_by(models.Visit.signed_at.desc()).all()
    return [{k: x for k, x in _out(db, v).items() if k != "ink"} for v in rows]


class RxLine(BaseModel):
    drug: str = ""
    dose: Optional[str] = None
    when: Optional[str] = None
    days: Optional[str] = None


class VisitIn(BaseModel):
    complaint: Optional[str] = None
    findings: Optional[str] = None
    treatment: Optional[str] = None
    advice: Optional[str] = None
    next_visit: Optional[str] = None
    rx: List[RxLine] = []
    ink: Optional[str] = Field(None, max_length=6_000_000)


def _editable(db: Session, visit_id: str) -> models.Visit:
    v = db.get(models.Visit, visit_id)
    if not v:
        raise HTTPException(404, "Visit not found")
    if v.signed_at:
        raise HTTPException(409, "This visit is signed and can't be changed")
    return v


@router.put("/api/visits/{visit_id}")
def save_visit(visit_id: str, payload: VisitIn, db: Session = Depends(get_db), user: models.User = Depends(DOCTOR)):
    plan.ensure_tables(db)
    v = _editable(db, visit_id)
    data = payload.model_dump()
    data["rx"] = [r for r in data["rx"] if (r.get("drug") or "").strip()]
    if payload.ink is None:
        data.pop("ink")
    for k, val in data.items():
        setattr(v, k, val)
    db.commit()
    return {"ok": True}


class InkIn(BaseModel):
    ink: str = Field(max_length=6_000_000)  # PNG data URL


READ_PROMPT = """This is a dentist's handwritten case note from an Indian dental clinic, written on a
tablet pad with five labelled bands, top to bottom: COMPLAINT, FINDINGS, TREATMENT,
PRESCRIPTION, NEXT VISIT.

Read the handwriting and return JSON only:
{"complaint": str, "findings": str, "treatment": str,
 "rx": [{"drug": str, "dose": str, "when": str, "days": str}],
 "advice": str, "next_visit": str, "unsure": [str]}

Rules:
- Tooth numbers are FDI (11-48, 51-85). Keep them as numbers, e.g. "36".
- Expand common shorthand: RCT = root canal treatment, OPG, IOPA, Ext = extraction,
  c/o = complains of, h/o = history of, BD = twice a day, TDS = three times a day,
  OD = once a day, SOS = when needed, HS = at bedtime, AC/PC = before/after food.
- Drugs: write the full name the doctor most likely meant, with the dosage form
  (Tab., Cap., Syp.) and strength if written, e.g. "Cap. Amoxicillin 500 mg".
- "when": keep the doctor's dosing pattern as written (e.g. "1-0-1"), adding
  "after food" / "before food" only if written.
- "days": the number of days only, digits, e.g. "5". Empty if not written.
- Put any word you can't read with confidence into "unsure", exactly as you read it.
- Empty band: empty string. Never invent content that isn't written."""


@router.post("/api/visits/{visit_id}/read")
def read_ink(visit_id: str, payload: InkIn, db: Session = Depends(get_db), user: models.User = Depends(DOCTOR)):
    """Turns the handwriting into typed notes for the doctor to check. Nothing is saved."""
    plan.ensure_tables(db)
    _editable(db, visit_id)
    from app.ai import client as ai
    if not ai.vertex_settings():
        raise HTTPException(503, "Handwriting reading needs Google Vertex AI (Settings → AI). You can type the notes instead.")
    head, _, b64 = payload.ink.partition(",")
    if not b64:
        raise HTTPException(400, "Nothing written yet")
    try:
        res = ai.generate(db, [{"role": "user", "parts": [
            {"inlineData": {"mimeType": "image/png", "data": b64}}, {"text": READ_PROMPT}]}],
            feature="visit_ink", user_id=user.id, json_output=True, max_output_tokens=4096, temperature=0.1)
        text = res.text.strip().removeprefix("```json").removeprefix("```").removesuffix("```")
        out = json.loads(text)
        for r in out.get("rx") or []:  # "5 days" / "5d" -> "5"
            d = "".join(ch for ch in str(r.get("days") or "") if ch.isdigit())
            r["days"] = d
        return out
    except ai.AIError as e:
        raise HTTPException(502, f"Couldn't read the handwriting just now: {e}")
    except json.JSONDecodeError:
        raise HTTPException(502, "The reader returned something unexpected. Please try again or type the notes.")


@router.post("/api/visits/{visit_id}/sign")
def sign_visit(visit_id: str, payload: VisitIn, db: Session = Depends(get_db), user: models.User = Depends(DOCTOR)):
    """Saves, files the note in the patient's record, ends the visit, and sends the prescription."""
    plan.ensure_tables(db)
    save_visit(visit_id, payload, db, user)
    v = db.get(models.Visit, visit_id)
    if not any([v.complaint, v.findings, v.treatment, v.rx]):
        raise HTTPException(400, "Write at least the findings, treatment or a medicine before signing")
    v.signed_at = datetime.utcnow()
    v.doc_token = plan.new_token()
    note = "\n".join(f"{label}: {val}" for label, val in [
        ("Complaint", v.complaint), ("Findings", v.findings), ("Treatment", v.treatment),
        ("Advice", v.advice), ("Next visit", v.next_visit)] if val)
    rx_text = "\n".join(" - ".join(filter(None, [r.get("drug"), r.get("dose"), r.get("when"), plan._days(r.get("days"))]))
                        for r in (v.rx or []))
    db.add(models.ClinicalNote(patient_id=v.patient_id, doctor_id=v.doctor_id, appointment_id=v.appointment_id,
                               note=note or "Visit", prescription=rx_text or None))
    if v.appointment_id:
        a = db.get(models.Appointment, v.appointment_id)
        if a and a.status not in (S.CANCELLED, S.NO_SHOW):
            a.status = S.COMPLETED
    db.commit()
    t = tenancy.current(db)
    msg = plan.send_prescription(db, v, t.slug if t else None) if v.rx else None
    return {"ok": True, "doc_token": v.doc_token, "message": {
        "id": msg.id, "status": msg.status, "error": msg.error, "manual_url": (msg.meta or {}).get("manual_url"),
        "manual_text": (msg.meta or {}).get("manual_text"), "phone": msg.phone} if msg else None}


@router.get("/api/visits/{visit_id}/prescription.pdf")
def visit_pdf(visit_id: str, db: Session = Depends(get_db), user: models.User = Depends(STAFF)):
    plan.ensure_tables(db)
    v = db.get(models.Visit, visit_id)
    if not v:
        raise HTTPException(404, "Visit not found")
    return Response(plan.prescription_pdf(db, v), media_type="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="prescription.pdf"'})


@router.get("/api/public/rx/{token}/prescription.pdf")
def public_pdf(token: str, db: Session = Depends(get_db)):
    """The link inside the patient's WhatsApp message. The token is long and random."""
    plan.ensure_tables(db)
    v = db.query(models.Visit).filter(models.Visit.doc_token == token, models.Visit.signed_at.isnot(None)).first()
    if not v or len(token) < 16:
        raise HTTPException(404, "Not found")
    return Response(plan.prescription_pdf(db, v), media_type="application/pdf",
                    headers={"Content-Disposition": 'inline; filename="prescription.pdf"', "Cache-Control": "private, max-age=300"})
