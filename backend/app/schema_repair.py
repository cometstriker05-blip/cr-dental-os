"""
One-shot, idempotent schema repair.

Production drifted from the ORM models (tables never created, enum values never
added), which made Treatment Plans, Documents, Scribble and Scan return 500s.
Rather than needing someone to paste SQL into the Supabase console, this runs
the same fixes through the app's own database connection.

Everything here is:
  * hardcoded — no caller-supplied SQL, so this can't be used to run arbitrary
    statements against the database;
  * idempotent — IF NOT EXISTS / checkfirst everywhere, safe to run repeatedly;
  * best-effort per statement — one failure doesn't abort the rest, and every
    outcome is reported back.

ALTER TYPE ... ADD VALUE cannot run inside a transaction block on PostgreSQL,
so those statements are executed on an AUTOCOMMIT connection.
"""
from sqlalchemy import text

from app.database import Base, engine
from app import models  # noqa: F401 — ensures every model is registered on Base

# Values the ORM's IntegrationProvider enum expects to exist in Postgres.
_INTEGRATION_PROVIDER_VALUES = [
    "SMTP",
    "TWILIO_SMS",
    "TWILIO_WHATSAPP",
    "RAZORPAY",
    "ANTHROPIC",
    "GEMINI",
    "VOICE_AI",
]

# Additive column fixes (safe against live data).
from app.db_indexes import HOT_PATH_INDEXES  # noqa: E402

_COLUMN_STATEMENTS = [
    "ALTER TABLE patients ADD COLUMN IF NOT EXISTS chief_complaint VARCHAR",
    "ALTER TABLE branches ADD COLUMN IF NOT EXISTS is_headquarters BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP",
    "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount DOUBLE PRECISION NOT NULL DEFAULT 0",
    "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS notes TEXT",
    "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS created_by VARCHAR",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS recorded_by VARCHAR",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS qualification VARCHAR",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_number VARCHAR",
    "ALTER TABLE clinic_profile ADD COLUMN IF NOT EXISTS fee_schedule JSON",
] + [f"CREATE INDEX IF NOT EXISTS {name} ON {table} ({cols})" for name, table, cols in HOT_PATH_INDEXES]

_EXPECTED_TABLES = ["treatment_plans", "treatment_plan_items", "patient_documents", "clinic_profile"]


def repair() -> dict:
    report: dict = {"created_tables": [], "columns": [], "enum_values": [], "errors": []}

    # 1. Create any missing tables (and the enum types they depend on).
    #    checkfirst=True means existing tables are left completely untouched.
    before = _existing_tables()
    try:
        Base.metadata.create_all(bind=engine, checkfirst=True)
    except Exception as e:
        report["errors"].append(f"create_all: {type(e).__name__}: {e}")
    after = _existing_tables()
    report["created_tables"] = sorted(after - before)

    # 2. Additive columns.
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        for stmt in _COLUMN_STATEMENTS:
            try:
                conn.execute(text(stmt))
                report["columns"].append(stmt.split("ADD COLUMN IF NOT EXISTS ")[-1].split()[0] + ": ok")
            except Exception as e:
                report["errors"].append(f"{stmt}: {type(e).__name__}: {e}")

        # 3. Enum values (must be autocommit — cannot run in a transaction block).
        for value in _INTEGRATION_PROVIDER_VALUES:
            try:
                conn.execute(text(
                    f"ALTER TYPE integrationprovider ADD VALUE IF NOT EXISTS '{value}'"
                ))
                report["enum_values"].append(f"{value}: ok")
            except Exception as e:
                report["errors"].append(f"enum {value}: {type(e).__name__}: {e}")

    report["status"] = _status()
    return report


_TEST_PREFIXES = ["ZZTEST", "DBCHECK"]


