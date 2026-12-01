from datetime import timedelta
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import require_roles
from app.crypto import encrypt_config, decrypt_config
from app import notifications
from app import whatsapp_templates as whatsapp_templates_lib
from app.clock import clinic_now

router = APIRouter(prefix="/api/settings/integrations", tags=["settings"])

# Stored alongside the credentials but not a credential, so not listed as one.
_NON_CREDENTIAL_KEYS = {"templates"}


def _field_names(config: dict) -> list:
    return [k for k in config.keys() if k not in _NON_CREDENTIAL_KEYS]


def _readable_config(record) -> dict:
    try:
        return decrypt_config(record.config_encrypted)
    except Exception:
        return {}

# Which fields each provider expects — drives both validation and the frontend form.
PROVIDER_FIELDS = {
    models.IntegrationProvider.SMTP: ["host", "port", "user", "password", "from_address"],
    models.IntegrationProvider.TWILIO_SMS: ["account_sid", "auth_token", "from_number"],
    models.IntegrationProvider.TWILIO_WHATSAPP: ["account_sid", "auth_token", "from_number"],
    models.IntegrationProvider.RAZORPAY: ["key_id", "key_secret"],
    models.IntegrationProvider.ANTHROPIC: ["api_key"],
    models.IntegrationProvider.GEMINI: ["api_key"],
    models.IntegrationProvider.VOICE_AI: ["api_key"],
}


@router.get("", response_model=List[schemas.IntegrationConfigOut])
def list_integrations(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    configs = db.query(models.IntegrationConfig).all()
    return [
        schemas.IntegrationConfigOut(
            provider=c.provider,
            is_active=c.is_active,
            configured_fields=_field_names(decrypt_config(c.config_encrypted)),
            updated_at=c.updated_at,
        )
        for c in configs
    ]


@router.get("/active")
def active_channels(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)),
):
    """Which sending channels are connected, so screens only offer buttons that work.
    Names only; no settings or secrets."""
    import os
    rows = db.query(models.IntegrationConfig.provider).filter(models.IntegrationConfig.is_active == True).all()
    names = {r[0].value if hasattr(r[0], "value") else r[0] for r in rows}
    if os.getenv("SMTP_HOST") and os.getenv("SMTP_USER") and os.getenv("SMTP_PASSWORD"):
        names.add("smtp")
    if os.getenv("TWILIO_ACCOUNT_SID") and os.getenv("TWILIO_AUTH_TOKEN"):
        names.update({"twilio_sms"} if os.getenv("TWILIO_FROM_NUMBER") else set())
        names.update({"twilio_whatsapp"} if os.getenv("TWILIO_WHATSAPP_FROM_NUMBER") else set())
    return sorted(names)


@router.get("/catalog")
def integration_catalog():
    """Lists available providers and the fields each one needs — drives the settings form."""
    return {provider.value: fields for provider, fields in PROVIDER_FIELDS.items()}


