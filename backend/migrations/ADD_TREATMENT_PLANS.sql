-- ============================================================================
-- Adds the Treatment Plans feature tables to PRODUCTION.
-- Run ONCE in Supabase -> SQL Editor -> New query, after FIX_MISSING_COLUMNS.sql.
-- Mirrors Alembic migration c3d4e5f6a7b8_treatment_plans.py.
-- Idempotent & transactional — safe to run more than once.
-- ============================================================================

BEGIN;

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

-- Advance Alembic bookkeeping to this migration's head.
UPDATE alembic_version SET version_num = 'c3d4e5f6a7b8'
 WHERE version_num = 'b2c3d4e5f6a7';

COMMIT;
