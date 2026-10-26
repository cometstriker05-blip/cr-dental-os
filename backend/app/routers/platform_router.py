"""The Dental OS owner console: create, list, pause and repair clinics.

Owners (PlatformUser, in the control schema) are separate from every clinic's
staff, and their tokens carry scope=platform, which clinic endpoints refuse.
The first owner is created once with the PLATFORM_SETUP_TOKEN environment
variable; after that, setup is closed.
"""
import hmac
import os
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func

from app import models, tenancy
from app.auth import hash_password, password_problem, verify_password
from app.config import settings

router = APIRouter(prefix="/api/platform", tags=["platform"])
PLATFORM_TOKEN_HOURS = 12


class SetupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ClinicCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    admin_name: str = Field(min_length=1, max_length=100)
    admin_email: EmailStr
    slug: Optional[str] = Field(default=None, max_length=40)
    invoice_prefix: Optional[str] = Field(default=None, max_length=10)


class ClinicUpdate(BaseModel):
    status: Optional[models.TenantStatus] = None
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    invoice_prefix: Optional[str] = Field(default=None, max_length=10)


def _token(owner: models.PlatformUser) -> str:
    return jwt.encode({"sub": owner.id, "scope": "platform",
                       "exp": datetime.utcnow() + timedelta(hours=PLATFORM_TOKEN_HOURS)},
                      settings.secret_key, algorithm=settings.algorithm)


def current_owner(authorization: str = Header(default="")) -> models.PlatformUser:
    denied = HTTPException(status_code=401, detail="Sign in to the Dental OS owner console.")
    if not authorization.lower().startswith("bearer "):
        raise denied
    try:
        payload = jwt.decode(authorization[7:], settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        raise denied
    if payload.get("scope") != "platform":
        raise denied
    db = tenancy.control_session()
    try:
        owner = db.get(models.PlatformUser, payload.get("sub"))
    finally:
        db.close()
    if not owner:
        raise denied
    return owner


@router.get("/setup")
def setup_status():
    tenancy.ensure_control()
    db = tenancy.control_session()
    try:
        return {"open": db.query(models.PlatformUser).count() == 0 and bool(os.getenv("PLATFORM_SETUP_TOKEN"))}
    finally:
        db.close()


@router.post("/setup")
def setup(payload: SetupRequest, x_setup_token: str = Header(default="")):
    """Creates the first owner. Needs the PLATFORM_SETUP_TOKEN value; closed once an owner exists."""
    expected = os.getenv("PLATFORM_SETUP_TOKEN") or ""
    if not expected or not hmac.compare_digest(x_setup_token.encode(), expected.encode()):
        raise HTTPException(status_code=403, detail="Setup code is wrong or setup isn't enabled.")
    problem = password_problem(payload.password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    tenancy.ensure_control()
    db = tenancy.control_session()
    try:
        if db.query(models.PlatformUser).count():
            raise HTTPException(status_code=403, detail="Setup is already done. Sign in instead.")
        owner = models.PlatformUser(name=payload.name.strip(), email=payload.email.strip().lower(),
                                    hashed_password=hash_password(payload.password))
        db.add(owner)
        db.commit()
        return {"access_token": _token(owner), "owner": {"name": owner.name, "email": owner.email}}
    finally:
        db.close()


@router.post("/login")
def login(payload: LoginRequest):
    tenancy.ensure_control()
    db = tenancy.control_session()
    try:
        owner = db.query(models.PlatformUser).filter(
            func.lower(models.PlatformUser.email) == payload.email.strip().lower()).first()
        if not owner or not verify_password(payload.password, owner.hashed_password):
            raise HTTPException(status_code=401, detail="Incorrect email or password")
        owner.last_login_at = datetime.utcnow()
        db.commit()
        return {"access_token": _token(owner), "owner": {"name": owner.name, "email": owner.email}}
    finally:
        db.close()


def _clinic_row(t: tenancy.TenantInfo) -> dict:
    row = {"id": t.id, "slug": t.slug, "name": t.name, "status": t.status, "invoice_prefix": t.invoice_prefix,
           "first_clinic": t.schema is None}
    try:
        with tenancy.tenant_session(t) as db:
            row["staff"] = db.query(models.User).filter(models.User.is_active == True).count()  # noqa: E712
            row["patients"] = db.query(models.Patient).count()
            month = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            row["appointments_this_month"] = db.query(models.Appointment).filter(models.Appointment.start_time >= month).count()
            try:
                row["ai_cost_this_month_usd"] = round(float(db.query(func.coalesce(func.sum(models.AiUsage.cost_usd), 0.0))
                                                            .filter(models.AiUsage.created_at >= month).scalar() or 0), 4)
            except Exception:
                db.rollback()
                row["ai_cost_this_month_usd"] = 0.0
            admin = db.query(models.User).filter(models.User.role == models.UserRole.ADMIN).order_by(models.User.created_at).first()
            row["admin_email"] = admin.email if admin else None
    except Exception as e:
        row["error"] = f"{type(e).__name__}"
    return row


@router.get("/clinics")
def clinics(owner: models.PlatformUser = Depends(current_owner)):
    tenancy.reset_cache()
    return [_clinic_row(t) for t in sorted(tenancy.all_tenants(), key=lambda t: t.name.lower())]


@router.post("/clinics")
def create_clinic(payload: ClinicCreate, owner: models.PlatformUser = Depends(current_owner)):
    try:
        out = tenancy.create_tenant(payload.name, payload.admin_name, payload.admin_email,
                                    slug=payload.slug, invoice_prefix=payload.invoice_prefix)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"clinic": _clinic_row(out["tenant"]), "admin_email": out["admin_email"],
            "temporary_password": out["temporary_password"]}


@router.patch("/clinics/{clinic_id}")
def update_clinic(clinic_id: str, payload: ClinicUpdate, owner: models.PlatformUser = Depends(current_owner)):
    db = tenancy.control_session()
    try:
        t = db.get(models.Tenant, clinic_id)
        if not t:
            raise HTTPException(status_code=404, detail="Clinic not found")
        if payload.status is not None:
            t.status = payload.status
        if payload.name:
            t.name = payload.name.strip()
        if payload.invoice_prefix is not None:
            t.invoice_prefix = payload.invoice_prefix.strip().upper() or None
        db.commit()
    finally:
        db.close()
    tenancy.reset_cache()
    return _clinic_row(tenancy.by_id(clinic_id))


@router.post("/repair")
def repair_all(owner: models.PlatformUser = Depends(current_owner)):
    """Applies the schema fixes to every clinic (after a release that adds columns)."""
    from app.schema_repair import repair
    return {t.slug: repair(t.schema) for t in tenancy.all_tenants()}
