"""
Phone bookings, the patient's WhatsApp form, and the doctor's visit: the shared
pieces (tables, message wording, the prescription PDF) used by
routers/requests_router.py and routers/visits_router.py.
"""
import secrets
from datetime import date, datetime
from typing import Optional

from sqlalchemy.orm import Session

from app import models, whatsapp
from app.clock import clinic_today, utc_to_clinic

PLAN_TABLES = ["intake_forms", "wa_messages", "visits", "stored_files"]
_ready: set = set()


def ensure_tables(db: Session) -> None:
    """Production doesn't auto-create schema, so the first request after a deploy
    creates these tables once in the requesting clinic's schema. Idempotent."""
    from app.database import Base
    from app import tenancy
    t = tenancy.current(db)
    key = t.id if t else "default"
    if key in _ready:
        return
    try:
        Base.metadata.create_all(bind=db.connection(), tables=[Base.metadata.tables[t] for t in PLAN_TABLES], checkfirst=True)
        db.commit()
    except Exception:
        db.rollback()
    _ready.add(key)


def new_token() -> str:
    return secrets.token_urlsafe(16)


def clinic(db: Session) -> models.ClinicProfile:
    from app.routers.clinic_router import get_profile
    return get_profile(db)


def first_name(name: Optional[str]) -> str:
    return (name or "").replace("Dr.", "").strip().split(" ")[0] or "there"


def when(dt: datetime) -> str:
    d = dt.date()
    today = clinic_today()
    day = "today" if d == today else "tomorrow" if (d - today).days == 1 else dt.strftime("%A, %d %b").replace(" 0", " ")
    return f"{day}, {dt.strftime('%I:%M %p').lstrip('0').lower()}"


def form_suffix(form: models.IntakeForm, slug: Optional[str]) -> str:
    return f"{form.token}?c={slug}" if slug else form.token


# --- messages ------------------------------------------------------------

def send_booking_form(db: Session, appt: models.Appointment, form: models.IntakeForm, slug: Optional[str]):
    p = db.get(models.Patient, appt.patient_id)
    c = clinic(db)
    suffix = form_suffix(form, slug)
    return whatsapp.send(
        db, patient=p, phone=p.phone, kind="form",
        body=f"Hi {first_name(p.full_name)}! Thanks for calling {c.clinic_name}. To book your visit ({when(appt.start_time)}), "
             f"please fill in a few details. It takes about a minute.",
        link={"url": f"/f/{suffix}", "label": "Fill in details"},
        template={"name": "booking_details", "params": [first_name(p.full_name), c.clinic_name, when(appt.start_time)], "url_suffix": suffix},
        meta={"appointment_id": appt.id},
    )


def send_confirmed(db: Session, appt: models.Appointment):
    p = db.get(models.Patient, appt.patient_id)
    d = db.get(models.User, appt.doctor_id)
    c = clinic(db)
    doctor = d.name if d else c.clinic_name
    return whatsapp.send(
        db, patient=p, phone=p.phone, kind="confirmed",
        body=f"Your appointment is confirmed.\n\n{p.full_name}\n{when(appt.start_time)} with {doctor}\n\n{c.clinic_name}\n{c.address or ''}\n\n"
             f"Need to change it? Reply here{f' or call {c.phone}' if c.phone else ''}.",
        template={"name": "appointment_confirmed", "params": [p.full_name, when(appt.start_time), doctor, c.address or c.clinic_name]},
        meta={"appointment_id": appt.id},
    )


def send_suggestion(db: Session, appt: models.Appointment, new_start: datetime):
    p = db.get(models.Patient, appt.patient_id)
    yes = f"move:{appt.id}:{new_start.strftime('%Y-%m-%dT%H:%M')}"
    call = f"call:{appt.id}"
    return whatsapp.send(
        db, patient=p, phone=p.phone, kind="suggest",
        body=f"Sorry, {when(appt.start_time)} is no longer free. Would {when(new_start)} work for you?",
        buttons=[{"id": yes, "title": "Yes, that works", "reply": "YES"}, {"id": call, "title": "Please call me", "reply": "CALL"}],
        template={"name": "suggest_time", "params": [when(appt.start_time), when(new_start)], "payloads": [yes, call]},
        meta={"appointment_id": appt.id},
    )


def send_prescription(db: Session, visit: models.Visit, slug: Optional[str]):
    p = db.get(models.Patient, visit.patient_id)
    d = db.get(models.User, visit.doctor_id)
    c = clinic(db)
    suffix = f"{visit.doc_token}/prescription.pdf" + (f"?clinic={slug}" if slug else "")
    nxt = f"\nNext visit: {visit.next_visit}" if visit.next_visit else ""
    return whatsapp.send(
        db, patient=p, phone=p.phone, kind="rx",
        body=f"Your prescription from {d.name if d else c.clinic_name}.{nxt}",
        document={"label": "Your prescription", "url": f"/api/public/rx/{suffix}", "name": f"Prescription {first_name(p.full_name)} {date.today():%d %b}.pdf"},
        template={"name": "prescription_ready", "params": [first_name(p.full_name), d.name if d else c.clinic_name], "url_suffix": suffix},
        meta={"visit_id": visit.id},
    )


