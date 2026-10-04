from datetime import datetime, timedelta
import time

from app import models
from app.auth import create_reset_token, MAX_FAILED_LOGINS
from tests.conftest import PASSWORD, login, make_user


def test_login_success_and_me(client, admin):
    headers = login(client, admin.email)
    res = client.get("/api/auth/me", headers=headers)
    assert res.status_code == 200
    assert res.json()["email"] == admin.email


def test_login_wrong_password_is_generic(client, admin):
    res = client.post("/api/auth/login", json={"email": admin.email, "password": "nope-nope-1"})
    assert res.status_code == 401
    unknown = client.post("/api/auth/login", json={"email": "ghost@clinicos.dev", "password": "nope-nope-1"})
    assert unknown.status_code == 401
    assert res.json()["detail"] == unknown.json()["detail"]


def test_lockout_after_repeated_failures(client, admin, db):
    for _ in range(MAX_FAILED_LOGINS):
        client.post("/api/auth/login", json={"email": admin.email, "password": "wrong-pass-1"})
    # Even the right password is refused while locked.
    res = client.post("/api/auth/login", json={"email": admin.email, "password": PASSWORD})
    assert res.status_code == 429

    # Lock expires.
    db.refresh(admin)
    admin.locked_until = datetime.utcnow() - timedelta(seconds=1)
    db.commit()
    assert client.post("/api/auth/login", json={"email": admin.email, "password": PASSWORD}).status_code == 200


def test_deactivated_user_cannot_login(client, db):
    user = make_user(db, models.UserRole.RECEPTIONIST, is_active=False)
    res = client.post("/api/auth/login", json={"email": user.email, "password": PASSWORD})
    assert res.status_code == 403


def test_change_password_revokes_old_sessions(client, admin):
    old = login(client, admin.email)
    time.sleep(1.1)  # iat has one-second resolution
    res = client.post(
        "/api/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "N3w-Secure-pass"},
        headers=old,
    )
    assert res.status_code == 200, res.text
    fresh = {"Authorization": f"Bearer {res.json()['access_token']}"}

    assert client.get("/api/auth/me", headers=old).status_code == 401
    assert client.get("/api/auth/me", headers=fresh).status_code == 200
    login(client, admin.email, "N3w-Secure-pass")


def test_change_password_rejects_wrong_current_and_weak_new(client, admin):
    headers = login(client, admin.email)
    wrong = client.post("/api/auth/change-password",
                        json={"current_password": "bad-pass-1", "new_password": "N3w-Secure-pass"}, headers=headers)
    assert wrong.status_code == 400
    weak = client.post("/api/auth/change-password",
                       json={"current_password": PASSWORD, "new_password": "short"}, headers=headers)
    assert weak.status_code == 400
    digits = client.post("/api/auth/change-password",
                         json={"current_password": PASSWORD, "new_password": "1234567890"}, headers=headers)
    assert digits.status_code == 400


def test_new_staff_must_change_password(client, admin_headers):
    res = client.post("/api/auth/register", headers=admin_headers, json={
        "name": "Front Desk", "email": "desk@clinicos.dev", "password": "Temp-pass-99", "role": "receptionist",
    })
    assert res.status_code == 200, res.text
    assert res.json()["must_change_password"] is True

    headers = login(client, "desk@clinicos.dev", "Temp-pass-99")
    assert client.get("/api/auth/me", headers=headers).json()["must_change_password"] is True
    changed = client.post("/api/auth/change-password", headers=headers,
                          json={"current_password": "Temp-pass-99", "new_password": "Mine-now-123"})
    assert changed.json()["user"]["must_change_password"] is False


def test_only_admin_can_register_staff(client, db, receptionist):
    headers = login(client, receptionist.email)
    res = client.post("/api/auth/register", headers=headers, json={
        "name": "X", "email": "x@clinicos.dev", "password": "Temp-pass-99", "role": "admin",
    })
    assert res.status_code == 403


def test_reset_token_is_single_use(client, admin, db):
    token = create_reset_token(admin)
    first = client.post("/api/auth/reset-password", json={"token": token, "new_password": "Reset-pass-1"})
    assert first.status_code == 200, first.text
    again = client.post("/api/auth/reset-password", json={"token": token, "new_password": "Reset-pass-2"})
    assert again.status_code == 400
    login(client, admin.email, "Reset-pass-1")


def test_reset_token_cannot_be_used_as_session(client, admin):
    token = create_reset_token(admin)
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401


def test_forgot_password_does_not_reveal_accounts(client, admin):
    known = client.post("/api/auth/forgot-password", json={"email": admin.email},
                        headers={"Origin": "http://localhost:3000"})
    unknown = client.post("/api/auth/forgot-password", json={"email": "ghost@clinicos.dev"},
                          headers={"Origin": "http://localhost:3000"})
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()


def test_update_profile(client, admin_headers):
    res = client.patch("/api/auth/me", headers=admin_headers, json={"name": "Dr. Vijai", "phone": "98416 30787"})
    assert res.status_code == 200
    assert res.json()["name"] == "Dr. Vijai"
    assert client.patch("/api/auth/me", headers=admin_headers, json={"name": "  "}).status_code == 400


def test_sign_in_ignores_email_capitalisation(client, admin_headers):
    client.post("/api/auth/register", headers=admin_headers, json={
        "name": "Case Test", "email": "Case.Test@Example.com", "password": "Strong-Pass-1", "role": "receptionist"})
    for typed in ("case.test@example.com", "CASE.TEST@EXAMPLE.COM", " Case.Test@Example.com "):
        assert client.post("/api/auth/login", json={"email": typed.strip(), "password": "Strong-Pass-1"}).status_code == 200
    dup = client.post("/api/auth/register", headers=admin_headers, json={
        "name": "Dup", "email": "CASE.test@example.com", "password": "Strong-Pass-1", "role": "receptionist"})
    assert dup.status_code == 400
