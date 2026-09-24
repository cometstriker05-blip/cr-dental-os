from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.pool import NullPool

from app.config import settings

# Supabase's transaction pooler (port 6543) is pgbouncer in transaction mode:
# it doesn't support server-side prepared statements, and connections are
# recycled per-transaction. In a serverless environment (Vercel functions),
# each invocation gets a fresh process, so we use NullPool (no local pooling —
# pgbouncer does the pooling for us) and disable prepared statement caching.
connect_args = {}
if ":6543" in settings.database_url or "pooler.supabase.com" in settings.database_url:
    connect_args = {"prepare_threshold": None}
elif settings.database_url.startswith("sqlite"):
    # Test suite only — FastAPI may open and close a request's session on
    # different worker threads.
    connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.database_url,
    poolclass=NullPool,
    pool_pre_ping=True,
    connect_args=connect_args,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
