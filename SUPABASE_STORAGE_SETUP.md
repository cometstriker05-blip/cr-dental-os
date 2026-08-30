# Supabase Storage setup — patient documents / X-rays

Enables the **Documents** tab (upload X-rays, OPG, consent scans, photos per patient).
The backend uploads with the service-role key to a **private** bucket and serves files
via short-lived signed URLs, so nothing is publicly reachable.

## 1. Create the bucket
Supabase Dashboard → **Storage** → **New bucket**
- **Name:** `patient-files`  (must match exactly — it's the code default)
- **Public bucket:** **OFF** (keep it private)
- Create.

> No RLS policies needed — the backend uses the `service_role` key, which bypasses RLS.
> Do NOT expose that key to the frontend/browser.

## 2. Get the two values
Supabase Dashboard → **Project Settings** → **API**
- **Project URL** → e.g. `https://abcdxyz.supabase.co`  → this is `SUPABASE_URL`
- **Project API keys → `service_role`** (click reveal) → this is `SUPABASE_SERVICE_KEY`
  (the long secret one, *not* `anon`)

## 3. Add them to the BACKEND Vercel project
The backend is Vercel project **`dos`** (not `dos4new`).
Vercel → project **dos** → **Settings** → **Environment Variables** → add for **Production**:

| Name | Value |
|------|-------|
| `SUPABASE_URL` | `https://<your-ref>.supabase.co` |
| `SUPABASE_SERVICE_KEY` | the `service_role` key |
| `SUPABASE_BUCKET` | `patient-files` *(optional — this is already the default)* |

> Add the secret yourself in the dashboard — never paste the service_role key into chat.

## 4. Redeploy the backend
Env-var changes don't apply to the running deployment. Either:
- Vercel → project **dos** → Deployments → ⋯ on latest → **Redeploy**, or
- CLI: from `backend/`, run `vercel --prod`

## 5. Verify
In the app → open any patient → **Documents** tab → **Upload file / X-ray**.
- Success: the file appears as a thumbnail/link.
- If you see *"File storage isn't configured…"*, the env vars aren't set on the
  running deployment (recheck step 3, then redeploy in step 4).

**Limits (already enforced by the backend):** 25 MB per file; images render as
thumbnails, other types (e.g. PDF) show a file icon that opens in a new tab.
