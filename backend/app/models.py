import enum
import uuid
from datetime import datetime, date

from sqlalchemy import (
    Column, String, Integer, Float, Boolean, DateTime, Date, ForeignKey,
    Enum, Text, JSON, LargeBinary
)
from sqlalchemy.orm import relationship

from app.database import Base


def gen_uuid():
    return str(uuid.uuid4())


class UserRole(str, enum.Enum):
    ADMIN = "admin"
    DOCTOR = "doctor"
    RECEPTIONIST = "receptionist"
    PATIENT = "patient"


class AppointmentStatus(str, enum.Enum):
    SCHEDULED = "scheduled"
    CONFIRMED = "confirmed"
    CHECKED_IN = "checked_in"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    NO_SHOW = "no_show"


class InvoiceStatus(str, enum.Enum):
    DRAFT = "draft"
    UNPAID = "unpaid"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    REFUNDED = "refunded"


class TreatmentPlanStatus(str, enum.Enum):
    DRAFT = "draft"
    PROPOSED = "proposed"       # presented to patient, awaiting decision
    ACCEPTED = "accepted"       # patient approved
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class TreatmentPlanItemStatus(str, enum.Enum):
    PROPOSED = "proposed"
    ACCEPTED = "accepted"
    DONE = "done"
    CANCELLED = "cancelled"


class DocumentCategory(str, enum.Enum):
    XRAY = "xray"
    OPG = "opg"
    PHOTO = "photo"
    CONSENT = "consent"
    REPORT = "report"
    OTHER = "other"


class Branch(Base):
    __tablename__ = "branches"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    address = Column(Text, nullable=True)
    phone = Column(String, nullable=True)
    is_active = Column(Boolean, default=True)
    is_headquarters = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, nullable=False, index=True)
    phone = Column(String, nullable=True)
    hashed_password = Column(String, nullable=False)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.RECEPTIONIST)
    is_active = Column(Boolean, default=True)
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Account security
    must_change_password = Column(Boolean, nullable=False, default=False)
    failed_login_attempts = Column(Integer, nullable=False, default=0)
    locked_until = Column(DateTime, nullable=True)
    # Tokens issued before this moment are rejected, so changing a password
    # signs the account out everywhere else.
    password_changed_at = Column(DateTime, nullable=True)
    last_login_at = Column(DateTime, nullable=True)

    # If role == DOCTOR
    specialization = Column(String, nullable=True)
    qualification = Column(String, nullable=True)        # e.g. "BDS, MDS (Prosthodontics)"
    registration_number = Column(String, nullable=True)  # State Dental Council reg. no. — printed on prescriptions

    # If role == PATIENT, link to patient record
    patient_id = Column(String, ForeignKey("patients.id"), nullable=True)


class Patient(Base):
    __tablename__ = "patients"

    id = Column(String, primary_key=True, default=gen_uuid)
    full_name = Column(String, nullable=False)
    date_of_birth = Column(Date, nullable=True)
    gender = Column(String, nullable=True)
    phone = Column(String, nullable=False)
    email = Column(String, nullable=True)
    address = Column(Text, nullable=True)

    chief_complaint = Column(String, nullable=True)  # reason for visit at registration
    medical_history = Column(Text, nullable=True)
    dental_history = Column(Text, nullable=True)
    allergies = Column(Text, nullable=True)
    current_medications = Column(Text, nullable=True)

    insurance_provider = Column(String, nullable=True)
    insurance_policy_number = Column(String, nullable=True)

    family_group_id = Column(String, nullable=True, index=True)  # links family members
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)

    # AI Voice Receptionist
    language_preference = Column(String, nullable=True, default="en")
    no_show_risk_score = Column(Float, nullable=True)
    no_show_risk_updated_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    appointments = relationship("Appointment", back_populates="patient")
    chart_entries = relationship("DentalChartEntry", back_populates="patient")
    invoices = relationship("Invoice", back_populates="patient")
    consents = relationship("ConsentDocument", back_populates="patient")


class ConsentDocument(Base):
    __tablename__ = "consent_documents"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    title = Column(String, nullable=False)
    file_url = Column(String, nullable=True)
    signed = Column(Boolean, default=False)
    signed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    patient = relationship("Patient", back_populates="consents")


