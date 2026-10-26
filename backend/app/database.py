import os

from fastapi import Request
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.pool import NullPool

from app.config import settings

url = settings.database_url

# Supabase's poolers (port 6543 transaction mode, or *.pooler.supabase.com)
# don't support server-side prepared statements — disable psycopg's cache.
connect_args = {}
if ":6543" in url or "pooler.supabase.com" in url:
    connect_args = {"prepare_threshold": None}
elif url.startswith("sqlite"):
    # Test suite only — FastAPI may open and close a request's session on
    # different worker threads.
    connect_args = {"check_same_thread": False}

# Connection reuse. Opening a Postgres connection (TCP + TLS + auth) costs
# hundreds of milliseconds on a remote database, so a long-running server keeps
# a small pool. Two cases must NOT pool locally:
#   * serverless (Vercel): each invocation may be a fresh process, and idle
#     pooled connections would pile up against the database's limit;
#   * the transaction pooler (6543): pgbouncer already pools per transaction.
# DB_POOL=null|queue overrides the automatic choice.
serverless = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
mode = os.getenv("DB_POOL") or ("null" if serverless or ":6543" in url else "queue")

pool_kwargs = {"poolclass": NullPool} if mode == "null" or url.startswith("sqlite") else {
    "pool_size": 5,
    "max_overflow": 5,
    "pool_recycle": 300,  # Supabase closes idle connections; recycle before it does
}

engine = create_engine(url, pool_pre_ping=True, connect_args=connect_args, **pool_kwargs)
# Objects stay loaded after commit: routes return what they just wrote, and the
# default (expire + reload) cost an extra database round trip per save.
SessionLocal = sessionmaker(autocommit=False, autoflush=False, expire_on_commit=False, bind=engine)
Base = declarative_base()

# Reads don't need BEGIN/COMMIT around them, and on a remote database those are
# two extra network round trips per request (3x slower screens). GET requests
# get an autocommit session over the same pool; everything else keeps full
# transactions so multi-row writes (invoice + items + payment) stay atomic.
_read_engine = engine.execution_options(isolation_level="AUTOCOMMIT") if not url.startswith("sqlite") else engine
ReadSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_read_engine)


def get_db(request: Request = None):  # type: ignore[assignment]
    """A session pointed at the requesting clinic's tables (see app.tenancy)."""
    from app import tenancy
    tenant = tenancy.resolve(request)
    if request is not None:
        request.state.tenant = tenant
    db = tenancy.session_for(tenant, read=request is not None and request.method == "GET")
    try:
        yield db
    finally:
        db.close()
