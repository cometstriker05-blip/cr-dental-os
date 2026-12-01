"""
Thin wrapper over Supabase Storage's REST API for patient documents / X-rays.

Uses the service-role key (server-side only) against a PRIVATE bucket, so files
are never publicly reachable — reads go through short-lived signed URLs minted
on demand. No new dependency: uses `requests`, already in requirements.

Setup (once):
  1. Supabase Dashboard -> Storage -> New bucket -> name "patient-files", keep it PRIVATE.
  2. Backend env: SUPABASE_URL (e.g. https://xxxx.supabase.co) and SUPABASE_SERVICE_KEY
     (Project Settings -> API Keys -> a secret key, sb_secret_...). Optionally SUPABASE_BUCKET.
"""
import uuid

import requests

from app.config import settings


class StorageError(Exception):
    pass


def _base() -> str:
    if not settings.supabase_url or not settings.supabase_service_key:
        # Shown to clinic staff; the setup steps are in this module's docstring.
        raise StorageError(
            "File uploads aren't set up yet. Ask whoever manages the clinic's software to "
            "finish setting up file storage."
        )
    return settings.supabase_url.rstrip("/")


def _headers() -> dict:
    # New Supabase secret keys (sb_secret_...) authenticate only on the `apikey`
    # header; the legacy service_role JWT (being retired at the end of 2026)
    # also needs it as a Bearer token. Send whichever applies.
    key = settings.supabase_service_key
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def bucket_configured() -> bool:
    return bool(settings.supabase_url and settings.supabase_service_key)


# --- In-database fallback ---------------------------------------------------
# Without a Supabase bucket, files go into the clinic's own database (table
# stored_files) and are served by /api/files/{path} with a signed, expiring link.

def _sign(path: str, exp: int) -> str:
    import hashlib, hmac
    from app.config import settings as cfg
    return hmac.new(cfg.secret_key.encode(), f"{path}|{exp}".encode(), hashlib.sha256).hexdigest()[:32]


def verify(path: str, exp: int, sig: str) -> bool:
    import hmac, time
    return exp > time.time() and hmac.compare_digest(_sign(path, exp), sig or "")


def _db_upload(db, path: str, data: bytes, content_type: str) -> str:
    from app import models, plan
    plan.ensure_tables(db)
    db.merge(models.StoredFile(path=path, content_type=content_type, data=data))
    db.flush()
    return "db:" + path


def _db_url(db, path: str, expires_in: int) -> str:
    import time
    from urllib.parse import quote
    exp = int(time.time()) + expires_in
    tenant = db.info.get("tenant") if db is not None else None
    clinic = f"&clinic={tenant.slug}" if tenant is not None else ""
    return f"/api/files/{quote(path)}?exp={exp}&sig={_sign(path, exp)}{clinic}"


def upload_file(patient_id: str, filename: str, data: bytes, content_type: str, db=None) -> str:
    """Uploads bytes and returns the storage path (which we persist in the DB)."""
    if db is not None and not bucket_configured():
        safe = filename.replace("/", "_").replace("\\", "_")
        return _db_upload(db, f"{patient_id}/{uuid.uuid4().hex}_{safe}", data, content_type)
    base = _base()
    safe_name = filename.replace("/", "_").replace("\\", "_")
    path = f"{patient_id}/{uuid.uuid4().hex}_{safe_name}"
    url = f"{base}/storage/v1/object/{settings.supabase_bucket}/{path}"
    resp = requests.post(
        url,
        headers={**_headers(), "Content-Type": content_type, "x-upsert": "true"},
        data=data,
        timeout=30,
    )
    if resp.status_code not in (200, 201):
        raise StorageError(f"Upload failed ({resp.status_code}): {resp.text[:200]}")
    return path


def signed_url(path: str, expires_in: int = 3600, db=None) -> str | None:
    """Mints a time-limited signed URL for a stored object (private bucket)."""
    if path.startswith("db:"):
        return _db_url(db, path[3:], expires_in)
    try:
        base = _base()
    except StorageError:
        return None
    url = f"{base}/storage/v1/object/sign/{settings.supabase_bucket}/{path}"
    resp = requests.post(url, headers=_headers(), json={"expiresIn": expires_in}, timeout=15)
    if resp.status_code != 200:
        return None
    signed = resp.json().get("signedURL")
    return f"{base}/storage/v1{signed}" if signed else None


def delete_file(path: str, db=None) -> None:
    if path.startswith("db:"):
        if db is not None:
            from app import models
            row = db.get(models.StoredFile, path[3:])
            if row:
                db.delete(row)
        return
    base = _base()
    url = f"{base}/storage/v1/object/{settings.supabase_bucket}/{path}"
    requests.delete(url, headers=_headers(), timeout=15)
