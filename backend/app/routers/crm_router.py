from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/crm", tags=["crm"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)


# ---------- Recall campaigns ----------
@router.post("/campaigns", response_model=schemas.RecallCampaignOut)
def create_campaign(
    payload: schemas.RecallCampaignCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    campaign = models.RecallCampaign(
        name=payload.name, description=payload.description, target_criteria=payload.target_criteria
    )
    for pid in payload.patient_ids:
        campaign.targets.append(models.RecallCampaignTarget(patient_id=pid))
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    return campaign


@router.get("/campaigns", response_model=List[schemas.RecallCampaignOut])
def list_campaigns(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.RecallCampaign).order_by(models.RecallCampaign.created_at.desc()).all()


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
    db.refresh(campaign)
    return campaign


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
    db.refresh(referral)
    return referral


@router.get("/referrals", response_model=List[schemas.ReferralOut])
def list_referrals(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.Referral).order_by(models.Referral.created_at.desc()).all()


@router.post("/referrals/{referral_id}/convert", response_model=schemas.ReferralOut)
def convert_referral(
    referral_id: str,
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    referral = db.query(models.Referral).filter(models.Referral.id == referral_id).first()
    if not referral:
        raise HTTPException(status_code=404, detail="Referral not found")
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    referral.converted = True
    referral.converted_patient_id = patient_id
    db.commit()
    db.refresh(referral)
    return referral
