"""
Create (or reset) a login account. Use this to make the trial admin account.

Run it from the `backend/` folder with your PRODUCTION database URL and the
password you choose. Safe to re-run — if the email already exists it just
updates the password/role and re-activates it.

PowerShell (Windows):
    cd backend
    venv\\Scripts\\activate
    $env:DATABASE_URL   = "<your production Supabase URL, direct port 5432>"
    $env:NEW_USER_EMAIL = "owner@example.com"
    $env:NEW_USER_PASSWORD = "choose-a-strong-password"
    $env:NEW_USER_NAME  = "Clinic Admin"
    $env:NEW_USER_ROLE  = "admin"
    python -m app.create_user

bash:
    NEW_USER_EMAIL=owner@example.com NEW_USER_PASSWORD='...' \\
    NEW_USER_NAME='Clinic Admin' NEW_USER_ROLE=admin \\
    DATABASE_URL='...' python -m app.create_user
"""
import os

from app.database import SessionLocal
from app import models
from app.auth import hash_password, password_problem, set_password

EMAIL = os.getenv("NEW_USER_EMAIL", "")
# No default: a password committed to the repo is a password everyone with
# repo access knows.
PASSWORD = os.getenv("NEW_USER_PASSWORD", "")
NAME = os.getenv("NEW_USER_NAME", "Clinic Admin")
ROLE = os.getenv("NEW_USER_ROLE", "admin")


def run() -> None:
    if not EMAIL or not PASSWORD:
        raise SystemExit("Set NEW_USER_EMAIL and NEW_USER_PASSWORD for this account.")
    problem = password_problem(PASSWORD)
    if problem:
        raise SystemExit(problem)
    try:
        role = models.UserRole(ROLE)
    except ValueError:
        valid = ", ".join(r.value for r in models.UserRole)
        raise SystemExit(f"NEW_USER_ROLE '{ROLE}' is invalid. Use one of: {valid}")

    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.email == EMAIL).first()
        if user:
            set_password(user, PASSWORD)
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
