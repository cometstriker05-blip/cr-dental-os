-- ============================================================================
-- Adds the missing values to the `integrationprovider` Postgres enum.
-- Run in Supabase -> SQL Editor -> New query against PRODUCTION.
--
-- Why: the enum was created at baseline before ANTHROPIC / RAZORPAY existed,
-- and only VOICE_AI was backfilled later. Any code that queries for the
-- Anthropic integration (document Scan, Scribble handwriting, and the
-- Settings -> Integrations page) then crashes with:
--     invalid input value for enum integrationprovider: "ANTHROPIC"
--
-- ADD VALUE IF NOT EXISTS is idempotent — existing values are skipped. Run as-is.
-- (These run outside an explicit transaction on purpose; Postgres applies each
--  immediately.)
-- ============================================================================

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'SMTP';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_SMS';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_WHATSAPP';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'RAZORPAY';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'ANTHROPIC';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'VOICE_AI';

-- Verify (should list all six):
SELECT enumlabel FROM pg_enum
  JOIN pg_type ON pg_type.oid = pg_enum.enumtypid
 WHERE pg_type.typname = 'integrationprovider'
 ORDER BY enumsortorder;
