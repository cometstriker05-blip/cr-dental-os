from datetime import timedelta

from app import models
from app.clock import clinic_now
from tests.conftest import login


def _visit(db, patient, doctor, days_ago, status, price=None, method="upi"):
    start = (clinic_now() - timedelta(days=days_ago)).replace(hour=11, minute=0, second=0, microsecond=0)
    appt = models.Appointment(patient_id=patient.id, doctor_id=doctor.id, start_time=start,
                              end_time=start + timedelta(minutes=30), status=status, reason="Root canal")
    db.add(appt)
    db.flush()
    return appt


def test_report_summary(client, db, admin_headers, patient, doctor):
    appt = _visit(db, patient, doctor, 0, models.AppointmentStatus.COMPLETED)
    _visit(db, patient, doctor, 0, models.AppointmentStatus.NO_SHOW)
    db.commit()
    inv = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "appointment_id": appt.id,
        "items": [{"description": "Root canal (tooth 36)", "unit_price": 6000}, {"description": "Root canal (tooth 46)", "unit_price": 6000}],
        "payment": {"amount": 10000, "method": "upi"},
    }).json()
    r = client.get("/api/reports/summary", headers=admin_headers).json()
    assert r["collected"] == 10000
    assert r["collected_by_method"] == {"upi": 10000}
    assert r["invoiced"] == 12000
    assert r["treatments"][0] == {"name": "Root canal", "count": 2, "amount": 12000}
    assert r["appointments"]["no_show_rate"] == 50.0
    assert r["doctors"][0]["name"] == "Dr. Test" and r["doctors"][0]["invoiced"] == 12000
    assert r["outstanding_aging"]["0_30"] == 2000
    assert inv["status"] == "partially_paid"


def test_reports_forbidden_for_front_desk(client, receptionist):
    headers = login(client, receptionist.email)
    assert client.get("/api/reports/summary", headers=headers).status_code == 403


def test_csv_exports(client, admin_headers, patient):
    res = client.get("/api/reports/export/patients.csv", headers=admin_headers)
    assert res.status_code == 200
    assert "Priya Sharma" in res.text
    assert res.headers["content-type"].startswith("text/csv")
    assert client.get("/api/reports/export/invoices.csv", headers=admin_headers).status_code == 200


def test_bad_period(client, admin_headers):
    assert client.get("/api/reports/summary?date_from=2026-05-01&date_to=2026-04-01", headers=admin_headers).status_code == 400
