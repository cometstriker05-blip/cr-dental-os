-- ============================================================================
-- STEP 2 of 2 — adds the missing 'ANTHROPIC' value to the integrationprovider
-- enum. This is what makes Scribble + "Scan & extract" work.
--
-- Run AFTER STEP_1_TABLES.sql.
--
-- IMPORTANT: run these ONE LINE AT A TIME if the editor complains about
-- "ALTER TYPE ... ADD VALUE cannot run inside a transaction block".
-- Highlight a single line and press Run, then the next.
-- (Each is idempotent — re-running is harmless.)
-- ============================================================================

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'ANTHROPIC';

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'SMTP';

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_SMS';

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_WHATSAPP';

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'RAZORPAY';

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'VOICE_AI';


-- VERIFY step 2 — run this last. You should see all six labels listed,
-- including ANTHROPIC.
SELECT enumlabel FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
 WHERE t.typname = 'integrationprovider'
 ORDER BY e.enumsortorder;
