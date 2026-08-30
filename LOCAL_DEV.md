# Running Dental Clinic OS locally

Two processes: the FastAPI backend (port 8000) and the Next.js frontend (port 3000).
The frontend proxies `/api/*` to the backend, so you only ever open `localhost:3000`.

## 1. Backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate            # Windows (PowerShell: venv\Scripts\Activate.ps1)
pip install -r requirements.txt
```

Create `backend/.env`:

```env
DATABASE_URL=postgresql://<user>:<pass>@<host>:5432/<db>   # a real Postgres / Supabase direct URL (port 5432)
SECRET_KEY=any-long-random-string
AUTO_CREATE_SCHEMA=true        # creates tables on first run (fine for local; leave unset/false in prod)

# Optional — only needed for specific features:
# ANTHROPIC_API_KEY=sk-ant-...         # document scan
# SUPABASE_URL=https://xxxx.supabase.co
# SUPABASE_SERVICE_KEY=eyJ...          # patient documents / X-ray upload (create a private bucket "patient-files")
# TWILIO_ACCOUNT_SID=... / TWILIO_AUTH_TOKEN=... / TWILIO_FROM_NUMBER=...   # SMS/WhatsApp reminders
```

Seed the first admin, then run:

```bash
python -m app.seed        # prints admin email/password: admin@dentalclinicos.com / ChangeMe123!
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs

> Migrations: locally `AUTO_CREATE_SCHEMA=true` creates every table (including the new
> `treatment_plans`, `treatment_plan_items`, `patient_documents`). For an existing
> database use Alembic: `alembic upgrade head`. For production Supabase, run the SQL
> scripts in `backend/migrations/*.sql` in order (see that folder's comments).

## 2. Frontend

```bash
cd frontend
npm install
```

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

```bash
npm run dev        # http://localhost:3000
```

Log in with the seeded admin account.

## 3. Smoke-test the new work

- **Patients → New patient** — registers (verifies the chief_complaint fix).
- **Patient → Medical Record** — add a consultation note + Rx, then **Print Rx**.
- **Patient → Treatment Plans** — create a plan, mark an item *accepted*, **Convert accepted → invoice**.
- **Patient → Documents** — upload an image (needs SUPABASE_* env + bucket).
- **Billing** — **Print receipt** on an invoice.
- **Reservations** — navigate days (‹ ›), **Print day sheet**; open an appointment → **Send reminder** (needs Twilio).
- **Recall Due** (sidebar) — lists overdue patients; send WhatsApp/SMS (needs Twilio).
- **Waitlist** — change a status; entry moves to that tab instead of vanishing.
```
