"""
Read-only diagnostic: does a login account exist, and in WHICH database?

Changes nothing. Run it from the `backend/` folder:
    .\\venv\\Scripts\\python.exe -m app.check_user

It reports the database host it connected to (no password shown) and whether
the account exists. Use it to tell these two cases apart:

  * "NOT FOUND"  -> the create_user script hasn't been run against this database.
  * "FOUND"      -> the account exists here; if login still fails, then this
                    database is NOT the one production uses (check that
                    backend/.env DATABASE_URL matches the backend's Vercel
                    DATABASE_URL, same Supabase project).
"""
import os
import re

from app.config import settings
from app.database import SessionLocal
from app import models

EMAIL = os.getenv("NEW_USER_EMAIL", "crdental007@gmail.com")


def run() -> None:
    url = settings.database_url
    m = re.search(r"@([^/]+)", url)
    host = m.group(1) if m else "unknown"
    user = re.search(r"//([^:]+):", url)
    print(f"Connected to db host : {host}")
    print(f"Connecting as        : {user.group(1) if user else 'unknown'}")

    db = SessionLocal()
    try:
        u = db.query(models.User).filter(models.User.email == EMAIL).first()
        if u:
            print(f"FOUND  {EMAIL}  role={u.role.value}  active={u.is_active}")
        else:
            print(f"NOT FOUND: {EMAIL} does not exist in this database.")
        total = db.query(models.User).count()
        print(f"Total user accounts in this database: {total}")
        emails = [e[0] for e in db.query(models.User.email).limit(10).all()]
        print("Existing accounts:", ", ".join(emails) if emails else "(none)")
    finally:
        db.close()


if __name__ == "__main__":
    run()
