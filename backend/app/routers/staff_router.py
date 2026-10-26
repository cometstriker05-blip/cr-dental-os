from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app import tenancy
from app import models, schemas
from app.auth import get_current_user, require_roles, password_problem, set_password

router = APIRouter(prefix="/api/staff", tags=["staff"])


def _get_staff(db: Session, user_id: str) -> models.User:
    user = db.query(models.User).filter(
        models.User.id == user_id, models.User.role != models.UserRole.PATIENT
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return user


def _active_admin_count(db: Session) -> int:
    return db.query(models.User).filter(
        models.User.role == models.UserRole.ADMIN, models.User.is_active == True
    ).count()


@router.get("/doctors", response_model=List[schemas.UserOut])
def list_doctors(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return (
        db.query(models.User)
        .filter(models.User.role == models.UserRole.DOCTOR, models.User.is_active == True)
        .order_by(models.User.name.asc())
        .all()
    )


@router.get("", response_model=List[schemas.UserOut])
def list_staff(
    role: Optional[models.UserRole] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    q = db.query(models.User).filter(models.User.role != models.UserRole.PATIENT)
    if role:
        q = q.filter(models.User.role == role)
    return q.order_by(models.User.is_active.desc(), models.User.name.asc()).all()


@router.patch("/{user_id}", response_model=schemas.UserOut)
def update_staff(
    user_id: str,
    payload: schemas.StaffUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    user = _get_staff(db, user_id)
    data = payload.model_dump(exclude_unset=True)
    if data.get("role") == models.UserRole.PATIENT:
        raise HTTPException(status_code=400, detail="Staff can't be given the patient role")
    if (
        "role" in data and data["role"] != models.UserRole.ADMIN
        and user.role == models.UserRole.ADMIN and user.is_active and _active_admin_count(db) <= 1
    ):
        raise HTTPException(status_code=400, detail="This is the only admin. Make someone else an admin first")
    if "name" in data and not (data["name"] or "").strip():
        raise HTTPException(status_code=400, detail="Name can't be empty")
    if "email" in data:
        if not data["email"]:
            raise HTTPException(status_code=400, detail="Email can't be empty")
        data["email"] = data["email"].strip().lower()
        taken = db.query(models.User).filter(
            func.lower(models.User.email) == data["email"], models.User.id != user.id
        ).first()
        if taken:
            raise HTTPException(status_code=400, detail="Another account already uses this email")
        if tenancy.email_in_use_elsewhere(data["email"], tenancy.current(db)):
            raise HTTPException(status_code=400, detail="This email already signs in to another clinic on Dental OS.")
    old_email = user.email
    for key, value in data.items():
        setattr(user, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    if "email" in data and data["email"] != (old_email or "").lower():
        tenancy.claim_email(user.email, tenancy.current(db))
        tenancy.release_email(old_email, tenancy.current(db))
    return user


@router.post("/{user_id}/reset-password", response_model=schemas.UserOut)
def admin_reset_password(
    user_id: str,
    payload: schemas.AdminResetPasswordRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """Sets a temporary password; the staff member must choose their own at next sign-in.
    Also clears any login lockout and signs them out of existing sessions."""
    user = _get_staff(db, user_id)
    problem = password_problem(payload.new_password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    set_password(user, payload.new_password, must_change=user.id != current_user.id)
    db.commit()
    return user


@router.patch("/{user_id}/deactivate")
def deactivate_staff(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    user = _get_staff(db, user_id)
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You can't deactivate your own account")
    if user.role == models.UserRole.ADMIN and user.is_active and _active_admin_count(db) <= 1:
        raise HTTPException(status_code=400, detail="This is the only active admin")
    user.is_active = False
    db.commit()
    return {"ok": True}


@router.patch("/{user_id}/reactivate")
def reactivate_staff(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    user = _get_staff(db, user_id)
    user.is_active = True
    user.failed_login_attempts = 0
    user.locked_until = None
    db.commit()
    return {"ok": True}
