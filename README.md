# Dental Clinic OS — Phase 1 Core

Production-grade foundation for the AI-powered Dental Clinic Operating System.
Stack: **FastAPI + PostgreSQL/SQLAlchemy** backend, **Next.js 15 (App Router, TypeScript, Tailwind)** frontend.

This is Phase 1 of a large multi-phase build (see roadmap below). It is fully functional end-to-end —
tested against a live server with real HTTP requests, not just imports.

## What's built (Phase 1)

- **Auth & RBAC** — JWT auth, roles: admin / doctor / receptionist / patient
- **Patient Management** — profiles, history, allergies, insurance, search, timeline
- **Appointment Management** — scheduling, doctor/chair double-booking prevention, status lifecycle
- **Dental Charting** — per-tooth (FDI notation) condition tracking, treatment notes
- **Doctor Workspace** — clinical notes with prescriptions, tied to patients/appointments
- **Billing** — invoices with line items + tax, partial/full payments, outstanding balance tracking
- **Owner Dashboard** — today's appointments, revenue, outstanding balance, upcoming schedule

## Running it locally

### Backend
```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt

# copy .env.example to .env and point DATABASE_URL at a real Postgres instance
cp .env.example .env

# creates the first admin account (email/password printed to console — change immediately)
python -m app.seed

uvicorn app.main:app --reload --port 8000
```
API docs available at `http://localhost:8000/docs` (FastAPI auto-generated Swagger UI).

> Note: `Base.metadata.create_all()` is used for simplicity here. For a real production rollout,
> switch to Alembic migrations (`alembic init`) before your first deploy — the ORM models are
> already Alembic-ready.

### Frontend
```bash
cd frontend
npm install
cp .env.local.example .env.local
npm run dev
```
Visit `http://localhost:3000`, log in with the seeded admin account, then use the admin account
to register doctor/receptionist accounts via `POST /api/auth/register` (no UI for this yet —
see roadmap).

## Architecture notes

- Every write endpoint enforces RBAC via `require_roles(...)` dependency injection.
- Appointment booking rejects overlapping time ranges for the same doctor or chair (409 Conflict) —
  this is the concurrency-safety guarantee your distributed-systems instincts will want to double-check
  under real concurrent load; current implementation is correct for a single DB instance but would need
  a `SELECT ... FOR UPDATE` or unique constraint trick if you scale to multiple app instances writing
  to the same chair/doctor slot simultaneously.
- Invoice totals/status are recalculated server-side on every item/payment change — never trust client math.
- Passwords hashed with bcrypt via passlib.

## Phased roadmap for the rest of the spec

The full feature list you provided spans hundreds of features across patient ops, AI voice/calling,
hardware integrations, inventory, HR, multi-branch, and marketing. Building all of it as real,
tested, production code in one pass isn't credible — most of it depends on Phase 1 being solid first,
and several pieces (AI voice receptionist, hardware/machine integrations) require actual third-party
accounts/hardware to build against, not just code.

**Phase 2 — Communication & Imaging**
WhatsApp/SMS/email integration, two-way messaging, broadcast campaigns, X-ray/OPG/CBCT image
storage & viewer, before/after comparisons.

**Phase 3 — AI Voice Receptionist**
Outbound calling for reminders/confirmations/recalls, IVR-style rescheduling, call recording —
this needs a telephony provider (Twilio/Exotel) + an LLM in the loop, and is its own subsystem.

**Phase 4 — Inventory, Lab, Staff/HR**
Consumables/instruments tracking, expiry/reorder alerts, lab case tracking, employee/attendance/payroll.

**Phase 5 — Business Intelligence & Multi-Branch**
Revenue/chair/doctor analytics, forecasting, cross-branch administration.

**Phase 6 — Machine Integrations**
Each hardware category (imaging devices, sterilization, CAD/CAM, biometric/QR kiosks) needs a
device-specific driver or vendor SDK — these get built against real hardware, not simulated.

**Phase 7 — Patient Portal, Tele-dentistry, CRM/Marketing**

## What I'd want from you before Phase 2

- Confirm this Phase 1 direction/UI is right before I build further on top of it
- Which Phase 2/3 item matters most for your rollout — communication, imaging, or the AI voice piece
- Whether this is single-clinic or multi-branch from day one (affects the data model now, cheaper to fix before Phase 2 than after)
