-- ============================================================================
-- FIX: apply the two migrations missing from PRODUCTION_MIGRATION.sql.
-- Run ONCE in Supabase -> SQL Editor -> New query against PRODUCTION, after
-- confirming with DIAGNOSE_SCHEMA.sql that has_chief_complaint = false.
--
-- Idempotent and safe to run more than once:
--   * ADD COLUMN IF NOT EXISTS   -> no error if the column already exists
--   * wrapped in a transaction   -> nothing commits if any statement fails
--
-- This mirrors these Alembic migrations exactly:
--   a1b2c3d4e5f6_add_patient_chief_complaint.py
--       op.add_column("patients", sa.Column("chief_complaint", sa.String(), nullable=True))
--   b2c3d4e5f6a7_add_branch_is_headquarters.py
--       op.add_column("branches", sa.Column("is_headquarters", sa.Boolean(),
--                     nullable=False, server_default=sa.false()))
-- ============================================================================

BEGIN;

-- a1b2c3d4e5f6 : patients.chief_complaint  (the column that breaks registration)
ALTER TABLE patients  ADD COLUMN IF NOT EXISTS chief_complaint VARCHAR;

-- b2c3d4e5f6a7 : branches.is_headquarters  (HEAD)
ALTER TABLE branches  ADD COLUMN IF NOT EXISTS is_headquarters BOOLEAN NOT NULL DEFAULT false;

-- Advance Alembic's bookkeeping to HEAD so future `alembic upgrade head` is a no-op.
UPDATE alembic_version SET version_num = 'b2c3d4e5f6a7';

COMMIT;

-- After this runs, re-run DIAGNOSE_SCHEMA.sql: both flags should read true and
-- alembic_version should read 'b2c3d4e5f6a7'. Patient registration will work.
