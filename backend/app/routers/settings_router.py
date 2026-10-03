from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import require_roles
from app.crypto import encrypt_config, decrypt_config
from app import notifications

router = APIRouter(prefix="/api/settings/integrations", tags=["settings"])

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
            configured_fields=list(decrypt_config(c.config_encrypted).keys()),
            updated_at=c.updated_at,
        )
        for c in configs
    ]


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

    encrypted = encrypt_config(payload.config)

    existing = db.query(models.IntegrationConfig).filter(models.IntegrationConfig.provider == provider).first()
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
        configured_fields=list(payload.config.keys()),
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
        configured_fields=list(decrypt_config(record.config_encrypted).keys()),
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
            notifications.send_whatsapp(db, test_recipient, "Test WhatsApp message from your clinic software.")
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
