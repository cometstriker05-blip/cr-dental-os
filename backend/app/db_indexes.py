"""Indexes on the columns the app filters and joins on.

Shared by the Alembic migration c0d1e2f3a4b5 and the admin schema-repair
endpoint, so both create exactly the same set (all IF NOT EXISTS).
"""

# (index name, table, columns)
HOT_PATH_INDEXES = [
    ("ix_appointments_patient_id", "appointments", "patient_id"),
    ("ix_appointments_doctor_start", "appointments", "doctor_id, start_time"),
    ("ix_appointments_start_time", "appointments", "start_time"),
    ("ix_invoices_patient_id", "invoices", "patient_id"),
    ("ix_invoices_appointment_id", "invoices", "appointment_id"),
    ("ix_invoices_branch_id", "invoices", "branch_id"),
    ("ix_invoices_created_at", "invoices", "created_at"),
    ("ix_invoice_items_invoice_id", "invoice_items", "invoice_id"),
    ("ix_payments_invoice_id", "payments", "invoice_id"),
    ("ix_payments_paid_at", "payments", "paid_at"),
    ("ix_clinical_notes_patient_id", "clinical_notes", "patient_id"),
    ("ix_clinical_notes_appointment_id", "clinical_notes", "appointment_id"),
    ("ix_dental_chart_entries_patient_id", "dental_chart_entries", "patient_id"),
    ("ix_treatment_plans_patient_id", "treatment_plans", "patient_id"),
    ("ix_treatment_plan_items_plan_id", "treatment_plan_items", "plan_id"),
    ("ix_lab_cases_patient_id", "lab_cases", "patient_id"),
    ("ix_waitlist_entries_patient_id", "waitlist_entries", "patient_id"),
    ("ix_patient_documents_patient_id", "patient_documents", "patient_id"),
    ("ix_consent_documents_patient_id", "consent_documents", "patient_id"),
    ("ix_message_logs_patient_id", "message_logs", "patient_id"),
    ("ix_call_schedules_appointment_id", "call_schedules", "appointment_id"),
    ("ix_call_schedules_patient_id", "call_schedules", "patient_id"),
    ("ix_voice_call_logs_patient_id", "voice_call_logs", "patient_id"),
    ("ix_recall_campaign_targets_campaign_id", "recall_campaign_targets", "campaign_id"),
    ("ix_recall_campaign_targets_patient_id", "recall_campaign_targets", "patient_id"),
    ("ix_referrals_referring_patient_id", "referrals", "referring_patient_id"),
    ("ix_patients_branch_id", "patients", "branch_id"),
    ("ix_stock_movements_item_id", "stock_movements", "item_id"),
    ("ix_purchase_order_items_purchase_order_id", "purchase_order_items", "purchase_order_id"),
    ("ix_attendance_user_date", "attendance", "user_id, date"),
    ("ix_leave_requests_user_id", "leave_requests", "user_id"),
]
