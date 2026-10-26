"""The autopilot: work the clinic lets Dental OS do on its own each morning.

Every automation is off until an admin switches it on in Settings -> AI, and
each has a daily cap. It runs once a day from Vercel Cron (about 7 am IST) and
can be run by hand from Settings. Messages to patients use fixed, clinic-style
wording; only the owner's morning brief is written by the AI. Every run leaves
AutopilotEvent rows, which the Settings page shows as an activity feed.
"""
import json
import logging
from datetime import datetime, timedelta

import httpx
from sqlalchemy.orm import Session

from app import models
from app.ai import client
from app.ai.tools import Ctx, clinic_today, day_schedule, inventory, invoices, lab_cases, recall_due, rupees
from app.auth import create_access_token
from app.clock import clinic_now

log = logging.getLogger(__name__)

AUTOMATIONS = {
    "morning_brief": {
        "label": "Morning brief",
        "description": "Each morning the AI reads the day's numbers and emails the owner a short list: today's load, "
                       "gaps, dues to chase, lab work, stock and recalls. Also shown on the Today page.",
    },
    "appointment_reminders": {
        "label": "Day-before reminders",
        "description": "Reminds patients booked for tomorrow by email (or WhatsApp once templates are set up). "
                       "Up to 80 a day; nobody is reminded twice.",
    },
    "recall_nudges": {
        "label": "Weekly check-up recalls",
        "description": "Every Monday, invites patients not seen in 6 months (with nothing booked) to come back. "
                       "Up to 30 a week; nobody is invited more than once in 60 days.",
    },
    "payment_followups": {
        "label": "Weekly payment reminders",
        "description": "Every Monday, a polite reminder for balances unpaid for over a week. "
                       "Up to 30 a week; each invoice at most once a fortnight.",
    },
}

LIMITS = {"appointment_reminders": 80, "recall_nudges": 30, "payment_followups": 30}


def _admin(db: Session):
    return (db.query(models.User).filter(models.User.role == models.UserRole.ADMIN, models.User.is_active == True)
            .order_by(models.User.created_at.asc()).first())


def _whatsapp_template_ready(db: Session, purpose: str) -> bool:
    from app.notifications import _get_config
    config = _get_config(db, models.IntegrationProvider.TWILIO_WHATSAPP) or {}
    return bool((config.get("templates") or {}).get(purpose))


def _channel_for(db: Session, patient: models.Patient, purpose: str):
    if (patient.email or "").strip():
        return "email"
    if patient.phone and _whatsapp_template_ready(db, purpose):
        return "whatsapp"
    return None


async def _post(app, auth: str, path: str, body: dict):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://dos.internal", timeout=60,
                                 headers={"Authorization": auth, "X-DOS-Source": "autopilot"}) as http:
        resp = await http.post(path, json=body)
        try:
            return resp.status_code, resp.json()
        except ValueError:
            return resp.status_code, {"detail": resp.text[:200]}


def _sent(status: int, data) -> bool:
    return status < 400 and isinstance(data, dict) and data.get("status") == "sent"


# ---------- automations ----------

async def appointment_reminders(app, auth, db: Session, now: datetime, force=False):
    tomorrow = now.date() + timedelta(days=1)
    start = datetime.combine(tomorrow, datetime.min.time())
    appts = (db.query(models.Appointment)
             .filter(models.Appointment.start_time >= start, models.Appointment.start_time < start + timedelta(days=1),
                     models.Appointment.status.in_([models.AppointmentStatus.SCHEDULED, models.AppointmentStatus.CONFIRMED]))
             .order_by(models.Appointment.start_time).all())
    sent = skipped = failed = 0
    for appt in appts:
        if sent >= LIMITS["appointment_reminders"]:
            break
        if appt.last_reminder_call_at and datetime.utcnow() - appt.last_reminder_call_at < timedelta(hours=20):
            skipped += 1
            continue
        patient = db.get(models.Patient, appt.patient_id)
        channel = _channel_for(db, patient, "appointment_reminder") if patient else None
        if not channel:
            skipped += 1
            continue
        status, data = await _post(app, auth, f"/api/reminders/appointment/{appt.id}", {"channel": channel})
        if _sent(status, data):
            sent += 1
        else:
            failed += 1
    db.expire_all()
    return (f"Reminded {sent} of {len(appts)} patients booked for tomorrow"
            + (f"; {skipped} skipped (already reminded or no email)" if skipped else "")
            + (f"; {failed} failed" if failed else "") + ".",
            {"sent": sent, "skipped": skipped, "failed": failed, "booked": len(appts)})


