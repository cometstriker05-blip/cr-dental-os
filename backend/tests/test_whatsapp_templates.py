import json

import pytest

from app import whatsapp_templates
from tests.conftest import at

CREDS = {"account_sid": "AC123", "auth_token": "tok", "from_number": "+1 (737) 250-8034"}


@pytest.fixture
def twilio(monkeypatch):
    """Records what would be sent to Twilio; `fail_with` makes the next send raise."""
    sent, state = [], {"fail_with": None}

    class Messages:
        def create(self, **kwargs):
            if state["fail_with"]:
                raise Exception(state["fail_with"])
            sent.append(kwargs)

    class FakeClient:
        def __init__(self, sid, token):
            self.messages = Messages()

    import twilio.rest
    monkeypatch.setattr(twilio.rest, "Client", FakeClient)
    return sent, state


@pytest.fixture
def whatsapp(client, admin_headers):
    assert client.put("/api/settings/integrations/twilio_whatsapp", headers=admin_headers, json={"config": CREDS}).status_code == 200


def book(client, headers, patient, doctor):
    r = client.post("/api/appointments", headers=headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10, 30), "end_time": at(11, 0)})
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def test_reminder_goes_out_as_free_text_until_a_template_is_chosen(client, admin_headers, whatsapp, twilio, patient, doctor):
    sent, _ = twilio
    appt = book(client, admin_headers, patient, doctor)
    r = client.post(f"/api/reminders/appointment/{appt}", headers=admin_headers, json={"channel": "whatsapp"})
    assert r.json()["status"] == "sent"
    assert "body" in sent[-1] and "content_sid" not in sent[-1]
    assert sent[-1]["from_"] == "whatsapp:+17372508034"


def test_reminder_uses_the_chosen_template_with_its_variables_filled(client, admin_headers, whatsapp, twilio, patient, doctor):
    sent, _ = twilio
    r = client.put("/api/settings/integrations/twilio_whatsapp/templates", headers=admin_headers, json={
        "appointment_reminder": {"sid": "HXabc", "variables": {"1": "patient_name", "2": "date", "3": "time", "4": "clinic_phone"}}})
    assert r.status_code == 200, r.text
    appt = book(client, admin_headers, patient, doctor)
    r = client.post(f"/api/reminders/appointment/{appt}", headers=admin_headers, json={"channel": "whatsapp"})
    assert r.json()["status"] == "sent", r.json()
    msg = sent[-1]
    assert msg["content_sid"] == "HXabc" and "body" not in msg
    filled = json.loads(msg["content_variables"])
    assert filled["1"] == patient.full_name
    assert filled["3"] == "10:30 AM"
    assert filled["4"]  # never empty: WhatsApp rejects blank variables


def test_recall_uses_its_own_template(client, admin_headers, whatsapp, twilio, patient):
    sent, _ = twilio
    client.put("/api/settings/integrations/twilio_whatsapp/templates", headers=admin_headers, json={
        "recall": {"sid": "HXrecall", "variables": {"1": "patient_name"}}})
    r = client.post(f"/api/reminders/recall/{patient.id}", headers=admin_headers, json={"channel": "whatsapp"})
    assert r.json()["status"] == "sent"
    assert sent[-1]["content_sid"] == "HXrecall"


def test_template_refusal_explains_what_to_do(client, admin_headers, whatsapp, twilio, patient, doctor):
    _, state = twilio
    state["fail_with"] = "HTTP 400 error: Unable to create record: ContentSid Required"
    appt = book(client, admin_headers, patient, doctor)
    log = client.post(f"/api/reminders/appointment/{appt}", headers=admin_headers, json={"channel": "whatsapp"}).json()
    assert log["status"] == "failed"
    assert "Message templates" in log["error"]


def test_resaving_credentials_keeps_the_chosen_templates(client, admin_headers, whatsapp):
    client.put("/api/settings/integrations/twilio_whatsapp/templates", headers=admin_headers, json={
        "recall": {"sid": "HXrecall", "variables": {"1": "patient_name"}}})
    client.put("/api/settings/integrations/twilio_whatsapp", headers=admin_headers, json={"config": CREDS})
    listed = client.get("/api/settings/integrations", headers=admin_headers).json()
    wa = next(c for c in listed if c["provider"] == "twilio_whatsapp")
    assert "templates" not in wa["configured_fields"]


def test_template_choices_are_validated(client, admin_headers, whatsapp):
    url = "/api/settings/integrations/twilio_whatsapp/templates"
    assert client.put(url, headers=admin_headers, json={"recall": {"sid": "not-a-template"}}).status_code == 400
    assert client.put(url, headers=admin_headers, json={"recall": {"sid": "HX1", "variables": {"1": "date"}}}).status_code == 400
    assert client.put(url, headers=admin_headers, json={"birthday": {"sid": "HX1"}}).status_code == 400
    # Clearing a choice is allowed.
    assert client.put(url, headers=admin_headers, json={"recall": None}).json()["chosen"] == {}


def test_lists_the_accounts_templates(client, admin_headers, whatsapp, monkeypatch):
    class Resp:
        status_code = 200
        def raise_for_status(self): pass
        def json(self):
            return {"contents": [{
                "sid": "HXappt", "friendly_name": "appointment_reminder", "language": "en",
                "variables": {"2": "12/1", "1": "Mehta"},
                "types": {"twilio/text": {"body": "Hi {{1}}, your appointment is on {{2}}."}},
                "approval_requests": {"status": "approved"},
            }]}
    monkeypatch.setattr(whatsapp_templates.requests, "get", lambda *a, **k: Resp())
    data = client.get("/api/settings/integrations/twilio_whatsapp/templates", headers=admin_headers).json()
    assert data["available"] == [{"sid": "HXappt", "name": "appointment_reminder", "language": "en",
                                  "body": "Hi {{1}}, your appointment is on {{2}}.", "variables": ["1", "2"],
                                  "whatsapp_status": "approved"}]
    assert "appointment_reminder" in data["purposes"]


def test_email_reminder_goes_to_the_patients_email_not_their_phone(client, admin_headers, patient, doctor, db, monkeypatch):
    sent = []
    from app.routers import reminders_router
    monkeypatch.setattr(reminders_router, "send_email", lambda db, to, subject, body: sent.append((to, subject, body)))
    appt = book(client, admin_headers, patient, doctor)
    r = client.post(f"/api/reminders/appointment/{appt}", headers=admin_headers, json={"channel": "email"})
    assert r.status_code == 400 and "email" in r.json()["detail"]
    patient.email = "meena.test@example.com"
    db.commit()
    log = client.post(f"/api/reminders/appointment/{appt}", headers=admin_headers, json={"channel": "email"}).json()
    assert log["status"] == "sent"
    assert sent[-1][0] == "meena.test@example.com"
    assert sent[-1][1].startswith("Appointment reminder")
