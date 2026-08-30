-- ============================================================================
-- COMBINED production migration — run this ONCE, whole thing, in
-- Supabase -> SQL Editor -> New query, against the PRODUCTION database.
--
-- Applies everything the 2026-07 frontend/backend deploy needs:
--   1. patients.chief_complaint      (fixes "can't register patient")
--   2. branches.is_headquarters
--   3. treatment_plans + treatment_plan_items   (Treatment Plans feature)
--   4. patient_documents                        (Documents / X-ray feature)
--   5. stamps Alembic bookkeeping to head (d4e5f6a7b8c9)
--
-- Fully idempotent (IF NOT EXISTS everywhere) and wrapped in ONE transaction —
-- if any statement fails, nothing is committed. Safe to run more than once.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1 + 2. Missing columns (additive, nullable / defaulted → safe on live data)
-- ---------------------------------------------------------------------------
ALTER TABLE patients  ADD COLUMN IF NOT EXISTS chief_complaint VARCHAR;
ALTER TABLE branches  ADD COLUMN IF NOT EXISTS is_headquarters BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. Treatment plans & estimates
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
-- 4. Patient documents / X-rays (metadata; files live in Supabase Storage)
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
-- 5. Advance Alembic bookkeeping to head, creating the table/row if needed
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS alembic_version (
    version_num VARCHAR(32) NOT NULL,
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);
INSERT INTO alembic_version (version_num)
    SELECT 'd4e5f6a7b8c9' WHERE NOT EXISTS (SELECT 1 FROM alembic_version);
UPDATE alembic_version SET version_num = 'd4e5f6a7b8c9';

COMMIT;

-- ---------------------------------------------------------------------------
-- Verification (read-only) — run after the COMMIT above. Expect all true.
-- ---------------------------------------------------------------------------
SELECT
  (SELECT version_num FROM alembic_version LIMIT 1)                                                                    AS alembic_version,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='patients' AND column_name='chief_complaint')      AS has_chief_complaint,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='branches' AND column_name='is_headquarters')      AS has_is_headquarters,
  EXISTS (SELECT 1 FROM information_schema.tables  WHERE table_name='treatment_plans')                                 AS has_treatment_plans,
  EXISTS (SELECT 1 FROM information_schema.tables  WHERE table_name='treatment_plan_items')                            AS has_treatment_plan_items,
  EXISTS (SELECT 1 FROM information_schema.tables  WHERE table_name='patient_documents')                               AS has_patient_documents;
