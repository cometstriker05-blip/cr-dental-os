from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/lab-cases", tags=["lab"])


@router.post("", response_model=schemas.LabCaseOut)
def create_case(
    payload: schemas.LabCaseCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    case = models.LabCase(**payload.model_dump())
    db.add(case)
    db.commit()
    db.refresh(case)
    return case


@router.get("", response_model=List[schemas.LabCaseOut])
def list_cases(
    status_filter: Optional[models.LabCaseStatus] = None,
    patient_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.LabCase)
    if status_filter:
        q = q.filter(models.LabCase.status == status_filter)
    if patient_id:
        q = q.filter(models.LabCase.patient_id == patient_id)
    return q.order_by(models.LabCase.submitted_at.desc()).all()


@router.patch("/{case_id}", response_model=schemas.LabCaseOut)
def update_case(
    case_id: str,
    payload: schemas.LabCaseUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)),
):
    case = db.query(models.LabCase).filter(models.LabCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Lab case not found")

    data = payload.model_dump(exclude_unset=True)
    if data.get("status") == models.LabCaseStatus.DELIVERED:
        from datetime import datetime
        case.delivered_at = datetime.utcnow()

    for field, value in data.items():
        setattr(case, field, value)

    db.commit()
    db.refresh(case)
    return case
