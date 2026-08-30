-- ============================================================================
-- STEP 1 of 2 — creates the missing TABLES.
-- Run this on its own in the Supabase SQL Editor, then run STEP_2_ENUM.sql.
--
-- Split into two files on purpose: ALTER TYPE ... ADD VALUE (step 2) can fail
-- when the editor wraps everything in one transaction, which would silently
-- roll back the table creation too. Keeping them separate avoids that.
--
-- Idempotent — safe to run again.
-- ============================================================================

-- columns (no-ops if already present)
ALTER TABLE patients  ADD COLUMN IF NOT EXISTS chief_complaint VARCHAR;
ALTER TABLE branches  ADD COLUMN IF NOT EXISTS is_headquarters BOOLEAN NOT NULL DEFAULT false;

-- enum types used by the new tables
DO $$ BEGIN
  CREATE TYPE treatmentplanstatus AS ENUM
    ('DRAFT', 'PROPOSED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE treatmentplanitemstatus AS ENUM
    ('PROPOSED', 'ACCEPTED', 'DONE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE documentcategory AS ENUM ('XRAY', 'OPG', 'PHOTO', 'CONSENT', 'REPORT', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- tables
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

-- VERIFY step 1 (all three should be true)
SELECT
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='treatment_plans')      AS has_treatment_plans,
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='treatment_plan_items') AS has_plan_items,
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='patient_documents')    AS has_documents;
