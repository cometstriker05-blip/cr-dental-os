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


def upload_file(patient_id: str, filename: str, data: bytes, content_type: str) -> str:
    """Uploads bytes and returns the storage path (which we persist in the DB)."""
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


def signed_url(path: str, expires_in: int = 3600) -> str | None:
    """Mints a time-limited signed URL for a stored object (private bucket)."""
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


def delete_file(path: str) -> None:
    base = _base()
    url = f"{base}/storage/v1/object/{settings.supabase_bucket}/{path}"
    requests.delete(url, headers=_headers(), timeout=15)
