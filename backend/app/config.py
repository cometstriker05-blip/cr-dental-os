from pydantic_settings import BaseSettings
from pydantic import field_validator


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

    class Config:
        env_file = ".env"


settings = Settings()
