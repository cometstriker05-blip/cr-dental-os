from datetime import datetime, timedelta

import pytest

from app import models
from app.ai import client as ai_client
from app.clock import clinic_now


@pytest.fixture
def outbox(monkeypatch):
    sent = []
    from app import notifications
    from app.routers import reminders_router

    def fake_send(db, to, subject, body):
        sent.append({"to": to, "subject": subject, "body": body})

    monkeypatch.setattr(reminders_router, "send_email", fake_send)
    monkeypatch.setattr(notifications, "send_email", fake_send)
    return sent


def book_tomorrow(db, patient, doctor, hour=11):
    start = (clinic_now() + timedelta(days=1)).replace(hour=hour, minute=0, second=0, microsecond=0)
    appt = models.Appointment(patient_id=patient.id, doctor_id=doctor.id, start_time=start,
                              end_time=start + timedelta(minutes=30), reason="Scaling")
    db.add(appt)
    db.commit()
    return appt


def run(client, headers, automation):
    return client.post(f"/api/ai/autopilot/run?automation={automation}", headers=headers).json()


def test_day_before_reminders_go_once(client, db, admin_headers, patient, doctor, outbox):
    patient.email = "meena@example.com"
    db.commit()
    book_tomorrow(db, patient, doctor)
    out = run(client, admin_headers, "appointment_reminders")
    assert out["appointment_reminders"]["ok"], out
    assert len(outbox) == 1 and outbox[0]["to"] == "meena@example.com"
    run(client, admin_headers, "appointment_reminders")
    assert len(outbox) == 1  # not reminded twice
    events = client.get("/api/ai/autopilot", headers=admin_headers).json()["events"]
    assert events[0]["automation"] == "appointment_reminders"


def test_patients_without_email_are_skipped_not_failed(client, db, admin_headers, patient, doctor, outbox):
    book_tomorrow(db, patient, doctor)
    out = run(client, admin_headers, "appointment_reminders")
    assert "skipped" in out["appointment_reminders"]["summary"] and outbox == []


def test_payment_followups_once_a_fortnight(client, db, admin_headers, patient, outbox):
    patient.email = "meena@example.com"
    db.commit()
    r = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "items": [{"description": "Crown", "unit_price": 8000}]})
    inv = db.get(models.Invoice, r.json()["id"])
    inv.created_at = datetime.utcnow() - timedelta(days=10)
    db.commit()
    run(client, admin_headers, "payment_followups")
    assert len(outbox) == 1 and "₹8,000" in outbox[0]["body"] and inv.invoice_number in outbox[0]["subject"]
    run(client, admin_headers, "payment_followups")
    assert len(outbox) == 1


def test_switched_off_automations_dont_run_from_cron(client, db, admin_headers, patient, doctor, outbox, monkeypatch):
    patient.email = "meena@example.com"
    db.commit()
    book_tomorrow(db, patient, doctor)
    monkeypatch.setenv("CRON_SECRET", "s3cret")
    assert client.get("/api/ai/autopilot/cron").status_code == 401
    assert client.get("/api/ai/autopilot/cron", headers={"Authorization": "Bearer s3cret"}).json() == {}
    assert outbox == []
    client.put("/api/ai/settings", headers=admin_headers, json={"autopilot": {"appointment_reminders": True}})
    out = client.get("/api/ai/autopilot/cron", headers={"Authorization": "Bearer s3cret"}).json()
    assert out["appointment_reminders"]["ok"] and len(outbox) == 1


def test_morning_brief_is_written_saved_and_emailed(client, db, admin_headers, patient, doctor, outbox, monkeypatch):
    book_tomorrow(db, patient, doctor)
    seen = {}

    def fake_generate(db_, contents, **kw):
        seen["prompt"] = contents[0]["parts"][0]["text"]
        return ai_client.Result({"role": "model", "parts": []}, "- 0 visits today\n- Nothing overdue", [], "m", "vertex", 1, 1, 0.0)

    monkeypatch.setattr(ai_client, "generate", fake_generate)
    monkeypatch.setattr(ai_client, "private_ready", lambda db: True)
    out = run(client, admin_headers, "morning_brief")
    assert out["morning_brief"]["ok"], out
    assert "DATA:" in seen["prompt"]
    assert outbox and outbox[0]["subject"].startswith("Morning brief")
    brief = client.get("/api/ai/brief", headers=admin_headers).json()["brief"]
    assert brief["text"].startswith("- 0 visits")


def test_brief_refuses_the_free_key(client, admin_headers, monkeypatch):
    monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "studio", "private": False,
                                                         "region": None, "models": [], "india_only": False})
    out = run(client, admin_headers, "morning_brief")
    assert out["morning_brief"]["ok"] is False and "private" in out["morning_brief"]["summary"]
