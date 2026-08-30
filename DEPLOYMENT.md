# Deploying to Supabase + Vercel

Two separate Vercel projects (backend, frontend) + one Supabase Postgres database.

## 1. Supabase — create the database

1. Create a project at supabase.com.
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

This creates all tables and prints the admin login (`admin@dentalclinicos.com` / change the password
immediately after first login — there's no "change password" UI yet, so do it directly via a
`PATCH` to a future `/api/auth/me` endpoint, or update `hashed_password` in Supabase's Table Editor
using a bcrypt hash for now).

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

Visit the frontend URL, log in with the seeded admin account, register a doctor account via
`POST https://your-backend-project.vercel.app/docs` (use the Swagger UI, `/api/auth/register`,
with the admin's bearer token), then book a test appointment end-to-end.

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
