"""
Run once to create the first admin user:
    python -m app.seed
"""
from app.database import SessionLocal, Base, engine
from app import models
from app.auth import hash_password

Base.metadata.create_all(bind=engine)


def run():
    db = SessionLocal()
    existing = db.query(models.User).filter(models.User.role == models.UserRole.ADMIN).first()
    if existing:
        print(f'Admin already exists: {existing.email}')
        return

    admin = models.User(
        name="Clinic Admin",
        email="admin@dentalclinicos.com",
        hashed_password=hash_password("ChangeMe123!"),
        role=models.UserRole.ADMIN,
    )
    db.add(admin)
    db.commit()
    print("Created admin user -> email: admin@dentalclinicos.com | password: ChangeMe123!")
    print("CHANGE THIS PASSWORD IMMEDIATELY AFTER FIRST LOGIN.")


if __name__ == "__main__":
    run()
