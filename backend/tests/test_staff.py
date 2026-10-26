from app import models
from tests.conftest import login, make_user


def test_admin_reset_password_forces_change_and_unlocks(client, db, admin_headers):
    staff = make_user(db, models.UserRole.RECEPTIONIST, failed_login_attempts=3)
    res = client.post(f"/api/staff/{staff.id}/reset-password", headers=admin_headers,
                      json={"new_password": "Temp-reset-1"})
    assert res.status_code == 200, res.text
    assert res.json()["must_change_password"] is True
    login(client, staff.email, "Temp-reset-1")


def test_admin_cannot_deactivate_self(client, admin, admin_headers):
    res = client.patch(f"/api/staff/{admin.id}/deactivate", headers=admin_headers)
    assert res.status_code == 400


def test_deactivate_and_reactivate(client, db, admin_headers):
    staff = make_user(db, models.UserRole.DOCTOR)
    assert client.patch(f"/api/staff/{staff.id}/deactivate", headers=admin_headers).status_code == 200
    assert client.post("/api/auth/login", json={"email": staff.email, "password": "Sm1le-Clinic"}).status_code == 403
    assert client.patch(f"/api/staff/{staff.id}/reactivate", headers=admin_headers).status_code == 200
    login(client, staff.email)


def test_cannot_demote_last_admin(client, admin, admin_headers):
    res = client.patch(f"/api/staff/{admin.id}", headers=admin_headers, json={"role": "doctor"})
    assert res.status_code == 400


def test_edit_staff(client, db, admin_headers):
    staff = make_user(db, models.UserRole.DOCTOR)
    res = client.patch(f"/api/staff/{staff.id}", headers=admin_headers,
                       json={"specialization": "Endodontics", "phone": "9000000000"})
    assert res.status_code == 200
    assert res.json()["specialization"] == "Endodontics"


def test_unknown_staff_404(client, admin_headers):
    assert client.patch("/api/staff/nope/deactivate", headers=admin_headers).status_code == 404


def test_clinic_profile_defaults_and_update(client, admin_headers, db):
    from tests.conftest import make_user, login
    profile = client.get("/api/clinic", headers=admin_headers).json()
    assert profile["clinic_name"] == "Your clinic"  # no clinic is built in
    res = client.put("/api/clinic", headers=admin_headers, json={**profile, "gstin": "33ABCDE1234F1Z5", "phone": "+91 90000 00000"})
    assert res.status_code == 200
    assert res.json()["gstin"] == "33ABCDE1234F1Z5"
    desk = make_user(db, models.UserRole.RECEPTIONIST)
    desk_headers = login(client, desk.email)
    assert client.get("/api/clinic", headers=desk_headers).json()["phone"] == "+91 90000 00000"
    assert client.put("/api/clinic", headers=desk_headers, json=profile).status_code == 403


def test_doctor_registration_number_on_notes(client, admin_headers, patient):
    res = client.post("/api/auth/register", headers=admin_headers, json={
        "name": "Dr. Kavya", "email": "kavya@clinicos.dev", "password": "Temp-pass-99", "role": "doctor",
        "qualification": "BDS, MDS", "registration_number": "TN-12345",
    })
    assert res.json()["registration_number"] == "TN-12345"
    headers = login(client, "kavya@clinicos.dev", "Temp-pass-99")
    client.post("/api/clinical-notes", headers=headers, json={"patient_id": patient.id, "note": "Scaling done"})
    note = client.get(f"/api/patients/{patient.id}/timeline", headers=headers).json()["clinical_notes"][0]
    assert note["doctor_registration_number"] == "TN-12345"
    assert note["doctor_qualification"] == "BDS, MDS"


def test_admin_can_correct_a_staff_sign_in_email(client, admin_headers):
    r = client.post("/api/auth/register", headers=admin_headers, json={
        "name": "Desk Two", "email": "typo@exmaple.com", "password": "Strong-Pass-1", "role": "receptionist"})
    uid = r.json()["id"]
    r = client.patch(f"/api/staff/{uid}", headers=admin_headers, json={"email": "Desk.Two@Example.com"})
    assert r.status_code == 200 and r.json()["email"] == "desk.two@example.com"
    assert client.post("/api/auth/login", json={"email": "desk.two@example.com", "password": "Strong-Pass-1"}).status_code == 200
    admin_email = client.get("/api/auth/me", headers=admin_headers).json()["email"]
    clash = client.patch(f"/api/staff/{uid}", headers=admin_headers, json={"email": admin_email.upper()})
    assert clash.status_code == 400
    assert client.patch(f"/api/staff/{uid}", headers=admin_headers, json={"email": "not-an-email"}).status_code == 422
