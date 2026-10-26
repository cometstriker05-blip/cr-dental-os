from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/clinic", tags=["clinic"])

# What a fresh install shows until an admin fills in Settings -> Letterhead.
# Dental OS is one product for many clinics: nothing clinic-specific here.
DEFAULTS = dict(clinic_name="Your clinic")


def get_profile(db: Session) -> models.ClinicProfile:
    profile = db.query(models.ClinicProfile).first()
    if not profile:
        profile = models.ClinicProfile(**DEFAULTS)
        db.add(profile)
        db.commit()
    return profile


@router.get("/public")
def public_profile(db: Session = Depends(get_db)):
    """The few letterhead details the sign-in page shows, before anyone signs in."""
    p = get_profile(db)
    return {"clinic_name": p.clinic_name, "tagline": p.tagline, "lead_doctor": p.lead_doctor, "address": p.address}


@router.get("", response_model=schemas.ClinicProfileOut)
def read_profile(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return get_profile(db)


@router.put("", response_model=schemas.ClinicProfileOut)
def update_profile(
    payload: schemas.ClinicProfileBase,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    profile = get_profile(db)
    # Only the fields sent are changed: the letterhead form and the fee list save separately.
    for key, value in payload.model_dump(exclude_unset=True).items():
        if key == "fee_schedule" and value is not None:
            seen, fees = set(), []
            for item in value:
                name = item["name"].strip()
                if name and name.lower() not in seen:
                    seen.add(name.lower())
                    fees.append({"name": name, "price": round(float(item["price"]), 2)})
            value = fees
        setattr(profile, key, value.strip() if isinstance(value, str) else value)
    if not profile.clinic_name:
        profile.clinic_name = DEFAULTS["clinic_name"]
    profile.updated_by = current_user.id
    db.commit()
    return profile