class Chair(Base):
    __tablename__ = "chairs"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    room = Column(String, nullable=True)
    is_active = Column(Boolean, default=True)
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)


class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    doctor_id = Column(String, ForeignKey("users.id"), nullable=False)
    chair_id = Column(String, ForeignKey("chairs.id"), nullable=True)

    start_time = Column(DateTime, nullable=False)
    end_time = Column(DateTime, nullable=False)

    status = Column(Enum(AppointmentStatus), default=AppointmentStatus.SCHEDULED)
    reason = Column(String, nullable=True)
    notes = Column(Text, nullable=True)

    confirmed_at = Column(DateTime, nullable=True)
    checked_in_at = Column(DateTime, nullable=True)
    cancellation_reason = Column(Text, nullable=True)

    # AI Voice Receptionist — reminder-call tracking
    reminder_calls_made = Column(Integer, nullable=False, default=0)
    last_reminder_call_at = Column(DateTime, nullable=True)
    next_reminder_due_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    patient = relationship("Patient", back_populates="appointments")
    doctor = relationship("User", foreign_keys=[doctor_id])
    chair = relationship("Chair")


class ToothCondition(str, enum.Enum):
    HEALTHY = "healthy"
    CARIES = "caries"
    FILLED = "filled"
    CROWN = "crown"
    IMPLANT = "implant"
    BRIDGE = "bridge"
    ROOT_CANAL = "root_canal"
    EXTRACTED = "extracted"
    MISSING = "missing"


class DentalChartEntry(Base):
    __tablename__ = "dental_chart_entries"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    tooth_number = Column(Integer, nullable=False)  # FDI notation 11-48, or primary 51-85
    surface = Column(String, nullable=True)  # M, D, O, B, L etc.
    condition = Column(Enum(ToothCondition), nullable=False, default=ToothCondition.HEALTHY)
    notes = Column(Text, nullable=True)
    treatment_plan = Column(Text, nullable=True)
    recorded_by = Column(String, ForeignKey("users.id"), nullable=True)
    recorded_at = Column(DateTime, default=datetime.utcnow)

    patient = relationship("Patient", back_populates="chart_entries")


class ClinicalNote(Base):
    __tablename__ = "clinical_notes"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    doctor_id = Column(String, ForeignKey("users.id"), nullable=False)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=True)
    note = Column(Text, nullable=False)
    prescription = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class InvoiceItem(Base):
    __tablename__ = "invoice_items"

    id = Column(String, primary_key=True, default=gen_uuid)
    invoice_id = Column(String, ForeignKey("invoices.id"), nullable=False)
    description = Column(String, nullable=False)
    quantity = Column(Integer, default=1)
    unit_price = Column(Float, nullable=False)
    tax_percent = Column(Float, default=0.0)

    invoice = relationship("Invoice", back_populates="items")


class Payment(Base):
    __tablename__ = "payments"

    id = Column(String, primary_key=True, default=gen_uuid)
    invoice_id = Column(String, ForeignKey("invoices.id"), nullable=False)
    amount = Column(Float, nullable=False)
    method = Column(String, nullable=False)  # cash, upi, card, bank_transfer, insurance, other
    reference = Column(String, nullable=True)
    paid_at = Column(DateTime, default=datetime.utcnow)
    recorded_by = Column(String, ForeignKey("users.id"), nullable=True)

    invoice = relationship("Invoice", back_populates="payments")


