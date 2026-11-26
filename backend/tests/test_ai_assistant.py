"""The assistant, with Gemini replaced by a script: each test lists the model's
turns (function calls or text) and checks what the app did with them."""
import json

import pytest

from app import models
from app.ai import client as ai_client
from tests.conftest import at, login, make_user, PASSWORD


class Script:
    """Stands in for ai_client.agenerate: returns the queued turns in order and
    records what the app sent back (tool declarations, function responses)."""

    def __init__(self, monkeypatch, turns):
        self.turns = list(turns)
        self.requests = []
        monkeypatch.setattr(ai_client, "agenerate", self)
        monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "vertex", "region": "asia-south1",
                                                          "models": [], "private": True, "india_only": True})

    async def __call__(self, db, contents, **kw):
        self.requests.append({"contents": json.loads(json.dumps(contents)), "tools": [t["name"] for t in kw.get("tools") or []]})
        turn = self.turns.pop(0)
        if callable(turn):  # built from what the app sent back, e.g. a pending ref
            turn = turn(self)
        if isinstance(turn, str):
            parts, calls = [{"text": turn}], []
        else:
            calls = [{"name": n, "args": a, "id": None} for n, a in turn]
            parts = [{"functionCall": {"name": n, "args": a}} for n, a in turn]
        ai_client._record(db, kw.get("user_id"), kw.get("feature"), ai_client.Route("vertex", "gemini-3.5-flash", "asia-south1", "", {}),
                       {"promptTokenCount": 1000, "candidatesTokenCount": 100})
        return ai_client.Result({"role": "model", "parts": parts}, turn if isinstance(turn, str) else "", calls,
                             "gemini-3.5-flash", "vertex", 1000, 100, 0.0024, "asia-south1")

    def last_function_responses(self):
        return [p["functionResponse"]["response"] for p in self.requests[-1]["contents"][-1]["parts"]]


def chat(client_, headers, text, messages=None):
    return client_.post("/api/ai/chat", headers=headers, json={"text": text, "messages": messages or []})


def test_lookups_run_and_the_reply_comes_back(monkeypatch, client, admin_headers, patient):
    script = Script(monkeypatch, [[("find_patients", {"query": patient.full_name[:4]})], "Found them."])
    r = chat(client, admin_headers, "find the patient")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["reply"] == "Found them."
    assert body["steps"] and "Searched patients" in body["steps"][0]
    found = script.last_function_responses()[0]["patients"]
    assert found[0]["id"] == patient.id


def test_a_booking_waits_for_confirmation_then_runs_with_the_users_login(monkeypatch, client, db, admin_headers, patient, doctor):
    day = at(10)[:10]
    Script(monkeypatch, [[("book_appointment", {"patient_id": patient.id, "doctor_id": doctor.id, "date": day,
                                                "start_time": "17:00", "reason": "RCT"})], "I've prepared the booking."])
    body = chat(client, admin_headers, "book them at 5 tomorrow").json()
    card = body["actions"][0]
    assert card["title"] == "Book appointment" and card["status"] == "pending"
    assert db.query(models.Appointment).count() == 0  # nothing happens before Confirm

    done = client.post(f"/api/ai/actions/{card['id']}/confirm", headers=admin_headers).json()
    assert done["status"] == "done", done
    assert done["link"].startswith("/appointments?date=")
    appt = db.query(models.Appointment).one()
    assert appt.reason == "RCT" and appt.start_time.hour == 17
    # The audit log marks it as confirmed from the assistant.
    entry = db.query(models.AuditLog).filter(models.AuditLog.action == "POST /api/appointments").one()
    assert entry.details.get("source") == "assistant"
    # A second confirm doesn't book twice.
    again = client.post(f"/api/ai/actions/{card['id']}/confirm", headers=admin_headers).json()
    assert again["status"] == "done" and db.query(models.Appointment).count() == 1


def test_double_booking_is_caught_before_the_card(monkeypatch, client, admin_headers, patient, doctor):
    day = at(10)[:10]
    client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": f"{day}T17:00:00", "end_time": f"{day}T17:30:00"})
    script = Script(monkeypatch, [[("book_appointment", {"patient_id": patient.id, "doctor_id": doctor.id, "date": day,
                                                         "start_time": "17:15"})], "That time is taken."])
    body = chat(client, admin_headers, "book 5:15").json()
    assert body["actions"] == []
    assert "already has" in script.last_function_responses()[0]["error"]


