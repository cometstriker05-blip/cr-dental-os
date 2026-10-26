"""Many clinics on one Dental OS: each sees only its own data, whatever it tries."""
import pytest
from jose import jwt

from app import models, tenancy
from app.config import settings
from tests.conftest import PASSWORD

SETUP = "test-setup-code-123"


@pytest.fixture
def owner(client, monkeypatch):
    monkeypatch.setenv("PLATFORM_SETUP_TOKEN", SETUP)
    r = client.post("/api/platform/setup", headers={"X-Setup-Token": SETUP},
                    json={"name": "Owner", "email": "owner@dentalos.in", "password": "Owner-Pass-2026"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def clinic_b(client, owner):
    r = client.post("/api/platform/clinics", headers=owner, json={
        "name": "Bright Smile Dental", "admin_name": "Dr. Bala", "admin_email": "bala@brightsmile.in", "invoice_prefix": "BSD"})
    assert r.status_code == 200, r.text
    body = r.json()
    login = client.post("/api/auth/login", json={"email": "bala@brightsmile.in", "password": body["temporary_password"]})
    assert login.status_code == 200, login.text
    assert login.json()["clinic"]["slug"] == "bright-smile-dental"
    return {"Authorization": f"Bearer {login.json()['access_token']}", "id": body["clinic"]["id"], "slug": body["clinic"]["slug"]}


def h(c):
    return {"Authorization": c["Authorization"]}


def test_owner_setup_is_one_time_and_needs_the_code(client, monkeypatch):
    monkeypatch.setenv("PLATFORM_SETUP_TOKEN", SETUP)
    body = {"name": "O", "email": "o@x.in", "password": "Owner-Pass-2026"}
    assert client.post("/api/platform/setup", headers={"X-Setup-Token": "wrong"}, json=body).status_code == 403
    assert client.post("/api/platform/setup", headers={"X-Setup-Token": SETUP}, json=body).status_code == 200
    assert client.post("/api/platform/setup", headers={"X-Setup-Token": SETUP}, json=body).status_code == 403
    assert client.post("/api/platform/login", json={"email": "o@x.in", "password": "Owner-Pass-2026"}).status_code == 200


def test_owner_token_is_not_a_clinic_session(client, owner, admin_headers):
    assert client.get("/api/patients", headers=owner).status_code == 401
    assert client.get("/api/platform/clinics", headers=admin_headers).status_code == 401


def test_each_clinic_sees_only_its_own_patients(client, admin_headers, clinic_b):
    a = client.post("/api/patients", headers=admin_headers, json={"full_name": "Alpha Patient", "phone": "9000000101"}).json()
    b = client.post("/api/patients", headers=h(clinic_b), json={"full_name": "Beta Patient", "phone": "9000000202"}).json()
    names_a = [p["full_name"] for p in client.get("/api/patients", headers=admin_headers).json()]
    names_b = [p["full_name"] for p in client.get("/api/patients", headers=h(clinic_b)).json()]
    assert "Alpha Patient" in names_a and "Beta Patient" not in names_a
    assert names_b == ["Beta Patient"]
    # Knowing another clinic's id doesn't help.
    assert client.get(f"/api/patients/{a['id']}", headers=h(clinic_b)).status_code == 404
    assert client.patch(f"/api/patients/{a['id']}", headers=h(clinic_b), json={"full_name": "Hacked"}).status_code == 404
    assert client.get(f"/api/patients/{b['id']}", headers=admin_headers).status_code == 404
    # A ?clinic= hint can't override the login token.
    names = [p["full_name"] for p in client.get(f"/api/patients?clinic={clinic_b['slug']}", headers=admin_headers).json()]
    assert "Beta Patient" not in names


def test_a_token_cannot_be_pointed_at_another_clinic(client, admin, clinic_b):
    payload = jwt.decode(clinic_b["Authorization"][7:], settings.secret_key, algorithms=[settings.algorithm])
    payload["tid"] = tenancy.default().id  # forge: Bright Smile's user, CR's clinic
    forged = jwt.encode(payload, "not-the-secret", algorithm=settings.algorithm)
    assert client.get("/api/patients", headers={"Authorization": f"Bearer {forged}"}).status_code == 401
    resigned = jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)  # even if re-signed, the user doesn't exist there
    assert client.get("/api/patients", headers={"Authorization": f"Bearer {resigned}"}).status_code == 401


def test_an_email_signs_in_to_one_clinic_only(client, admin, admin_headers, clinic_b):
    r = client.post("/api/auth/register", headers=h(clinic_b), json={
        "name": "Copy", "email": admin.email, "password": "Strong-Pass-1", "role": "receptionist"})
    assert r.status_code == 400 and "another clinic" in r.json()["detail"]
    r = client.post("/api/auth/register", headers=h(clinic_b), json={
        "name": "Desk B", "email": "desk@brightsmile.in", "password": "Strong-Pass-1", "role": "receptionist"})
    assert r.status_code == 200
    login = client.post("/api/auth/login", json={"email": "DESK@brightsmile.in", "password": "Strong-Pass-1"}).json()
    assert login["clinic"]["slug"] == clinic_b["slug"]


def test_paused_clinic_cannot_be_used(client, owner, clinic_b):
    assert client.patch(f"/api/platform/clinics/{clinic_b['id']}", headers=owner, json={"status": "suspended"}).status_code == 200
    assert client.get("/api/patients", headers=h(clinic_b)).status_code == 403
    clinics = {c["slug"]: c for c in client.get("/api/platform/clinics", headers=owner).json()}
    assert clinics[clinic_b["slug"]]["status"] == "suspended"
    client.patch(f"/api/platform/clinics/{clinic_b['id']}", headers=owner, json={"status": "active"})
    assert client.get("/api/patients", headers=h(clinic_b)).status_code == 200


def test_purging_test_data_stays_inside_the_clinic(client, admin_headers, clinic_b):
    client.post("/api/patients", headers=admin_headers, json={"full_name": "ZZTEST Alpha", "phone": "9000000303"})
    client.post("/api/patients", headers=h(clinic_b), json={"full_name": "ZZTEST Beta", "phone": "9000000404"})
    client.post("/api/admin/purge-test-data", headers=h(clinic_b))
    assert [p["full_name"] for p in client.get("/api/patients?search=ZZTEST", headers=admin_headers).json()] == ["ZZTEST Alpha"]
    assert client.get("/api/patients?search=ZZTEST", headers=h(clinic_b)).json() == []


def test_invoice_numbers_and_letterhead_are_per_clinic(client, clinic_b):
    p = client.post("/api/patients", headers=h(clinic_b), json={"full_name": "Beta Bill", "phone": "9000000505"}).json()
    inv = client.post("/api/billing/invoices", headers=h(clinic_b), json={
        "patient_id": p["id"], "items": [{"description": "Consultation", "unit_price": 500}]}).json()
    assert inv["invoice_number"].startswith("BSD/")
    assert client.get(f"/api/clinic/public?clinic={clinic_b['slug']}").json()["clinic_name"] == "Bright Smile Dental"
    assert client.get("/api/clinic", headers=h(clinic_b)).json()["clinic_name"] == "Bright Smile Dental"


def test_settings_and_audit_stay_per_clinic(client, admin_headers, clinic_b, db):
    client.put("/api/ai/settings", headers=h(clinic_b), json={"monthly_budget_usd": 3})
    assert client.get("/api/ai/settings", headers=admin_headers).json()["monthly_budget_usd"] == 25
    assert client.get("/api/ai/settings", headers=h(clinic_b)).json()["monthly_budget_usd"] == 3
    # The default clinic's audit log holds none of Bright Smile's actions.
    assert not db.query(models.AuditLog).filter(models.AuditLog.action == "PUT /api/ai/settings").count()


def test_daily_jobs_run_for_every_clinic(client, clinic_b, monkeypatch):
    monkeypatch.setenv("CRON_SECRET", "s3cret")
    out = client.get("/api/ai/autopilot/cron", headers={"Authorization": "Bearer s3cret"}).json()
    assert clinic_b["slug"] in out and tenancy.default().slug in out
