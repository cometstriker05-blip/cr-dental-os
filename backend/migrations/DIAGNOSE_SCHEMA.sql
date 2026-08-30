-- ============================================================================
-- READ-ONLY schema diagnostic. Run in Supabase -> SQL Editor -> New query
-- against the PRODUCTION database. Changes nothing — just reports state.
--
-- Purpose: confirm whether the "can't register patient" bug is caused by the
-- prod DB missing columns that the ORM models expect. This happens when
-- PRODUCTION_MIGRATION.sql was run (which stamps alembic_version at
-- 'd1299940c20a') but the two later migrations were never applied:
--   a1b2c3d4e5f6  ->  patients.chief_complaint
--   b2c3d4e5f6a7  ->  branches.is_headquarters   (HEAD)
-- ============================================================================

SELECT
  (SELECT version_num FROM alembic_version LIMIT 1)                       AS alembic_version,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_name = 'patients' AND column_name = 'chief_complaint')   AS has_chief_complaint,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_name = 'branches' AND column_name = 'is_headquarters')   AS has_is_headquarters;

-- How to read the result:
--   has_chief_complaint = false  ->  THIS is why patient registration fails.
--                                    Run FIX_MISSING_COLUMNS.sql to fix it.
--   alembic_version shows where Alembic thinks the schema is. HEAD should be
--   'b2c3d4e5f6a7'. If it reads 'd1299940c20a', the last two migrations are
--   missing and the fix script will apply them.
