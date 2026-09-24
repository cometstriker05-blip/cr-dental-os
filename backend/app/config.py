from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import field_validator

# backend/.env — resolved relative to this file, not the process's cwd, so
# `.env` is still found when the app is launched from outside backend/
# (e.g. `uvicorn app.main:app --app-dir backend` run from the repo root).
_ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    database_url: str = "postgresql://dental_user:dental_pass@localhost:5432/dental_os"
    secret_key: str = "dev-secret-change-me"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 480

    # Supabase Storage (patient documents / X-rays). Set SUPABASE_URL and
    # SUPABASE_SERVICE_KEY in the backend env; create a private bucket named
    # by SUPABASE_BUCKET (default "patient-files").
    supabase_url: str = ""
    supabase_service_key: str = ""
    supabase_bucket: str = "patient-files"

    @field_validator("database_url")
    @classmethod
    def use_psycopg3_driver(cls, v: str) -> str:
        # Supabase gives you a plain postgresql:// URL. SQLAlchemy defaults
        # that to psycopg2 unless told otherwise — force psycopg3 so the
        # pgbouncer prepared-statement handling in database.py works.
        if v.startswith("postgresql://"):
            return v.replace("postgresql://", "postgresql+psycopg://", 1)
        return v

    # Other env vars (CORS_ORIGINS, AUTO_CREATE_SCHEMA, TWILIO_*, VAPI_*, SMTP_*,
    # CRON_SECRET, ENCRYPTION_KEY) are read directly via os.getenv where used,
    # not through this Settings model — ignore them here instead of rejecting
    # the whole .env file for containing keys this model doesn't declare.
    model_config = SettingsConfigDict(env_file=_ENV_FILE, extra="ignore")


settings = Settings()
