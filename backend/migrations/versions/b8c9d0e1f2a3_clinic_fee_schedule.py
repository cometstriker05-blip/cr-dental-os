"""clinic fee schedule

Revision ID: b8c9d0e1f2a3
Revises: a7b8c9d0e1f2
Create Date: 2026-09-25 00:00:00.000000

Purely additive: a JSON price list on the clinic profile.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b8c9d0e1f2a3"
down_revision: Union[str, None] = "a7b8c9d0e1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("clinic_profile", sa.Column("fee_schedule", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("clinic_profile", "fee_schedule")
