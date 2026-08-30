from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/branches", tags=["branches"])


def _branch_stats(db: Session, branch_id: str) -> schemas.BranchStats:
    patients = db.query(models.Patient).filter(models.Patient.branch_id == branch_id).count()
    staff = (
        db.query(models.User)
        .filter(models.User.branch_id == branch_id, models.User.is_active == True)
        .count()
    )
    doctors = (
        db.query(models.User)
        .filter(
            models.User.branch_id == branch_id,
            models.User.role == models.UserRole.DOCTOR,
            models.User.is_active == True,
        )
        .count()
    )
    chairs = db.query(models.Chair).filter(models.Chair.branch_id == branch_id).count()

    branch_invoices = db.query(models.Invoice).filter(models.Invoice.branch_id == branch_id).all()
    revenue_collected = round(sum(i.amount_paid for i in branch_invoices), 2)
    # Clamped per invoice: an overpaid one must not cancel out what other
    # patients still genuinely owe.
    outstanding = round(
        sum(
            max(0.0, i.total - i.amount_paid)
            for i in branch_invoices
            if i.status in (models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID)
        ),
        2,
    )
    return schemas.BranchStats(
        patients=patients,
        staff=staff,
        doctors=doctors,
        chairs=chairs,
        revenue_collected=revenue_collected,
        outstanding=outstanding,
    )


def _unset_other_hq(db: Session, keep_id: str) -> None:
    """Enforce a single headquarters — clear the flag on every other branch."""
    db.query(models.Branch).filter(
        models.Branch.id != keep_id, models.Branch.is_headquarters == True
    ).update({models.Branch.is_headquarters: False})


@router.post("", response_model=schemas.BranchOut)
def create_branch(
    payload: schemas.BranchCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    branch = models.Branch(**payload.model_dump(exclude_none=True))
    db.add(branch)
    db.flush()
    if branch.is_headquarters:
        _unset_other_hq(db, branch.id)
    db.commit()
    db.refresh(branch)
    return branch


@router.get("", response_model=List[schemas.BranchWithStats])
def list_branches(
    include_inactive: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Branch)
    if not include_inactive:
        q = q.filter(models.Branch.is_active == True)
    branches = q.order_by(models.Branch.created_at.asc()).all()
    return [
        schemas.BranchWithStats(
            **schemas.BranchOut.model_validate(b).model_dump(),
            stats=_branch_stats(db, b.id),
        )
        for b in branches
    ]


@router.get("/overview", response_model=schemas.BranchOverview)
def branches_overview(
    db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)
):
    total = db.query(models.Branch).count()
    active = db.query(models.Branch).filter(models.Branch.is_active == True).count()
    assigned = db.query(models.Patient).filter(models.Patient.branch_id.isnot(None)).count()
    unassigned = db.query(models.Patient).filter(models.Patient.branch_id.is_(None)).count()
    chairs = db.query(models.Chair).count()
    staff = db.query(models.User).filter(models.User.is_active == True).count()
    return schemas.BranchOverview(
        total_branches=total,
        active_branches=active,
        assigned_patients=assigned,
        unassigned_patients=unassigned,
        total_chairs=chairs,
        total_staff=staff,
    )


@router.get("/{branch_id}/stats", response_model=schemas.BranchStats)
def branch_stats(
    branch_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    branch = db.query(models.Branch).filter(models.Branch.id == branch_id).first()
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    return _branch_stats(db, branch_id)


@router.patch("/{branch_id}", response_model=schemas.BranchOut)
def update_branch(
    branch_id: str,
    payload: schemas.BranchUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    branch = db.query(models.Branch).filter(models.Branch.id == branch_id).first()
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(branch, field, value)
    db.flush()
    if branch.is_headquarters:
        _unset_other_hq(db, branch.id)
    db.commit()
    db.refresh(branch)
    return branch


@router.post("/{branch_id}/set-headquarters", response_model=schemas.BranchOut)
def set_headquarters(
    branch_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    branch = db.query(models.Branch).filter(models.Branch.id == branch_id).first()
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    branch.is_headquarters = True
    db.flush()
    _unset_other_hq(db, branch.id)
    db.commit()
    db.refresh(branch)
    return branch


@router.post("/{branch_id}/toggle", response_model=schemas.BranchOut)
def toggle_branch(
    branch_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    branch = db.query(models.Branch).filter(models.Branch.id == branch_id).first()
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    branch.is_active = not branch.is_active
    db.commit()
    db.refresh(branch)
    return branch
