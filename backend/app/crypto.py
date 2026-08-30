"""
Encryption for self-service integration credentials stored in the database.

Requires ENCRYPTION_KEY env var — a Fernet key. Generate one with:
    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

If ENCRYPTION_KEY is missing, a random key is generated at process startup as a
dev-only fallback — integration configs saved under that key become unreadable
the moment the process restarts (different key next time). This is fine for local
testing but MUST be set to a fixed value in production (Vercel env vars) or every
cold start would silently invalidate every stored credential.
"""
import os
import json
from cryptography.fernet import Fernet, InvalidToken


_ephemeral_key = None


def _get_fernet() -> Fernet:
    global _ephemeral_key
    key = os.getenv("ENCRYPTION_KEY")
    if not key:
        if _ephemeral_key is None:
            _ephemeral_key = Fernet.generate_key().decode()
            print(
                "WARNING: ENCRYPTION_KEY not set — using an ephemeral key for this process only. "
                "Integration credentials saved now will NOT be readable after a restart. "
                "Set a permanent ENCRYPTION_KEY in your environment before using this in production."
            )
        key = _ephemeral_key
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt_config(config: dict) -> str:
    f = _get_fernet()
    return f.encrypt(json.dumps(config).encode()).decode()


def decrypt_config(encrypted: str) -> dict:
    f = _get_fernet()
    try:
        return json.loads(f.decrypt(encrypted.encode()).decode())
    except InvalidToken:
        raise ValueError(
            "Could not decrypt integration config — ENCRYPTION_KEY may have changed "
            "since this was saved. Re-enter the credentials."
        )
