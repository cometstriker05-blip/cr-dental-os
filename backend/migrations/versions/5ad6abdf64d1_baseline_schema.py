"""baseline schema

Revision ID: 5ad6abdf64d1
Revises:
Create Date: 2026-07-05 00:05:52.573253

Snapshot of the schema as created by `Base.metadata.create_all()` prior to
Alembic being wired up for real. This migration exists so the migration
history has a starting point; it deliberately mirrors app/models.py as of
this commit, table for table.

IMPORTANT — this repo has been running on `AUTO_CREATE_SCHEMA=true` +
`Base.metadata.create_all()` (which only creates missing tables, never
alters existing ones), not Alembic, until now:

- Any environment that already has these tables (e.g. the deployed Supabase
  DB) must run `alembic stamp head` to mark this baseline as applied WITHOUT
  re-running the DDL (skip straight to head, since the tables already exist).
- Any brand-new/empty database should run `alembic upgrade head` normally,
  which will create every table from scratch.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "5ad6abdf64d1"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "branches",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("phone", sa.String(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "patients",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("full_name", sa.String(), nullable=False),
        sa.Column("date_of_birth", sa.Date(), nullable=True),
        sa.Column("gender", sa.String(), nullable=True),
        sa.Column("phone", sa.String(), nullable=False),
        sa.Column("email", sa.String(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("medical_history", sa.Text(), nullable=True),
        sa.Column("dental_history", sa.Text(), nullable=True),
        sa.Column("allergies", sa.Text(), nullable=True),
        sa.Column("current_medications", sa.Text(), nullable=True),
        sa.Column("insurance_provider", sa.String(), nullable=True),
        sa.Column("insurance_policy_number", sa.String(), nullable=True),
        sa.Column("family_group_id", sa.String(), nullable=True),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_patients_family_group_id", "patients", ["family_group_id"])

    op.create_table(
        "users",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("phone", sa.String(), nullable=True),
        sa.Column("hashed_password", sa.String(), nullable=False),
        sa.Column(
            "role",
            sa.Enum("ADMIN", "DOCTOR", "RECEPTIONIST", "PATIENT", name="userrole"),
            nullable=False,
        ),
        sa.Column("is_active", sa.Boolean(), nullable=True),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("specialization", sa.String(), nullable=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=True),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "consent_documents",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("file_url", sa.String(), nullable=True),
        sa.Column("signed", sa.Boolean(), nullable=True),
        sa.Column("signed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "chairs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("room", sa.String(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=True),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
    )

    op.create_table(
        "appointments",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("doctor_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("chair_id", sa.String(), sa.ForeignKey("chairs.id"), nullable=True),
        sa.Column("start_time", sa.DateTime(), nullable=False),
        sa.Column("end_time", sa.DateTime(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED",
                "CANCELLED", "NO_SHOW", name="appointmentstatus",
            ),
            nullable=True,
        ),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("checked_in_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "dental_chart_entries",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("tooth_number", sa.Integer(), nullable=False),
        sa.Column("surface", sa.String(), nullable=True),
        sa.Column(
            "condition",
            sa.Enum(
                "HEALTHY", "CARIES", "FILLED", "CROWN", "IMPLANT", "BRIDGE",
                "ROOT_CANAL", "EXTRACTED", "MISSING", name="toothcondition",
            ),
            nullable=False,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("treatment_plan", sa.Text(), nullable=True),
        sa.Column("recorded_by", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("recorded_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "clinical_notes",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("doctor_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("appointment_id", sa.String(), sa.ForeignKey("appointments.id"), nullable=True),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("prescription", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("invoice_number", sa.String(), nullable=False),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("appointment_id", sa.String(), sa.ForeignKey("appointments.id"), nullable=True),
        sa.Column(
            "status",
            sa.Enum("DRAFT", "UNPAID", "PARTIALLY_PAID", "PAID", "REFUNDED", name="invoicestatus"),
            nullable=True,
        ),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
        sa.Column("subtotal", sa.Float(), nullable=True),
        sa.Column("tax_total", sa.Float(), nullable=True),
        sa.Column("total", sa.Float(), nullable=True),
        sa.Column("amount_paid", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_index("ix_invoices_invoice_number", "invoices", ["invoice_number"], unique=True)

    op.create_table(
        "invoice_items",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("invoice_id", sa.String(), sa.ForeignKey("invoices.id"), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=True),
        sa.Column("unit_price", sa.Float(), nullable=False),
        sa.Column("tax_percent", sa.Float(), nullable=True),
    )

    op.create_table(
        "payments",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("invoice_id", sa.String(), sa.ForeignKey("invoices.id"), nullable=False),
        sa.Column("amount", sa.Float(), nullable=False),
        sa.Column("method", sa.String(), nullable=False),
        sa.Column("reference", sa.String(), nullable=True),
        sa.Column("paid_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "vendors",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("contact_person", sa.String(), nullable=True),
        sa.Column("phone", sa.String(), nullable=True),
        sa.Column("email", sa.String(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "inventory_items",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("category", sa.String(), nullable=True),
        sa.Column("unit", sa.String(), nullable=True),
        sa.Column("quantity_on_hand", sa.Float(), nullable=True),
        sa.Column("reorder_threshold", sa.Float(), nullable=True),
        sa.Column("unit_cost", sa.Float(), nullable=True),
        sa.Column("vendor_id", sa.String(), sa.ForeignKey("vendors.id"), nullable=True),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column("batch_number", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "stock_movements",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("item_id", sa.String(), sa.ForeignKey("inventory_items.id"), nullable=False),
        sa.Column(
            "movement_type",
            sa.Enum("RECEIVE", "CONSUME", "ADJUST", "RETURN", name="stockmovementtype"),
            nullable=False,
        ),
        sa.Column("quantity", sa.Float(), nullable=False),
        sa.Column("notes", sa.String(), nullable=True),
        sa.Column("recorded_by", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "purchase_orders",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("vendor_id", sa.String(), sa.ForeignKey("vendors.id"), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "DRAFT", "ORDERED", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED",
                name="purchaseorderstatus",
            ),
            nullable=True,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "purchase_order_items",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("purchase_order_id", sa.String(), sa.ForeignKey("purchase_orders.id"), nullable=False),
        sa.Column("item_id", sa.String(), sa.ForeignKey("inventory_items.id"), nullable=False),
        sa.Column("quantity_ordered", sa.Float(), nullable=False),
        sa.Column("quantity_received", sa.Float(), nullable=True),
        sa.Column("unit_cost", sa.Float(), nullable=False),
    )

    op.create_table(
        "lab_cases",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("doctor_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "case_type",
            sa.Enum("CROWN", "BRIDGE", "IMPLANT", "DENTURE", "ALIGNER", "OTHER", name="labcasetype"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Enum(
                "SUBMITTED", "IN_PROGRESS", "QUALITY_CHECK", "READY", "DELIVERED", "CANCELLED",
                name="labcasestatus",
            ),
            nullable=True,
        ),
        sa.Column("external_lab_name", sa.String(), nullable=True),
        sa.Column("tooth_numbers", sa.String(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("submitted_at", sa.DateTime(), nullable=True),
        sa.Column("expected_delivery", sa.Date(), nullable=True),
        sa.Column("delivered_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "attendance",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("user_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column(
            "status",
            sa.Enum("PRESENT", "ABSENT", "HALF_DAY", "ON_LEAVE", name="attendancestatus"),
            nullable=True,
        ),
        sa.Column("check_in", sa.DateTime(), nullable=True),
        sa.Column("check_out", sa.DateTime(), nullable=True),
        sa.Column("notes", sa.String(), nullable=True),
    )

    op.create_table(
        "leave_requests",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("user_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column(
            "status",
            sa.Enum("PENDING", "APPROVED", "REJECTED", name="leavestatus"),
            nullable=True,
        ),
        sa.Column("reviewed_by", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "shift_assignments",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("user_id", sa.String(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("branch_id", sa.String(), sa.ForeignKey("branches.id"), nullable=True),
        sa.Column("day_of_week", sa.Integer(), nullable=False),
        sa.Column("start_time", sa.String(), nullable=False),
        sa.Column("end_time", sa.String(), nullable=False),
    )

    op.create_table(
        "waitlist_entries",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("doctor_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("preferred_date", sa.Date(), nullable=True),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column(
            "status",
            sa.Enum("WAITING", "CONTACTED", "SCHEDULED", "EXPIRED", name="waitliststatus"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "recall_campaigns",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("target_criteria", sa.String(), nullable=True),
        sa.Column(
            "status",
            sa.Enum("DRAFT", "ACTIVE", "COMPLETED", name="recallcampaignstatus"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "recall_campaign_targets",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("campaign_id", sa.String(), sa.ForeignKey("recall_campaigns.id"), nullable=False),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("contacted", sa.Boolean(), nullable=True),
        sa.Column("responded", sa.Boolean(), nullable=True),
    )

    op.create_table(
        "referrals",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("referring_patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=True),
        sa.Column("referred_name", sa.String(), nullable=False),
        sa.Column("referred_phone", sa.String(), nullable=True),
        sa.Column("converted", sa.Boolean(), nullable=True),
        sa.Column("converted_patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "message_logs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("patient_id", sa.String(), sa.ForeignKey("patients.id"), nullable=True),
        sa.Column(
            "channel",
            sa.Enum("EMAIL", "SMS", "WHATSAPP", name="messagechannel"),
            nullable=False,
        ),
        sa.Column("recipient", sa.String(), nullable=False),
        sa.Column("subject", sa.String(), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Enum("QUEUED", "SENT", "FAILED", name="messagestatus"),
            nullable=True,
        ),
        sa.Column("error", sa.String(), nullable=True),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("user_id", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("action", sa.String(), nullable=False),
        sa.Column("resource_type", sa.String(), nullable=False),
        sa.Column("resource_id", sa.String(), nullable=True),
        sa.Column("details", sa.JSON(), nullable=True),
        sa.Column("ip_address", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "integration_configs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column(
            "provider",
            sa.Enum("SMTP", "TWILIO_SMS", "TWILIO_WHATSAPP", "RAZORPAY", "ANTHROPIC", name="integrationprovider"),
            nullable=False,
        ),
        sa.Column("config_encrypted", sa.Text(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=True),
        sa.Column("updated_by", sa.String(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
    )
    op.create_unique_constraint(
        "uq_integration_configs_provider", "integration_configs", ["provider"]
    )


def downgrade() -> None:
    op.drop_table("integration_configs")
    op.drop_table("audit_logs")
    op.drop_table("message_logs")
    op.drop_table("referrals")
    op.drop_table("recall_campaign_targets")
    op.drop_table("recall_campaigns")
    op.drop_table("waitlist_entries")
    op.drop_table("shift_assignments")
    op.drop_table("leave_requests")
    op.drop_table("attendance")
    op.drop_table("lab_cases")
    op.drop_table("purchase_order_items")
    op.drop_table("purchase_orders")
    op.drop_table("stock_movements")
    op.drop_table("inventory_items")
    op.drop_table("vendors")
    op.drop_table("payments")
    op.drop_table("invoice_items")
    op.drop_table("invoices")
    op.drop_table("clinical_notes")
    op.drop_table("dental_chart_entries")
    op.drop_table("appointments")
    op.drop_table("chairs")
    op.drop_table("consent_documents")
    op.drop_table("users")
    op.drop_table("patients")
    op.drop_table("branches")

    for enum_name in [
        "integrationprovider", "messagestatus", "messagechannel", "recallcampaignstatus",
        "waitliststatus", "leavestatus", "attendancestatus", "labcasestatus", "labcasetype",
        "purchaseorderstatus", "stockmovementtype", "invoicestatus", "toothcondition",
        "appointmentstatus", "userrole",
    ]:
        sa.Enum(name=enum_name).drop(op.get_bind(), checkfirst=True)
