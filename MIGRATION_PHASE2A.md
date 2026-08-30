# Phase 2a — Migration Notes

This adds 20 new tables to the schema (multi-branch, inventory, lab, HR, waitlist, CRM,
communication logs, audit logs) on top of Phase 1. No breaking changes to existing tables —
only new nullable columns (`branch_id`) and new tables.

## Applying this to your already-deployed Supabase database

You already ran `python -m app.seed` once, which created the Phase 1 tables. `create_all()`
only creates tables that don't exist yet — it won't touch your existing data. So the update is
just: run seed again against the **session pooler** connection (same one you used before):

```powershell
cd backend
venv\Scripts\activate
$env:DATABASE_URL="postgresql://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:5432/postgres"
python -m app.seed
```

It'll print "Admin already exists" (expected — your existing admin/data is untouched) but the
new tables will be created alongside your existing ones.

## Redeploy

```powershell
vercel --prod
```

`AUTO_CREATE_SCHEMA=false` stays as-is in your Vercel env vars — you don't need it on for this,
since you just created the new tables manually above.

## New modules

| Module | Endpoints | Notes |
|---|---|---|
| Branches | `/api/branches` | `branch_id` added (nullable) to users, patients, chairs, invoices |
| Inventory | `/api/inventory/*` | vendors, items, stock movements, purchase orders + receiving |
| Lab | `/api/lab-cases` | case tracking with status lifecycle |
| Staff/HR | `/api/hr/*` | attendance (one record/user/day, 409 on duplicate), leave requests, shift assignments |
| Waitlist | `/api/waitlist` | status: waiting → contacted → scheduled/expired |
| CRM | `/api/crm/*` | recall campaigns (with patient targets), referrals with conversion tracking |
| Communication | `/api/communication/*` | **Email works now** if you set `SMTP_*` env vars. SMS/WhatsApp are stubbed — see `app/notifications.py` |
| Audit logs | (automatic, no endpoint yet) | every non-GET `/api/*` request is logged with user, action, status code |

## To actually send email

Set these in Vercel's backend env vars:

```
SMTP_HOST=smtp.gmail.com   (or your provider)
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password   (not your regular password — generate an "app password")
SMTP_FROM=your-email@gmail.com
```

Without these, `/api/communication/send` still works and logs the attempt — it just marks
the message `status: "failed"` with a clear error instead of silently pretending to send.

## What's still not built (see original phased roadmap)

- SMS/WhatsApp — needs a Twilio/Gupshup account, then fill in `app/notifications.py`
- Payment gateway (UPI/card processing) — needs a Razorpay/similar merchant account
- QR check-in — needs a frontend camera/scanner page
- Video tele-dentistry — needs a WebRTC provider (Daily, Twilio Video)
- Machine integrations — needs real hardware SDKs
- AI features — excluded per your request

No frontend UI yet for these new backend modules — they're usable via `/docs` (Swagger UI)
right now. Say the word if you want the frontend pages built for any of them next.