def test_someone_else_cannot_confirm_my_card(monkeypatch, client, db, admin_headers, patient, receptionist):
    Script(monkeypatch, [[("register_patient", {"full_name": "Test Kavya", "phone": "9000012345"})], "Prepared."])
    card = chat(client, admin_headers, "register Kavya").json()["actions"][0]
    other = login(client, receptionist.email)
    assert client.post(f"/api/ai/actions/{card['id']}/confirm", headers=other).json()["status"] == "missing"
    assert db.query(models.Patient).filter(models.Patient.full_name == "Test Kavya").count() == 0


def test_tools_follow_the_role(monkeypatch, client, receptionist, doctor, patient):
    desk = login(client, receptionist.email)
    script = Script(monkeypatch, [[("add_clinical_note", {"patient_id": patient.id, "note": "x"})], "Can't do that."])
    chat(client, desk, "add a note")
    assert "add_clinical_note" not in script.requests[0]["tools"]
    assert "create_invoice" in script.requests[0]["tools"]
    assert "role" in script.last_function_responses()[0]["error"]

    doc = login(client, doctor.email)
    script = Script(monkeypatch, ["ok"])
    chat(client, doc, "hi")
    assert "create_invoice" not in script.requests[0]["tools"] and "add_clinical_note" in script.requests[0]["tools"]


def test_invoice_prices_come_from_the_fee_list(monkeypatch, client, db, admin_headers, patient):
    client.put("/api/clinic", headers=admin_headers, json={"fee_schedule": [{"name": "Root canal", "price": 6500}]})
    Script(monkeypatch, [[("create_invoice", {"patient_id": patient.id, "items": [{"description": "Root canal"}],
                                              "payment_amount": 2000, "payment_method": "upi"})], "Prepared."])
    card = chat(client, admin_headers, "bill RCT, paid 2000 upi").json()["actions"][0]
    assert ["Total", "₹6,500"] in card["lines"]
    done = client.post(f"/api/ai/actions/{card['id']}/confirm", headers=admin_headers).json()
    assert done["status"] == "done" and done["link"].startswith("/billing?invoice=")
    inv = db.query(models.Invoice).one()
    assert inv.total == 6500 and inv.amount_paid == 2000


def test_unknown_price_makes_the_model_ask(monkeypatch, client, admin_headers, patient):
    script = Script(monkeypatch, [[("create_invoice", {"patient_id": patient.id, "items": [{"description": "Whitening"}]})],
                                  "How much is whitening?"])
    body = chat(client, admin_headers, "bill whitening").json()
    assert body["actions"] == [] and "No price" in script.last_function_responses()[0]["error"]


def test_prescription_allergy_clash_is_flagged(monkeypatch, client, db, doctor, patient):
    patient.allergies = "Penicillin"
    db.commit()
    doc = login(client, doctor.email)
    Script(monkeypatch, [[("add_clinical_note", {"patient_id": patient.id, "note": "36 deep caries",
                                                 "prescription": "Cap. Amoxicillin 500 mg 1-1-1 x 5 days"})], "Prepared."])
    card = chat(client, doc, "note").json()["actions"][0]
    assert any("allergy" in w for w in card["warnings"])


def test_expired_cards_do_nothing(monkeypatch, client, db, admin_headers):
    from datetime import datetime, timedelta
    Script(monkeypatch, [[("register_patient", {"full_name": "Test Old", "phone": "9000099999"})], "Prepared."])
    card = chat(client, admin_headers, "register").json()["actions"][0]
    action = db.get(models.AiAction, card["id"])
    action.created_at = datetime.utcnow() - timedelta(hours=1)
    db.commit()
    assert client.post(f"/api/ai/actions/{card['id']}/confirm", headers=admin_headers).json()["status"] == "expired"


def test_cancel_leaves_everything_as_it_was(monkeypatch, client, db, admin_headers):
    Script(monkeypatch, [[("register_patient", {"full_name": "Test Cancel", "phone": "9000088888"})], "Prepared."])
    card = chat(client, admin_headers, "register").json()["actions"][0]
    assert client.post(f"/api/ai/actions/{card['id']}/cancel", headers=admin_headers).json()["status"] == "cancelled"
    assert client.post(f"/api/ai/actions/{card['id']}/confirm", headers=admin_headers).json()["status"] == "cancelled"
    assert db.query(models.Patient).filter(models.Patient.full_name == "Test Cancel").count() == 0


