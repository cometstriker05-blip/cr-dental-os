"""indexes for the columns the app filters and joins on

Revision ID: c0d1e2f3a4b5
Revises: b8c9d0e1f2a3
Create Date: 2026-10-02 00:00:00.000000

Purely additive and idempotent (IF NOT EXISTS), so it is safe on databases
that already have some of these. Covers what Supabase's performance advisor
flagged as unindexed foreign keys that the app actually queries — a patient's
visits/bills/notes, a doctor's day, payments per invoice — plus the date
columns behind the calendar, Today and Reports.
"""
from typing import Sequence, Union

from alembic import op


revision: str = "c0d1e2f3a4b5"
down_revision: Union[str, None] = "b8c9d0e1f2a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

from app.db_indexes import HOT_PATH_INDEXES as INDEXES


def upgrade() -> None:
    for name, table, cols in INDEXES:
        op.execute(f"CREATE INDEX IF NOT EXISTS {name} ON {table} ({cols})")


def downgrade() -> None:
    for name, _table, _cols in INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {name}")
