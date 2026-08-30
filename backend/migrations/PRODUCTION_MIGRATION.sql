-- Run this ONCE in the Supabase SQL Editor (Dashboard -> SQL Editor -> New query)
-- against your PRODUCTION database, before deploying the new backend code.
--
-- Why: this backend previously had no real Alembic tracking (schema was created
-- via SQLAlchemy's create_all(), which only creates brand-new tables and never
-- alters existing ones). This script (1) retroactively stamps your existing
-- schema as the Alembic "baseline" without re-running any DDL against it, then
-- (2) applies the actual new columns/tables for the AI Voice Receptionist feature.
--
-- Safe to run exactly once. Wrapped in a transaction — if anything fails, nothing
-- is committed.

BEGIN;

-- Step 1: retroactively stamp the existing schema as the Alembic baseline
CREATE TABLE IF NOT EXISTS alembic_version (
    version_num VARCHAR(32) NOT NULL,
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);
INSERT INTO alembic_version (version_num)
    SELECT '5ad6abdf64d1'
    WHERE NOT EXISTS (SELECT 1 FROM alembic_version);

-- Step 2: apply the AI Voice Receptionist migration

ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'VOICE_AI';

ALTER TABLE patients ADD COLUMN language_preference VARCHAR DEFAULT 'en';
ALTER TABLE patients ADD COLUMN no_show_risk_score FLOAT;
ALTER TABLE patients ADD COLUMN no_show_risk_updated_at TIMESTAMP WITHOUT TIME ZONE;

ALTER TABLE appointments ADD COLUMN cancellation_reason TEXT;
ALTER TABLE appointments ADD COLUMN reminder_calls_made INTEGER DEFAULT '0' NOT NULL;
ALTER TABLE appointments ADD COLUMN last_reminder_call_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE appointments ADD COLUMN next_reminder_due_at TIMESTAMP WITHOUT TIME ZONE;

CREATE TYPE voicecalldirection AS ENUM ('OUTBOUND', 'INBOUND');
CREATE TYPE voicecallpurpose AS ENUM ('REMINDER_24H', 'REMINDER_SAME_DAY', 'REMINDER_CUSTOM', 'RESCHEDULE', 'CANCELLATION_FOLLOWUP', 'NO_SHOW_ESCALATION', 'POST_PROCEDURE_FOLLOWUP', 'FEEDBACK_REVIEW_REQUEST', 'PAYMENT_REMINDER', 'RECALL_CAMPAIGN');
CREATE TYPE voicecallstatus AS ENUM ('QUEUED', 'DIALING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'NO_ANSWER', 'VOICEMAIL', 'BUSY');
CREATE TYPE voicecalloutcome AS ENUM ('CONFIRMED', 'RESCHEDULE_REQUESTED', 'CANCELLED', 'NO_RESPONSE', 'ESCALATE_TO_STAFF', 'FEEDBACK_POSITIVE', 'FEEDBACK_NEGATIVE', 'PAYMENT_PROMISED', 'OTHER');

CREATE TABLE voice_call_logs (
    id VARCHAR NOT NULL,
    patient_id VARCHAR,
    appointment_id VARCHAR,
    campaign_target_id VARCHAR,
    direction voicecalldirection NOT NULL,
    purpose voicecallpurpose NOT NULL,
    status voicecallstatus NOT NULL,
    outcome voicecalloutcome,
    provider VARCHAR DEFAULT 'vapi' NOT NULL,
    provider_call_id VARCHAR,
    to_number VARCHAR NOT NULL,
    language VARCHAR,
    voice_persona VARCHAR,
    transcript TEXT,
    recording_url VARCHAR,
    structured_result JSON,
    error VARCHAR,
    scheduled_for TIMESTAMP WITHOUT TIME ZONE,
    started_at TIMESTAMP WITHOUT TIME ZONE,
    ended_at TIMESTAMP WITHOUT TIME ZONE,
    duration_seconds INTEGER,
    cost FLOAT,
    created_at TIMESTAMP WITHOUT TIME ZONE,
    updated_at TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY(patient_id) REFERENCES patients (id),
    FOREIGN KEY(appointment_id) REFERENCES appointments (id),
    FOREIGN KEY(campaign_target_id) REFERENCES recall_campaign_targets (id)
);

CREATE INDEX ix_voice_call_logs_provider_call_id ON voice_call_logs (provider_call_id);

CREATE TYPE callschedulestatus AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'FAILED');

CREATE TABLE call_schedules (
    id VARCHAR NOT NULL,
    patient_id VARCHAR NOT NULL,
    appointment_id VARCHAR,
    campaign_target_id VARCHAR,
    purpose voicecallpurpose NOT NULL,
    run_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    status callschedulestatus NOT NULL,
    attempts INTEGER DEFAULT '0' NOT NULL,
    max_attempts INTEGER DEFAULT '3' NOT NULL,
    last_attempt_at TIMESTAMP WITHOUT TIME ZONE,
    call_log_id VARCHAR,
    created_at TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY(patient_id) REFERENCES patients (id),
    FOREIGN KEY(appointment_id) REFERENCES appointments (id),
    FOREIGN KEY(campaign_target_id) REFERENCES recall_campaign_targets (id),
    FOREIGN KEY(call_log_id) REFERENCES voice_call_logs (id)
);

CREATE INDEX ix_call_schedules_run_at ON call_schedules (run_at);
CREATE INDEX ix_call_schedules_status ON call_schedules (status);

CREATE TABLE voice_persona_settings (
    id VARCHAR NOT NULL,
    default_language VARCHAR DEFAULT 'en' NOT NULL,
    supported_languages JSON,
    voice_persona_id VARCHAR,
    phone_number_id VARCHAR,
    persona_name VARCHAR,
    greeting_script TEXT,
    review_link VARCHAR,
    updated_by VARCHAR,
    updated_at TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY(updated_by) REFERENCES users (id)
);

UPDATE alembic_version SET version_num='d1299940c20a' WHERE version_num = '5ad6abdf64d1';

COMMIT;
