"""clinic profile and doctor registration details

Revision ID: a7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-09-24 00:00:00.000000

Purely additive.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a7b8c9d0e1f2"
down_revision: Union[str, None] = "f6a7b8c9d0e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("qualification", sa.String(), nullable=True))
    op.add_column("users", sa.Column("registration_number", sa.String(), nullable=True))
    op.create_table(
        "clinic_profile",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("clinic_name", sa.String(), nullable=False),
        sa.Column("tagline", sa.String(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("phone", sa.String(), nullable=True),
        sa.Column("email", sa.String(), nullable=True),
        sa.Column("website", sa.String(), nullable=True),
        sa.Column("gstin", sa.String(), nullable=True),
        sa.Column("lead_doctor", sa.String(), nullable=True),
        sa.Column("invoice_footer", sa.Text(), nullable=True),
        sa.Column("prescription_footer", sa.Text(), nullable=True),
        sa.Column("working_hours", sa.String(), nullable=True),
        sa.Column("updated_by", sa.String(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("clinic_profile")
    op.drop_column("users", "registration_number")
    op.drop_column("users", "qualification")
