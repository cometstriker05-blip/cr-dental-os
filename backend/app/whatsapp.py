"""
WhatsApp through Meta's Cloud API (graph.facebook.com), straight from the clinic's
own WhatsApp Business number.

Settings (Vercel env vars):
  WA_TOKEN            permanent System User token (or the 24-hour test token)
  WA_PHONE_NUMBER_ID  the sending number's ID from WhatsApp -> API Setup
  WA_APP_SECRET       App settings -> Basic; checks that webhooks really come from Meta
  WA_VERIFY_TOKEN     any random text, typed again in the webhook settings
  WA_TEMPLATE_LANG    template language code, default "en"
  PUBLIC_APP_URL      the web app's address, for links inside messages

Meta delivers free-form messages only within 24 hours of the patient's last
message. Outside that window it delivers only pre-approved templates, so every
clinic-started message names the template to fall back to. The templates are
created once with `python -m app.wa_templates`.
"""
import hashlib
import hmac
import os
from datetime import datetime, timedelta
from typing import Optional

import httpx
from sqlalchemy.orm import Session

from app import models
from app.notifications import to_e164

GRAPH = "https://graph.facebook.com/v23.0"


class WhatsAppError(Exception):
    pass


def configured() -> bool:
    """Automatic sending through Meta. WA_MODE=manual forces one-tap mode even
    when keys are set (e.g. while Meta reviews the business)."""
    if (os.getenv("WA_MODE") or "").lower() == "manual":
        return False
    return bool(os.getenv("WA_TOKEN") and os.getenv("WA_PHONE_NUMBER_ID"))


def manual_text(body: str, link: Optional[dict], buttons: Optional[list], document: Optional[dict]) -> str:
    """The same message as plain text, for sending from the clinic's own WhatsApp."""
    text = body
    if link:
        text += f"\n\n{link['label']}: {_abs(link['url'])}"
    if document:
        text += f"\n\n{document.get('label') or 'Open'}: {_abs(document['url'])}"
    if buttons:
        text += "\n\n" + " / ".join(f"Reply *{b['reply']}*" + (f" ({b['title']})" if b.get("reply") != b["title"] else "")
                                       for b in buttons if b.get("reply"))
    return text


def manual_url(number: str, text: str) -> str:
    """wa.me opens WhatsApp (app or WhatsApp Web) on whatever account is signed in,
    with the chat and the message filled in; the desk just presses Send."""
    from urllib.parse import quote
    return f"https://wa.me/{number}?text={quote(text)}"


def app_url(path: str = "") -> str:
    base = (os.getenv("PUBLIC_APP_URL") or os.getenv("FRONTEND_URL") or "http://localhost:3000").rstrip("/")
    return base + path


def wa_number(phone: str) -> str:
    """The patient's number as Meta wants it: country code and digits, no "+"."""
    return to_e164(phone).lstrip("+")


def _in_window(db: Session, number: str) -> bool:
    last = (
        db.query(models.WaMessage.created_at)
        .filter(models.WaMessage.phone == number, models.WaMessage.direction == "in")
        .order_by(models.WaMessage.created_at.desc())
        .first()
    )
    return bool(last and datetime.utcnow() - last[0] < timedelta(hours=23, minutes=30))


def _post(payload: dict) -> Optional[str]:
    r = httpx.post(
        f"{GRAPH}/{os.getenv('WA_PHONE_NUMBER_ID')}/messages",
        headers={"Authorization": f"Bearer {os.getenv('WA_TOKEN')}"},
        json={"messaging_product": "whatsapp", **payload},
        timeout=20,
    )
    data = r.json() if r.content else {}
    if r.status_code >= 400:
        err = (data.get("error") or {})
        msg = err.get("error_user_msg") or err.get("message") or f"WhatsApp returned {r.status_code}"
        raise WhatsAppError(msg)
    return ((data.get("messages") or [{}])[0]).get("id")


