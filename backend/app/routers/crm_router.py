from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.enrich import with_patient_names

router = APIRouter(prefix="/api/crm", tags=["crm"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)


# ---------- Recall campaigns ----------
@router.post("/campaigns", response_model=schemas.RecallCampaignOut)
def create_campaign(
    payload: schemas.RecallCampaignCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    patient_ids = list(dict.fromkeys(payload.patient_ids))
    criteria = payload.target_criteria
    if payload.due_months:
        # Everyone whose last visit is older than N months and who has nothing booked.
        from app.routers.reminders_router import recall_due
        due = recall_due(months=payload.due_months, db=db, current_user=current_user)
        patient_ids = list(dict.fromkeys(patient_ids + [d.patient_id for d in due]))
        criteria = criteria or f"No visit in {payload.due_months} months"
    if not patient_ids:
        raise HTTPException(status_code=400, detail="No patients selected for this campaign")
    campaign = models.RecallCampaign(
        name=payload.name, description=payload.description, target_criteria=criteria
    )
    for pid in patient_ids:
        campaign.targets.append(models.RecallCampaignTarget(patient_id=pid))
    db.add(campaign)
    db.commit()
    return _campaign_out(campaign)


def _campaign_out(c: models.RecallCampaign) -> schemas.RecallCampaignOut:
    item = schemas.RecallCampaignOut.model_validate(c)
    item.target_count = len(c.targets)
    item.contacted_count = sum(1 for t in c.targets if t.contacted)
    return item


@router.get("/campaigns", response_model=List[schemas.RecallCampaignOut])
def list_campaigns(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return [_campaign_out(c) for c in db.query(models.RecallCampaign).order_by(models.RecallCampaign.created_at.desc()).all()]


@router.post("/campaigns/{campaign_id}/activate", response_model=schemas.RecallCampaignOut)
def activate_campaign(
    campaign_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    campaign = db.query(models.RecallCampaign).filter(models.RecallCampaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    campaign.status = models.RecallCampaignStatus.ACTIVE
    db.commit()
    return _campaign_out(campaign)


# ---------- Referrals ----------
@router.post("/referrals", response_model=schemas.ReferralOut)
def create_referral(
    payload: schemas.ReferralCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    referral = models.Referral(**payload.model_dump())
    db.add(referral)
    db.commit()
    return with_patient_names(db, [referral], schemas.ReferralOut, id_attr="referring_patient_id",
                              name_field="referring_patient_name")[0]


@router.get("/referrals", response_model=List[schemas.ReferralOut])
def list_referrals(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    rows = db.query(models.Referral).order_by(models.Referral.created_at.desc()).all()
    return with_patient_names(db, rows, schemas.ReferralOut, id_attr="referring_patient_id",
                              name_field="referring_patient_name")


@router.post("/referrals/{referral_id}/convert", response_model=schemas.ReferralOut)
def convert_referral(
    referral_id: str,
    patient_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    """Marks a referral as joined. Without a patient_id, links the existing patient
    with the referred phone number, or registers them — one click at the desk."""
    referral = db.query(models.Referral).filter(models.Referral.id == referral_id).first()
    if not referral:
        raise HTTPException(status_code=404, detail="Referral not found")
    if patient_id:
        patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient not found")
    else:
        phone = "".join(ch for ch in (referral.referred_phone or "") if ch.isdigit())[-10:]
        if not phone:
            raise HTTPException(status_code=400, detail="Add the referred person's phone number to register them")
        patient = db.query(models.Patient).filter(models.Patient.phone == phone).first()
        if not patient:
            patient = models.Patient(full_name=referral.referred_name.strip(), phone=phone,
                                     chief_complaint="Referred by a patient")
            db.add(patient)
            db.flush()
    referral.converted = True
    referral.converted_patient_id = patient.id
    db.commit()
    return with_patient_names(db, [referral], schemas.ReferralOut, id_attr="referring_patient_id",
                              name_field="referring_patient_name")[0]
