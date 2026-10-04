"""
Pluggable notification providers — Email (SMTP) and SMS/WhatsApp (Twilio).

Credentials are looked up in this order:
  1. The encrypted IntegrationConfig row in the database (set via Settings -> Integrations
     in the web app — this is the self-service path, no redeploy needed).
  2. Environment variables (SMTP_*, TWILIO_*) as a fallback for anyone who prefers
     configuring via Vercel env vars instead of the UI.

Either path works standalone; the DB path takes priority if both are set.
"""
import json
import os
import smtplib
from email.mime.text import MIMEText
from typing import Optional

from sqlalchemy.orm import Session

from app import models
from app.crypto import decrypt_config


class NotificationError(Exception):
    pass


def _get_config(db: Session, provider: "models.IntegrationProvider") -> Optional[dict]:
    record = (
        db.query(models.IntegrationConfig)
        .filter(models.IntegrationConfig.provider == provider, models.IntegrationConfig.is_active == True)
        .first()
    )
    if record:
        return decrypt_config(record.config_encrypted)
    return None



def to_e164(phone: str, default_country_code: str = "91") -> str:
    """Twilio and Vapi need +<country><number>. Patients are usually saved the
    way the desk types them ("98400 12345", "098400-12345"), so add India's
    code when it's missing. Anything already starting with + is left alone."""
    raw = (phone or "").strip()
    if any(ch.isalpha() for ch in raw):
        return raw  # a Twilio Messaging Service SID or sender name, not a number
    digits = "".join(ch for ch in raw if ch.isdigit())
    if raw.startswith("+"):
        return "+" + digits
    if raw.startswith("00"):
        return "+" + digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return f"+{default_country_code}{digits}"
    if len(digits) == 12 and digits.startswith(default_country_code):
        return "+" + digits
    return "+" + digits if digits else raw


def send_email(db: Session, to: str, subject: str, body: str) -> None:
    config = _get_config(db, models.IntegrationProvider.SMTP)
    if config:
        host, port, user, password, from_addr = (
            config["host"], int(config["port"]), config["user"], config["password"],
            config.get("from_address") or config["user"],
        )
    else:
        host = os.getenv("SMTP_HOST")
        port = int(os.getenv("SMTP_PORT", "587"))
        user = os.getenv("SMTP_USER")
        password = os.getenv("SMTP_PASSWORD")
        from_addr = os.getenv("SMTP_FROM", user or "no-reply@dentalclinicos.com")
        if not host or not user or not password:
            raise NotificationError(
                "Email isn't configured yet. Go to Settings -> Integrations and add your "
                "SMTP details (or set SMTP_HOST/SMTP_USER/SMTP_PASSWORD env vars)."
            )

    msg = MIMEText(body)
    msg["Subject"] = subject
    msg["From"] = from_addr
    msg["To"] = to

    try:
        with smtplib.SMTP(host, port, timeout=10) as server:
            server.starttls()
            server.login(user, password)
            server.sendmail(from_addr, [to], msg.as_string())
    except Exception as e:
        raise NotificationError(f"SMTP send failed: {e}")


def send_sms(db: Session, to: str, body: str) -> None:
    config = _get_config(db, models.IntegrationProvider.TWILIO_SMS)
    account_sid = config["account_sid"] if config else os.getenv("TWILIO_ACCOUNT_SID")
    auth_token = config["auth_token"] if config else os.getenv("TWILIO_AUTH_TOKEN")
    from_number = config["from_number"] if config else os.getenv("TWILIO_FROM_NUMBER")

    if not account_sid or not auth_token or not from_number:
        raise NotificationError(
            "SMS isn't configured yet. Go to Settings -> Integrations and add your Twilio "
            "Account SID, Auth Token, and From Number (or set TWILIO_* env vars)."
        )

    try:
        from twilio.rest import Client
        client = Client(account_sid, auth_token)
        client.messages.create(to=to_e164(to), from_=to_e164(from_number), body=body)
    except Exception as e:
        raise NotificationError(f"Twilio SMS send failed: {e}")


TEMPLATE_NEEDED_MESSAGE = (
    "WhatsApp only accepts an approved template here: free text is allowed only within 24 hours of "
    "the patient's last message to the clinic. Choose a template for this message in "
    "Settings -> WhatsApp (Twilio) -> Message templates."
)


def send_whatsapp(db: Session, to: str, body: str, template: Optional[tuple] = None) -> None:
    """Sends `body` as free text, unless `template` = (purpose, values) names a
    purpose that has an approved template chosen in Settings; then the template
    goes out with its variables filled from `values` and `body` is only logged."""
    config = _get_config(db, models.IntegrationProvider.TWILIO_WHATSAPP)
    account_sid = config["account_sid"] if config else os.getenv("TWILIO_ACCOUNT_SID")
    auth_token = config["auth_token"] if config else os.getenv("TWILIO_AUTH_TOKEN")
    from_number = config["from_number"] if config else os.getenv("TWILIO_WHATSAPP_FROM_NUMBER")

    if not account_sid or not auth_token or not from_number:
        raise NotificationError(
            "WhatsApp isn't configured yet. Go to Settings -> Integrations and add your Twilio "
            "WhatsApp Account SID, Auth Token, and From Number (or set TWILIO_* env vars)."
        )

    message = {"to": f"whatsapp:{to_e164(to)}", "from_": f"whatsapp:{to_e164(from_number)}"}
    choice = ((config or {}).get("templates") or {}).get(template[0]) if template else None
    if choice:
        from app.whatsapp_templates import fill_variables
        message["content_sid"] = choice["sid"]
        message["content_variables"] = json.dumps(fill_variables(choice, template[1]))
    else:
        message["body"] = body

    try:
        from twilio.rest import Client
        Client(account_sid, auth_token).messages.create(**message)
    except Exception as e:
        text = str(e)
        # 63016: outside the 24-hour window; trial senders refuse free text outright.
        if not choice and ("ContentSid Required" in text or "63016" in text):
            raise NotificationError(TEMPLATE_NEEDED_MESSAGE)
        raise NotificationError(f"Twilio WhatsApp send failed: {e}")
