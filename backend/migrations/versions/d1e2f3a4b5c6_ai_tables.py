"""AI: settings, usage meter, assistant actions, autopilot activity, morning briefs

Revision ID: d1e2f3a4b5c6
Revises: c0d1e2f3a4b5
Create Date: 2026-10-23 00:00:00.000000

New tables only. Creates exactly what app.models declares (checkfirst), so it
matches databases where POST /api/admin/repair-schema already created them.
"""
from typing import Sequence, Union

from alembic import op


revision: str = "d1e2f3a4b5c6"
down_revision: Union[str, None] = "c0d1e2f3a4b5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ["ai_settings", "ai_usage", "ai_actions", "autopilot_events", "ai_briefs"]


def upgrade() -> None:
    from app.database import Base
    import app.models  # noqa: F401  (registers the tables)
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, tables=[Base.metadata.tables[t] for t in TABLES], checkfirst=True)


def downgrade() -> None:
    for table in reversed(TABLES):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    op.execute("DROP TYPE IF EXISTS aiactionstatus")