@router.put("/{provider}", response_model=schemas.IntegrationConfigOut)
def save_integration(
    provider: models.IntegrationProvider,
    payload: schemas.IntegrationConfigCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    expected_fields = set(PROVIDER_FIELDS.get(provider, []))
    given_fields = set(payload.config.keys())
    missing = expected_fields - given_fields
    if missing:
        raise HTTPException(status_code=400, detail=f"Missing required fields: {sorted(missing)}")

    existing = db.query(models.IntegrationConfig).filter(models.IntegrationConfig.provider == provider).first()
    config = {k: v for k, v in payload.config.items() if k != "templates"}
    if existing:
        # Re-entering credentials mustn't wipe the WhatsApp templates chosen separately.
        previous = _readable_config(existing)
        if previous.get("templates"):
            config["templates"] = previous["templates"]
    encrypted = encrypt_config(config)

    if existing:
        existing.config_encrypted = encrypted
        existing.is_active = True
        existing.updated_by = current_user.id
        record = existing
    else:
        record = models.IntegrationConfig(
            provider=provider, config_encrypted=encrypted, updated_by=current_user.id
        )
        db.add(record)

    db.commit()
    return schemas.IntegrationConfigOut(
        provider=record.provider,
        is_active=record.is_active,
        configured_fields=_field_names(payload.config),
        updated_at=record.updated_at,
    )


@router.delete("/{provider}")
def delete_integration(
    provider: models.IntegrationProvider,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    record = db.query(models.IntegrationConfig).filter(models.IntegrationConfig.provider == provider).first()
    if not record:
        raise HTTPException(status_code=404, detail="Integration not configured")
    db.delete(record)
    db.commit()
    return {"ok": True}


@router.post("/{provider}/toggle", response_model=schemas.IntegrationConfigOut)
def toggle_integration(
    provider: models.IntegrationProvider,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    record = db.query(models.IntegrationConfig).filter(models.IntegrationConfig.provider == provider).first()
    if not record:
        raise HTTPException(status_code=404, detail="Integration not configured")
    record.is_active = not record.is_active
    db.commit()
    return schemas.IntegrationConfigOut(
        provider=record.provider,
        is_active=record.is_active,
        configured_fields=_field_names(decrypt_config(record.config_encrypted)),
        updated_at=record.updated_at,
    )


@router.post("/{provider}/test", response_model=schemas.IntegrationTestResult)
def test_integration(
    provider: models.IntegrationProvider,
    test_recipient: str = "",
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """Sends a real test message using the stored credentials, so 'saved' actually means 'works'."""
    try:
        if provider == models.IntegrationProvider.SMTP:
            notifications.send_email(
                db, test_recipient, "Test email from your clinic software",
                "This is a test message confirming your SMTP integration is working."
            )
        elif provider == models.IntegrationProvider.TWILIO_SMS:
            notifications.send_sms(db, test_recipient, "Test SMS from your clinic software. It works.")
        elif provider == models.IntegrationProvider.TWILIO_WHATSAPP:
            # Uses the appointment-reminder template when one is chosen, so the
            # test proves the message patients will actually get.
            sample = clinic_now() + timedelta(days=1)
            notifications.send_whatsapp(
                db, test_recipient, "Test WhatsApp message from your clinic software.",
                template=("appointment_reminder", {
                    "patient_name": "Test patient", "date": sample.strftime("%d %b %Y"), "time": "10:30 AM",
                    "doctor_name": "Dr. Test", "clinic_name": _clinic_name(db), "clinic_phone": _clinic_phone(db),
                }),
            )
        elif provider == models.IntegrationProvider.ANTHROPIC:
            from app.document_scan import test_anthropic_connection
            test_anthropic_connection(db)
        elif provider == models.IntegrationProvider.GEMINI:
            from app.document_scan import test_gemini_connection
            test_gemini_connection(db)
        elif provider == models.IntegrationProvider.VOICE_AI:
            from app.voice_ai import test_voice_ai_connection
            test_voice_ai_connection(db)
        else:
            raise HTTPException(status_code=400, detail=f"No test available for {provider.value}")
        sends_message = provider in (
            models.IntegrationProvider.SMTP, models.IntegrationProvider.TWILIO_SMS, models.IntegrationProvider.TWILIO_WHATSAPP,
        )
        return schemas.IntegrationTestResult(
            success=True, message="Test message sent successfully" if sends_message else "Connected: the service answered with this key",
        )
    except notifications.NotificationError as e:
        return schemas.IntegrationTestResult(success=False, message=str(e))


def _clinic_name(db: Session) -> str:
    from app.routers.clinic_router import get_profile
    return get_profile(db).clinic_name


def _clinic_phone(db: Session) -> str:
    from app.routers.clinic_router import get_profile
    return get_profile(db).phone or ""


def _whatsapp_record(db: Session):
    record = db.query(models.IntegrationConfig).filter(
        models.IntegrationConfig.provider == models.IntegrationProvider.TWILIO_WHATSAPP).first()
    if not record:
        raise HTTPException(status_code=400, detail="Connect WhatsApp (Twilio) first")
    return record


@router.get("/twilio_whatsapp/templates")
def whatsapp_templates(
    sid: str = "",
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """The message types that can use a template, what's chosen for each, and
    the templates on the Twilio account. With `sid`, looks up that one template
    (for IDs pasted from Twilio's console that the account listing omits)."""
    config = _readable_config(_whatsapp_record(db))
    creds = (config.get("account_sid"), config.get("auth_token"))
    available, error = [], None
    try:
        if sid:
            found = whatsapp_templates_lib.get_template(*creds, sid.strip())
            available = [found] if found else []
            error = None if found else "Twilio doesn't show that template to this account. It can still be used; set its variables by hand."
        else:
            available = whatsapp_templates_lib.list_templates(*creds)
    except Exception as e:
        if sid and ("401" in str(e) or "403" in str(e)):
            error = ("Twilio won't show this template's details to this account, but it can still be sent. "
                     "Set how many variables ({{1}}, {{2}}…) it has below.")
        elif "401" in str(e) or "403" in str(e):
            # Messaging can work while template listing is refused (trial accounts).
            error = ("Twilio doesn't let this account list its templates (trial accounts usually can't). "
                     "Choose \"Paste a template ID…\" and copy the HX… ID from Twilio's console instead.")
        else:
            error = f"Couldn't read templates from Twilio: {e}"
    return {
        "purposes": {k: {"label": v["label"], "fields": v["fields"]} for k, v in whatsapp_templates_lib.PURPOSES.items()},
        "chosen": config.get("templates") or {},
        "available": available,
        "error": error,
    }


@router.put("/twilio_whatsapp/templates")
def save_whatsapp_templates(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """Body: {purpose: {"sid": "HX...", "variables": {"1": "patient_name"}} | null}."""
    record = _whatsapp_record(db)
    config = _readable_config(record)
    templates = dict(config.get("templates") or {})
    for purpose, choice in payload.items():
        try:
            cleaned = whatsapp_templates_lib.validate_choice(purpose, choice)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if cleaned:
            templates[purpose] = cleaned
        else:
            templates.pop(purpose, None)
    config["templates"] = templates
    record.config_encrypted = encrypt_config(config)
    record.updated_by = current_user.id
    db.commit()
    return {"chosen": templates}
