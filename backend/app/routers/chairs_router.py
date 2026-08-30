from typing import List

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from pydantic import BaseModel

router = APIRouter(prefix="/api/chairs", tags=["chairs"])


class ChairCreate(BaseModel):
    name: str
    room: str | None = None


class ChairOut(BaseModel):
    id: str
    name: str
    room: str | None = None
    is_active: bool

    class Config:
        from_attributes = True


@router.post("", response_model=ChairOut)
def create_chair(
    payload: ChairCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    chair = models.Chair(**payload.model_dump())
    db.add(chair)
    db.commit()
    db.refresh(chair)
    return chair


@router.get("", response_model=List[ChairOut])
def list_chairs(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.Chair).filter(models.Chair.is_active == True).all()