async def recall_nudges(app, auth, db: Session, now: datetime, force=False):
    if now.weekday() != 0 and not force:
        return None
    from app.routers.reminders_router import recall_due as due_query
    due = due_query(months=6, db=db, current_user=None)
    cutoff = datetime.utcnow() - timedelta(days=60)
    sent = skipped = failed = 0
    for row in due:
        if sent >= LIMITS["recall_nudges"]:
            break
        recent = (db.query(models.MessageLog.id)
                  .filter(models.MessageLog.patient_id == row.patient_id, models.MessageLog.created_at >= cutoff,
                          models.MessageLog.status == models.MessageStatus.SENT,
                          models.MessageLog.body.ilike("%check-up%")).first())
        patient = db.get(models.Patient, row.patient_id)
        channel = _channel_for(db, patient, "recall") if patient else None
        if recent or not channel:
            skipped += 1
            continue
        status, data = await _post(app, auth, f"/api/reminders/recall/{row.patient_id}", {"channel": channel})
        if _sent(status, data):
            sent += 1
        else:
            failed += 1
    return (f"Invited {sent} patients due for a check-up" + (f"; {skipped} skipped" if skipped else "")
            + (f"; {failed} failed" if failed else "") + ".", {"sent": sent, "skipped": skipped, "failed": failed, "due": len(due)})


async def payment_followups(app, auth, db: Session, now: datetime, force=False):
    if now.weekday() != 0 and not force:
        return None
    from app.routers.reminders_router import _clinic, _log_and_send
    clinic_name, clinic_phone = _clinic(db)
    cutoff = datetime.utcnow() - timedelta(days=7)
    rows = (db.query(models.Invoice)
            .filter(models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]),
                    models.Invoice.created_at <= cutoff).order_by(models.Invoice.created_at).all())
    sent = skipped = failed = 0
    for inv in rows:
        if sent >= LIMITS["payment_followups"]:
            break
        balance = round((inv.total or 0) - (inv.amount_paid or 0), 2)
        patient = db.get(models.Patient, inv.patient_id)
        if balance < 1 or not patient or not (patient.email or "").strip():
            skipped += 1
            continue
        recent = (db.query(models.MessageLog.id)
                  .filter(models.MessageLog.patient_id == patient.id,
                          models.MessageLog.subject.ilike(f"%{inv.invoice_number}%"),
                          models.MessageLog.created_at >= datetime.utcnow() - timedelta(days=14)).first())
        if recent:
            skipped += 1
            continue
        body = (f"Hi {patient.full_name}, this is a gentle reminder from {clinic_name} that {rupees(balance)} is still due "
                f"on invoice {inv.invoice_number} dated {inv.created_at:%d %b %Y}. You can pay at the clinic by UPI, card or cash"
                + (f", or call {clinic_phone} if you have any questions" if clinic_phone else "")
                + ". If you've already paid, please ignore this message. Thank you.")
        log_row = _log_and_send(db, patient.id, models.MessageChannel.EMAIL, patient.email.strip(), body,
                                subject=f"Balance due on invoice {inv.invoice_number}: {clinic_name}")
        if log_row.status == models.MessageStatus.SENT:
            sent += 1
        else:
            failed += 1
    return (f"Sent {sent} payment reminders" + (f"; {skipped} skipped (no email, small balance or reminded recently)" if skipped else "")
            + (f"; {failed} failed" if failed else "") + ".", {"sent": sent, "skipped": skipped, "failed": failed})


BRIEF_PROMPT = """You write the morning brief for the owner of an Indian dental clinic, from the data below.
Write 5 to 8 short lines, most useful first, each starting with "- ". Cover what needs action today: the day's load per doctor and any long gaps, money (yesterday's collections and the biggest unpaid balances to chase, by name), lab work overdue or ready to fit, stock to reorder, and patients due for recall. Skip anything with nothing to report. Use exact names and numbers from the data; never invent. Money as ₹ with Indian grouping. Times like 5:30 pm. Plain text, no headings, no emoji, no greeting or sign-off.

DATA:
"""


