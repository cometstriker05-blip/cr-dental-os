"""Many clinics, one Dental OS.

Each clinic's data lives in its own Postgres schema holding the full set of
tables (patients, appointments, invoices...). The first clinic keeps the
database's default schema, so the existing install became clinic one without
moving any data. A request is pointed at its clinic's schema with SQLAlchemy's
schema_translate_map, which rewrites every ORM query to that schema; there's
no per-query clinic filter to forget, so one clinic can't read another's rows.

Which clinic a request belongs to:
  1. the `tid` claim in its login token (signed, so it can't be swapped);
  2. otherwise an X-DOS-Clinic header or ?clinic= slug (sign-in page, webhooks);
  3. otherwise the default clinic.
Sign-in itself finds the clinic from the email (user_directory).

The control tables (tenants, user_directory, platform_users) live in the
"dos_control" schema, outside every clinic. In the SQLite test database the
schemas are attached database files.
"""
import glob
import os
import re
import secrets
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Optional

from jose import JWTError, jwt
from sqlalchemy import event, func, inspect, text
from sqlalchemy.orm import Session, sessionmaker

from app import models
from app.config import settings
from app.database import Base, engine, url as DB_URL

CONTROL = models.CONTROL_SCHEMA
IS_SQLITE = DB_URL.startswith("sqlite")
CACHE_SECONDS = 60


@dataclass(frozen=True)
class TenantInfo:
    id: str
    slug: str
    name: str
    schema: Optional[str]          # None = default schema
    status: str
    invoice_prefix: Optional[str]

    @property
    def active(self) -> bool:
        return self.status == models.TenantStatus.ACTIVE.value


def tenant_tables():
    return [t for t in Base.metadata.sorted_tables if t.schema is None]


def control_tables():
    return [t for t in Base.metadata.sorted_tables if t.schema == CONTROL]


# ---------- SQLite: schemas are attached files (tests and local dev) ----------

def _sqlite_base() -> str:
    path = DB_URL.split("sqlite:///", 1)[-1]
    return os.path.splitext(path)[0]


def _sqlite_schema_file(schema: str) -> str:
    return f"{_sqlite_base()}__{schema}.db"


if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _attach_schemas(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        files = {CONTROL: _sqlite_schema_file(CONTROL)}
        for path in glob.glob(f"{_sqlite_base()}__t_*.db"):
            files[os.path.basename(path).split("__", 1)[1][:-3]] = path
        for schema, path in files.items():
            cur.execute(f"ATTACH DATABASE '{path}' AS {schema}")
        cur.close()


# ---------- engines and sessions per clinic ----------

_engines: dict = {}
_lock = threading.Lock()


def _engine_for(schema: Optional[str], read: bool = False):
    key = (schema, read)
    with _lock:
        if key not in _engines:
            e = engine
            if read and not IS_SQLITE:
                e = e.execution_options(isolation_level="AUTOCOMMIT")
            if schema:
                e = e.execution_options(schema_translate_map={None: schema})
            _engines[key] = e
        return _engines[key]


def session_for(tenant: TenantInfo, read: bool = False) -> Session:
    factory = sessionmaker(autocommit=False, autoflush=False, expire_on_commit=False,
                           bind=_engine_for(tenant.schema, read))
    db = factory()
    db.info["tenant"] = tenant
    return db


@contextmanager
def tenant_session(tenant: TenantInfo):
    db = session_for(tenant)
    try:
        yield db
    finally:
        db.close()


def control_session() -> Session:
    return sessionmaker(autocommit=False, autoflush=False, expire_on_commit=False, bind=engine)()


def current(db: Session) -> Optional[TenantInfo]:
    return db.info.get("tenant")


# ---------- the registry ----------

_cache = {"at": 0.0, "by_id": {}, "by_slug": {}}
_ready = {"done": False}


def reset_cache():
    """Tests drop and recreate tables between cases."""
    _cache.update(at=0.0, by_id={}, by_slug={})
    _ready["done"] = False


def _info(t: models.Tenant) -> TenantInfo:
    return TenantInfo(t.id, t.slug, t.name, t.schema_name, t.status.value if hasattr(t.status, "value") else t.status,
                      t.invoice_prefix)


def ensure_control():
    """Once per process: control schema and tables exist, and the default clinic is registered."""
    if _ready["done"]:
        return
    with _lock:
        if _ready["done"]:
            return
        # Two cold-starting servers can race here; whichever loses finds the
        # objects already created, so errors are retried once and then ignored.
        for attempt in range(2):
            try:
                if not IS_SQLITE:
                    with engine.begin() as conn:
                        conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{CONTROL}"'))
                Base.metadata.create_all(bind=engine, tables=control_tables(), checkfirst=True)
                break
            except Exception:
                if attempt:
                    raise
                time.sleep(0.5)
        db = control_session()
        try:
            if not db.query(models.Tenant).count():
                try:
                    _register_default(db)
                except Exception:
                    db.rollback()  # another server registered it first
        finally:
            db.close()
        _ready["done"] = True


def _register_default(db: Session):
    """The install as it was before multi-clinic support becomes clinic one."""
    name = os.getenv("DEFAULT_CLINIC_NAME")
    if not name:
        try:
            name = db.query(models.ClinicProfile.clinic_name).scalar()
        except Exception:
            db.rollback()
            name = None
    name = name or "Your clinic"
    slug = os.getenv("DEFAULT_CLINIC_SLUG") or slugify(name)
    t = models.Tenant(slug=slug, name=name, schema_name=None, invoice_prefix=os.getenv("INVOICE_PREFIX"))
    db.add(t)
    db.flush()
    try:
        for (email,) in db.query(models.User.email).all():
            db.merge(models.UserDirectory(email=email.strip().lower(), tenant_id=t.id))
    except Exception:
        pass  # default schema without a users table yet (fresh install)
    db.commit()


def _load():
    if time.time() - _cache["at"] < CACHE_SECONDS and _cache["by_id"]:
        return
    ensure_control()
    db = control_session()
    try:
        rows = [_info(t) for t in db.query(models.Tenant).all()]
    finally:
        db.close()
    _cache.update(at=time.time(), by_id={r.id: r for r in rows}, by_slug={r.slug: r for r in rows})


def all_tenants() -> list:
    _load()
    return list(_cache["by_id"].values())


def by_id(tenant_id: str) -> Optional[TenantInfo]:
    _load()
    t = _cache["by_id"].get(tenant_id)
    if not t:
        _cache["at"] = 0.0
        _load()
        t = _cache["by_id"].get(tenant_id)
    return t


def by_slug(slug: str) -> Optional[TenantInfo]:
    _load()
    return _cache["by_slug"].get((slug or "").strip().lower())


def default() -> TenantInfo:
    _load()
    defaults = [t for t in _cache["by_id"].values() if t.schema is None]
    return defaults[0]


def for_email(email: str) -> Optional[TenantInfo]:
    ensure_control()
    db = control_session()
    try:
        row = db.get(models.UserDirectory, (email or "").strip().lower())
        return by_id(row.tenant_id) if row else None
    finally:
        db.close()


def claim_email(email: str, tenant: TenantInfo):
    """Records which clinic a sign-in email belongs to; refuses one used by another clinic."""
    email = (email or "").strip().lower()
    ensure_control()
    db = control_session()
    try:
        row = db.get(models.UserDirectory, email)
        if row and row.tenant_id != tenant.id:
            raise ValueError("This email already signs in to another clinic on Dental OS.")
        if not row:
            db.add(models.UserDirectory(email=email, tenant_id=tenant.id))
            db.commit()
    finally:
        db.close()


def release_email(email: str, tenant: TenantInfo):
    ensure_control()
    db = control_session()
    try:
        row = db.get(models.UserDirectory, (email or "").strip().lower())
        if row and row.tenant_id == tenant.id:
            db.delete(row)
            db.commit()
    finally:
        db.close()


def email_in_use_elsewhere(email: str, tenant: TenantInfo) -> bool:
    other = for_email(email)
    return bool(other and other.id != tenant.id)


# ---------- resolving a request ----------

def from_token(token: str) -> Optional[TenantInfo]:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm],
                             options={"verify_exp": False})
    except JWTError:
        return None
    if payload.get("scope") == "platform":
        return None
    tid = payload.get("tid")
    return by_id(tid) if tid else default()


