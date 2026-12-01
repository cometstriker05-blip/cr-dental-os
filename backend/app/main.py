import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.observability import init_sentry
from app.database import Base, engine
from app.audit import AuditLogMiddleware
from app.routers import (
    auth_router, patients_router, appointments_router, dental_chart_router,
    clinical_notes_router, billing_router, dashboard_router, chairs_router, staff_router,
    branches_router, inventory_router, lab_router, hr_router, waitlist_router,
    crm_router, communication_router, settings_router, voice_router,
    treatment_plans_router, documents_router, reminders_router, admin_router,
    clinic_router, reports_router, ai_router, platform_router, requests_router, visits_router,
)

# Schema creation is a one-time operation, not something that should run on
# every serverless cold start (races against a pgbouncer transaction pooler,
# and adds latency to the first request of every new function instance).
# Run `python -m app.seed` locally against Supabase's direct connection
# (port 5432, not 6543) to create tables + the first admin user once, then
# set AUTO_CREATE_SCHEMA=false (or just leave it unset) in Vercel's env vars.
if os.getenv("AUTO_CREATE_SCHEMA", "true").lower() == "true":
    from app import tenancy
    Base.metadata.create_all(bind=engine, tables=tenancy.tenant_tables())
    tenancy.ensure_control()

init_sentry()

# The interactive API docs are a map of every endpoint; handy locally, but
# nobody needs them on the hosted API (Vercel sets VERCEL=1).
_public_docs = not os.getenv("VERCEL")

app = FastAPI(
    title="Dental Clinic OS API",
    description="Core API: patients, appointments, dental charting, billing, doctor workspace.",
    version="0.1.0",
    docs_url="/docs" if _public_docs else None,
    redoc_url="/redoc" if _public_docs else None,
    openapi_url="/openapi.json" if _public_docs else None,
)

cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")

app.add_middleware(AuditLogMiddleware)


@app.middleware("http")
async def security_headers(request, call_next):
    # The API only ever returns JSON (and CSV exports): never framed, never
    # sniffed as HTML, and patient data is never cached by browsers or proxies.
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        response.headers["Cache-Control"] = "no-store"
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(patients_router.router)
app.include_router(appointments_router.router)
app.include_router(dental_chart_router.router)
app.include_router(clinical_notes_router.router)
app.include_router(billing_router.router)
app.include_router(dashboard_router.router)
app.include_router(chairs_router.router)
app.include_router(staff_router.router)
app.include_router(branches_router.router)
app.include_router(inventory_router.router)
app.include_router(lab_router.router)
app.include_router(hr_router.router)
app.include_router(waitlist_router.router)
app.include_router(crm_router.router)
app.include_router(communication_router.router)
app.include_router(settings_router.router)
app.include_router(voice_router.router)
app.include_router(treatment_plans_router.router)
app.include_router(documents_router.router)
app.include_router(documents_router.files_router)
app.include_router(reminders_router.router)
app.include_router(admin_router.router)
app.include_router(clinic_router.router)
app.include_router(reports_router.router)
app.include_router(ai_router.router)
app.include_router(platform_router.router)
app.include_router(requests_router.router)
app.include_router(visits_router.router)


@app.get("/api/health")
def health():
    return {"status": "ok"}