async def morning_brief(app, auth, db: Session, now: datetime, force=False):
    client.require_private(db)  # the brief reads names and balances
    admin = _admin(db)
    ctx = Ctx(app, auth, admin, now)
    try:
        yesterday = (now.date() - timedelta(days=1)).isoformat()
        data = {
            "today": await clinic_today(ctx, {}),
            "schedule": await day_schedule(ctx, {"date": now.date().isoformat()}),
            "unpaid": await invoices(ctx, {"outstanding_only": True, "limit": 100}),
            "lab": await lab_cases(ctx, {}),
            "low_stock": await inventory(ctx, {"low_stock_only": True}),
            "recall_due": (await recall_due(ctx, {"months": 6}))["count"],
            "yesterday": await ctx.get("/api/reports/summary", date_from=yesterday, date_to=yesterday),
        }
    finally:
        await ctx.close()
    data["unpaid"]["invoices"] = sorted(data["unpaid"]["invoices"], key=lambda i: -i["balance"])[:8]
    data["lab"]["cases"] = [c for c in data["lab"]["cases"] if c["overdue"] or c["status"] == "ready"][:10]
    data["schedule"]["appointments"] = [{k: a[k] for k in ("start", "end", "patient", "doctor", "reason", "status")}
                                        for a in data["schedule"]["appointments"]]
    for key in list(data["yesterday"].keys()):
        if key not in ("collected", "collected_by_method", "invoiced", "invoice_count", "appointments", "patients", "doctors"):
            data["yesterday"].pop(key, None)
    prompt = BRIEF_PROMPT + json.dumps(data, default=str)[:30000]
    res = client.generate(db, [{"role": "user", "parts": [{"text": prompt}]}], feature="brief", user_id=None,
                          max_output_tokens=8192)
    text = res.text.strip()
    db.add(models.AiBrief(brief_date=now.date(), text=text))
    db.commit()

    settings = client.get_settings(db)
    recipients = [e.strip() for e in (settings.brief_recipients or "").split(",") if e.strip()] or \
        [u.email for u in db.query(models.User).filter(models.User.role == models.UserRole.ADMIN, models.User.is_active == True)]
    emailed = 0
    from app.notifications import NotificationError, send_email
    from app.routers.reminders_router import _clinic
    for to in recipients[:5]:
        try:
            send_email(db, to, f"Morning brief, {now:%a} {now.day} {now:%b}: {_clinic(db)[0]}",
                       text + "\n\nOpen Dental OS for details. Switch this email off in Settings -> AI.")
            emailed += 1
        except NotificationError:
            pass
    return (f"Wrote the morning brief" + (f" and emailed it to {emailed}" if emailed else " (email isn't set up, so it's on the Today page only)") + ".",
            {"emailed": emailed, "chars": len(text)})


RUNNERS = {
    "morning_brief": morning_brief,
    "appointment_reminders": appointment_reminders,
    "recall_nudges": recall_nudges,
    "payment_followups": payment_followups,
}


async def run(app, db: Session, only: list = None, force=False) -> dict:
    settings = client.get_settings(db)
    enabled = settings.autopilot or {}
    admin = _admin(db)
    if not admin:
        return {"error": "No active admin to act as."}
    claims = {"sub": admin.id, "role": admin.role.value}
    tenant = db.info.get("tenant")
    if tenant is not None:
        claims["tid"] = tenant.id  # in-app requests then use this clinic's tables
    auth = "Bearer " + create_access_token(claims)
    now = clinic_now()
    results = {}
    for key, runner in RUNNERS.items():
        if only is not None and key not in only:
            continue
        if not enabled.get(key) and not force:
            continue
        try:
            outcome = await runner(app, auth, db, now, force=force)
            if outcome is None:
                continue  # not its day
            summary, details = outcome
            ok = True
        except Exception as e:
            log.exception("autopilot %s failed", key)
            db.rollback()
            summary, details, ok = f"Couldn't run: {e}"[:300], None, False
        db.add(models.AutopilotEvent(automation=key, summary=summary, ok=ok, details=details))
        db.commit()
        results[key] = {"ok": ok, "summary": summary}
    return results
