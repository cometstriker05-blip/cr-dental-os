"""treatment plans and estimates

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-07-11 00:00:00.000000

Adds `treatment_plans` and `treatment_plan_items` — multi-visit treatment
proposals with per-procedure cost estimates that can be accepted by the patient
and converted into a billable invoice. Purely additive (new tables only), so it
is safe to apply against a live database.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c3d4e5f6a7b8"
down_revision: Union[str, None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


plan_status = sa.Enum(
    "DRAFT", "PROPOSED", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED",
    name="treatmentplanstatus",
)
item_status = sa.Enum(
    "PROPOSED", "ACCEPTED", "DONE", "CANCELLED",
    name="treatmentplanitemstatus",
)


def upgrade() -> None:
    op.create_table(
        "treatment_plans",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("patient_id", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", plan_status, nullable=False, server_default="DRAFT"),
        sa.Column("created_by", sa.String(), nullable=True),
        sa.Column("invoice_id", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["patient_id"], ["patients.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"]),
        sa.ForeignKeyConstraint(["invoice_id"], ["invoices.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "treatment_plan_items",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("plan_id", sa.String(), nullable=False),
        sa.Column("description", sa.String(), nullable=False),
        sa.Column("tooth_number", sa.Integer(), nullable=True),
        sa.Column("cost", sa.Float(), nullable=False, server_default="0"),
        sa.Column("status", item_status, nullable=False, server_default="PROPOSED"),
        sa.ForeignKeyConstraint(["plan_id"], ["treatment_plans.id"]),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("treatment_plan_items")
    op.drop_table("treatment_plans")
    item_status.drop(op.get_bind(), checkfirst=True)
    plan_status.drop(op.get_bind(), checkfirst=True)
