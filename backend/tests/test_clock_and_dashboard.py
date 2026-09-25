from datetime import datetime, timedelta

from app import models
from app.clock import clinic_now, clinic_to_utc, utc_to_clinic, clinic_day_bounds_utc


def test_clinic_conversions_round_trip():
    local = datetime(2026, 9, 24, 8, 0)
    assert clinic_to_utc(local) == datetime(2026, 9, 24, 2, 30)  # IST is UTC+5:30
    assert utc_to_clinic(clinic_to_utc(local)) == local
    start, end = clinic_day_bounds_utc(local.date())
    assert start == datetime(2026, 9, 23, 18, 30)
    assert end - start == timedelta(days=1)


def test_same_day_reminder_is_scheduled_at_8am_clinic_time(client, admin_headers, patient, doctor, db):
    start = (clinic_now() + timedelta(days=2)).replace(hour=11, minute=0, second=0, microsecond=0)
    res = client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id,
        "start_time": start.isoformat(), "end_time": (start + timedelta(minutes=30)).isoformat(),
    })
    assert res.status_code == 200, res.text
    runs = {
        s.purpose: s.run_at
        for s in db.query(models.CallSchedule).filter(models.CallSchedule.appointment_id == res.json()["id"])
    }
    assert runs[models.VoiceCallPurpose.REMINDER_SAME_DAY] == start.replace(hour=8)
    assert runs[models.VoiceCallPurpose.REMINDER_24H] == start - timedelta(hours=24)


def test_audit_timestamps_are_serialized_as_utc(client, admin_headers, patient):
    res = client.get(f"/api/patients/{patient.id}", headers=admin_headers)
    assert res.json()["created_at"].endswith("Z")


def test_appointment_times_are_wall_clock(client, admin_headers, patient, doctor):
    start = (clinic_now() + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0)
    res = client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id,
        "start_time": start.isoformat(), "end_time": (start + timedelta(minutes=30)).isoformat(),
    })
    assert res.json()["start_time"] == start.isoformat()


def test_dashboard_counts_today_in_clinic_time(client, admin_headers, patient, doctor):
    now = clinic_now()
    start = now + timedelta(minutes=30)
    booked = client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id,
        "start_time": start.isoformat(), "end_time": (start + timedelta(minutes=30)).isoformat(),
    })
    inv = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "items": [{"description": "Consult", "unit_price": 500}],
    }).json()
    client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                json={"amount": 300, "method": "upi"})

    data = client.get("/api/dashboard/summary", headers=admin_headers).json()
    if start.date() == now.date():  # skip the count check in the last 30 minutes before midnight
        assert data["todays_appointments"] == 1
    assert data["revenue_today"] == 300
    assert data["outstanding_total"] == 200
    assert data["outstanding_count"] == 1
    assert data["revenue_trend"][-1]["revenue"] == 300
    if start.date() == now.date():
        row = data["today_schedule"][0]
        assert row["id"] == booked.json()["id"]
        assert row["patient_name"] == "Priya Sharma"
        assert row["doctor_name"] == "Dr. Test"


def test_dashboard_attention_digest(client, db, admin_headers, patient, doctor):
    from datetime import date
    from app import models
    patient.date_of_birth = date(1990, clinic_now().month, clinic_now().day) if not (clinic_now().month == 2 and clinic_now().day == 29) else date(1992, 2, 29)
    db.add(models.LabCase(patient_id=patient.id, doctor_id=doctor.id, case_type=models.LabCaseType.CROWN,
                          status=models.LabCaseStatus.READY))
    db.add(models.LabCase(patient_id=patient.id, doctor_id=doctor.id, case_type=models.LabCaseType.BRIDGE,
                          status=models.LabCaseStatus.SUBMITTED, expected_delivery=clinic_now().date() - timedelta(days=2)))
    db.add(models.InventoryItem(name="Composite A2", quantity_on_hand=1, reorder_threshold=3, unit="syringe"))
    db.commit()
    data = client.get("/api/dashboard/summary", headers=admin_headers).json()
    att = data["attention"]
    assert len(att["lab_ready"]) == 1 and "Priya Sharma" in att["lab_ready"][0]["title"]
    assert len(att["lab_overdue"]) == 1
    assert att["low_stock"][0]["title"] == "Composite A2"
    assert att["birthdays"][0]["title"] == "Priya Sharma"
    assert isinstance(data["today_schedule"], list)
