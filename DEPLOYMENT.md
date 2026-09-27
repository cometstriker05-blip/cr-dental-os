# Deploying to Supabase + Vercel

Two separate Vercel projects (backend, frontend) + one Supabase Postgres database.

## 1. Supabase — create the database

1. Create a project at supabase.com. **Pick the Mumbai region (`ap-south-1`)** — the clinic is in
   Chennai, and every screen makes several database round trips; a far region (e.g. Seoul) adds
   roughly 0.1 s to each one.
2. Go to **Project Settings → Database → Connection string → URI**. You'll see two variants:
   - **Direct connection** (port `5432`) — use this for schema creation, migrations, seeding.
   - **Transaction pooler** (port `6543`, pgbouncer) — use this for the deployed app.
3. Copy the direct connection string; you'll seed the schema with it before deploying.

## 2. Create the schema + first admin user

Run this **once**, from your machine, against the **direct** connection:

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt

export DATABASE_URL="postgresql://postgres:[YOUR-PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"
python -m app.seed
```

This creates all tables, marks the database as up to date, and prints the admin email with a random
one-time password (pass your own email as an argument to use it instead). Sign in with it once, choose
your own password when asked, then fill in
**Settings → Clinic profile** (address, phone, GSTIN) — it prints on invoices and prescriptions —
and add each doctor's registration number from **Staff**.

Optional: `python -m app.demo_seed` fills a *separate* demo database with three doctors, 60 patients
and realistic history for sales demos. Before showing it, run `python -m app.demo_seed --today` so
today's schedule looks like a live clinic day. Never run either against the clinic's real database.

## 3. Deploy the backend to Vercel

```bash
cd backend
npm i -g vercel   # if you don't have it
vercel
```

When prompted:
- **Framework Preset**: Other
- **Root Directory**: leave empty if you run `vercel` from inside `backend/`, otherwise set to `backend`
- **Build Command**: leave empty (vercel.json handles it)
- **Install Command**: `pip install -r requirements.txt`

Then set environment variables in the Vercel dashboard (Project → Settings → Environment Variables):

| Key | Value |
|---|---|
| `DATABASE_URL` | Supabase **transaction pooler** URL (port `6543`) — different from the seeding step |
| `SECRET_KEY` | a random 64-char string (`openssl rand -hex 32`) |
| `CORS_ORIGINS` | `https://your-frontend-project.vercel.app` (add after step 4) |
| `AUTO_CREATE_SCHEMA` | `false` — schema already exists from step 2 |
| `APP_URL` | the frontend's production URL — used in password-reset emails |
| `CLINIC_TIMEZONE` | `Asia/Kolkata` (default) — drives "today", reminders and reports |
| `INVOICE_PREFIX` | e.g. `CRDC` → invoices numbered `CRDC/26-27/0001` per financial year |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | optional — enables "Forgot password" emails (can also be set in Settings → Email) |

Deploy both Vercel projects in the Mumbai region (`bom1`) next to the database.

Redeploy after setting env vars (`vercel --prod`). Visit `https://your-backend-project.vercel.app/docs`
to confirm the API is live.

## 4. Deploy the frontend to Vercel

```bash
cd frontend
vercel
```

Framework preset auto-detects as Next.js — no config needed. Set the environment variable:

| Key | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://your-backend-project.vercel.app` |

Redeploy (`vercel --prod`). Then go back to the **backend** project's env vars and set `CORS_ORIGINS`
to the frontend's real production URL, and redeploy the backend once more.

## 5. Verify

Visit the frontend URL, sign in with the seeded admin account, add doctors and the receptionist
from **Staff → + Staff member** (each gets a temporary password and must set their own on first
sign-in), then book, check in, complete and bill a test appointment end-to-end.

## Upgrading an existing deployment

New releases add columns and tables (clinic profile, invoice discounts, account security). After
deploying new code, bring the database up to date with **one** of:

- `cd backend && DATABASE_URL=<direct 5432 URL> alembic upgrade head`, or
- signed in as admin, `POST /api/admin/repair-schema` from the API docs page — idempotent, safe to
  re-run; `GET /api/admin/schema-status` shows what (if anything) is missing.

Invoices created before this release may have had 18% GST added silently; review any open ones
under **Billing → Unpaid** before chasing balances.

## Known constraints of this setup

- **Cold starts**: Vercel Python functions cold-start on the first request after idle. Expect
  a 1-3s delay occasionally — fine for a clinic-scale app, not for high-frequency polling.
- **No websockets / long-lived connections**: if a later phase needs real-time updates
  (e.g. live chair status across front-desk screens), that needs a different hosting target
  for that piece (Render/Fly/Railway) — Vercel functions are request/response only.
- **maxDuration is 30s** (set in `backend/vercel.json`) — fine for all current endpoints;
  raise it if a future bulk-import or report-generation endpoint needs more.
- **Pooler + prepared statements**: already handled (`prepare_threshold=None` in `database.py`)
  but keep in mind if you add raw SQL that relies on server-side prepared statements.