class Invoice(Base):
    __tablename__ = "invoices"

    id = Column(String, primary_key=True, default=gen_uuid)
    invoice_number = Column(String, unique=True, nullable=False)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=True)

    status = Column(Enum(InvoiceStatus), default=InvoiceStatus.DRAFT)
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)
    subtotal = Column(Float, default=0.0)
    tax_total = Column(Float, default=0.0)
    discount = Column(Float, nullable=False, default=0.0)  # flat rupee amount off the invoice
    total = Column(Float, default=0.0)
    amount_paid = Column(Float, default=0.0)
    notes = Column(Text, nullable=True)
    created_by = Column(String, ForeignKey("users.id"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    patient = relationship("Patient", back_populates="invoices")
    # selectin: listing N invoices loads all their items/payments in one query
    # each, not one query per invoice (which was N+1 round trips to the DB).
    items = relationship("InvoiceItem", back_populates="invoice", cascade="all, delete-orphan", lazy="selectin")
    payments = relationship("Payment", back_populates="invoice", cascade="all, delete-orphan", lazy="selectin")


class TreatmentPlan(Base):
    __tablename__ = "treatment_plans"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    title = Column(String, nullable=False)
    notes = Column(Text, nullable=True)
    status = Column(Enum(TreatmentPlanStatus), nullable=False, default=TreatmentPlanStatus.DRAFT)
    created_by = Column(String, ForeignKey("users.id"), nullable=True)
    # Set once the plan has been converted into a billable invoice, so we don't
    # double-bill the same accepted plan.
    invoice_id = Column(String, ForeignKey("invoices.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    items = relationship("TreatmentPlanItem", back_populates="plan", cascade="all, delete-orphan", lazy="selectin")


class TreatmentPlanItem(Base):
    __tablename__ = "treatment_plan_items"

    id = Column(String, primary_key=True, default=gen_uuid)
    plan_id = Column(String, ForeignKey("treatment_plans.id"), nullable=False)
    description = Column(String, nullable=False)
    tooth_number = Column(Integer, nullable=True)  # FDI notation, optional
    cost = Column(Float, nullable=False, default=0.0)
    status = Column(Enum(TreatmentPlanItemStatus), nullable=False, default=TreatmentPlanItemStatus.PROPOSED)

    plan = relationship("TreatmentPlan", back_populates="items")


class PatientDocument(Base):
    __tablename__ = "patient_documents"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    filename = Column(String, nullable=False)
    mime_type = Column(String, nullable=True)
    category = Column(Enum(DocumentCategory), nullable=False, default=DocumentCategory.OTHER)
    storage_path = Column(String, nullable=False)  # path within the Supabase bucket
    size_bytes = Column(Integer, nullable=True)
    uploaded_by = Column(String, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# =========================================================================
# Inventory Management
# =========================================================================

class Vendor(Base):
    __tablename__ = "vendors"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    contact_person = Column(String, nullable=True)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    address = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class InventoryItem(Base):
    __tablename__ = "inventory_items"

    id = Column(String, primary_key=True, default=gen_uuid)
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)
    name = Column(String, nullable=False)
    category = Column(String, nullable=True)  # consumable, instrument, etc.
    unit = Column(String, default="unit")  # box, piece, ml, etc.
    quantity_on_hand = Column(Float, default=0.0)
    reorder_threshold = Column(Float, default=0.0)
    unit_cost = Column(Float, default=0.0)
    vendor_id = Column(String, ForeignKey("vendors.id"), nullable=True)
    expiry_date = Column(Date, nullable=True)
    batch_number = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    movements = relationship("StockMovement", back_populates="item")


class StockMovementType(str, enum.Enum):
    RECEIVE = "receive"        # purchase order fulfilled
    CONSUME = "consume"        # used in a procedure
    ADJUST = "adjust"          # manual correction
    RETURN = "return"          # returned to vendor


class StockMovement(Base):
    __tablename__ = "stock_movements"

    id = Column(String, primary_key=True, default=gen_uuid)
    item_id = Column(String, ForeignKey("inventory_items.id"), nullable=False)
    movement_type = Column(Enum(StockMovementType), nullable=False)
    quantity = Column(Float, nullable=False)  # positive number; direction implied by movement_type
    notes = Column(String, nullable=True)
    recorded_by = Column(String, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    item = relationship("InventoryItem", back_populates="movements")


class PurchaseOrderStatus(str, enum.Enum):
    DRAFT = "draft"
    ORDERED = "ordered"
    PARTIALLY_RECEIVED = "partially_received"
    RECEIVED = "received"
    CANCELLED = "cancelled"


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id = Column(String, primary_key=True, default=gen_uuid)
    vendor_id = Column(String, ForeignKey("vendors.id"), nullable=False)
    status = Column(Enum(PurchaseOrderStatus), default=PurchaseOrderStatus.DRAFT)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    items = relationship("PurchaseOrderItem", back_populates="purchase_order", cascade="all, delete-orphan", lazy="selectin")


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"

    id = Column(String, primary_key=True, default=gen_uuid)
    purchase_order_id = Column(String, ForeignKey("purchase_orders.id"), nullable=False)
    item_id = Column(String, ForeignKey("inventory_items.id"), nullable=False)
    quantity_ordered = Column(Float, nullable=False)
    quantity_received = Column(Float, default=0.0)
    unit_cost = Column(Float, nullable=False)

    purchase_order = relationship("PurchaseOrder", back_populates="items")


# =========================================================================
# Laboratory Management
# =========================================================================

class LabCaseStatus(str, enum.Enum):
    SUBMITTED = "submitted"
    IN_PROGRESS = "in_progress"
    QUALITY_CHECK = "quality_check"
    READY = "ready"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"


class LabCaseType(str, enum.Enum):
    CROWN = "crown"
    BRIDGE = "bridge"
    IMPLANT = "implant"
    DENTURE = "denture"
    ALIGNER = "aligner"
    OTHER = "other"


class LabCase(Base):
    __tablename__ = "lab_cases"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    doctor_id = Column(String, ForeignKey("users.id"), nullable=False)
    case_type = Column(Enum(LabCaseType), nullable=False)
    status = Column(Enum(LabCaseStatus), default=LabCaseStatus.SUBMITTED)
    external_lab_name = Column(String, nullable=True)
    tooth_numbers = Column(String, nullable=True)  # comma-separated FDI numbers
    notes = Column(Text, nullable=True)
    submitted_at = Column(DateTime, default=datetime.utcnow)
    expected_delivery = Column(Date, nullable=True)
    delivered_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# =========================================================================
# Staff & HR Management
# =========================================================================

class AttendanceStatus(str, enum.Enum):
    PRESENT = "present"
    ABSENT = "absent"
    HALF_DAY = "half_day"
    ON_LEAVE = "on_leave"


class Attendance(Base):
    __tablename__ = "attendance"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    date = Column(Date, nullable=False)
    status = Column(Enum(AttendanceStatus), default=AttendanceStatus.PRESENT)
    check_in = Column(DateTime, nullable=True)
    check_out = Column(DateTime, nullable=True)
    notes = Column(String, nullable=True)


class LeaveStatus(str, enum.Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class LeaveRequest(Base):
    __tablename__ = "leave_requests"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    reason = Column(String, nullable=True)
    status = Column(Enum(LeaveStatus), default=LeaveStatus.PENDING)
    reviewed_by = Column(String, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class ShiftAssignment(Base):
    __tablename__ = "shift_assignments"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False)
    branch_id = Column(String, ForeignKey("branches.id"), nullable=True)
    day_of_week = Column(Integer, nullable=False)  # 0=Monday ... 6=Sunday
    start_time = Column(String, nullable=False)  # "09:00"
    end_time = Column(String, nullable=False)  # "18:00"


# =========================================================================
# Waitlist
# =========================================================================

class WaitlistStatus(str, enum.Enum):
    WAITING = "waiting"
    CONTACTED = "contacted"
    SCHEDULED = "scheduled"
    EXPIRED = "expired"


class WaitlistEntry(Base):
    __tablename__ = "waitlist_entries"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    doctor_id = Column(String, ForeignKey("users.id"), nullable=True)
    preferred_date = Column(Date, nullable=True)
    reason = Column(String, nullable=True)
    status = Column(Enum(WaitlistStatus), default=WaitlistStatus.WAITING)
    created_at = Column(DateTime, default=datetime.utcnow)


# =========================================================================
# CRM & Marketing (non-AI: recall campaigns, referrals)
# =========================================================================

class RecallCampaignStatus(str, enum.Enum):
    DRAFT = "draft"
    ACTIVE = "active"
    COMPLETED = "completed"


class RecallCampaign(Base):
    __tablename__ = "recall_campaigns"

    id = Column(String, primary_key=True, default=gen_uuid)
    name = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    target_criteria = Column(String, nullable=True)  # e.g. "no visit in 6 months"
    status = Column(Enum(RecallCampaignStatus), default=RecallCampaignStatus.DRAFT)
    created_at = Column(DateTime, default=datetime.utcnow)

    targets = relationship("RecallCampaignTarget", back_populates="campaign", cascade="all, delete-orphan", lazy="selectin")


class RecallCampaignTarget(Base):
    __tablename__ = "recall_campaign_targets"

    id = Column(String, primary_key=True, default=gen_uuid)
    campaign_id = Column(String, ForeignKey("recall_campaigns.id"), nullable=False)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    contacted = Column(Boolean, default=False)
    responded = Column(Boolean, default=False)

    campaign = relationship("RecallCampaign", back_populates="targets")


class Referral(Base):
    __tablename__ = "referrals"

    id = Column(String, primary_key=True, default=gen_uuid)
    referring_patient_id = Column(String, ForeignKey("patients.id"), nullable=True)
    referred_name = Column(String, nullable=False)
    referred_phone = Column(String, nullable=True)
    converted = Column(Boolean, default=False)
    converted_patient_id = Column(String, ForeignKey("patients.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# =========================================================================
# Communication Center (email works now; SMS/WhatsApp are pluggable stubs)
# =========================================================================

class MessageChannel(str, enum.Enum):
    EMAIL = "email"
    SMS = "sms"
    WHATSAPP = "whatsapp"


class MessageStatus(str, enum.Enum):
    QUEUED = "queued"
    SENT = "sent"
    FAILED = "failed"


class MessageLog(Base):
    __tablename__ = "message_logs"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=True)
    channel = Column(Enum(MessageChannel), nullable=False)
    recipient = Column(String, nullable=False)  # email address or phone number
    subject = Column(String, nullable=True)
    body = Column(Text, nullable=False)
    status = Column(Enum(MessageStatus), default=MessageStatus.QUEUED)
    error = Column(String, nullable=True)
    sent_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# =========================================================================
# Security & Compliance — Audit log
# =========================================================================

class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=True)
    action = Column(String, nullable=False)  # e.g. "patient.create", "invoice.payment"
    resource_type = Column(String, nullable=False)
    resource_id = Column(String, nullable=True)
    details = Column(JSON, nullable=True)
    ip_address = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


# =========================================================================
# Self-service integrations (SMTP, Twilio, payment gateway, etc.)
# Credentials are encrypted at rest — see app/crypto.py
# =========================================================================

class IntegrationProvider(str, enum.Enum):
    SMTP = "smtp"
    TWILIO_SMS = "twilio_sms"
    TWILIO_WHATSAPP = "twilio_whatsapp"
    RAZORPAY = "razorpay"
    ANTHROPIC = "anthropic"
    GEMINI = "gemini"
    VOICE_AI = "voice_ai"


class IntegrationConfig(Base):
    __tablename__ = "integration_configs"

    id = Column(String, primary_key=True, default=gen_uuid)
    provider = Column(Enum(IntegrationProvider), unique=True, nullable=False)
    config_encrypted = Column(Text, nullable=False)  # Fernet-encrypted JSON blob
    is_active = Column(Boolean, default=True)
    updated_by = Column(String, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# =========================================================================
# AI Voice Receptionist — reminder/confirmation/reschedule/recall calls
# Provider-agnostic: designed against Vapi's API shape (single api_key
# credential via the IntegrationConfig pattern above), see app/voice_ai.py.
# =========================================================================

class VoiceCallDirection(str, enum.Enum):
    OUTBOUND = "outbound"
    INBOUND = "inbound"


class VoiceCallPurpose(str, enum.Enum):
    REMINDER_24H = "reminder_24h"
    REMINDER_SAME_DAY = "reminder_same_day"
    REMINDER_CUSTOM = "reminder_custom"
    RESCHEDULE = "reschedule"
    CANCELLATION_FOLLOWUP = "cancellation_followup"
    NO_SHOW_ESCALATION = "no_show_escalation"
    POST_PROCEDURE_FOLLOWUP = "post_procedure_followup"
    FEEDBACK_REVIEW_REQUEST = "feedback_review_request"
    PAYMENT_REMINDER = "payment_reminder"
    RECALL_CAMPAIGN = "recall_campaign"


class VoiceCallStatus(str, enum.Enum):
    QUEUED = "queued"
    DIALING = "dialing"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    FAILED = "failed"
    NO_ANSWER = "no_answer"
    VOICEMAIL = "voicemail"
    BUSY = "busy"


class VoiceCallOutcome(str, enum.Enum):
    CONFIRMED = "confirmed"
    RESCHEDULE_REQUESTED = "reschedule_requested"
    CANCELLED = "cancelled"
    NO_RESPONSE = "no_response"
    ESCALATE_TO_STAFF = "escalate_to_staff"
    FEEDBACK_POSITIVE = "feedback_positive"
    FEEDBACK_NEGATIVE = "feedback_negative"
    PAYMENT_PROMISED = "payment_promised"
    OTHER = "other"


class VoiceCallLog(Base):
    __tablename__ = "voice_call_logs"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=True)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=True)
    campaign_target_id = Column(String, ForeignKey("recall_campaign_targets.id"), nullable=True)

    direction = Column(Enum(VoiceCallDirection), nullable=False, default=VoiceCallDirection.OUTBOUND)
    purpose = Column(Enum(VoiceCallPurpose), nullable=False)
    status = Column(Enum(VoiceCallStatus), nullable=False, default=VoiceCallStatus.QUEUED)
    outcome = Column(Enum(VoiceCallOutcome), nullable=True)

    provider = Column(String, nullable=False, default="vapi")
    provider_call_id = Column(String, nullable=True, index=True)

    to_number = Column(String, nullable=False)
    language = Column(String, nullable=True)
    voice_persona = Column(String, nullable=True)

    transcript = Column(Text, nullable=True)
    recording_url = Column(String, nullable=True)
    structured_result = Column(JSON, nullable=True)
    error = Column(String, nullable=True)

    scheduled_for = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    ended_at = Column(DateTime, nullable=True)
    duration_seconds = Column(Integer, nullable=True)
    cost = Column(Float, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    patient = relationship("Patient")
    appointment = relationship("Appointment")


class CallScheduleStatus(str, enum.Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    FAILED = "failed"


class CallSchedule(Base):
    """Due-list of outbound voice calls the cron job scans — decouples
    'what needs a call and when' from 'what actually happened' (VoiceCallLog)."""
    __tablename__ = "call_schedules"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=True)
    campaign_target_id = Column(String, ForeignKey("recall_campaign_targets.id"), nullable=True)

    purpose = Column(Enum(VoiceCallPurpose), nullable=False)
    run_at = Column(DateTime, nullable=False, index=True)
    status = Column(Enum(CallScheduleStatus), nullable=False, default=CallScheduleStatus.PENDING, index=True)

    attempts = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=3)
    last_attempt_at = Column(DateTime, nullable=True)
    call_log_id = Column(String, ForeignKey("voice_call_logs.id"), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    patient = relationship("Patient")
    appointment = relationship("Appointment")


class VoicePersonaSettings(Base):
    """Clinic-wide voice/language defaults — a single-row config table,
    editable by admins via Settings -> Voice AI."""
    __tablename__ = "voice_persona_settings"

    id = Column(String, primary_key=True, default=gen_uuid)
    default_language = Column(String, nullable=False, default="en")
    supported_languages = Column(JSON, nullable=True)  # e.g. ["en","hi","ta","te","kn","ml"]
    voice_persona_id = Column(String, nullable=True)  # Vapi assistant/voice id
    phone_number_id = Column(String, nullable=True)  # Vapi phone number id to call from
    persona_name = Column(String, nullable=True)  # human label, e.g. "Priya - warm, formal"
    greeting_script = Column(Text, nullable=True)
    review_link = Column(String, nullable=True)  # Google review URL sent after positive feedback calls
    updated_by = Column(String, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# =========================================================================
# Clinic profile — letterhead, invoice and prescription details.
# Single-row table; editable by admins in Settings.
# =========================================================================

class ClinicProfile(Base):
    __tablename__ = "clinic_profile"

    id = Column(String, primary_key=True, default=gen_uuid)
    clinic_name = Column(String, nullable=False, default="Your clinic")
    tagline = Column(String, nullable=True)
    address = Column(Text, nullable=True)
    phone = Column(String, nullable=True)
    email = Column(String, nullable=True)
    website = Column(String, nullable=True)
    gstin = Column(String, nullable=True)
    lead_doctor = Column(String, nullable=True)       # shown under the clinic name on the letterhead
    invoice_footer = Column(Text, nullable=True)
    prescription_footer = Column(Text, nullable=True)  # e.g. general post-treatment advice
    working_hours = Column(String, nullable=True)
    # The clinic's price list: [{"name": "Root canal", "price": 6500}, ...]. Fills
    # prices on invoices and treatment plans so the desk doesn't retype them.
    fee_schedule = Column(JSON, nullable=True)
    updated_by = Column(String, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# =========================================================================
# AI: settings, a usage meter, and actions the assistant has prepared.
# =========================================================================

class AiSettings(Base):
    """Single row. The clinic's switches and spending cap for AI features."""
    __tablename__ = "ai_settings"

    id = Column(String, primary_key=True, default=gen_uuid)
    assistant_enabled = Column(Boolean, default=True)
    assistant_name = Column(String, nullable=True)   # the wake word; "Nova" when unset
    monthly_budget_usd = Column(Float, default=25.0)
    # {"morning_brief": true, "appointment_reminders": false, ...}; see app/ai/autopilot.py
    autopilot = Column(JSON, nullable=True)
    brief_recipients = Column(String, nullable=True)  # comma-separated emails; defaults to admins
    updated_by = Column(String, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AiUsage(Base):
    """One row per model call: what it was for and roughly what it cost."""
    __tablename__ = "ai_usage"

    id = Column(String, primary_key=True, default=gen_uuid)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    user_id = Column(String, ForeignKey("users.id"), nullable=True)
    feature = Column(String, nullable=False)          # assistant, diary, dictation, brief...
    provider = Column(String, nullable=False)         # vertex | studio
    model = Column(String, nullable=False)
    location = Column(String, nullable=True)
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    cost_usd = Column(Float, default=0.0)             # estimate from list prices
    ok = Column(Boolean, default=True)
    error = Column(String, nullable=True)


class AiActionStatus(str, enum.Enum):
    PENDING = "pending"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class AiAction(Base):
    """A change the assistant has prepared. Nothing happens until the person
    who asked confirms it; the stored requests then run with their login."""
    __tablename__ = "ai_actions"

    id = Column(String, primary_key=True, default=gen_uuid)
    created_at = Column(DateTime, default=datetime.utcnow)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    tool = Column(String, nullable=False)
    preview = Column(JSON, nullable=False)    # what the confirmation card shows
    requests = Column(JSON, nullable=False)   # [{"method", "path", "json"}] run in order on confirm
    status = Column(Enum(AiActionStatus), default=AiActionStatus.PENDING, nullable=False)
    result = Column(JSON, nullable=True)
    executed_at = Column(DateTime, nullable=True)


class AutopilotEvent(Base):
    """What the autopilot did (or skipped) on a run, for the activity feed."""
    __tablename__ = "autopilot_events"

    id = Column(String, primary_key=True, default=gen_uuid)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    automation = Column(String, nullable=False)
    summary = Column(String, nullable=False)
    ok = Column(Boolean, default=True)
    details = Column(JSON, nullable=True)


class AiBrief(Base):
    """The morning brief, kept so the Today page can show it."""
    __tablename__ = "ai_briefs"

    id = Column(String, primary_key=True, default=gen_uuid)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)
    brief_date = Column(Date, nullable=False, index=True)
    text = Column(Text, nullable=False)


class AiConversation(Base):
    """The assistant's working memory for one person's conversation: every
    turn including its lookups, so follow-ups and answers continue the job."""
    __tablename__ = "ai_conversations"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    turns = Column(JSON, nullable=False, default=list)   # [[content, ...], ...] oldest first
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# =========================================================================
# Multi-clinic control tables (schema "dos_control"). Every clinic's own data
# lives in its own Postgres schema with the tables above; these few tables
# sit outside all of them: which clinics exist, which clinic each sign-in
# email belongs to, and the Dental OS owners who run the platform.
# =========================================================================

CONTROL_SCHEMA = "dos_control"


class TenantStatus(str, enum.Enum):
    ACTIVE = "active"
    SUSPENDED = "suspended"


class Tenant(Base):
    __tablename__ = "tenants"
    __table_args__ = {"schema": CONTROL_SCHEMA}

    id = Column(String, primary_key=True, default=gen_uuid)
    slug = Column(String, unique=True, nullable=False)          # e.g. "cr-dental-care"
    name = Column(String, nullable=False)
    schema_name = Column(String, nullable=True)                 # NULL = the database's default schema (the first clinic)
    status = Column(Enum(TenantStatus, schema=CONTROL_SCHEMA), default=TenantStatus.ACTIVE, nullable=False)
    invoice_prefix = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class UserDirectory(Base):
    """Sign-in email -> clinic, so one shared sign-in page finds the right clinic."""
    __tablename__ = "user_directory"
    __table_args__ = {"schema": CONTROL_SCHEMA}

    email = Column(String, primary_key=True)                    # lower-case
    tenant_id = Column(String, ForeignKey(f"{CONTROL_SCHEMA}.tenants.id"), nullable=False, index=True)


class PlatformUser(Base):
    """Dental OS owners: create and pause clinics. Not staff of any clinic."""
    __tablename__ = "platform_users"
    __table_args__ = {"schema": CONTROL_SCHEMA}

    id = Column(String, primary_key=True, default=gen_uuid)
    email = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)
    hashed_password = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    last_login_at = Column(DateTime, nullable=True)


# =========================================================================
# Phone bookings with a WhatsApp form, the WhatsApp log, and the doctor's
# handwritten visit. Self-created on first use (see app.plan.ensure_tables).
# =========================================================================

class IntakeForm(Base):
    """The patient's own details form for a phone booking, opened from WhatsApp."""
    __tablename__ = "intake_forms"

    id = Column(String, primary_key=True, default=gen_uuid)
    token = Column(String, nullable=False, unique=True, index=True)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=False, index=True)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False)
    answers = Column(JSON, nullable=True)
    filled_by = Column(String, nullable=True)        # "patient" or "desk"
    submitted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class WaMessage(Base):
    """Every WhatsApp message sent to or received from a patient."""
    __tablename__ = "wa_messages"

    id = Column(String, primary_key=True, default=gen_uuid)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=True, index=True)
    phone = Column(String, nullable=False, index=True)   # E.164 without "+", e.g. 919840012345
    direction = Column(String, nullable=False)           # "out", "in"
    kind = Column(String, nullable=True)                 # form, confirmed, suggest, rx, text, reply...
    body = Column(Text, nullable=True)
    meta = Column(JSON, nullable=True)
    wa_id = Column(String, nullable=True, index=True)
    status = Column(String, nullable=True)               # sent, delivered, read, failed, received
    error = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)


class Visit(Base):
    """One sitting in the chair: what the doctor wrote, the prescription, and the ink."""
    __tablename__ = "visits"

    id = Column(String, primary_key=True, default=gen_uuid)
    appointment_id = Column(String, ForeignKey("appointments.id"), nullable=True, index=True)
    patient_id = Column(String, ForeignKey("patients.id"), nullable=False, index=True)
    doctor_id = Column(String, ForeignKey("users.id"), nullable=False)
    complaint = Column(Text, nullable=True)
    findings = Column(Text, nullable=True)
    treatment = Column(Text, nullable=True)
    advice = Column(Text, nullable=True)
    next_visit = Column(String, nullable=True)
    rx = Column(JSON, nullable=True)        # [{"drug", "dose", "when", "days"}]
    ink = Column(Text, nullable=True)       # PNG data URL of the handwriting pad
    doc_token = Column(String, nullable=True, unique=True, index=True)
    signed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class StoredFile(Base):
    """Patient files kept in the database when no Supabase bucket is configured
    (demos, small clinics). Self-created on first use (app.plan.ensure_tables)."""
    __tablename__ = "stored_files"

    path = Column(String, primary_key=True)
    content_type = Column(String, nullable=True)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