def handle_reply(db: Session, number: str, reply_id: str, title: str):
    """A patient tapped a button in WhatsApp."""
    kind, _, rest = reply_id.partition(":")
    appt_id, _, extra = rest.partition(":")
    appt = db.get(models.Appointment, appt_id) if appt_id else None
    if not appt:
        return
    p = db.get(models.Patient, appt.patient_id)
    if kind == "move" and extra:
        new_start = datetime.strptime(extra, "%Y-%m-%dT%H:%M")
        length = appt.end_time - appt.start_time
        appt.start_time, appt.end_time = new_start, new_start + length
        appt.status = models.AppointmentStatus.CONFIRMED
        appt.confirmed_at = datetime.utcnow()
        db.commit()
        send_confirmed(db, appt)
    elif kind == "call":
        appt.notes = ((appt.notes or "") + "\nAsked for a call back on WhatsApp").strip()
        db.commit()
        whatsapp.send(db, patient=p, phone=p.phone, kind="text", body="Sure, the clinic will call you shortly.")
    elif kind == "confirm":
        if appt.status == models.AppointmentStatus.SCHEDULED:
            appt.status = models.AppointmentStatus.CONFIRMED
            appt.confirmed_at = datetime.utcnow()
            db.commit()
        whatsapp.send(db, patient=p, phone=p.phone, kind="text", body=f"Thank you, see you {when(appt.start_time)}.")


# --- prescription PDF ------------------------------------------------------

def _latin(s: Optional[str]) -> str:
    """The built-in PDF fonts are Latin-1 only: swap the few characters that aren't."""
    return (s or "").replace("₹", "Rs.").replace("–", "-").replace("—", "-").replace("’", "'") \
        .replace("‘", "'").replace("“", '"').replace("”", '"').encode("latin-1", "replace").decode("latin-1")


def _days(v) -> Optional[str]:
    d = "".join(ch for ch in str(v or "") if ch.isdigit())
    return f"{d} days" if d else (str(v).strip() or None if v else None)


def prescription_pdf(db: Session, visit: models.Visit) -> bytes:
    """A5 prescription with the particulars Indian dental prescriptions carry:
    clinic letterhead, doctor's qualifications and registration number, patient
    name, age and sex, date, medicines with dose, timing and duration, and signature."""
    from fpdf import FPDF

    p = db.get(models.Patient, visit.patient_id)
    d = db.get(models.User, visit.doctor_id)
    c = clinic(db)
    pdf = FPDF(format="A5")
    pdf.set_margins(12, 12, 12)
    pdf.set_auto_page_break(True, 14)
    pdf.add_page()
    w = pdf.w - 24

    pdf.set_font("Helvetica", "B", 15)
    pdf.cell(w, 7, _latin(c.clinic_name), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(90, 90, 90)
    for line in filter(None, [c.address, " | ".join(filter(None, [c.phone, c.email]))]):
        pdf.multi_cell(w, 3.8, _latin(line), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    if d:
        pdf.ln(1.5)
        pdf.set_font("Helvetica", "B", 9.5)
        pdf.cell(w, 4.6, _latin(d.name), new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", "", 8)
        sub = " | ".join(filter(None, [d.qualification, f"Reg. No. {d.registration_number}" if d.registration_number else None]))
        if sub:
            pdf.cell(w, 4, _latin(sub), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.set_draw_color(15, 110, 102)
    pdf.set_line_width(0.5)
    pdf.line(12, pdf.get_y(), pdf.w - 12, pdf.get_y())
    pdf.ln(3)

    age = None
    if p.date_of_birth:
        t = date.today()
        age = t.year - p.date_of_birth.year - ((t.month, t.day) < (p.date_of_birth.month, p.date_of_birth.day))
    sex = (p.gender or "")[:1].upper()
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(w * 0.65, 5, _latin(p.full_name))
    pdf.set_font("Helvetica", "", 9)
    pdf.cell(w * 0.35, 5, utc_to_clinic(visit.signed_at or datetime.utcnow()).strftime("%d %b %Y"), align="R", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 8.5)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(w, 4.4, _latin(" | ".join(filter(None, [f"{age} yrs" if age is not None else None, sex or None, p.phone]))), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    if p.allergies:
        pdf.set_text_color(180, 30, 40)
        pdf.cell(w, 4.4, _latin(f"Allergies: {p.allergies}"), new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0, 0, 0)
    pdf.ln(2)

    def block(title: str, text: Optional[str]):
        if not text:
            return
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.set_text_color(15, 110, 102)
        pdf.cell(w, 4.6, title, new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0, 0, 0)
        pdf.set_font("Helvetica", "", 9)
        pdf.multi_cell(w, 4.4, _latin(text), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1.5)

    block("Complaint", visit.complaint)
    block("Findings", visit.findings)
    block("Treatment", visit.treatment)

    rx = [r for r in (visit.rx or []) if (r.get("drug") or "").strip()]
    if rx:
        pdf.set_font("Helvetica", "B", 16)
        pdf.cell(w, 8, "Rx", new_x="LMARGIN", new_y="NEXT")
        for i, r in enumerate(rx, 1):
            pdf.set_font("Helvetica", "B", 9.5)
            pdf.multi_cell(w, 4.8, _latin(f"{i}. {r.get('drug', '').strip()}"), new_x="LMARGIN", new_y="NEXT")
            pdf.set_font("Helvetica", "", 8.5)
            pdf.set_text_color(70, 70, 70)
            detail = " | ".join(filter(None, [r.get("dose"), r.get("when"), _days(r.get("days"))]))
            if detail:
                pdf.set_x(16)
                pdf.multi_cell(w - 4, 4.2, _latin(detail), new_x="LMARGIN", new_y="NEXT")
            pdf.set_text_color(0, 0, 0)
            pdf.ln(1.2)
        pdf.ln(1)

    block("Advice", visit.advice or c.prescription_footer)
    block("Next visit", visit.next_visit)

    pdf.ln(4)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(90, 90, 90)
    signed = utc_to_clinic(visit.signed_at).strftime("%d %b %Y, %I:%M %p") if visit.signed_at else ""
    pdf.cell(w, 4, _latin(f"Signed electronically by {d.name if d else 'the doctor'} {('on ' + signed) if signed else ''}"), align="R", new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())
