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
