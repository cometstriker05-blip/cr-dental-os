"""
AI Voice Receptionist — thin client for Vapi's REST API (https://api.vapi.ai).

Provider-agnostic by design intent (paste one API key, no per-vendor setup
flow), concretely implemented against Vapi's API shape since it's the best
fit today (single REST API, built-in multilingual TTS/STT, phone number
provisioning, webhooks). If a future clinic wants Retell/Bland instead, only
this module needs to change — nothing in voice_router.py or the frontend
is Vapi-specific beyond field names in structured_result.

Credentials follow the same self-service pattern as notifications.py:
  1. The encrypted IntegrationConfig row (Settings -> Integrations -> Voice AI).
  2. VAPI_API_KEY env var as a fallback.
"""
import hmac
import os
from datetime import datetime, timezone
from typing import Optional

import requests
from sqlalchemy.orm import Session

from app import models
from app.crypto import decrypt_config
from app.notifications import NotificationError, to_e164

VAPI_BASE_URL = "https://api.vapi.ai"


def _get_api_key(db: Session) -> str:
    record = (
        db.query(models.IntegrationConfig)
        .filter(
            models.IntegrationConfig.provider == models.IntegrationProvider.VOICE_AI,
            models.IntegrationConfig.is_active == True,
        )
        .first()
    )
    if record:
        return decrypt_config(record.config_encrypted)["api_key"]

    env_key = os.getenv("VAPI_API_KEY")
    if env_key:
        return env_key

    raise NotificationError(
        "Voice AI isn't configured yet. Go to Settings -> Integrations and add your "
        "Vapi API key (or set VAPI_API_KEY env var)."
    )


def _headers(db: Session) -> dict:
    return {
        "Authorization": f"Bearer {_get_api_key(db)}",
        "Content-Type": "application/json",
    }


def test_voice_ai_connection(db: Session) -> None:
    """Minimal real API call to confirm the key works — used by the Settings 'test' button.

    Deliberately does NOT place a real call (that costs money and needs a to_number);
    listing assistants is a free, read-only way to validate the key.
    """
    try:
        resp = requests.get(f"{VAPI_BASE_URL}/assistant", headers=_headers(db), timeout=10)
        resp.raise_for_status()
    except NotificationError:
        raise
    except Exception as e:
        raise NotificationError(f"Vapi API connection failed: {e}")


def list_assistants(db: Session) -> list:
    """Used by the Voice Persona settings panel to let the admin pick an
    existing Vapi assistant/persona without leaving the app."""
    try:
        resp = requests.get(f"{VAPI_BASE_URL}/assistant", headers=_headers(db), timeout=10)
        resp.raise_for_status()
        return resp.json()
    except NotificationError:
        raise
    except Exception as e:
        raise NotificationError(f"Could not list Vapi assistants: {e}")


def list_phone_numbers(db: Session) -> list:
    try:
        resp = requests.get(f"{VAPI_BASE_URL}/phone-number", headers=_headers(db), timeout=10)
        resp.raise_for_status()
        return resp.json()
    except NotificationError:
        raise
    except Exception as e:
        raise NotificationError(f"Could not list Vapi phone numbers: {e}")


def _get_persona_settings(db: Session) -> Optional["models.VoicePersonaSettings"]:
    return db.query(models.VoicePersonaSettings).first()


def place_call(
    db: Session,
    to_number: str,
    purpose: "models.VoiceCallPurpose",
    variable_values: dict,
    phone_number_id: Optional[str] = None,
    assistant_id: Optional[str] = None,
) -> dict:
    """Places an outbound call via POST /call.

    variable_values are injected into the assistant's prompt/first message
    template by Vapi (e.g. {{patientName}}, {{appointmentTime}}, {{clinicName}}) —
    the actual template variables must be configured on the Vapi assistant to
    match these keys. Returns Vapi's call object (id, status, ...).
    """
    persona = _get_persona_settings(db)
    resolved_assistant_id = assistant_id or (persona.voice_persona_id if persona else None)
    if not resolved_assistant_id:
        raise NotificationError(
            "No Vapi assistant configured. Go to Settings -> Voice AI and choose a persona/assistant."
        )
    if not phone_number_id:
        raise NotificationError(
            "No Vapi phone number configured for outbound calls. Go to Settings -> Voice AI "
            "and choose a phone number."
        )

    payload = {
        "assistantId": resolved_assistant_id,
        "phoneNumberId": phone_number_id,
        "customer": {"number": to_e164(to_number)},
        "assistantOverrides": {"variableValues": variable_values},
    }

    try:
        resp = requests.post(f"{VAPI_BASE_URL}/call", headers=_headers(db), json=payload, timeout=15)
        resp.raise_for_status()
        return resp.json()
    except NotificationError:
        raise
    except Exception as e:
        raise NotificationError(f"Vapi call creation failed: {e}")


def verify_webhook_signature(secret_header_value: Optional[str], expected_secret: str) -> bool:
    """Vapi's simplest auth mode: a shared secret sent verbatim in the
    X-Vapi-Secret header (configured as `server.secret` on the assistant/phone
    number in the Vapi dashboard). Not HMAC — a direct compare against the
    value stored in VoicePersonaSettings / VAPI_WEBHOOK_SECRET env var.
    """
    if not secret_header_value or not expected_secret:
        return False
    return hmac.compare_digest(secret_header_value.encode(), expected_secret.encode())


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)
