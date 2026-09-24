"""invoice discount, notes and who-recorded-what

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-09-24 00:00:00.000000

Purely additive.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, None] = "e5f6a7b8c9d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("invoices", sa.Column("discount", sa.Float(), nullable=False, server_default="0"))
    op.add_column("invoices", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column("invoices", sa.Column("created_by", sa.String(), nullable=True))
    op.add_column("payments", sa.Column("recorded_by", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("payments", "recorded_by")
    op.drop_column("invoices", "created_by")
    op.drop_column("invoices", "notes")
    op.drop_column("invoices", "discount")
