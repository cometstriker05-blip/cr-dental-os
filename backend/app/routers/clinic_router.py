from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles

router = APIRouter(prefix="/api/clinic", tags=["clinic"])

# What a fresh install shows until an admin fills in Settings -> Clinic profile.
DEFAULTS = dict(
    clinic_name="CR Dental Care",
    tagline="Oral & Maxillofacial Prosthodontics & Implantology",
    address="Alapakkam · Nolambur, Chennai",
    phone="+91 98416 30787",
    website="www.crdentalcare.in",
    lead_doctor="Dr. C. Vijai Krishnan, MDS",
)


def get_profile(db: Session) -> models.ClinicProfile:
    profile = db.query(models.ClinicProfile).first()
    if not profile:
        profile = models.ClinicProfile(**DEFAULTS)
        db.add(profile)
        db.commit()
    return profile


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
