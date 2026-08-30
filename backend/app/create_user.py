"""
Create (or reset) a login account. Use this to make the trial admin account.

Run it from the `backend/` folder with your PRODUCTION database URL and the
password you choose. Safe to re-run — if the email already exists it just
updates the password/role and re-activates it.

PowerShell (Windows):
    cd backend
    venv\\Scripts\\activate
    $env:DATABASE_URL   = "<your production Supabase URL, direct port 5432>"
    $env:NEW_USER_EMAIL = "crdental007@gmail.com"
    $env:NEW_USER_PASSWORD = "choose-a-strong-password"
    $env:NEW_USER_NAME  = "CR Dental (Trial)"
    $env:NEW_USER_ROLE  = "admin"
    python -m app.create_user

bash:
    NEW_USER_EMAIL=crdental007@gmail.com NEW_USER_PASSWORD='...' \\
    NEW_USER_NAME='CR Dental (Trial)' NEW_USER_ROLE=admin \\
    DATABASE_URL='...' python -m app.create_user
"""
import os

from app.database import SessionLocal
from app import models
from app.auth import hash_password

EMAIL = os.getenv("NEW_USER_EMAIL", "crdental007@gmail.com")
# Default so there's nothing to think up for the trial — override with
# NEW_USER_PASSWORD. Change it before the clinic stores real patient data.
PASSWORD = os.getenv("NEW_USER_PASSWORD", "CRDental@2026")
NAME = os.getenv("NEW_USER_NAME", "CR Dental (Trial)")
ROLE = os.getenv("NEW_USER_ROLE", "admin")


def run() -> None:
    if not PASSWORD:
        raise SystemExit("Set NEW_USER_PASSWORD to the password you want for this account.")
    print(f"Using password: {PASSWORD}  (override with NEW_USER_PASSWORD)")
    try:
        role = models.UserRole(ROLE)
    except ValueError:
        valid = ", ".join(r.value for r in models.UserRole)
        raise SystemExit(f"NEW_USER_ROLE '{ROLE}' is invalid. Use one of: {valid}")

    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.email == EMAIL).first()
        if user:
            user.hashed_password = hash_password(PASSWORD)
            user.role = role
            user.is_active = True
            action = "updated existing"
        else:
            user = models.User(
                name=NAME,
                email=EMAIL,
                hashed_password=hash_password(PASSWORD),
                role=role,
                is_active=True,
            )
            db.add(user)
            action = "created"
        db.commit()
        print(f"{action} account: {EMAIL}  (role: {role.value})")
        print("They can now log in at the app's /login page.")
    finally:
        db.close()


if __name__ == "__main__":
    run()