def test_monthly_cap_stops_calls(monkeypatch, client, db, admin_headers):
    from app.ai.client import get_settings
    settings = get_settings(db)
    settings.monthly_budget_usd = 1.0
    db.add(models.AiUsage(feature="assistant", provider="vertex", model="m", cost_usd=1.5))
    db.commit()
    monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "vertex", "region": "asia-south1",
                                                      "models": [], "private": True, "india_only": True})
    monkeypatch.setattr(ai_client, "routes", lambda db: [])
    r = chat(client, admin_headers, "hello")
    assert r.status_code == 503 and "spending limit" in r.json()["detail"]


def test_voice_and_history_reach_the_model(monkeypatch, client, admin_headers):
    script = Script(monkeypatch, ["Sure."])
    client.post("/api/ai/chat", headers=admin_headers, json={
        "text": "", "audio": "UklGRg==", "messages": [{"role": "user", "text": "earlier question"},
                                                      {"role": "assistant", "text": "earlier answer"}]})
    contents = script.requests[0]["contents"]
    assert [c["role"] for c in contents] == ["user", "model", "user"]
    assert contents[-1]["parts"][0]["inlineData"]["mimeType"] == "audio/wav"


def test_settings_and_usage_for_admins_only(monkeypatch, client, admin_headers, receptionist):
    monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "vertex", "region": "asia-south1",
                                                      "models": [], "private": True, "india_only": True})
    r = client.put("/api/ai/settings", headers=admin_headers, json={"monthly_budget_usd": 40, "autopilot": {
        "morning_brief": True, "made_up": True}})
    assert r.status_code == 200
    assert r.json()["monthly_budget_usd"] == 40 and r.json()["autopilot"] == {"morning_brief": True}
    assert client.get("/api/ai/settings", headers=login(client, receptionist.email)).status_code == 403
    assert client.get("/api/ai/status", headers=login(client, receptionist.email)).json()["available"] is True


def test_open_chart_is_context(monkeypatch, client, admin_headers, patient):
    script = Script(monkeypatch, ["ok"])
    seen = {}
    real = script.__call__

    async def capture(db, contents, **kw):
        seen["system"] = kw.get("system")
        return await real(db, contents, **kw)

    from app.ai import client as ai_client_mod
    monkeypatch.setattr(ai_client_mod, "agenerate", capture)
    client.post("/api/ai/chat", headers=admin_headers, json={"text": "bill this patient", "page": f"/patients/{patient.id}"})
    assert patient.full_name in seen["system"] and patient.id in seen["system"]


def test_assistant_stays_off_on_the_free_key(monkeypatch, client, admin_headers):
    monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "studio", "private": False,
                                                         "region": None, "models": [], "india_only": False})
    assert client.get("/api/ai/status", headers=admin_headers).json()["available"] is False
    assert chat(client, admin_headers, "hello").status_code == 503



def _ref(script):
    return script.last_function_responses()[0]["ref"]


def test_register_then_book_in_one_go(monkeypatch, client, db, admin_headers, doctor):
    day = at(10)[:10]
    script = Script(monkeypatch, [
        [("register_patient", {"full_name": "Test Maximus", "phone": "9150870183"})],
        lambda sc: [("book_appointment", {"patient_id": _ref(sc), "doctor_id": doctor.id, "date": day, "start_time": "11:00"})],
        "I've prepared both.",
    ])
    body = chat(client, admin_headers, "new patient Maximus 9150870183, book him tomorrow 11").json()
    register, book = body["actions"]
    assert book["after"] == ["Register a new patient"]
    assert ["Patient", "Test Maximus · 9150870183"] in book["lines"]
    assert db.query(models.Patient).filter(models.Patient.full_name == "Test Maximus").count() == 0

    done = client.post(f"/api/ai/actions/{book['id']}/confirm", headers=admin_headers).json()
    assert done["status"] == "done", done
    assert [a["id"] for a in done["also"]] == [register["id"]] and done["also"][0]["status"] == "done"
    p = db.query(models.Patient).filter(models.Patient.full_name == "Test Maximus").one()
    assert db.query(models.Appointment).filter(models.Appointment.patient_id == p.id).count() == 1
    # Confirming the registration card afterwards doesn't register twice.
    again = client.post(f"/api/ai/actions/{register['id']}/confirm", headers=admin_headers).json()
    assert again["status"] == "done"
    assert db.query(models.Patient).filter(models.Patient.full_name == "Test Maximus").count() == 1


