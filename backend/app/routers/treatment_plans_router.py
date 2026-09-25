from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.routers.billing_router import _generate_invoice_number, _recalc_invoice, _out

router = APIRouter(prefix="/api/treatment-plans", tags=["treatment-plans"])

CLINICAL_ROLES = (models.UserRole.ADMIN, models.UserRole.DOCTOR)
# Converting a plan to a bill is a front-desk/billing action too.
BILLING_ROLES = (models.UserRole.ADMIN, models.UserRole.DOCTOR, models.UserRole.RECEPTIONIST)


@router.post("", response_model=schemas.TreatmentPlanOut)
def create_plan(
    payload: schemas.TreatmentPlanCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*CLINICAL_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    plan = models.TreatmentPlan(
        patient_id=payload.patient_id,
        title=payload.title,
        notes=payload.notes,
        created_by=current_user.id,
    )
    for item in payload.items:
        data = item.model_dump(exclude_none=True)
        plan.items.append(models.TreatmentPlanItem(**data))

    db.add(plan)
    db.commit()
    return plan


@router.get("", response_model=List[schemas.TreatmentPlanOut])
def list_plans(
    patient_id: Optional[str] = None,
    status_filter: Optional[models.TreatmentPlanStatus] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.TreatmentPlan)
    if patient_id:
        q = q.filter(models.TreatmentPlan.patient_id == patient_id)
    if status_filter:
        q = q.filter(models.TreatmentPlan.status == status_filter)
    return q.order_by(models.TreatmentPlan.created_at.desc()).all()


@router.get("/{plan_id}", response_model=schemas.TreatmentPlanOut)
def get_plan(
    plan_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    plan = db.query(models.TreatmentPlan).filter(models.TreatmentPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Treatment plan not found")
    return plan


@router.patch("/{plan_id}", response_model=schemas.TreatmentPlanOut)
def update_plan(
    plan_id: str,
    payload: schemas.TreatmentPlanUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*CLINICAL_ROLES)),
):
    plan = db.query(models.TreatmentPlan).filter(models.TreatmentPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Treatment plan not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(plan, field, value)
    # The patient accepting the plan accepts everything still on the table —
    # otherwise the plan can't be billed until each line is ticked by hand.
    if payload.status == models.TreatmentPlanStatus.ACCEPTED:
        for item in plan.items:
            if item.status == models.TreatmentPlanItemStatus.PROPOSED:
                item.status = models.TreatmentPlanItemStatus.ACCEPTED
    db.commit()
    return plan


@router.post("/{plan_id}/items", response_model=schemas.TreatmentPlanOut)
def add_item(
    plan_id: str,
    payload: schemas.TreatmentPlanItemCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*CLINICAL_ROLES)),
):
    plan = db.query(models.TreatmentPlan).filter(models.TreatmentPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Treatment plan not found")
    plan.items.append(models.TreatmentPlanItem(**payload.model_dump(exclude_none=True)))
    db.commit()
    return plan


@router.patch("/items/{item_id}", response_model=schemas.TreatmentPlanItemOut)
def update_item(
    item_id: str,
    payload: schemas.TreatmentPlanItemUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*CLINICAL_ROLES)),
):
    item = db.query(models.TreatmentPlanItem).filter(models.TreatmentPlanItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Treatment plan item not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.commit()
    return item


@router.delete("/items/{item_id}")
def delete_item(
    item_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*CLINICAL_ROLES)),
):
    item = db.query(models.TreatmentPlanItem).filter(models.TreatmentPlanItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Treatment plan item not found")
    db.delete(item)
    db.commit()
    return {"ok": True}


@router.post("/{plan_id}/convert-to-invoice", response_model=schemas.InvoiceOut)
def convert_to_invoice(
    plan_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*BILLING_ROLES)),
):
    """
    Turns the accepted (or completed) line items of a plan into a real invoice.
    Idempotent guard: a plan already linked to an invoice can't be billed twice.
    """
    plan = db.query(models.TreatmentPlan).filter(models.TreatmentPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Treatment plan not found")
    if plan.invoice_id:
        raise HTTPException(status_code=400, detail="This plan has already been converted to an invoice")

    billable = [
        it for it in plan.items
        if it.status in (models.TreatmentPlanItemStatus.ACCEPTED, models.TreatmentPlanItemStatus.DONE)
    ]
    if not billable:
        raise HTTPException(
            status_code=400,
            detail="No accepted items to bill. Mark at least one item as accepted first.",
        )

    invoice = models.Invoice(
        invoice_number=_generate_invoice_number(db),
        patient_id=plan.patient_id,
        branch_id=db.query(models.Patient.branch_id).filter(models.Patient.id == plan.patient_id).scalar(),
        status=models.InvoiceStatus.UNPAID,
        notes=f"From treatment plan: {plan.title}",
        created_by=current_user.id,
    )
    for it in billable:
        invoice.items.append(models.InvoiceItem(
            description=f"{it.description} (tooth {it.tooth_number})" if it.tooth_number else it.description,
            quantity=1,
            unit_price=it.cost,
            tax_percent=0.0,
        ))
    db.add(invoice)
    db.flush()
    _recalc_invoice(invoice)

    plan.invoice_id = invoice.id
    plan.status = models.TreatmentPlanStatus.IN_PROGRESS
    db.commit()
    return _out(db, [invoice])[0]
