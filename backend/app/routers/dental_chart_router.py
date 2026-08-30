from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/dental-chart", tags=["dental-chart"])


@router.post("", response_model=schemas.DentalChartEntryOut)
def add_chart_entry(
    payload: schemas.DentalChartEntryCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    entry = models.DentalChartEntry(**payload.model_dump(), recorded_by=current_user.id)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


@router.get("/patient/{patient_id}", response_model=List[schemas.DentalChartEntryOut])
def get_patient_chart(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return (
        db.query(models.DentalChartEntry)
        .filter(models.DentalChartEntry.patient_id == patient_id)
        .order_by(models.DentalChartEntry.tooth_number.asc())
        .all()
    )


@router.delete("/{entry_id}")
def delete_chart_entry(
    entry_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR)),
):
    entry = db.query(models.DentalChartEntry).filter(models.DentalChartEntry.id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Chart entry not found")
    db.delete(entry)
    db.commit()
    return {"ok": True}
