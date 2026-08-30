"""add patient chief_complaint

Revision ID: a1b2c3d4e5f6
Revises: d1299940c20a
Create Date: 2026-07-06 00:00:00.000000

Adds a dedicated `chief_complaint` column to `patients` — the reason for visit
captured during first-time patient registration (e.g. Tooth Pain, Cleaning,
Braces Consultation, Root Canal, Check-up). Additive and nullable, so it is
safe to apply against a live database with existing rows.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, None] = "d1299940c20a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("patients", sa.Column("chief_complaint", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("patients", "chief_complaint")