def test_cancelled_first_step_stops_the_later_card(monkeypatch, client, db, admin_headers, doctor):
    day = at(10)[:10]
    Script(monkeypatch, [
        [("register_patient", {"full_name": "Test Nila", "phone": "9150870199"})],
        lambda sc: [("book_appointment", {"patient_id": _ref(sc), "doctor_id": doctor.id, "date": day, "start_time": "12:00"})],
        "Prepared.",
    ])
    register, book = chat(client, admin_headers, "register Nila and book").json()["actions"]
    client.post(f"/api/ai/actions/{register['id']}/cancel", headers=admin_headers)
    out = client.post(f"/api/ai/actions/{book['id']}/confirm", headers=admin_headers).json()
    assert out["status"] == "failed" and "cancelled" in out["message"]
    assert db.query(models.Appointment).count() == 0


def test_conversation_carries_on_and_notes_reach_the_model(monkeypatch, client, admin_headers, patient):
    script = Script(monkeypatch, [
        [("find_patients", {"query": patient.full_name[:4]})],
        "Which doctor?\nChoices: Dr A | Dr B",
        "Thanks.",
    ])
    first = chat(client, admin_headers, "book them").json()
    assert first["conversation_id"]
    client.post("/api/ai/chat", headers=admin_headers, json={
        "text": "Dr A", "conversation_id": first["conversation_id"], "events": ["Book appointment: Cancelled"]})
    contents = script.requests[-1]["contents"]
    # The earlier lookup and its result are still there, then the new message with the note first.
    assert any("functionResponse" in p for c in contents for p in c["parts"])
    last = contents[-1]["parts"]
    assert last[0]["text"].startswith("[Since your last reply: Book appointment: Cancelled") and last[-1]["text"] == "Dr A"
    roles = [c["role"] for c in contents]
    assert all(a != b or a == "user" for a, b in zip(roles, roles[1:]))


def test_checklist_is_returned(monkeypatch, client, admin_headers):
    Script(monkeypatch, [[("update_plan", {"steps": [{"step": "Find the patient", "status": "done"},
                                                     {"step": "Book the visit", "status": "doing"}]})], "Working on it."])
    body = chat(client, admin_headers, "big job").json()
    assert body["plan"] == [{"step": "Find the patient", "status": "done"}, {"step": "Book the visit", "status": "doing"}]


def test_long_jobs_pause_and_continue(monkeypatch, client, admin_headers, patient):
    from app.ai import agent
    monkeypatch.setattr(agent, "MAX_ROUNDS", 2)
    q = {"query": patient.full_name[:4]}
    script = Script(monkeypatch, [[("find_patients", q)], [("find_patients", q)], "All done."])
    first = chat(client, admin_headers, "lots to do").json()
    assert "Choices: Continue" in first["reply"]
    client.post("/api/ai/chat", headers=admin_headers, json={"text": "continue", "conversation_id": first["conversation_id"]})
    roles = [c["role"] for c in script.requests[-1]["contents"]]
    # The paused turn was closed by the model before "continue", so roles still alternate.
    assert roles[-2:] == ["model", "user"]


def test_stream_sends_each_step_with_the_screen_to_show(monkeypatch, client, admin_headers, patient, doctor):
    import json as _json
    day = at(10)[:10]
    Script(monkeypatch, [
        [("day_schedule", {"date": day})],
        [("book_appointment", {"patient_id": patient.id, "doctor_id": doctor.id, "date": day, "start_time": "17:00"})],
        "Prepared.",
    ])
    r = client.post("/api/ai/chat/stream", headers=admin_headers, json={"text": "book at 5"})
    assert r.status_code == 200
    events = [_json.loads(line) for line in r.text.splitlines() if line.strip()]
    kinds = [e["type"] for e in events]
    assert kinds[0] == "start" and kinds[-2:] == ["reply", "done"]
    step = next(e for e in events if e["type"] == "step")
    assert step["view"] == f"/appointments?date={day}"
    card = next(e for e in events if e["type"] == "card")
    assert card["card"]["title"] == "Book appointment"


def test_assistant_name_is_a_setting(monkeypatch, client, admin_headers):
    monkeypatch.setattr(ai_client, "status", lambda db: {"configured": True, "provider": "vertex", "region": "asia-south1",
                                                         "models": [], "private": True, "india_only": True})
    assert client.get("/api/ai/status", headers=admin_headers).json()["name"] == "Nova"
    assert client.put("/api/ai/settings", headers=admin_headers, json={"assistant_name": "Friday"}).status_code == 200
    assert client.get("/api/ai/status", headers=admin_headers).json()["name"] == "Friday"
    assert client.put("/api/ai/settings", headers=admin_headers, json={"assistant_name": "x;drop"}).status_code == 422
