from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.enrich import with_patient_names, doctor_names

router = APIRouter(prefix="/api/waitlist", tags=["waitlist"])


def _out(db: Session, entries: List[models.WaitlistEntry]) -> List[schemas.WaitlistEntryOut]:
    out = with_patient_names(db, entries, schemas.WaitlistEntryOut)
    names = doctor_names(db, (e.doctor_id for e in entries))
    for item in out:
        item.doctor_name = names.get(item.doctor_id)
    return out

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)


@router.post("", response_model=schemas.WaitlistEntryOut)
def add_to_waitlist(
    payload: schemas.WaitlistEntryCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    entry = models.WaitlistEntry(**payload.model_dump())
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return _out(db, [entry])[0]


@router.get("", response_model=List[schemas.WaitlistEntryOut])
def list_waitlist(
    status_filter: Optional[models.WaitlistStatus] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.WaitlistEntry)
    if status_filter:
        q = q.filter(models.WaitlistEntry.status == status_filter)
    else:
        q = q.filter(models.WaitlistEntry.status == models.WaitlistStatus.WAITING)
    return _out(db, q.order_by(models.WaitlistEntry.created_at.asc()).all())


@router.patch("/{entry_id}/status", response_model=schemas.WaitlistEntryOut)
def update_status(
    entry_id: str,
    status_value: models.WaitlistStatus,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    entry = db.query(models.WaitlistEntry).filter(models.WaitlistEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Waitlist entry not found")
    entry.status = status_value
    db.commit()
    db.refresh(entry)
    return _out(db, [entry])[0]
