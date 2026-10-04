from datetime import timedelta

from app import models
from app.clock import clinic_now
from tests.conftest import login


def test_lab_case_includes_names_and_front_desk_can_update(client, db, admin_headers, patient, doctor, receptionist):
    res = client.post("/api/lab-cases", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "case_type": "crown", "tooth_numbers": "36",
    })
    assert res.status_code == 200, res.text
    case = res.json()
    assert case["patient_name"] == "Priya Sharma"
    assert case["doctor_name"] == "Dr. Test"
    desk = login(client, receptionist.email)
    upd = client.patch(f"/api/lab-cases/{case['id']}", headers=desk, json={"status": "delivered"})
    assert upd.status_code == 200
    assert upd.json()["delivered_at"] is not None


def test_waitlist_includes_names(client, admin_headers, patient, doctor):
    client.post("/api/waitlist", headers=admin_headers, json={"patient_id": patient.id, "doctor_id": doctor.id})
    row = client.get("/api/waitlist?status_filter=waiting", headers=admin_headers).json()[0]
    assert row["patient_name"] == "Priya Sharma"
    assert row["patient_phone"] == "9876543210"
    assert row["doctor_name"] == "Dr. Test"


def test_recall_campaign_from_due_patients(client, db, admin_headers, patient, doctor):
    old = clinic_now() - timedelta(days=300)
    db.add(models.Appointment(patient_id=patient.id, doctor_id=doctor.id, start_time=old,
                              end_time=old + timedelta(minutes=30), status=models.AppointmentStatus.COMPLETED))
    db.commit()
    res = client.post("/api/crm/campaigns", headers=admin_headers, json={"name": "6-month recall", "due_months": 6})
    assert res.status_code == 200, res.text
    assert res.json()["target_count"] == 1
    assert res.json()["target_criteria"] == "No visit in 6 months"


def test_empty_campaign_rejected(client, admin_headers):
    assert client.post("/api/crm/campaigns", headers=admin_headers, json={"name": "Empty"}).status_code == 400


def test_referral_shows_referrer(client, admin_headers, patient):
    client.post("/api/crm/referrals", headers=admin_headers, json={
        "referring_patient_id": patient.id, "referred_name": "Anand", "referred_phone": "9000000001",
    })
    row = client.get("/api/crm/referrals", headers=admin_headers).json()[0]
    assert row["referring_patient_name"] == "Priya Sharma"


def test_stock_use_and_add(client, db, admin_headers):
    item = models.InventoryItem(name="Gloves", unit="box", quantity_on_hand=3, reorder_threshold=2)
    db.add(item)
    db.commit()
    ok = client.post("/api/inventory/movements", headers=admin_headers, json={"item_id": item.id, "movement_type": "consume", "quantity": 2})
    assert ok.status_code == 200
    too_many = client.post("/api/inventory/movements", headers=admin_headers, json={"item_id": item.id, "movement_type": "consume", "quantity": 5})
    assert too_many.status_code == 400 and "Only 1 box" in too_many.json()["detail"]
    neg = client.post("/api/inventory/movements", headers=admin_headers, json={"item_id": item.id, "movement_type": "consume", "quantity": -4})
    assert neg.status_code == 400
    client.post("/api/inventory/movements", headers=admin_headers, json={"item_id": item.id, "movement_type": "receive", "quantity": 10})
    items = client.get("/api/inventory/items", headers=admin_headers).json()
    assert items[0]["quantity_on_hand"] == 11


def test_attendance_roster_and_correction(client, db, admin_headers, doctor, receptionist):
    from app.clock import clinic_today
    today = clinic_today().isoformat()
    desk = login(client, receptionist.email)
    assert client.post("/api/hr/attendance", headers=desk, json={"user_id": doctor.id, "date": today, "status": "present"}).status_code == 200
    # Correcting the same day updates instead of failing
    assert client.post("/api/hr/attendance", headers=desk, json={"user_id": doctor.id, "date": today, "status": "half_day"}).status_code == 200
    roster = client.get("/api/hr/roster", headers=desk).json()
    row = next(r for r in roster["staff"] if r["user_id"] == doctor.id)
    assert row["status"] == "half_day" and row["month"]["half_day"] == 1


