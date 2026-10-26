"""
Test harness: a throwaway SQLite database per test run, a fresh schema per
test, and helpers for signing in as each role.

DATABASE_URL must be set before anything imports app.config, so it happens at
module import time here — pytest loads conftest.py first.
"""
import os
import tempfile
from datetime import datetime, timedelta

_db_dir = tempfile.mkdtemp(prefix="dental_os_tests_")
os.environ["DATABASE_URL"] = f"sqlite:///{os.path.join(_db_dir, 'test.db')}"
os.environ["SECRET_KEY"] = "test-secret-key"
os.environ["AUTO_CREATE_SCHEMA"] = "false"
os.environ["CORS_ORIGINS"] = "http://localhost:3000"
os.environ.pop("APP_URL", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, engine, SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app import models  # noqa: E402
from app.auth import hash_password  # noqa: E402

PASSWORD = "Sm1le-Clinic"


@pytest.fixture(autouse=True)
def fresh_schema():
    from app import tenancy
    import glob as _glob
    for path in _glob.glob(os.path.join(_db_dir, "test__t_*.db")):  # clinics created by earlier tests
        try:
            os.remove(path)
        except OSError:
            pass
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    tenancy.reset_cache()
    yield


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client():
    return TestClient(app)


def make_user(db, role=models.UserRole.ADMIN, email=None, **kwargs) -> models.User:
    user = models.User(
        name=kwargs.pop("name", f"{role.value.title()} User"),
        email=email or f"{role.value}@clinicos.dev",
        hashed_password=hash_password(kwargs.pop("password", PASSWORD)),
        role=role,
        **kwargs,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def login(client, email, password=PASSWORD) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
def admin(db):
    return make_user(db, models.UserRole.ADMIN)


@pytest.fixture
def doctor(db):
    return make_user(db, models.UserRole.DOCTOR, name="Dr. Test")


@pytest.fixture
def receptionist(db):
    return make_user(db, models.UserRole.RECEPTIONIST)


@pytest.fixture
def admin_headers(client, admin):
    return login(client, admin.email)


@pytest.fixture
def patient(db):
    p = models.Patient(full_name="Priya Sharma", phone="9876543210")
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def at(hour: int, minute: int = 0, days: int = 1) -> str:
    """ISO timestamp `days` from today at hour:minute — always in the future."""
    base = (datetime.now() + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)
    return base.isoformat()
