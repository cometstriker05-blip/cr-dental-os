-- ============================================================================
-- Adds the Patient Documents / X-ray feature table to PRODUCTION.
-- Run ONCE in Supabase -> SQL Editor, after ADD_TREATMENT_PLANS.sql.
-- Mirrors Alembic migration d4e5f6a7b8c9_patient_documents.py.
-- Idempotent & transactional.
--
-- ALSO required for this feature (one-time, in the dashboard):
--   * Storage -> New bucket -> name "patient-files" -> keep PRIVATE
--   * Backend env: SUPABASE_URL, SUPABASE_SERVICE_KEY (Settings -> API -> service_role)
-- ============================================================================

BEGIN;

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

UPDATE alembic_version SET version_num = 'd4e5f6a7b8c9'
 WHERE version_num = 'c3d4e5f6a7b8';

COMMIT;