def test_leave_requests(client, doctor, admin_headers):
    headers = login(client, doctor.email)
    bad = client.post("/api/hr/leave", headers=headers, json={"start_date": "2026-10-10", "end_date": "2026-10-01"})
    assert bad.status_code == 400
    ok = client.post("/api/hr/leave", headers=headers, json={"start_date": "2026-10-01", "end_date": "2026-10-03", "reason": "Family function"})
    assert ok.json()["user_name"] == "Dr. Test"
    approved = client.patch(f"/api/hr/leave/{ok.json()['id']}?status_value=approved", headers=admin_headers)
    assert approved.json()["status"] == "approved"


def test_referral_registers_the_referred_person(client, admin_headers, patient):
    ref = client.post("/api/crm/referrals", headers=admin_headers, json={
        "referring_patient_id": patient.id, "referred_name": "Anand", "referred_phone": "+91 90000 00001",
    }).json()
    row = client.post(f"/api/crm/referrals/{ref['id']}/convert", headers=admin_headers).json()
    assert row["converted"] is True
    new = client.get(f"/api/patients/{row['converted_patient_id']}", headers=admin_headers).json()
    assert (new["full_name"], new["phone"]) == ("Anand", "9000000001")
    # A referral without a phone can't be registered blind.
    bare = client.post("/api/crm/referrals", headers=admin_headers, json={"referred_name": "No phone"}).json()
    assert client.post(f"/api/crm/referrals/{bare['id']}/convert", headers=admin_headers).status_code == 400


def test_chart_rejects_impossible_teeth(client, admin_headers, patient):
    ok = client.post("/api/dental-chart", headers=admin_headers, json={"patient_id": patient.id, "tooth_number": 48, "condition": "caries"})
    assert ok.status_code == 200
    for bad in (19, 49, 10, 56, 91):
        r = client.post("/api/dental-chart", headers=admin_headers, json={"patient_id": patient.id, "tooth_number": bad, "condition": "caries"})
        assert r.status_code == 422, bad
    assert client.post("/api/dental-chart", headers=admin_headers, json={"patient_id": patient.id, "tooth_number": 85, "condition": "caries"}).status_code == 200


def test_accepting_a_plan_makes_it_billable(client, admin_headers, patient):
    plan = client.post("/api/treatment-plans", headers=admin_headers, json={
        "patient_id": patient.id, "title": "RCT + crown",
        "items": [{"description": "RCT 36", "tooth_number": 36, "cost": 6500}, {"description": "Crown 36", "cost": 8000}],
    }).json()
    client.patch(f"/api/treatment-plans/{plan['id']}", headers=admin_headers, json={"status": "accepted"})
    inv = client.post(f"/api/treatment-plans/{plan['id']}/convert-to-invoice", headers=admin_headers)
    assert inv.status_code == 200, inv.text
    assert inv.json()["total"] == 14500


def test_cron_endpoint_refuses_without_a_configured_secret(client, monkeypatch):
    path = "/api/voice/cron/process-schedules"
    monkeypatch.delenv("CRON_SECRET", raising=False)
    # No secret configured must mean nobody gets in, not everybody.
    assert client.get(path).status_code == 401
    monkeypatch.setenv("CRON_SECRET", "s3cret-value")
    assert client.get(path).status_code == 401
    assert client.get(path, headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get(path, headers={"Authorization": "Bearer s3cret-value"}).status_code == 200
    assert client.post(path, headers={"X-Cron-Secret": "s3cret-value"}).status_code == 200


def test_phone_numbers_reach_twilio_in_international_form():
    from app.notifications import to_e164
    assert to_e164("9840012345") == "+919840012345"
    assert to_e164("98400 12345") == "+919840012345"
    assert to_e164("098400-12345") == "+919840012345"
    assert to_e164("919840012345") == "+919840012345"
    assert to_e164("+91 98400 12345") == "+919840012345"
    assert to_e164("+1 415 555 0100") == "+14155550100"
    assert to_e164("0044 20 7946 0958") == "+442079460958"
    assert to_e164("MG0123456789abcdef") == "MG0123456789abcdef"
