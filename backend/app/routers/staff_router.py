from typing import List, Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/staff", tags=["staff"])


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
    return q.order_by(models.User.name.asc()).all()


@router.patch("/{user_id}/deactivate")
def deactivate_staff(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        return {"ok": False, "detail": "User not found"}
    user.is_active = False
    db.commit()
    return {"ok": True}
