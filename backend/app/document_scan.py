"""
Scans a photo/scan of an old paper patient record and extracts structured
fields using Claude's vision capability. This NEVER saves a patient directly —
it only returns extracted data for a human to review and confirm, since OCR
on handwriting is fallible and getting a medical record wrong is a real risk.

Requires an Anthropic API key, set via Settings -> Integrations (self-service,
same pattern as SMTP/Twilio) or the ANTHROPIC_API_KEY env var.
"""
import os
import json
import base64
from datetime import datetime

import requests

from sqlalchemy.orm import Session

from app import models
from app.clock import clinic_now
from app.crypto import decrypt_config
from app.notifications import NotificationError

EXTRACTION_PROMPT = """You are digitizing an old paper patient record for a dental clinic.
Look at the image and extract whatever patient information is visible.

Respond with ONLY a JSON object (no markdown, no commentary) with these exact keys.
Use null for any field not visible in the image. Do not guess or invent information
that isn't actually written on the page.

{
  "full_name": string or null,
  "date_of_birth": string in YYYY-MM-DD format or null,
  "gender": string or null,
  "phone": string or null,
  "email": string or null,
  "address": string or null,
  "medical_history": string or null,
  "dental_history": string or null,
  "allergies": string or null,
  "current_medications": string or null,
  "insurance_provider": string or null,
  "insurance_policy_number": string or null,
  "extraction_notes": string or null (mention anything illegible, ambiguous, or that you're unsure about)
}"""


SCRIBBLE_PROMPT = """You are reading a handwritten note that a dental clinic receptionist just wrote
on a tablet with a stylus — the digital version of the paper appointment diary they are used to.
It is informal shorthand, not a form. Read the handwriting and pull out whatever is there.

Respond with ONLY a JSON object (no markdown, no commentary) with these exact keys.
Use null for anything not written. Never guess or invent details that aren't on the page.

{
  "full_name": string or null,
  "phone": string or null,
  "age": integer or null,
  "date_of_birth": string "YYYY-MM-DD" or null,
  "gender": "Male" | "Female" | "Other" | null,
  "address": string or null,
  "chief_complaint": string or null,
  "appointment_date": string "YYYY-MM-DD" or null,
  "appointment_time": string "HH:MM" 24-hour or null,
  "doctor_name": string or null,
  "notes": string or null,
  "extraction_notes": string or null
}

Rules:
- Today's date is {today} ({weekday}). Resolve relative dates like "tomorrow", "next Mon", "2mrw" against it.

- THE PHONE NUMBER MATTERS MOST — a wrong digit means the clinic cannot reach the patient.
  Read it one digit at a time, left to right, rather than recognising the number as a whole.
  Handwritten digits that are commonly confused: 1/7, 0/6, 5/6, 3/8, 4/9, 2/7. When a digit
  could plausibly be more than one of these, still give your best single reading in "phone",
  but you MUST say so in extraction_notes naming the position and the alternatives —
  e.g. "phone digit 4 is unclear: could be 1 or 7".
  Indian mobile numbers are 10 digits and start with 6, 7, 8 or 9. Ignore stray spaces/dashes.
  Do NOT invent, drop, or duplicate a digit to reach 10 — if you can only read 9 digits,
  return the 9 you actually see and say so in extraction_notes. A short number that is
  honestly reported is far better than a padded one that looks right and is wrong.
- Times like "4", "4pm", "16:00", "4.30" mean 16:00 / 16:30. Clinic hours are 8:00-21:00, so a bare
  "4" almost certainly means 16:00, not 04:00. If genuinely ambiguous, say so in extraction_notes.
- If age is written (e.g. "32y", "32 yrs") put it in "age" and leave date_of_birth null.
- Put anything you could not confidently read, or that looks ambiguous, in extraction_notes.
"""


DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
# Tried in order when the preferred model is busy (free-tier 503s are common),
# out of quota or not offered to this key, so one model's bad moment doesn't
# drop the clinic to the offline reader. All are on the free tier; older
# models such as gemini-2.5-flash are refused to keys created after mid-2026.
FALLBACK_GEMINI_MODELS = ("gemini-3.7-flash", "gemini-3.5-flash-lite")


def _model_chain(model: str) -> list[str]:
    return [model] + [m for m in FALLBACK_GEMINI_MODELS if m != model]


