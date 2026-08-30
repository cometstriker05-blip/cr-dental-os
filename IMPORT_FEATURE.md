# Importing Old Patient Records

Two ways to bring in old records, both at **Patients → Import old records**.

## Scan document (photo of a paper record)

1. Upload a clear photo of the old paper record (JPEG/PNG/WebP, max 10MB)
2. Click **Scan & extract details** — Claude reads the image and pulls out whatever
   fields it can find (name, phone, DOB, allergies, insurance, etc.)
3. **Review the extracted fields on the right — nothing is saved yet.** Old handwriting
   is genuinely hard to read correctly every time, so every field is editable before saving.
4. If anything was unclear in the image, you'll see a note at the top flagging it
5. Fix anything wrong, then **Confirm & save patient**

This needs an Anthropic API key — set it once at **Settings → Integrations → Document
Scanning**, same self-service flow as your email/SMS setup. Get a key at
console.anthropic.com if you don't have one.

## Bulk CSV import (already-digitized spreadsheet)

If your old records are already in Excel/Google Sheets, export as CSV and upload directly.

**Required columns:** `full_name`, `phone`
**Optional columns:** `date_of_birth` (YYYY-MM-DD), `gender`, `email`, `address`,
`medical_history`, `dental_history`, `allergies`, `current_medications`,
`insurance_provider`, `insurance_policy_number`

Bad rows don't block the rest of the import — you get a per-row report showing exactly
which rows succeeded and which had problems (missing phone, bad date format, etc.), and
valid rows are still saved even when others in the same file fail.

## What I tested vs. what needs your real credentials

**Fully tested with real requests:**
- CSV import — including partial-failure recovery (bad date format doesn't reject
  the whole row, just skips that one field; missing phone correctly rejects the row
  entirely while the rest of the batch still imports)
- Non-CSV file rejection
- Scan endpoint's error handling when no API key is configured

**Needs your Anthropic API key to test for real:** the actual image-reading extraction.
I built and reviewed the extraction logic carefully (structured JSON output, explicit
"don't guess" instruction, flags anything illegible) but couldn't run a real end-to-end
extraction in this environment without your key. Test it yourself with one record first
before relying on it for a full batch of old files — check the extracted notes field
for anything flagged as uncertain.

## Deploying this

Same merge process — copy `backend/` and `frontend/` over, then:

```powershell
cd backend
venv\Scripts\activate
pip install -r requirements.txt   # picks up the anthropic SDK
```

No new database tables this time (reuses the existing `integration_configs` table),
so no need to re-run seed. Just redeploy:

```powershell
vercel --prod
cd ../frontend
vercel --prod
```

Then go to Settings → Integrations → Document Scanning, paste your Anthropic API key,
click **Test connection** to confirm it's live.
