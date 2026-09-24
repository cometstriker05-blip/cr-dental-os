from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import utc_now
from app.enrich import with_patient_names, doctor_names

router = APIRouter(prefix="/api/lab-cases", tags=["lab"])

# Front desk usually dispatches and receives lab work, so they can track it too.
LAB_ROLES = (models.UserRole.ADMIN, models.UserRole.DOCTOR, models.UserRole.RECEPTIONIST)


def _out(db: Session, cases: List[models.LabCase]) -> List[schemas.LabCaseOut]:
    out = with_patient_names(db, cases, schemas.LabCaseOut)
    names = doctor_names(db, (c.doctor_id for c in cases))
    for item in out:
        item.doctor_name = names.get(item.doctor_id)
    return out


@router.post("", response_model=schemas.LabCaseOut)
def create_case(
    payload: schemas.LabCaseCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*LAB_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    case = models.LabCase(**payload.model_dump())
    db.add(case)
    db.commit()
    db.refresh(case)
    return _out(db, [case])[0]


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
    return _out(db, q.order_by(models.LabCase.submitted_at.desc()).limit(500).all())


@router.patch("/{case_id}", response_model=schemas.LabCaseOut)
def update_case(
    case_id: str,
    payload: schemas.LabCaseUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*LAB_ROLES)),
):
    case = db.query(models.LabCase).filter(models.LabCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Lab case not found")

    data = payload.model_dump(exclude_unset=True)
    if data.get("status") == models.LabCaseStatus.DELIVERED and not case.delivered_at:
        case.delivered_at = utc_now()

    for field, value in data.items():
        setattr(case, field, value)

    db.commit()
    db.refresh(case)
    return _out(db, [case])[0]