def _stored_config(db: Session, provider) -> dict | None:
    """Reads a saved integration config, tolerating an unreadable ciphertext."""
    record = (
        db.query(models.IntegrationConfig)
        .filter(
            models.IntegrationConfig.provider == provider,
            models.IntegrationConfig.is_active == True,
        )
        .first()
    )
    if not record:
        return None
    try:
        return decrypt_config(record.config_encrypted)
    except Exception:
        # Saved but undecryptable (ENCRYPTION_KEY changed). Treat as unset rather
        # than crashing — another provider may still be usable.
        return None


def _get_anthropic_key(db: Session) -> str | None:
    # Env var first: it's the reliable path on serverless, since the DB path
    # depends on ENCRYPTION_KEY being stable across cold starts.
    return os.getenv("ANTHROPIC_API_KEY") or (_stored_config(db, models.IntegrationProvider.ANTHROPIC) or {}).get("api_key")


def _get_gemini(db: Session) -> tuple[str | None, str]:
    cfg = _stored_config(db, models.IntegrationProvider.GEMINI) or {}
    key = os.getenv("GEMINI_API_KEY") or cfg.get("api_key")
    model = os.getenv("GEMINI_MODEL") or cfg.get("model") or DEFAULT_GEMINI_MODEL
    return key, model


NOT_CONFIGURED_MESSAGE = (
    "Handwriting recognition isn't configured on the server yet. Go to Settings -> Integrations "
    "and add either a Google Gemini API key (free tier available) or an Anthropic API key."
)


def test_anthropic_connection(db: Session) -> None:
    """Minimal real API call to confirm the key works — used by the Settings 'test' button."""
    api_key = _get_anthropic_key(db)
    if not api_key:
        raise NotificationError("No Anthropic API key saved yet.")
    try:
        import anthropic
        client = anthropic.Anthropic(api_key=api_key)
        client.messages.create(
            model="claude-sonnet-5",
            max_tokens=16,
            messages=[{"role": "user", "content": "Reply with just: OK"}],
        )
    except Exception as e:
        raise NotificationError(f"Anthropic API connection failed: {e}")


def test_gemini_connection(db: Session) -> None:
    """Minimal real API call to confirm the Gemini key works."""
    api_key, model = _get_gemini(db)
    if not api_key:
        raise NotificationError("No Gemini API key saved yet.")
    for candidate in _model_chain(model):
        try:
            resp = requests.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{candidate}:generateContent",
                json={"contents": [{"parts": [{"text": "Reply with just: OK"}]}]},
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                timeout=30,
            )
        except Exception as e:
            raise NotificationError(f"Gemini API connection failed: {e}")
        if resp.status_code not in (404, 429, 500, 503):
            break
    if resp.status_code != 200:
        raise NotificationError(f"Gemini API error {resp.status_code}: {resp.text[:200]}")


def _parse_json_reply(text: str) -> dict:
    """Models sometimes wrap JSON in markdown fences despite instructions."""
    text = (text or "").strip()
    if text.startswith("```"):
        parts = text.split("```")
        text = parts[1] if len(parts) > 1 else text
        if text.lstrip().startswith("json"):
            text = text.lstrip()[4:]
    return json.loads(text.strip())


def _claude_extract(api_key: str, image_bytes: bytes, media_type: str, prompt: str) -> dict:
    import anthropic
    client = anthropic.Anthropic(api_key=api_key)
    b64_image = base64.b64encode(image_bytes).decode()
    response = client.messages.create(
        model="claude-sonnet-5",
        max_tokens=1024,
        messages=[
            {
                "role": "user",
                "content": [
                    {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64_image}},
                    {"type": "text", "text": prompt},
                ],
            }
        ],
    )
    return _parse_json_reply(response.content[0].text)


def _model_unavailable(error: str) -> bool:
    """Worth trying the fallback model: the preferred one is missing, busy
    (free-tier 503 "high demand"), out of quota or erroring. A bad key (400 /
    401 / 403) would fail on the fallback too, so that isn't retried."""
    lowered = error.lower()
    return any(code in error for code in ("error 404", "error 429", "error 500", "error 503")) or any(
        hint in lowered for hint in ("not found", "is not supported", "unavailable", "high demand", "resource_exhausted"))