def resolve(request) -> TenantInfo:
    auth = request.headers.get("authorization", "") if request is not None else ""
    if auth.lower().startswith("bearer "):
        t = from_token(auth[7:])
        if t:
            return t
    if request is not None:
        slug = request.headers.get("x-dos-clinic") or request.query_params.get("clinic")
        if slug:
            t = by_slug(slug)
            if t:
                return t
    return default()


# ---------- creating clinics ----------

def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")
    return slug[:40] or "clinic"


def _schema_for(slug: str) -> str:
    return "t_" + re.sub(r"[^a-z0-9_]", "_", slug)[:50]


def create_schema(schema: str):
    if IS_SQLITE:
        raw = engine.raw_connection()
        try:
            raw.cursor().execute(f"ATTACH DATABASE '{_sqlite_schema_file(schema)}' AS {schema}")
        finally:
            raw.close()
    else:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
    Base.metadata.create_all(bind=_engine_for(schema), tables=tenant_tables(), checkfirst=True)


def create_tenant(name: str, admin_name: str, admin_email: str, slug: str = None, invoice_prefix: str = None) -> dict:
    """A new clinic: its own schema and tables, letterhead, and a first admin who
    must choose their own password at first sign-in. Returns the temporary password once."""
    from app.auth import hash_password
    ensure_control()
    slug = slugify(slug or name)
    admin_email = (admin_email or "").strip().lower()
    if by_slug(slug):
        raise ValueError(f"A clinic with the short name “{slug}” already exists.")
    if for_email(admin_email):
        raise ValueError("That email already signs in to a clinic on Dental OS.")
    schema = _schema_for(slug)
    create_schema(schema)

    db = control_session()
    try:
        t = models.Tenant(slug=slug, name=name.strip(), schema_name=schema,
                          invoice_prefix=(invoice_prefix or "").strip().upper() or None)
        db.add(t)
        db.commit()
        info = _info(t)
    finally:
        db.close()
    reset_cache()

    password = _temp_password()
    with tenant_session(info) as tdb:
        tdb.add(models.ClinicProfile(clinic_name=info.name))
        tdb.add(models.User(name=admin_name.strip(), email=admin_email, role=models.UserRole.ADMIN,
                            hashed_password=hash_password(password), must_change_password=True, is_active=True))
        tdb.commit()
    claim_email(admin_email, info)
    return {"tenant": info, "admin_email": admin_email, "temporary_password": password}


def _temp_password() -> str:
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        p = "".join(secrets.choice(alphabet) for _ in range(12))
        if any(c.isdigit() for c in p) and any(c.isalpha() for c in p):
            return p


def set_status(tenant_id: str, status: str):
    db = control_session()
    try:
        t = db.get(models.Tenant, tenant_id)
        if not t:
            raise ValueError("Clinic not found")
        t.status = models.TenantStatus(status)
        db.commit()
    finally:
        db.close()
    reset_cache()
