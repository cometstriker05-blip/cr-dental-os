from typing import List, Optional
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/hr", tags=["hr"])


# ---------- Attendance ----------
@router.post("/attendance", response_model=schemas.AttendanceOut)
def record_attendance(
    payload: schemas.AttendanceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    existing = db.query(models.Attendance).filter(
        models.Attendance.user_id == payload.user_id, models.Attendance.date == payload.date
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="Attendance already recorded for this user on this date")

    record = models.Attendance(**payload.model_dump())
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/attendance", response_model=List[schemas.AttendanceOut])
def list_attendance(
    user_id: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Attendance)
    if user_id:
        q = q.filter(models.Attendance.user_id == user_id)
    if date_from:
        q = q.filter(models.Attendance.date >= date_from)
    if date_to:
        q = q.filter(models.Attendance.date <= date_to)
    return q.order_by(models.Attendance.date.desc()).all()


# ---------- Leave ----------
@router.post("/leave", response_model=schemas.LeaveRequestOut)
def request_leave(
    payload: schemas.LeaveRequestCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    leave = models.LeaveRequest(**payload.model_dump(), user_id=current_user.id)
    db.add(leave)
    db.commit()
    db.refresh(leave)
    return leave


@router.get("/leave", response_model=List[schemas.LeaveRequestOut])
def list_leave(
    user_id: Optional[str] = None,
    status_filter: Optional[models.LeaveStatus] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.LeaveRequest)
    if user_id:
        q = q.filter(models.LeaveRequest.user_id == user_id)
    if status_filter:
        q = q.filter(models.LeaveRequest.status == status_filter)
    return q.order_by(models.LeaveRequest.created_at.desc()).all()


@router.patch("/leave/{leave_id}", response_model=schemas.LeaveRequestOut)
def review_leave(
    leave_id: str,
    status_value: models.LeaveStatus,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    leave = db.query(models.LeaveRequest).filter(models.LeaveRequest.id == leave_id).first()
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found")
    leave.status = status_value
    leave.reviewed_by = current_user.id
    db.commit()
    db.refresh(leave)
    return leave


# ---------- Shifts ----------
@router.post("/shifts", response_model=schemas.ShiftAssignmentOut)
def create_shift(
    payload: schemas.ShiftAssignmentCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    shift = models.ShiftAssignment(**payload.model_dump())
    db.add(shift)
    db.commit()
    db.refresh(shift)
    return shift


@router.get("/shifts", response_model=List[schemas.ShiftAssignmentOut])
def list_shifts(
    user_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.ShiftAssignment)
    if user_id:
        q = q.filter(models.ShiftAssignment.user_id == user_id)
    return q.all()
