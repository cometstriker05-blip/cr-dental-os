from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import require_roles, get_current_user

router = APIRouter(prefix="/api/clinical-notes", tags=["clinical-notes"])


@router.post("", response_model=schemas.ClinicalNoteOut)
def create_note(
    payload: schemas.ClinicalNoteCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    note = models.ClinicalNote(**payload.model_dump(), doctor_id=current_user.id)
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.get("/patient/{patient_id}", response_model=List[schemas.ClinicalNoteOut])
def list_notes(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return (
        db.query(models.ClinicalNote)
        .filter(models.ClinicalNote.patient_id == patient_id)
        .order_by(models.ClinicalNote.created_at.desc())
        .all()
    )
