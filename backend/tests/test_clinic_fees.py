from app import models
from tests.conftest import at


def test_fee_list_survives_profile_saves(client, admin_headers):
    r = client.put("/api/clinic", headers=admin_headers, json={"fee_schedule": [
        {"name": "Root canal", "price": 6500}, {"name": " root canal ", "price": 1}, {"name": "Scaling", "price": 1500},
    ]})
    assert r.status_code == 200
    # Duplicate names (ignoring case and spaces) keep the first entry.
    assert r.json()["fee_schedule"] == [{"name": "Root canal", "price": 6500}, {"name": "Scaling", "price": 1500}]
    # Saving the letterhead alone must not wipe the fee list.
    client.put("/api/clinic", headers=admin_headers, json={"clinic_name": "CR Dental Care", "gstin": "33ABCDE1234F1Z5"})
    prof = client.get("/api/clinic", headers=admin_headers).json()
    assert prof["gstin"] == "33ABCDE1234F1Z5"
    assert len(prof["fee_schedule"]) == 2
    assert client.put("/api/clinic", headers=admin_headers, json={"fee_schedule": [{"name": "X", "price": -5}]}).status_code == 422


def test_invoice_takes_patient_branch_and_links_to_visit(client, db, admin_headers, patient, doctor):
    branch = models.Branch(name="Nolambur")
    db.add(branch)
    db.commit()
    client.patch(f"/api/patients/{patient.id}", headers=admin_headers, json={"branch_id": branch.id})
    appt = client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10), "end_time": at(10, 30)}).json()
    client.patch(f"/api/appointments/{appt['id']}", headers=admin_headers, json={"status": "completed"})
    assert client.get(f"/api/appointments/{appt['id']}", headers=admin_headers).json()["invoice_id"] is None

    inv = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "appointment_id": appt["id"], "items": [{"description": "Consultation", "unit_price": 500}],
        "payment": {"amount": 500, "method": "upi"}}).json()
    db.expire_all()
    assert db.get(models.Invoice, inv["id"]).branch_id == branch.id

    linked = client.get(f"/api/appointments/{appt['id']}", headers=admin_headers).json()
    assert (linked["invoice_id"], linked["invoice_status"]) == (inv["id"], "paid")


def test_sign_in_page_gets_only_public_letterhead(client, admin_headers):
    r = client.get("/api/clinic/public")
    assert r.status_code == 200 and r.json()["clinic_name"] == "Your clinic"  # nothing clinic-specific built in
    client.put("/api/clinic", headers=admin_headers, json={"clinic_name": "Smile Studio", "gstin": "33ABCDE1234F1Z5", "phone": "9000000000"})
    body = client.get("/api/clinic/public").json()
    assert body["clinic_name"] == "Smile Studio"
    assert set(body) == {"clinic_name", "tagline", "lead_doctor", "address"}  # no GSTIN, phone or fees
