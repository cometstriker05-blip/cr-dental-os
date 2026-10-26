import hashlib
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app import models

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

# Login lockout: this many consecutive failures locks the account for
# LOCKOUT_MINUTES. Stored on the user row (not in memory) because the API runs
# as serverless functions with no shared process state.
MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15

RESET_TOKEN_MINUTES = 30
MIN_PASSWORD_LENGTH = 8


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def password_problem(password: str) -> Optional[str]:
    """Returns a human-readable reason the password is too weak, or None."""
    if len(password) < MIN_PASSWORD_LENGTH:
        return f"Password must be at least {MIN_PASSWORD_LENGTH} characters."
    if password.isdigit() or password.isalpha():
        return "Password must mix letters with numbers or symbols."
    if password.lower() in {"password1", "changeme123", "changeme123!", "12345678a", "qwerty123"}:
        return "That password is too common. Please choose another."
    return None


def set_password(user: models.User, new_password: str, *, must_change: bool = False) -> None:
    user.hashed_password = hash_password(new_password)
    user.password_changed_at = datetime.utcnow()
    user.must_change_password = must_change
    user.failed_login_attempts = 0
    user.locked_until = None


def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    now = datetime.utcnow()
    expire = now + timedelta(minutes=settings.access_token_expire_minutes)
    to_encode.update({"exp": expire, "iat": int(now.timestamp())})
    return jwt.encode(to_encode, settings.secret_key, algorithm=settings.algorithm)


def _password_fingerprint(user: models.User) -> str:
    # Changes whenever the password hash changes, so a reset link stops working
    # the moment it has been used (or the password was changed another way).
    return hashlib.sha256(user.hashed_password.encode()).hexdigest()[:16]


def create_reset_token(user: models.User, tenant_id: Optional[str] = None) -> str:
    expire = datetime.utcnow() + timedelta(minutes=RESET_TOKEN_MINUTES)
    return jwt.encode(
        {"sub": user.id, "purpose": "password_reset", "pwf": _password_fingerprint(user), "exp": expire,
         "tid": tenant_id},
        settings.secret_key,
        algorithm=settings.algorithm,
    )


def reset_token_tenant(token: str) -> Optional[str]:
    """Which clinic a reset link belongs to (None for links issued before multi-clinic)."""
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm]).get("tid")
    except JWTError:
        return None


def user_from_reset_token(token: str, db: Session) -> models.User:
    invalid = HTTPException(
        status_code=400,
        detail="This reset link is invalid or has expired. Please request a new one.",
    )
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        raise invalid
    if payload.get("purpose") != "password_reset":
        raise invalid
    user = db.query(models.User).filter(models.User.id == payload.get("sub")).first()
    if not user or not user.is_active or payload.get("pwf") != _password_fingerprint(user):
        raise invalid
    return user


def get_current_user(
    request: Request, token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)
) -> models.User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        user_id: str = payload.get("sub")
        if user_id is None or payload.get("purpose") or payload.get("scope") == "platform":
            # Purpose-scoped tokens (password reset) and owner-console tokens are never clinic sessions.
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    tenant = db.info.get("tenant")
    if tenant is not None:
        if payload.get("tid") and payload["tid"] != tenant.id:
            raise credentials_exception
        if not tenant.active:
            raise HTTPException(status_code=403, detail="This clinic's Dental OS account is paused. Please contact Dental OS.")

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if user is None or not user.is_active:
        raise credentials_exception

    # Reject sessions that predate the latest password change.
    issued_at = payload.get("iat")
    if user.password_changed_at and issued_at is not None:
        if issued_at < int(user.password_changed_at.timestamp()):
            raise credentials_exception

    request.state.user_id = user.id
    return user


def require_roles(*roles: models.UserRole):
    def checker(user: models.User = Depends(get_current_user)) -> models.User:
        if user.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return user
    return checker
