# Dental OS (basic)

A small clinic app for what the front desk and the dentist write on paper today:
the appointment book, patient details, case notes, prescriptions, bills and lab work.
Patients get their booking form, confirmations, prescription and receipt on WhatsApp.

Built for an Android tablet in landscape; works on a phone and a laptop too.

## Screens

| Who | Screen | What it's for |
| --- | --- | --- |
| Reception | Today | The day's appointment book. Mark patients arrived, no-show or cancelled. |
| Reception | Requests | Phone bookings waiting for the patient's WhatsApp form, then for confirmation. |
| Reception | Billing | Who owes what (from the doctor's notes). Take payment, receipt goes on WhatsApp. |
| Reception | Lab work | Crowns and dentures at the lab, due dates, mark received (patient is told). |
| Reception | WhatsApp | Every message sent and received. Without Meta connected it's a simulator. |
| Doctor | Patients today | Waiting list in arrival order. Tap a patient to start. |
| Doctor | Visit | Handwriting pad with five bands (complaint, findings, treatment, prescription, next visit). "Read handwriting" turns it into typed notes to check, then "Sign and send". |
| Everyone | Patients | Search and full record: visits, prescriptions, payments, X-rays. |
| Admin | Settings | Letterhead details, doctor's registration number, fee list, medicines, staff. |

The assistant is the small orb in the corner (Ctrl+J).

## Run it on a laptop

```powershell
cd clinic
npm install
npm run dev
```

Open http://localhost:3200. The first start creates a demo clinic in an embedded
database under `%USERPROFILE%\.dental-os-clinic` (delete that folder to start over).
Demo logins are listed at the top of `lib/seed.ts`.

## Put it online (Vercel + Supabase)

1. New Vercel project from this repository, root directory `clinic`.
2. Environment variables (see `.env.example`): `DATABASE_URL` (Supabase pooler, port 6543),
   `SESSION_SECRET`, `APP_URL`, `SEED_PASSWORD`, `CRON_SECRET`, and for the demo `SHOW_DEMO_LOGINS=true`.
3. Deploy. Tables and the demo clinic are created on the first request.

## Connect WhatsApp (Meta Cloud API)

1. developers.facebook.com → My Apps → Create app → Business → add the WhatsApp product.
   Meta gives a free test number that can message up to 5 verified numbers.
2. Add your phone as a recipient in WhatsApp → API Setup.
3. Set `WA_TOKEN` (a permanent System User token), `WA_PHONE_NUMBER_ID`, `WA_VERIFY_TOKEN`
   (any random text) and `WA_APP_SECRET` (App settings → Basic) on Vercel, then redeploy.
4. WhatsApp → Configuration → Webhook: callback `https://<APP_URL>/api/wa/webhook`,
   the same verify token; subscribe to `messages`.
5. Create the templates once: `npm run wa:templates` with `WA_TOKEN`, `WA_WABA_ID` and `APP_URL` set.

## Connect the handwriting reader

Set `GOOGLE_CLOUD_PROJECT` and `GOOGLE_SERVICE_ACCOUNT_JSON` (a Vertex AI service account;
runs in Mumbai, `asia-south1`). Without them the doctor types the notes.

## X-ray PC

Set `BRIDGE_KEY` on the server, then follow the steps at the top of `bridge/xray-bridge.ps1`
on the computer the X-ray sensor software runs on.
