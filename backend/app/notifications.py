"""
Pluggable notification providers — Email (SMTP) and SMS/WhatsApp (Twilio).

Credentials are looked up in this order:
  1. The encrypted IntegrationConfig row in the database (set via Settings -> Integrations
     in the web app — this is the self-service path, no redeploy needed).
  2. Environment variables (SMTP_*, TWILIO_*) as a fallback for anyone who prefers
     configuring via Vercel env vars instead of the UI.

Either path works standalone; the DB path takes priority if both are set.
"""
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
        client.messages.create(to=to, from_=from_number, body=body)
    except Exception as e:
        raise NotificationError(f"Twilio SMS send failed: {e}")


def send_whatsapp(db: Session, to: str, body: str) -> None:
    config = _get_config(db, models.IntegrationProvider.TWILIO_WHATSAPP)
    account_sid = config["account_sid"] if config else os.getenv("TWILIO_ACCOUNT_SID")
    auth_token = config["auth_token"] if config else os.getenv("TWILIO_AUTH_TOKEN")
    from_number = config["from_number"] if config else os.getenv("TWILIO_WHATSAPP_FROM_NUMBER")

    if not account_sid or not auth_token or not from_number:
        raise NotificationError(
            "WhatsApp isn't configured yet. Go to Settings -> Integrations and add your Twilio "
            "WhatsApp Account SID, Auth Token, and From Number (or set TWILIO_* env vars)."
        )

    try:
        from twilio.rest import Client
        client = Client(account_sid, auth_token)
        client.messages.create(
            to=f"whatsapp:{to}", from_=f"whatsapp:{from_number}", body=body
        )
    except Exception as e:
        raise NotificationError(f"Twilio WhatsApp send failed: {e}")
