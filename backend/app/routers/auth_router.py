import logging
import os
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app import tenancy
from app import models, schemas
from app.auth import (
    verify_password, hash_password, create_access_token, get_current_user, require_roles,
    password_problem, set_password, create_reset_token, user_from_reset_token, reset_token_tenant,
    MAX_FAILED_LOGINS, LOCKOUT_MINUTES, RESET_TOKEN_MINUTES,
)
from app.notifications import send_email, NotificationError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _reset_link_base(request: Request) -> str:
    """
    Where reset links point. APP_URL wins; otherwise the request's Origin is used
    only if it's one of the configured CORS origins. Never trust Origin blindly —
    an attacker could otherwise get a genuine reset token emailed inside a link to
    their own site.
    """
    app_url = (os.getenv("APP_URL") or "").strip().rstrip("/")
    if app_url:
        return app_url
    allowed = {o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()}
    origin = (request.headers.get("origin") or "").rstrip("/")
    return origin if origin in allowed else ""


def _issue_token(user: models.User, db: Session) -> schemas.Token:
    tenant = tenancy.current(db)
    claims = {"sub": user.id, "role": user.role.value}
    if tenant is not None:
        claims["tid"] = tenant.id  # which clinic's tables this session reads (app.tenancy)
    clinic = schemas.ClinicRef(slug=tenant.slug, name=tenant.name) if tenant is not None else None
    return schemas.Token(access_token=create_access_token(claims), user=user, clinic=clinic)


def _clinic_session_for_email(email: str, db: Session):
    """Sign-in happens before anyone is known: the email decides the clinic.
    Emails not in the directory yet (older installs) belong to the default clinic."""
    tenant = tenancy.for_email(email) or tenancy.default()
    if tenancy.current(db) and tenancy.current(db).id == tenant.id:
        return db, False
    return tenancy.session_for(tenant), True


@router.post("/register", response_model=schemas.UserOut)
def register(
    payload: schemas.UserCreate,
    db: Session = Depends(get_db),
    # Only an admin can create staff accounts. First admin must be seeded (see seed.py).
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    existing = db.query(models.User).filter(func.lower(models.User.email) == payload.email.strip().lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    if tenancy.email_in_use_elsewhere(payload.email, tenancy.current(db)):
        raise HTTPException(status_code=400, detail="This email already signs in to another clinic on Dental OS.")
    problem = password_problem(payload.password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    user = models.User(
        name=payload.name,
        email=payload.email.strip().lower(),
        phone=payload.phone,
        hashed_password=hash_password(payload.password),
        role=payload.role,
        specialization=payload.specialization,
        qualification=payload.qualification,
        registration_number=payload.registration_number,
        # The admin chose this password, so the staff member picks their own
        # on first sign-in.
        must_change_password=True,
    )
    db.add(user)
    db.commit()
    tenancy.claim_email(user.email, tenancy.current(db))
    return user


@router.post("/login", response_model=schemas.Token)
def login(payload: schemas.LoginRequest, request_db: Session = Depends(get_db)):
    db, opened = _clinic_session_for_email(payload.email, request_db)
    try:
        return _login(payload, db)
    finally:
        if opened:
            db.close()


def _login(payload: schemas.LoginRequest, db: Session) -> schemas.Token:
    user = db.query(models.User).filter(func.lower(models.User.email) == payload.email.strip().lower()).first()
    now = datetime.utcnow()
    if user and not tenancy.current(db).active:
        raise HTTPException(status_code=403, detail="This clinic's Dental OS account is paused. Please contact Dental OS.")

    if user and user.locked_until and user.locked_until > now:
        minutes = max(1, int((user.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}, "
                   "or ask an admin to reset your password.",
        )

    if not user or not verify_password(payload.password, user.hashed_password):
        if user:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                user.failed_login_attempts = 0
            db.commit()
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account has been deactivated. Contact your clinic admin.")

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    db.commit()
    tenancy.claim_email(user.email, tenancy.current(db))  # older installs: fill the directory in as people sign in
    return _issue_token(user, db)


@router.get("/me", response_model=schemas.UserOut)
def me(current_user: models.User = Depends(get_current_user)):
    return current_user


@router.patch("/me", response_model=schemas.UserOut)
def update_me(
    payload: schemas.ProfileUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and not (data["name"] or "").strip():
        raise HTTPException(status_code=400, detail="Name can't be empty")
    for key, value in data.items():
        setattr(current_user, key, value.strip() if isinstance(value, str) else value)
    db.commit()
    return current_user


@router.post("/change-password", response_model=schemas.Token)
def change_password(
    payload: schemas.ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Your current password is incorrect")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="New password must be different from the current one")
    problem = password_problem(payload.new_password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    set_password(current_user, payload.new_password)
    db.commit()
    # Other sessions are now revoked; hand this one a fresh token.
    return _issue_token(current_user, db)


@router.post("/forgot-password")
def forgot_password(payload: schemas.ForgotPasswordRequest, request: Request, request_db: Session = Depends(get_db)):
    db, opened = _clinic_session_for_email(payload.email, request_db)
    try:
        return _forgot_password(payload, request, db)
    finally:
        if opened:
            db.close()


def _forgot_password(payload: schemas.ForgotPasswordRequest, request: Request, db: Session):
    """
    Emails a single-use reset link. Always answers the same way whether or not
    the email exists, so this can't be used to discover staff accounts.
    """
    generic = {
        "ok": True,
        "message": "If that email belongs to an active account, a reset link is on its way. "
                   "Didn't get it? Ask your clinic admin to reset your password.",
    }
    user = db.query(models.User).filter(func.lower(models.User.email) == payload.email.strip().lower()).first()
    if not user or not user.is_active:
        return generic

    base = _reset_link_base(request)
    if not base:
        logger.warning("Password reset requested but no trusted APP_URL/CORS origin is configured")
        return generic
    tenant = tenancy.current(db)
    link = f"{base}/reset-password?token={create_reset_token(user, tenant.id)}&clinic={tenant.slug}"
    body = (
        f"Hi {user.name},\n\n"
        f"We received a request to reset your Clinic OS password. Use the link below "
        f"within {RESET_TOKEN_MINUTES} minutes to choose a new one:\n\n{link}\n\n"
        "If you didn't ask for this, you can ignore this email — your password won't change.\n"
    )
    try:
        send_email(db, user.email, "Reset your Clinic OS password", body)
    except NotificationError as e:
        # Email isn't configured (or failed). Don't reveal that to an anonymous
        # caller; the generic message already points them to their admin.
        logger.warning("Password reset email not sent: %s", e)
    return generic


@router.post("/reset-password", response_model=schemas.Token)
def reset_password(payload: schemas.ResetPasswordRequest, request_db: Session = Depends(get_db)):
    tid = reset_token_tenant(payload.token)
    tenant = tenancy.by_id(tid) if tid else tenancy.current(request_db)
    db = tenancy.session_for(tenant) if tenant and tenant != tenancy.current(request_db) else request_db
    try:
        return _reset_password(payload, db)
    finally:
        if db is not request_db:
            db.close()


def _reset_password(payload: schemas.ResetPasswordRequest, db: Session):
    user = user_from_reset_token(payload.token, db)
    problem = password_problem(payload.new_password)
    if problem:
        raise HTTPException(status_code=400, detail=problem)
    set_password(user, payload.new_password)
    user.last_login_at = datetime.utcnow()
    db.commit()
    return _issue_token(user, db)
