-- ============================================================================
-- FINAL FIX — run this in Supabase -> SQL Editor against the PRODUCTION project.
--
-- Verified against production on 2026-07 by live API testing. Two things are
-- missing there:
--   1. `treatment_plans` / `treatment_plan_items` / `patient_documents` tables
--      do not exist  -> Treatment Plans + Documents pages return 500.
--   2. the `integrationprovider` enum has no 'ANTHROPIC' value
--      -> Scribble + Scan document return 500.
--
-- IMPORTANT: make sure you are in the SAME Supabase project the backend uses.
-- Check: Vercel -> project `dos` -> Settings -> Environment Variables ->
-- DATABASE_URL, and confirm the project ref in it matches the project you have
-- open in Supabase. (A previous run of the migration went to a different
-- project, which is why these are still missing.)
--
-- Every statement is idempotent — safe to run more than once.
-- No explicit transaction: ALTER TYPE ... ADD VALUE is happier standalone.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. integrationprovider enum values (fixes Scribble + Scan document)
-- ---------------------------------------------------------------------------
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'SMTP';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_SMS';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'TWILIO_WHATSAPP';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'RAZORPAY';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'ANTHROPIC';
ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'VOICE_AI';

-- ---------------------------------------------------------------------------
-- 2. Safety net: columns that should already exist (no-ops if they do)
-- ---------------------------------------------------------------------------
ALTER TABLE patients  ADD COLUMN IF NOT EXISTS chief_complaint VARCHAR;
ALTER TABLE branches  ADD COLUMN IF NOT EXISTS is_headquarters BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. Treatment plans
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE treatmentplanstatus AS ENUM
    ('DRAFT', 'PROPOSED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE treatmentplanitemstatus AS ENUM
    ('PROPOSED', 'ACCEPTED', 'DONE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS treatment_plans (
    id          VARCHAR NOT NULL PRIMARY KEY,
    patient_id  VARCHAR NOT NULL REFERENCES patients(id),
    title       VARCHAR NOT NULL,
    notes       TEXT,
    status      treatmentplanstatus NOT NULL DEFAULT 'DRAFT',
    created_by  VARCHAR REFERENCES users(id),
    invoice_id  VARCHAR REFERENCES invoices(id),
    created_at  TIMESTAMP WITHOUT TIME ZONE,
    updated_at  TIMESTAMP WITHOUT TIME ZONE
);

CREATE TABLE IF NOT EXISTS treatment_plan_items (
    id            VARCHAR NOT NULL PRIMARY KEY,
    plan_id       VARCHAR NOT NULL REFERENCES treatment_plans(id),
    description   VARCHAR NOT NULL,
    tooth_number  INTEGER,
    cost          FLOAT NOT NULL DEFAULT 0,
    status        treatmentplanitemstatus NOT NULL DEFAULT 'PROPOSED'
);

-- ---------------------------------------------------------------------------
-- 4. Patient documents / X-rays
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE documentcategory AS ENUM ('XRAY', 'OPG', 'PHOTO', 'CONSENT', 'REPORT', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS patient_documents (
    id            VARCHAR NOT NULL PRIMARY KEY,
    patient_id    VARCHAR NOT NULL REFERENCES patients(id),
    filename      VARCHAR NOT NULL,
    mime_type     VARCHAR,
    category      documentcategory NOT NULL DEFAULT 'OTHER',
    storage_path  VARCHAR NOT NULL,
    size_bytes    INTEGER,
    uploaded_by   VARCHAR REFERENCES users(id),
    created_at    TIMESTAMP WITHOUT TIME ZONE
);

-- ---------------------------------------------------------------------------
-- 5. VERIFY — run this after the above. All should be true / present.
-- ---------------------------------------------------------------------------
SELECT
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='treatment_plans')      AS has_treatment_plans,
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='treatment_plan_items') AS has_plan_items,
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='patient_documents')    AS has_documents,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='patients' AND column_name='chief_complaint') AS has_chief_complaint,
  (SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
    WHERE t.typname='integrationprovider' AND e.enumlabel='ANTHROPIC') = 1 AS has_anthropic_enum;