def _gemini_extract(api_key: str, model: str, image_bytes: bytes, media_type: str, prompt: str) -> dict:
    """Google Gemini vision via the REST API — no extra dependency, uses requests."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "contents": [
            {
                "parts": [
                    {"inline_data": {"mime_type": media_type, "data": base64.b64encode(image_bytes).decode()}},
                    {"text": prompt},
                ]
            }
        ],
        # Deterministic: we want the same reading of the same handwriting.
        # Newer Gemini models spend part of maxOutputTokens on thinking, so a
        # tight cap truncated the JSON on busy pages; leave generous room.
        "generationConfig": {"temperature": 0, "maxOutputTokens": 8192, "responseMimeType": "application/json"},
    }
    resp = requests.post(
        url,
        json=body,
        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
        timeout=60,
    )
    if resp.status_code != 200:
        detail = resp.text[:300]
        raise NotificationError(f"Gemini API error {resp.status_code}: {detail}")
    data = resp.json()
    try:
        parts = data["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    except (KeyError, IndexError):
        raise NotificationError(f"Unexpected Gemini response: {str(data)[:300]}")
    return _parse_json_reply(text)


def _vision_extract(db: Session, image_bytes: bytes, media_type: str, prompt: str, what: str) -> dict:
    """
    Runs the image through whichever vision provider is configured.
    Vertex AI (Google Cloud, set by env vars) comes first: paid terms, so
    real patient data is fine, and it can stay in India. Then Anthropic, then
    the free Gemini key. If none is set the caller gets a clear message and
    the frontend falls back to on-device recognition.
    """
    from app.ai import client as ai

    errors = []
    if ai.vertex_settings():
        try:
            res = ai.generate(db, [{"role": "user", "parts": [
                {"inlineData": {"mimeType": media_type, "data": base64.b64encode(image_bytes).decode()}},
                {"text": prompt}]}], feature="diary" if what.startswith("Handwriting") else "scan",
                json_output=True, max_output_tokens=8192)
            return _parse_json_reply(res.text)
        except ai.AIError as e:
            errors.append(f"Vertex AI: {e}")
        except json.JSONDecodeError as e:
            errors.append(f"Vertex AI returned unparseable JSON: {e}")

    anthropic_key = _get_anthropic_key(db)
    gemini_key, gemini_model = _get_gemini(db)

    if not anthropic_key and not gemini_key:
        if errors:
            raise NotificationError(f"{what} failed. " + " | ".join(errors))
        raise NotificationError(NOT_CONFIGURED_MESSAGE)
    if anthropic_key:
        try:
            return _claude_extract(anthropic_key, image_bytes, media_type, prompt)
        except json.JSONDecodeError as e:
            errors.append(f"Anthropic returned unparseable JSON: {e}")
        except Exception as e:
            errors.append(f"Anthropic: {e}")

    if gemini_key:
        try:
            chain = _model_chain(gemini_model)
            for i, candidate in enumerate(chain):
                try:
                    return _gemini_extract(gemini_key, candidate, image_bytes, media_type, prompt)
                except NotificationError as e:
                    if i == len(chain) - 1 or not _model_unavailable(str(e)):
                        raise
        except NotificationError as e:
            errors.append(str(e))
        except json.JSONDecodeError as e:
            errors.append(f"Gemini returned unparseable JSON: {e}")
        except Exception as e:
            errors.append(f"Gemini: {e}")

    raise NotificationError(f"{what} failed. " + " | ".join(errors))


def extract_patient_from_image(db: Session, image_bytes: bytes, media_type: str) -> dict:
    return _vision_extract(db, image_bytes, media_type, EXTRACTION_PROMPT, "Document scan")


def extract_from_scribble(db: Session, image_bytes: bytes, media_type: str) -> dict:
    """Reads a stylus-written diary note into patient + appointment fields."""
    now = clinic_now()
    # Plain replace, not .format() — the prompt embeds a literal JSON schema full of braces.
    prompt = (
        SCRIBBLE_PROMPT
        .replace("{today}", now.strftime("%Y-%m-%d"))
        .replace("{weekday}", now.strftime("%A"))
    )
    return _vision_extract(db, image_bytes, media_type, prompt, "Handwriting recognition")
