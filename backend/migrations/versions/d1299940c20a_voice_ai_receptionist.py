"""voice ai receptionist

Revision ID: d1299940c20a
Revises: 5ad6abdf64d1
Create Date: 2026-07-05 00:07:58.148157

Adds the AI Voice Receptionist feature: a new `voice_ai` integration
provider, patient/appointment tracking columns, and three new tables
(voice_call_logs, call_schedules, voice_persona_settings).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d1299940c20a"
down_revision: Union[str, None] = "5ad6abdf64d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # --- extend integrationprovider enum ---
    op.execute("ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS 'VOICE_AI'")

    # --- Patient additions ---
    op.add_column("patients", sa.Column("language_preference", sa.String(), nullable=True, server_default="en"))
    op.add_column("patients", sa.Column("no_show_risk_score", sa.Float(), nullable=True))
    op.add_column("patients", sa.Column("no_show_risk_updated_at", sa.DateTime(), nullable=True))

    # --- Appointment additions ---
    op.add_column("appointments", sa.Column("cancellation_reason", sa.Text(), nullable=True))
    op.add_column(
        "appointments",
        sa.Column("reminder_calls_made", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("appointments", sa.Column("last_reminder_call_at", sa.DateTime(), nullable=True))
    op.add_column("appointments", sa.Column("next_reminder_due_at", sa.DateTime(), nullable=True))

    # --- voice_call_logs ---
    op.create_table(
        "voice_call_logs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=True),
        sa.Column("appointment_id", sa.String(), sa.ForeignKey("appointments.id"), nullable=True),
        sa.Column(
            "campaign_target_id", sa.String(), sa.ForeignKey("recall_campaign_targets.id"), nullable=True
        ),
        sa.Column(
            "direction",
            sa.Enum("OUTBOUND", "INBOUND", name="voicecalldirection"),
            nullable=False,
        ),
        sa.Column(
            "purpose",
            sa.Enum(
                "REMINDER_24H", "REMINDER_SAME_DAY", "REMINDER_CUSTOM", "RESCHEDULE",
                "CANCELLATION_FOLLOWUP", "NO_SHOW_ESCALATION", "POST_PROCEDURE_FOLLOWUP",
                "FEEDBACK_REVIEW_REQUEST", "PAYMENT_REMINDER", "RECALL_CAMPAIGN",
                name="voicecallpurpose",
            ),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Enum(
                "QUEUED", "DIALING", "IN_PROGRESS", "COMPLETED", "FAILED", "NO_ANSWER",
                "VOICEMAIL", "BUSY", name="voicecallstatus",
            ),
            nullable=False,
        ),
        sa.Column(
            "outcome",
            sa.Enum(
                "CONFIRMED", "RESCHEDULE_REQUESTED", "CANCELLED", "NO_RESPONSE",
                "ESCALATE_TO_STAFF", "FEEDBACK_POSITIVE", "FEEDBACK_NEGATIVE",
                "PAYMENT_PROMISED", "OTHER", name="voicecalloutcome",
            ),
            nullable=True,
        ),
        sa.Column("provider", sa.String(), nullable=False, server_default="vapi"),
        sa.Column("provider_call_id", sa.String(), nullable=True),
        sa.Column("to_number", sa.String(), nullable=False),
        sa.Column("language", sa.String(), nullable=True),
        sa.Column("voice_persona", sa.String(), nullable=True),
        sa.Column("transcript", sa.Text(), nullable=True),
        sa.Column("recording_url", sa.String(), nullable=True),
        sa.Column("structured_result", sa.JSON(), nullable=True),
        sa.Column("error", sa.String(), nullable=True),
        sa.Column("scheduled_for", sa.DateTime(), nullable=True),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("ended_at", sa.DateTime(), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("cost", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_voice_call_logs_provider_call_id", "voice_call_logs", ["provider_call_id"])

    # --- call_schedules ---
    op.create_table(
        "call_schedules",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("appointment_id", sa.String(), sa.ForeignKey("appointments.id"), nullable=True),
        sa.Column(
            "campaign_target_id", sa.String(), sa.ForeignKey("recall_campaign_targets.id"), nullable=True
        ),
        sa.Column(
            "purpose",
            sa.Enum(
                "REMINDER_24H", "REMINDER_SAME_DAY", "REMINDER_CUSTOM", "RESCHEDULE",
                "CANCELLATION_FOLLOWUP", "NO_SHOW_ESCALATION", "POST_PROCEDURE_FOLLOWUP",
                "FEEDBACK_REVIEW_REQUEST", "PAYMENT_REMINDER", "RECALL_CAMPAIGN",
                name="voicecallpurpose",
            ),
            nullable=False,
        ),
        sa.Column("run_at", sa.DateTime(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "PENDING", "PROCESSING", "COMPLETED", "CANCELLED", "FAILED",
                name="callschedulestatus",
            ),
            nullable=False,
        ),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("last_attempt_at", sa.DateTime(), nullable=True),
        sa.Column("call_log_id", sa.String(), sa.ForeignKey("voice_call_logs.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_call_schedules_run_at", "call_schedules", ["run_at"])
    op.create_index("ix_call_schedules_status", "call_schedules", ["status"])

    # --- voice_persona_settings (single-row config table) ---
    op.create_table(
        "voice_persona_settings",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("default_language", sa.String(), nullable=False, server_default="en"),
        sa.Column("supported_languages", sa.JSON(), nullable=True),
        sa.Column("voice_persona_id", sa.String(), nullable=True),
        sa.Column("phone_number_id", sa.String(), nullable=True),
        sa.Column("persona_name", sa.String(), nullable=True),
        sa.Column("greeting_script", sa.Text(), nullable=True),
        sa.Column("review_link", sa.String(), nullable=True),
        sa.Column("updated_by", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("voice_persona_settings")
    op.drop_table("call_schedules")
    op.drop_table("voice_call_logs")

    op.drop_column("appointments", "next_reminder_due_at")
    op.drop_column("appointments", "last_reminder_call_at")
    op.drop_column("appointments", "reminder_calls_made")
    op.drop_column("appointments", "cancellation_reason")

    op.drop_column("patients", "no_show_risk_updated_at")
    op.drop_column("patients", "no_show_risk_score")
    op.drop_column("patients", "language_preference")

    for enum_name in [
        "callschedulestatus", "voicecalloutcome", "voicecallstatus",
        "voicecallpurpose", "voicecalldirection",
    ]:
        sa.Enum(name=enum_name).drop(op.get_bind(), checkfirst=True)

    # Note: Postgres cannot remove a value from an existing enum type without
    # recreating it; VOICE_AI is left in integrationprovider on downgrade.
