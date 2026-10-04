"""WhatsApp message templates.

WhatsApp only lets a business start a conversation (or write after 24 hours of
silence) with a template Meta has approved, e.g. "Hi {{1}}, your appointment
at {{2}} is on {{3}}". Free text works only inside that 24-hour window, so
reminders and recalls go out as templates once one is chosen in Settings.

The choice is stored with the WhatsApp (Twilio) credentials as
    templates: {purpose: {"sid": "HX...", "variables": {"1": "patient_name", ...}}}
and the numbered variables are filled from the values each purpose offers.
"""
import requests

CONTENT_API = "https://content.twilio.com/v1"

PURPOSES: dict[str, dict] = {
    "appointment_reminder": {
        "label": "Appointment reminder",
        "fields": {
            "patient_name": "Patient name",
            "date": "Appointment date",
            "time": "Appointment time",
            "doctor_name": "Doctor",
            "clinic_name": "Clinic name",
            "clinic_phone": "Clinic phone",
        },
    },
    "recall": {
        "label": "Check-up recall",
        "fields": {
            "patient_name": "Patient name",
            "clinic_name": "Clinic name",
            "clinic_phone": "Clinic phone",
        },
    },
}


def validate_choice(purpose: str, choice: dict | None) -> dict | None:
    """Checks a Settings submission; returns the cleaned choice or raises ValueError."""
    if purpose not in PURPOSES:
        raise ValueError(f"Unknown message type: {purpose}")
    if not choice or not (choice.get("sid") or "").strip():
        return None
    sid = choice["sid"].strip()
    if not sid.startswith("HX"):
        raise ValueError("A Twilio template ID starts with HX")
    fields = PURPOSES[purpose]["fields"]
    variables = {}
    for key, field in (choice.get("variables") or {}).items():
        if not str(key).isdigit():
            raise ValueError(f"Template variables are numbered ({{{{1}}}}, {{{{2}}}}…), not {key!r}")
        if field not in fields:
            raise ValueError(f"{field!r} can't fill a {PURPOSES[purpose]['label'].lower()}")
        variables[str(key)] = field
    return {"sid": sid, "variables": variables}


def fill_variables(choice: dict, values: dict) -> dict:
    # WhatsApp rejects an empty variable, so a missing value (say, no clinic
    # phone saved yet) becomes a dash rather than failing the whole message.
    return {key: (str(values.get(field) or "").strip() or "-") for key, field in choice.get("variables", {}).items()}


def _summarise(item: dict) -> dict:
    body = ""
    for content in (item.get("types") or {}).values():
        if isinstance(content, dict) and content.get("body"):
            body = content["body"]
            break
    approval = item.get("approval_requests") or {}
    return {
        "sid": item.get("sid"),
        "name": item.get("friendly_name") or item.get("sid"),
        "language": item.get("language"),
        "body": body,
        "variables": sorted((item.get("variables") or {}).keys(), key=lambda k: int(k) if str(k).isdigit() else 0),
        "whatsapp_status": approval.get("status"),
    }


def list_templates(account_sid: str, auth_token: str) -> list[dict]:
    resp = requests.get(f"{CONTENT_API}/ContentAndApprovals", params={"PageSize": 200}, auth=(account_sid, auth_token), timeout=15)
    resp.raise_for_status()
    return [_summarise(item) for item in resp.json().get("contents", [])]


def get_template(account_sid: str, auth_token: str, sid: str) -> dict | None:
    resp = requests.get(f"{CONTENT_API}/Content/{sid}", auth=(account_sid, auth_token), timeout=15)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return _summarise(resp.json())
