"""patient documents / x-rays

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-07-11 00:00:00.000000

Adds `patient_documents` — metadata for files (X-rays, OPG, consent scans,
photos) stored in Supabase Storage. Only metadata + the storage path live in
Postgres; the bytes live in the bucket. Purely additive.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


doc_category = sa.Enum(
    "XRAY", "OPG", "PHOTO", "CONSENT", "REPORT", "OTHER",
    name="documentcategory",
)


def upgrade() -> None:
    op.create_table(
        "patient_documents",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("patient_id", sa.String(), nullable=False),
        sa.Column("filename", sa.String(), nullable=False),
        sa.Column("mime_type", sa.String(), nullable=True),
        sa.Column("category", doc_category, nullable=False, server_default="OTHER"),
        sa.Column("storage_path", sa.String(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.Column("uploaded_by", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["patient_id"], ["patients.id"]),
        sa.ForeignKeyConstraint(["uploaded_by"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("patient_documents")
    doc_category.drop(op.get_bind(), checkfirst=True)