def send(
    db: Session,
    *,
    patient: Optional[models.Patient],
    phone: str,
    body: str,
    kind: str = "text",
    link: Optional[dict] = None,          # {"url": "/f/..", "label": "Fill the form"}
    buttons: Optional[list] = None,       # [{"id": "confirm:..", "title": "Yes"}]
    document: Optional[dict] = None,      # {"url": "/api/public/rx/..pdf", "name": "Prescription.pdf"}
    template: Optional[dict] = None,      # {"name", "params": [...], "url_suffix"?, "payloads"?: [...]}
    meta: Optional[dict] = None,
) -> models.WaMessage:
    """Sends one message and records it. Never raises: a failure is stored on the
    row (status "failed" with the reason) so the screen can show it."""
    number = wa_number(phone)
    row = models.WaMessage(
        patient_id=patient.id if patient else None, phone=number, direction="out", kind=kind, body=body,
        meta={**(meta or {}), **({"link": link} if link else {}), **({"buttons": buttons} if buttons else {}),
              **({"document": document} if document else {})},
        status="sending",
    )
    db.add(row)
    db.flush()
    if not configured():
        # One-tap mode: the desk sends it from the clinic's own WhatsApp.
        text = manual_text(body, link, buttons, document)
        row.status = "manual"
        row.meta = {**(row.meta or {}), "manual_text": text, "manual_url": manual_url(number, text)}
        db.commit()
        return row
    try:
        if template and not _in_window(db, number):
            try:
                row.wa_id = _post({"to": number, "type": "template", "template": _template(template)})
            except WhatsAppError as e:
                # Template not approved yet (or missing): a normal message still
                # reaches anyone who has written to the clinic in the last 24 hours.
                try:
                    row.wa_id = _session(number, body, link, buttons, document)
                except WhatsAppError:
                    raise e
        else:
            row.wa_id = _session(number, body, link, buttons, document)
        row.status = "sent"
    except Exception as e:  # network or Meta error: keep the reason on the row
        row.status = "failed"
        row.error = str(e)[:500]
    db.commit()
    return row


def _session(number: str, body: str, link, buttons, document) -> Optional[str]:
    """A normal (non-template) message: document, reply buttons, a link button, or text."""
    if document:
        return _post({"to": number, "type": "document", "document": {
            "link": _abs(document["url"]), "filename": document["name"], "caption": body[:1000]}})
    if buttons:
        return _post({"to": number, "type": "interactive", "interactive": {
            "type": "button", "body": {"text": body[:1024]},
            "action": {"buttons": [{"type": "reply", "reply": {"id": b["id"][:256], "title": b["title"][:20]}} for b in buttons[:3]]},
        }})
    if link:
        url = _abs(link["url"])
        try:
            return _post({"to": number, "type": "interactive", "interactive": {
                "type": "cta_url", "body": {"text": body[:1024]},
                "action": {"name": "cta_url", "parameters": {"display_text": link["label"][:20], "url": url}},
            }})
        except WhatsAppError:
            body = f"{body}\n\n{link['label']}: {url}"  # Meta refuses some link buttons (e.g. a laptop address)
    return _post({"to": number, "type": "text", "text": {"body": body[:4096], "preview_url": True}})


def _abs(url: str) -> str:
    return url if url.startswith("http") else app_url(url)


def _template(t: dict) -> dict:
    comps = [{"type": "body", "parameters": [{"type": "text", "text": str(p)[:900]} for p in t.get("params", [])]}]
    if t.get("url_suffix"):
        comps.append({"type": "button", "sub_type": "url", "index": "0", "parameters": [{"type": "text", "text": t["url_suffix"]}]})
    for i, payload in enumerate(t.get("payloads") or []):
        comps.append({"type": "button", "sub_type": "quick_reply", "index": str(i), "parameters": [{"type": "payload", "payload": payload}]})
    return {"name": t["name"], "language": {"code": os.getenv("WA_TEMPLATE_LANG", "en")}, "components": comps}


def signature_ok(raw: bytes, header: Optional[str]) -> bool:
    secret = os.getenv("WA_APP_SECRET")
    if not secret:
        return False
    expected = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return bool(header) and hmac.compare_digest(expected, header)
