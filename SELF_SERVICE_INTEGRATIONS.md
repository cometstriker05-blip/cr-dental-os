# Self-Service Integrations — Settings Page

Admins can now connect Email (SMTP), SMS (Twilio), WhatsApp (Twilio), and Payments (Razorpay —
credential storage only, checkout flow not built yet) directly from the web app at **Settings**,
with no redeploy needed. Credentials are encrypted at rest (Fernet/AES) in the database.

## One-time setup required before this works

You need `ENCRYPTION_KEY` set in your backend's environment — this is what encrypts credentials
before they're stored. Without it, the app still runs (falls back to an ephemeral key) but
**anything saved will become unreadable the next time the serverless function cold-starts**,
since Vercel functions don't persist that ephemeral key between invocations.

**Generate one:**
```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

**Set it in Vercel** (Settings → Environment Variables on the backend project):

| Key | Value |
|---|---|
| `ENCRYPTION_KEY` | the generated key |

Redeploy after setting it (`vercel --prod`).

## Applying the schema change

This adds one new table (`integration_configs`). Same process as before — run seed again against
the session pooler connection (it only creates what's missing, your data is untouched):

```powershell
cd backend
venv\Scripts\activate
$env:DATABASE_URL="postgresql://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:5432/postgres"
pip install -r requirements.txt   # picks up cryptography + twilio, new deps
python -m app.seed
```

Then `vercel --prod` to deploy.

## Using it

1. Log in as admin, go to **Settings** in the nav
2. Click **Set up** on Email, fill in your SMTP host/port/username/app-password
3. Click **Save credentials** — it's encrypted and stored immediately
4. Use the **Send test** box right there to fire a real test email and confirm it actually works
5. Same flow for SMS/WhatsApp (needs a Twilio account — trial accounts work for testing)

Once saved, `/api/communication/send` automatically uses these credentials — no code change,
no redeploy. Toggling a provider off makes it fall back to env vars (or fail cleanly with
a clear "not configured" message) without deleting the saved credentials.

## Gmail specifically

Gmail requires an **App Password**, not your regular password — regular passwords are rejected
by Google's SMTP servers if 2FA is on (and 2FA is required to even generate an app password).
Generate one at: myaccount.google.com → Security → 2-Step Verification → App passwords.

## What's real vs. what's a stub still

| Provider | Status |
|---|---|
| SMTP (Email) | **Fully working** — tested with real SMTP connection attempts |
| Twilio SMS | **Fully working** — real Twilio SDK call, needs your Twilio account |
| Twilio WhatsApp | **Fully working** — same, uses Twilio's WhatsApp sandbox/business API |
| Razorpay | Credential storage only — actual checkout/order creation/webhook verification not built yet |

## Security notes

- Secrets are never returned by any API response — `/api/settings/integrations` only returns
  which *fields* are configured, never the values
- Only `admin` role can view, save, or delete integrations
- Every save/delete is captured in the audit log automatically (same middleware as everything else)
