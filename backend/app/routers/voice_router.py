import hmac
import os
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas, voice_ai
from app.auth import get_current_user, require_roles
from app.clock import clinic_now
from app.enrich import with_patient_names
from app.notifications import send_sms, send_whatsapp, NotificationError

router = APIRouter(prefix="/api/voice", tags=["voice"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)
CRON_BATCH_LIMIT = 25


# =========================================================================
# Persona / language settings (Settings -> Voice AI panel)
# =========================================================================

@router.get("/personas")
def list_personas(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    return {
        "assistants": voice_ai.list_assistants(db),
        "phone_numbers": voice_ai.list_phone_numbers(db),
    }


@router.get("/persona-settings", response_model=Optional[schemas.VoicePersonaSettingsOut])
def get_persona_settings(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    return db.query(models.VoicePersonaSettings).first()


@router.put("/persona-settings", response_model=schemas.VoicePersonaSettingsOut)
def save_persona_settings(
    payload: schemas.VoicePersonaSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    settings_row = db.query(models.VoicePersonaSettings).first()
    if not settings_row:
        settings_row = models.VoicePersonaSettings(default_language="en")
        db.add(settings_row)

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(settings_row, field, value)
    settings_row.updated_by = current_user.id

    db.commit()
    return settings_row


# =========================================================================
# Call log listing (Voice Calls page)
# =========================================================================

@router.get("/calls", response_model=List[schemas.VoiceCallLogOut])
def list_calls(
    patient_id: Optional[str] = None,
    appointment_id: Optional[str] = None,
    purpose: Optional[models.VoiceCallPurpose] = None,
    status_filter: Optional[models.VoiceCallStatus] = Query(None, alias="status"),
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.VoiceCallLog)
    if patient_id:
        q = q.filter(models.VoiceCallLog.patient_id == patient_id)
    if appointment_id:
        q = q.filter(models.VoiceCallLog.appointment_id == appointment_id)
    if purpose:
        q = q.filter(models.VoiceCallLog.purpose == purpose)
    if status_filter:
        q = q.filter(models.VoiceCallLog.status == status_filter)
    if date_from:
        q = q.filter(models.VoiceCallLog.created_at >= date_from)
    if date_to:
        q = q.filter(models.VoiceCallLog.created_at <= date_to)
    return with_patient_names(db, q.order_by(models.VoiceCallLog.created_at.desc()).limit(200).all(), schemas.VoiceCallLogOut)


@router.get("/calls/{call_id}", response_model=schemas.VoiceCallLogOut)
def get_call(
    call_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    call = db.query(models.VoiceCallLog).filter(models.VoiceCallLog.id == call_id).first()
    if not call:
        raise HTTPException(status_code=404, detail="Call not found")
    return call


# =========================================================================
# Place an ad-hoc AI voice call to a patient, right now.
# =========================================================================

_DEMO_OUTCOME = {
    models.VoiceCallPurpose.REMINDER_24H: models.VoiceCallOutcome.CONFIRMED,
    models.VoiceCallPurpose.REMINDER_SAME_DAY: models.VoiceCallOutcome.CONFIRMED,
    models.VoiceCallPurpose.REMINDER_CUSTOM: models.VoiceCallOutcome.CONFIRMED,
    models.VoiceCallPurpose.RESCHEDULE: models.VoiceCallOutcome.RESCHEDULE_REQUESTED,
    models.VoiceCallPurpose.CANCELLATION_FOLLOWUP: models.VoiceCallOutcome.NO_RESPONSE,
    models.VoiceCallPurpose.NO_SHOW_ESCALATION: models.VoiceCallOutcome.ESCALATE_TO_STAFF,
    models.VoiceCallPurpose.POST_PROCEDURE_FOLLOWUP: models.VoiceCallOutcome.FEEDBACK_POSITIVE,
    models.VoiceCallPurpose.FEEDBACK_REVIEW_REQUEST: models.VoiceCallOutcome.FEEDBACK_POSITIVE,
    models.VoiceCallPurpose.PAYMENT_REMINDER: models.VoiceCallOutcome.PAYMENT_PROMISED,
    models.VoiceCallPurpose.RECALL_CAMPAIGN: models.VoiceCallOutcome.CONFIRMED,
}


def _clinic_name(db: Session) -> str:
    from app.routers.clinic_router import get_profile
    return get_profile(db).clinic_name


def _demo_transcript(name: str, purpose: "models.VoiceCallPurpose", clinic: str = "the clinic") -> str:
    first = (name or "there").split(" ")[0]
    lines = {
        models.VoiceCallPurpose.REMINDER_24H: [
            f"AI: Hello, am I speaking with {first}? This is Riya, the AI assistant calling on behalf of {clinic}.",
            f"{first}: Yes, speaking.",
            "AI: You have an appointment with the doctor tomorrow. Shall I confirm it for you?",
            f"{first}: Yes, please confirm.",
            "AI: Wonderful, you're confirmed. See you then. Have a great day!",
        ],
        models.VoiceCallPurpose.PAYMENT_REMINDER: [
            f"AI: Hi {first}, this is {clinic}'s assistant regarding a pending balance on your treatment.",
            f"{first}: Oh yes, I'll pay this week.",
            "AI: Thank you! I'll note that. You can also pay online anytime. Have a good day.",
        ],
        models.VoiceCallPurpose.FEEDBACK_REVIEW_REQUEST: [
            f"AI: Hello {first}, hope your recent visit to {clinic} went well. How was your experience?",
            f"{first}: It was excellent, doctor was very thorough.",
            "AI: So glad to hear that! I'll send you a link to share a quick review. Thank you!",
        ],
    }
    default = [
        f"AI: Hello {first}, this is the {clinic} AI assistant calling about your {purpose.value.replace('_', ' ')}.",
        f"{first}: Okay, thank you.",
        "AI: Is there anything I can help you with? Our team is happy to assist. Have a great day!",
    ]
    return "\n".join(lines.get(purpose, default))


@router.post("/calls", response_model=schemas.VoiceCallLogOut)
def place_ad_hoc_call(
    payload: schemas.PlaceCallRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if not patient.phone:
        raise HTTPException(status_code=400, detail="Patient has no phone number on file")

    persona = db.query(models.VoicePersonaSettings).first()
    call_log = models.VoiceCallLog(
        patient_id=patient.id,
        appointment_id=payload.appointment_id,
        purpose=payload.purpose,
        status=models.VoiceCallStatus.QUEUED,
        to_number=patient.phone,
        language=patient.language_preference or "en",
        voice_persona=persona.voice_persona_id if persona else None,
    )
    db.add(call_log)
    db.commit()

    # Demo mode: log a realistic completed call without touching Vapi/telephony.
    if payload.simulate:
        call_log.provider_call_id = f"demo-{call_log.id[:8]}"
        call_log.status = models.VoiceCallStatus.COMPLETED
        call_log.started_at = datetime.utcnow() - timedelta(seconds=72)
        call_log.ended_at = datetime.utcnow()
        call_log.duration_seconds = 72
        call_log.transcript = _demo_transcript(patient.full_name, payload.purpose, _clinic_name(db))
        call_log.outcome = _DEMO_OUTCOME.get(payload.purpose, models.VoiceCallOutcome.CONFIRMED)
        db.commit()
        return call_log

    # Live mode: dial via Vapi.
    phone_number_id = (persona.phone_number_id if persona else None) or os.getenv("VAPI_PHONE_NUMBER_ID")
    appointment = (
        db.query(models.Appointment).filter(models.Appointment.id == payload.appointment_id).first()
        if payload.appointment_id else None
    )
    variable_values = {
        "patientName": patient.full_name,
        "appointmentTime": appointment.start_time.isoformat() if appointment else "",
        "purpose": payload.purpose.value,
        "language": patient.language_preference or "en",
        "clinicName": _clinic_name(db),
    }
    try:
        result = voice_ai.place_call(
            db, patient.phone, payload.purpose, variable_values,
            phone_number_id=phone_number_id,
            assistant_id=persona.voice_persona_id if persona else None,
        )
        call_log.provider_call_id = result.get("id")
        call_log.status = models.VoiceCallStatus.DIALING
        call_log.started_at = datetime.utcnow()
    except NotificationError as e:
        call_log.status = models.VoiceCallStatus.FAILED
        call_log.error = str(e)
    db.commit()
    return call_log


# =========================================================================
# Recall campaign execution engine
# =========================================================================

@router.post("/campaigns/{campaign_id}/trigger")
def trigger_campaign(
    campaign_id: str,
    payload: schemas.CampaignTriggerRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    campaign = db.query(models.RecallCampaign).filter(models.RecallCampaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    run_at = payload.run_at or clinic_now()
    queued = 0
    for target in campaign.targets:
        if target.contacted:
            continue
        db.add(models.CallSchedule(
            patient_id=target.patient_id,
            campaign_target_id=target.id,
            purpose=models.VoiceCallPurpose.RECALL_CAMPAIGN,
            run_at=run_at,
            status=models.CallScheduleStatus.PENDING,
        ))
        queued += 1
    db.commit()
    return {"queued": queued}


# =========================================================================
# Cron endpoint — Vercel Cron hits this on a schedule (not JWT-authed;
# see CRON_SECRET check below, a deliberate deviation from require_roles
# since there's no user session in a cron trigger).
# =========================================================================

def _build_variable_values(db: Session, schedule: "models.CallSchedule") -> dict:
    patient = db.query(models.Patient).filter(models.Patient.id == schedule.patient_id).first()
    appointment = (
        db.query(models.Appointment).filter(models.Appointment.id == schedule.appointment_id).first()
        if schedule.appointment_id else None
    )
    return {
        "patientName": patient.full_name if patient else "",
        "appointmentTime": appointment.start_time.isoformat() if appointment else "",
        "purpose": schedule.purpose.value,
        "language": (patient.language_preference if patient else None) or "en",
    }


def _queue_payment_reminders(db: Session) -> int:
    """Payment reminder calls for invoices left unpaid for a few days. No
    due-date field exists on Invoice today, so this uses a simple
    created_at-age heuristic, and dedupes by skipping patients who already
    got a payment reminder call in the last 3 days."""
    cutoff = datetime.utcnow() - timedelta(days=3)
    stale_invoices = (
        db.query(models.Invoice)
        .filter(
            models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]),
            models.Invoice.created_at <= cutoff,
        )
        .all()
    )
    queued = 0
    for invoice in stale_invoices:
        recent_reminder = (
            db.query(models.VoiceCallLog)
            .filter(
                models.VoiceCallLog.patient_id == invoice.patient_id,
                models.VoiceCallLog.purpose == models.VoiceCallPurpose.PAYMENT_REMINDER,
                models.VoiceCallLog.created_at >= cutoff,
            )
            .first()
        )
        already_scheduled = (
            db.query(models.CallSchedule)
            .filter(
                models.CallSchedule.patient_id == invoice.patient_id,
                models.CallSchedule.purpose == models.VoiceCallPurpose.PAYMENT_REMINDER,
                models.CallSchedule.status == models.CallScheduleStatus.PENDING,
            )
            .first()
        )
        if recent_reminder or already_scheduled:
            continue
        db.add(models.CallSchedule(
            patient_id=invoice.patient_id,
            appointment_id=invoice.appointment_id,
            purpose=models.VoiceCallPurpose.PAYMENT_REMINDER,
            run_at=clinic_now(),
            status=models.CallScheduleStatus.PENDING,
        ))
        queued += 1
    db.commit()
    return queued


def _cron_authorized(request: Request) -> bool:
    """Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; other schedulers
    may send `X-Cron-Secret`. With no CRON_SECRET configured nothing gets in:
    comparing a missing header to a missing setting used to let anyone run it."""
    expected = os.getenv("CRON_SECRET")
    if not expected:
        return False
    auth = request.headers.get("authorization", "")
    given = auth[7:] if auth.lower().startswith("bearer ") else request.headers.get("x-cron-secret", "")
    return hmac.compare_digest(given.encode(), expected.encode())


@router.api_route("/cron/process-schedules", methods=["GET", "POST"])
def process_schedules(request: Request):
    """Vercel Cron sends GET requests; POST is also accepted for manual/curl
    testing and for external schedulers (GitHub Actions, cron-job.org) that
    prefer POST. Runs for every active clinic, each in its own tables."""
    if not _cron_authorized(request):
        raise HTTPException(status_code=401, detail="Invalid or missing cron secret")
    from app import tenancy
    results = {}
    for tenant in tenancy.all_tenants():
        if not tenant.active:
            continue
        with tenancy.tenant_session(tenant) as db:
            try:
                results[tenant.slug] = _process_schedules(db)
            except Exception as e:
                db.rollback()
                results[tenant.slug] = {"error": f"{type(e).__name__}: {e}"[:200]}
    return next(iter(results.values())) if len(results) == 1 else results


def _process_schedules(db: Session) -> dict:
    _queue_payment_reminders(db)

    persona = db.query(models.VoicePersonaSettings).first()
    phone_number_id = (persona.phone_number_id if persona else None) or os.getenv("VAPI_PHONE_NUMBER_ID")

    due = (
        db.query(models.CallSchedule)
        .filter(models.CallSchedule.status == models.CallScheduleStatus.PENDING,
                models.CallSchedule.run_at <= clinic_now())
        .order_by(models.CallSchedule.run_at.asc())
        .limit(CRON_BATCH_LIMIT)
        .all()
    )

    processed, failed = 0, 0
    for schedule in due:
        schedule.status = models.CallScheduleStatus.PROCESSING
        schedule.attempts += 1
        schedule.last_attempt_at = datetime.utcnow()
        db.commit()

        patient = db.query(models.Patient).filter(models.Patient.id == schedule.patient_id).first()
        if not patient or not patient.phone:
            schedule.status = models.CallScheduleStatus.FAILED
            db.commit()
            failed += 1
            continue

        call_log = models.VoiceCallLog(
            patient_id=schedule.patient_id,
            appointment_id=schedule.appointment_id,
            campaign_target_id=schedule.campaign_target_id,
            purpose=schedule.purpose,
            status=models.VoiceCallStatus.QUEUED,
            to_number=patient.phone,
            language=patient.language_preference or "en",
            voice_persona=persona.voice_persona_id if persona else None,
            scheduled_for=schedule.run_at,
        )
        db.add(call_log)
        db.commit()

        try:
            result = voice_ai.place_call(
                db, patient.phone, schedule.purpose,
                _build_variable_values(db, schedule),
                phone_number_id=phone_number_id,
                assistant_id=persona.voice_persona_id if persona else None,
            )
            call_log.provider_call_id = result.get("id")
            call_log.status = models.VoiceCallStatus.DIALING
            call_log.started_at = datetime.utcnow()
            schedule.status = models.CallScheduleStatus.COMPLETED
            schedule.call_log_id = call_log.id
            processed += 1
        except NotificationError as e:
            call_log.status = models.VoiceCallStatus.FAILED
            call_log.error = str(e)
            if schedule.attempts >= schedule.max_attempts:
                schedule.status = models.CallScheduleStatus.FAILED
                _send_fallback_text(db, patient, schedule.purpose)
            else:
                schedule.status = models.CallScheduleStatus.PENDING
                schedule.run_at = clinic_now() + timedelta(hours=1)
            failed += 1

        db.commit()

    return {"processed": processed, "failed": failed, "scanned": len(due)}


def _send_fallback_text(db: Session, patient: "models.Patient", purpose: "models.VoiceCallPurpose") -> None:
    """Per the no-show reduction requirement: after the last allowed call
    attempt fails, fall back to an SMS/WhatsApp reminder."""
    if not patient.phone:
        return
    text = f"Reminder from your dental clinic regarding your upcoming appointment ({purpose.value})."
    try:
        send_sms(db, patient.phone, text)
    except NotificationError:
        try:
            send_whatsapp(db, patient.phone, text)
        except NotificationError:
            pass

    patient.no_show_risk_score = min(1.0, (patient.no_show_risk_score or 0.0) + 0.15)
    patient.no_show_risk_updated_at = datetime.utcnow()
    db.commit()


# =========================================================================
# Vapi webhook receiver — signature-authed, not JWT.
# =========================================================================

@router.post("/webhooks/vapi")
async def vapi_webhook(request: Request, db: Session = Depends(get_db)):
    secret_header = request.headers.get("x-vapi-secret")
    expected = os.getenv("VAPI_WEBHOOK_SECRET")
    if not voice_ai.verify_webhook_signature(secret_header, expected):
        raise HTTPException(status_code=401, detail="Invalid webhook signature")

    body = await request.json()
    message = body.get("message", {})
    event_type = message.get("type")

    if event_type == "end-of-call-report":
        _handle_end_of_call_report(db, message)
    elif event_type == "status-update":
        _handle_status_update(db, message)
    # tool-calls (mid-call reschedule slot offering) intentionally not handled
    # here yet — see plan Phase 4 risk notes; requires a fast synchronous
    # availability lookup and is prototyped separately.

    return {"received": True}


def _find_call_log(db: Session, message: dict) -> Optional["models.VoiceCallLog"]:
    call = message.get("call") or {}
    provider_call_id = call.get("id")
    if not provider_call_id:
        return None
    return (
        db.query(models.VoiceCallLog)
        .filter(models.VoiceCallLog.provider_call_id == provider_call_id)
        .first()
    )


def _handle_status_update(db: Session, message: dict) -> None:
    call_log = _find_call_log(db, message)
    if not call_log:
        return
    status_map = {
        "ringing": models.VoiceCallStatus.DIALING,
        "in-progress": models.VoiceCallStatus.IN_PROGRESS,
        "forwarding": models.VoiceCallStatus.IN_PROGRESS,
        "ended": models.VoiceCallStatus.COMPLETED,
    }
    vapi_status = message.get("status")
    if vapi_status in status_map:
        call_log.status = status_map[vapi_status]
        db.commit()


def _handle_end_of_call_report(db: Session, message: dict) -> None:
    call_log = _find_call_log(db, message)
    if not call_log:
        return

    artifact = message.get("artifact", {})
    call_log.transcript = artifact.get("transcript")
    recording = artifact.get("recording") or {}
    call_log.recording_url = recording.get("stereoUrl") or recording.get("mono", {}).get("combinedUrl")
    call_log.structured_result = message
    call_log.ended_at = datetime.utcnow()
    call_log.status = models.VoiceCallStatus.COMPLETED

    ended_reason = (message.get("endedReason") or "").lower()
    if "no-answer" in ended_reason or "no_answer" in ended_reason:
        call_log.status = models.VoiceCallStatus.NO_ANSWER
    elif "voicemail" in ended_reason:
        call_log.status = models.VoiceCallStatus.VOICEMAIL
    elif "busy" in ended_reason:
        call_log.status = models.VoiceCallStatus.BUSY
    elif "failed" in ended_reason or "error" in ended_reason:
        call_log.status = models.VoiceCallStatus.FAILED

    analysis = message.get("analysis", {})
    outcome_raw = (analysis.get("structuredData") or {}).get("outcome") if isinstance(analysis, dict) else None
    outcome = _parse_outcome(outcome_raw)
    call_log.outcome = outcome
    db.commit()

    _apply_outcome_side_effects(db, call_log, outcome)


def _parse_outcome(raw: Optional[str]) -> Optional["models.VoiceCallOutcome"]:
    if not raw:
        return None
    try:
        return models.VoiceCallOutcome(raw.lower())
    except ValueError:
        return models.VoiceCallOutcome.OTHER


def _apply_outcome_side_effects(
    db: Session, call_log: "models.VoiceCallLog", outcome: Optional["models.VoiceCallOutcome"]
) -> None:
    appointment = (
        db.query(models.Appointment).filter(models.Appointment.id == call_log.appointment_id).first()
        if call_log.appointment_id else None
    )
    patient = (
        db.query(models.Patient).filter(models.Patient.id == call_log.patient_id).first()
        if call_log.patient_id else None
    )

    if call_log.status in (models.VoiceCallStatus.NO_ANSWER, models.VoiceCallStatus.VOICEMAIL,
                           models.VoiceCallStatus.BUSY, models.VoiceCallStatus.FAILED):
        if patient:
            _send_fallback_text(db, patient, call_log.purpose)
        return

    if outcome == models.VoiceCallOutcome.CONFIRMED and appointment:
        appointment.status = models.AppointmentStatus.CONFIRMED
        appointment.confirmed_at = datetime.utcnow()
        db.commit()

    elif outcome == models.VoiceCallOutcome.CANCELLED and appointment:
        appointment.status = models.AppointmentStatus.CANCELLED
        appointment.cancellation_reason = (
            (call_log.structured_result or {}).get("analysis", {}).get("summary")
            if call_log.structured_result else None
        )
        db.commit()

    elif outcome == models.VoiceCallOutcome.FEEDBACK_POSITIVE and patient:
        persona = db.query(models.VoicePersonaSettings).first()
        if persona and persona.review_link:
            try:
                send_sms(db, patient.phone, f"Thank you for your feedback! Please share a review: {persona.review_link}")
            except NotificationError:
                pass

    # RESCHEDULE_REQUESTED, PAYMENT_PROMISED, NO_RESPONSE, ESCALATE_TO_STAFF,
    # FEEDBACK_NEGATIVE, OTHER: logged only in v1 (visible on the Voice Calls
    # page for staff follow-up) — no automatic appointment mutation, since a
    # new slot requires either a mid-call tool-call result (not yet wired)
    # or human confirmation.
