"""
Run once against a new, empty database to create the tables and the first admin:
    python -m app.seed                      # admin@dentalclinicos.com
    python -m app.seed you@yourclinic.in    # or your own email

A random one-time password is printed once; the admin must replace it at first
sign-in. The database is also marked as up to date for Alembic, so later
`alembic upgrade head` runs only apply newer changes.
"""
import secrets
import string
import sys
from pathlib import Path

from app.database import SessionLocal, Base, engine
from app import models
from app.auth import hash_password


def _temp_password() -> str:
    # Letters and digits, avoiding look-alikes (0/O, 1/l/I), so it can be read out over the phone.
    alphabet = "".join(c for c in string.ascii_letters + string.digits if c not in "0O1lI")
    while True:
        pw = "".join(secrets.choice(alphabet) for _ in range(12))
        if any(c.isdigit() for c in pw) and any(c.isalpha() for c in pw):
            return pw


def _stamp_head() -> None:
    try:
        from alembic import command
        from alembic.config import Config

        root = Path(__file__).resolve().parent.parent
        cfg = Config(str(root / "alembic.ini"))
        cfg.set_main_option("script_location", str(root / "migrations"))
        command.stamp(cfg, "head")
    except Exception as e:  # tables exist either way; stamping can be done by hand
        print(f"Note: couldn't mark the schema version ({e}). Run `alembic stamp head` once.")


def run(email: str = "admin@dentalclinicos.com"):
    """Sets up the database's first (default) clinic. More clinics are added from
    the Dental OS owner console (POST /api/platform/clinics)."""
    from app import tenancy
    Base.metadata.create_all(bind=engine, tables=tenancy.tenant_tables())
    _stamp_head()
    db = SessionLocal()
    try:
        existing = db.query(models.User).filter(models.User.role == models.UserRole.ADMIN).first()
        if existing:
            print(f"Admin already exists: {existing.email}")
            return
        password = _temp_password()
        db.add(models.User(
            name="Clinic Admin",
            email=email.strip().lower(),
            hashed_password=hash_password(password),
            role=models.UserRole.ADMIN,
            must_change_password=True,
        ))
        db.commit()
        tenancy.ensure_control()
        tenancy.claim_email(email, tenancy.default())
        print(f"Created admin -> email: {email.strip().lower()} | one-time password: {password}")
        print("Sign in with it once; you'll be asked to choose your own password.")
    finally:
        db.close()


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv) > 1 else "admin@dentalclinicos.com")
