from typing import List, Optional
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_today
from app.enrich import doctor_names

router = APIRouter(prefix="/api/hr", tags=["hr"])


# ---------- Attendance ----------
ATTENDANCE_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)


@router.post("/attendance", response_model=schemas.AttendanceOut)
def record_attendance(
    payload: schemas.AttendanceCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*ATTENDANCE_ROLES)),
):
    """Marks (or corrects) one person's attendance for a day."""
    record = db.query(models.Attendance).filter(
        models.Attendance.user_id == payload.user_id, models.Attendance.date == payload.date
    ).first()
    if record:
        for k, v in payload.model_dump(exclude={"user_id", "date"}, exclude_unset=True).items():
            setattr(record, k, v)
    else:
        record = models.Attendance(**payload.model_dump())
        db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/roster")
def roster(
    day: Optional[date] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Active staff with their status for `day` and totals for that month."""
    day = day or clinic_today()
    month_start = day.replace(day=1)
    staff = db.query(models.User).filter(
        models.User.is_active == True, models.User.role != models.UserRole.PATIENT
    ).order_by(models.User.role, models.User.name).all()
    records = db.query(models.Attendance).filter(
        models.Attendance.date >= month_start, models.Attendance.date <= day
    ).all()
    approved_leave = db.query(models.LeaveRequest).filter(
        models.LeaveRequest.status == models.LeaveStatus.APPROVED,
        models.LeaveRequest.start_date <= day, models.LeaveRequest.end_date >= day,
    ).all()
    on_leave = {l.user_id for l in approved_leave}
    rows = []
    for u in staff:
        mine = [r for r in records if r.user_id == u.id]
        today_rec = next((r for r in mine if r.date == day), None)
        count = lambda st: sum(1 for r in mine if r.status == st)
        rows.append({
            "user_id": u.id, "name": u.name, "role": u.role.value,
            "status": today_rec.status.value if today_rec else ("on_leave" if u.id in on_leave else None),
            "month": {
                "present": count(models.AttendanceStatus.PRESENT),
                "half_day": count(models.AttendanceStatus.HALF_DAY),
                "absent": count(models.AttendanceStatus.ABSENT),
                "on_leave": count(models.AttendanceStatus.ON_LEAVE),
            },
        })
    return {"day": day.isoformat(), "staff": rows}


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
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="Leave can't end before it starts")
    leave = models.LeaveRequest(**payload.model_dump(), user_id=current_user.id)
    db.add(leave)
    db.commit()
    db.refresh(leave)
    return _leave_out(db, [leave])[0]


@router.get("/leave", response_model=List[schemas.LeaveRequestOut])
def list_leave(
    user_id: Optional[str] = None,
    status_filter: Optional[models.LeaveStatus] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.LeaveRequest)
    if current_user.role != models.UserRole.ADMIN:
        q = q.filter(models.LeaveRequest.user_id == current_user.id)  # staff see their own
    elif user_id:
        q = q.filter(models.LeaveRequest.user_id == user_id)
    if status_filter:
        q = q.filter(models.LeaveRequest.status == status_filter)
    return _leave_out(db, q.order_by(models.LeaveRequest.created_at.desc()).limit(200).all())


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
    return _leave_out(db, [leave])[0]


def _leave_out(db: Session, leaves):
    names = doctor_names(db, (l.user_id for l in leaves))
    out = []
    for l in leaves:
        item = schemas.LeaveRequestOut.model_validate(l)
        item.user_name = names.get(l.user_id)
        out.append(item)
    return out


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