def purge_test_data() -> dict:
    """
    Removes rows created by automated smoke tests (names starting with ZZTEST or
    DBCHECK) so they never show up in a real clinic's data. Deletes in
    FK-safe order. Hardcoded prefixes only — no caller input.
    """
    like = " OR ".join([f"{{col}} LIKE '{p}%'" for p in _TEST_PREFIXES])
    report = {"deleted": {}, "errors": []}

    # Child rows first, then parents. Every table with a foreign key to a test
    # patient is covered, or the final patient delete fails on the constraint.
    pat = "SELECT id FROM patients WHERE " + like.format(col="full_name")
    appt = f"SELECT id FROM appointments WHERE patient_id IN ({pat})"
    inv = f"SELECT id FROM invoices WHERE patient_id IN ({pat})"
    steps = [
        ("payments", f"DELETE FROM payments WHERE invoice_id IN ({inv})"),
        ("invoice_items", f"DELETE FROM invoice_items WHERE invoice_id IN ({inv})"),
        ("treatment_plan_items", f"DELETE FROM treatment_plan_items WHERE plan_id IN (SELECT id FROM treatment_plans WHERE patient_id IN ({pat}))"),
        ("treatment_plans", f"DELETE FROM treatment_plans WHERE patient_id IN ({pat}) OR invoice_id IN ({inv})"),
        ("call_schedules", f"DELETE FROM call_schedules WHERE patient_id IN ({pat}) OR appointment_id IN ({appt})"),
        ("voice_call_logs", f"DELETE FROM voice_call_logs WHERE patient_id IN ({pat}) OR appointment_id IN ({appt})"),
        ("clinical_notes", f"DELETE FROM clinical_notes WHERE patient_id IN ({pat}) OR appointment_id IN ({appt})"),
        ("invoices", f"DELETE FROM invoices WHERE patient_id IN ({pat}) OR appointment_id IN ({appt})"),
        ("appointments", f"DELETE FROM appointments WHERE patient_id IN ({pat})"),
        ("waitlist_entries", f"DELETE FROM waitlist_entries WHERE patient_id IN ({pat})"),
        ("dental_chart_entries", f"DELETE FROM dental_chart_entries WHERE patient_id IN ({pat})"),
        ("patient_documents", f"DELETE FROM patient_documents WHERE patient_id IN ({pat})"),
        ("consent_documents", f"DELETE FROM consent_documents WHERE patient_id IN ({pat})"),
        ("message_logs", f"DELETE FROM message_logs WHERE patient_id IN ({pat})"),
        ("lab_cases", f"DELETE FROM lab_cases WHERE patient_id IN ({pat})"),
        ("recall_campaign_targets", f"DELETE FROM recall_campaign_targets WHERE patient_id IN ({pat}) OR campaign_id IN (SELECT id FROM recall_campaigns WHERE " + like.format(col="name") + ")"),
        ("referrals", f"DELETE FROM referrals WHERE " + like.format(col="referred_name") + f" OR referring_patient_id IN ({pat})"),
        ("referrals_unlinked", f"UPDATE referrals SET converted_patient_id = NULL WHERE converted_patient_id IN ({pat})"),
        ("users_unlinked", f"UPDATE users SET patient_id = NULL WHERE patient_id IN ({pat})"),
        ("patients", "DELETE FROM patients WHERE " + like.format(col="full_name")),
        ("leave_requests", "DELETE FROM leave_requests WHERE " + like.format(col="reason")),
        ("purchase_order_items", "DELETE FROM purchase_order_items WHERE purchase_order_id IN (SELECT id FROM purchase_orders WHERE vendor_id IN (SELECT id FROM vendors WHERE " + like.format(col="name") + "))"
                                 " OR item_id IN (SELECT id FROM inventory_items WHERE " + like.format(col="name") + ")"),
        ("purchase_orders", "DELETE FROM purchase_orders WHERE vendor_id IN (SELECT id FROM vendors WHERE " + like.format(col="name") + ")"),
        ("stock_movements", "DELETE FROM stock_movements WHERE item_id IN (SELECT id FROM inventory_items WHERE " + like.format(col="name") + ")"),
        ("inventory_items", "DELETE FROM inventory_items WHERE " + like.format(col="name")),
        ("vendors", "DELETE FROM vendors WHERE " + like.format(col="name")),
        ("recall_campaigns", "DELETE FROM recall_campaigns WHERE " + like.format(col="name")),
        ("branches", "DELETE FROM branches WHERE " + like.format(col="name")),
        ("users", "DELETE FROM users WHERE " + like.format(col="name")),
    ]

    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        for label, stmt in steps:
            try:
                res = conn.execute(text(stmt))
                if res.rowcount:
                    report["deleted"][label] = res.rowcount
            except Exception as e:
                report["errors"].append(f"{label}: {type(e).__name__}: {str(e)[:150]}")
    return report


def _existing_tables() -> set:
    try:
        with engine.connect() as conn:
            rows = conn.execute(text(
                "SELECT table_name FROM information_schema.tables WHERE table_schema='public'"
            )).fetchall()
        return {r[0] for r in rows}
    except Exception:
        return set()


def _status() -> dict:
    """Read-back so the caller can confirm the fix actually landed."""
    out: dict = {}
    try:
        with engine.connect() as conn:
            for tbl in _EXPECTED_TABLES:
                r = conn.execute(text(
                    "SELECT EXISTS (SELECT 1 FROM information_schema.tables "
                    "WHERE table_schema='public' AND table_name=:t)"
                ), {"t": tbl}).scalar()
                out[f"table_{tbl}"] = bool(r)

            r = conn.execute(text(
                "SELECT EXISTS (SELECT 1 FROM information_schema.columns "
                "WHERE table_name='patients' AND column_name='chief_complaint')"
            )).scalar()
            out["patients.chief_complaint"] = bool(r)

            labels = conn.execute(text(
                "SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid "
                "WHERE t.typname = 'integrationprovider' ORDER BY e.enumsortorder"
            )).fetchall()
            out["integrationprovider_values"] = [r[0] for r in labels]
    except Exception as e:
        out["error"] = f"{type(e).__name__}: {e}"
    return out
