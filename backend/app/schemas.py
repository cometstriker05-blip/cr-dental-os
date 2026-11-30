from datetime import datetime, date, timezone
from typing import Annotated, Literal, Optional, List, Dict
from pydantic import AfterValidator, BaseModel, EmailStr, ConfigDict, Field, PlainSerializer

# Audit timestamps are stored as naive UTC (see app/clock.py). Emitting them
# with an explicit offset lets browsers show them in local time; without it,
# "2026-09-24T09:30:00" is read as local and lands 5h30m off in Chennai.
# Appointment start/end times are clinic wall-clock and stay plain datetime.
UtcDatetime = Annotated[
    datetime,
    PlainSerializer(
        lambda v: v.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z") if v.tzinfo is None else v.isoformat(),
        return_type=str,
        when_used="json",
    ),
]

from app.models import (
    UserRole, AppointmentStatus, ToothCondition, InvoiceStatus,
    TreatmentPlanStatus, TreatmentPlanItemStatus, DocumentCategory,
)


# ---------- Auth / Users ----------
class UserCreate(BaseModel):
    name: str
    email: EmailStr
    phone: Optional[str] = None
    password: str
    role: UserRole = UserRole.RECEPTIONIST
    specialization: Optional[str] = None
    qualification: Optional[str] = None
    registration_number: Optional[str] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    email: str
    phone: Optional[str] = None
    role: UserRole
    specialization: Optional[str] = None
    qualification: Optional[str] = None
    registration_number: Optional[str] = None
    is_active: bool
    must_change_password: bool = False
    last_login_at: Optional[UtcDatetime] = None


class ClinicRef(BaseModel):
    slug: str
    name: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    clinic: Optional[ClinicRef] = None  # which clinic this sign-in belongs to


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    specialization: Optional[str] = None
    qualification: Optional[str] = None
    registration_number: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


class AdminResetPasswordRequest(BaseModel):
    new_password: str


class StaffUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    role: Optional[UserRole] = None
    specialization: Optional[str] = None
    qualification: Optional[str] = None
    registration_number: Optional[str] = None


class FeeItem(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    price: float = Field(ge=0)


class ClinicProfileBase(BaseModel):
    clinic_name: str = "Your clinic"
    tagline: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    website: Optional[str] = None
    gstin: Optional[str] = None
    lead_doctor: Optional[str] = None
    invoice_footer: Optional[str] = None
    prescription_footer: Optional[str] = None
    working_hours: Optional[str] = None
    fee_schedule: Optional[List[FeeItem]] = None


class ClinicProfileOut(ClinicProfileBase):
    model_config = ConfigDict(from_attributes=True)
    updated_at: Optional[UtcDatetime] = None


# ---------- Patients ----------
class PatientCreate(BaseModel):
    full_name: str
    date_of_birth: Optional[date] = None
    gender: Optional[str] = None
    phone: str
    email: Optional[EmailStr] = None
    address: Optional[str] = None
    chief_complaint: Optional[str] = None
    medical_history: Optional[str] = None
    dental_history: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    insurance_provider: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    family_group_id: Optional[str] = None
    language_preference: Optional[str] = None
    branch_id: Optional[str] = None


class PatientUpdate(BaseModel):
    full_name: Optional[str] = None
    date_of_birth: Optional[date] = None
    gender: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[EmailStr] = None
    address: Optional[str] = None
    chief_complaint: Optional[str] = None
    medical_history: Optional[str] = None
    dental_history: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    insurance_provider: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    language_preference: Optional[str] = None
    branch_id: Optional[str] = None


class PatientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    full_name: str
    date_of_birth: Optional[date] = None
    gender: Optional[str] = None
    phone: str
    email: Optional[str] = None
    address: Optional[str] = None
    chief_complaint: Optional[str] = None
    medical_history: Optional[str] = None
    dental_history: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    insurance_provider: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    family_group_id: Optional[str] = None
    language_preference: Optional[str] = None
    branch_id: Optional[str] = None
    no_show_risk_score: Optional[float] = None
    created_at: UtcDatetime


class PatientListOut(PatientOut):
    last_visit: Optional[datetime] = None       # clinic wall-clock, like appointment times
    next_visit: Optional[datetime] = None
    balance_due: float = 0.0


# ---------- Appointments ----------
class AppointmentCreate(BaseModel):
    patient_id: str
    doctor_id: str
    chair_id: Optional[str] = None
    start_time: datetime
    end_time: datetime
    reason: Optional[str] = None
    notes: Optional[str] = None


class AppointmentUpdate(BaseModel):
    doctor_id: Optional[str] = None
    chair_id: Optional[str] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    status: Optional[AppointmentStatus] = None
    reason: Optional[str] = None
    notes: Optional[str] = None
    cancellation_reason: Optional[str] = None


class AppointmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    doctor_id: str
    chair_id: Optional[str] = None
    start_time: datetime
    end_time: datetime
    status: AppointmentStatus
    reason: Optional[str] = None
    notes: Optional[str] = None
    cancellation_reason: Optional[str] = None


class AppointmentDetailOut(AppointmentOut):
    """Appointment plus the names the calendar shows, so the UI doesn't need
    every patient and doctor loaded just to label a slot."""
    patient_name: Optional[str] = None
    patient_phone: Optional[str] = None
    no_show_risk_score: Optional[float] = None
    doctor_name: Optional[str] = None
    confirmed_at: Optional[UtcDatetime] = None
    checked_in_at: Optional[UtcDatetime] = None
    updated_at: Optional[UtcDatetime] = None
    # What the doctor needs at a glance on the waiting list.
    patient_dob: Optional[date] = None
    patient_gender: Optional[str] = None
    patient_alerts: Optional[str] = None
    # Set once a completed visit has been billed, so the desk isn't offered "Bill" twice.
    invoice_id: Optional[str] = None
    invoice_status: Optional[str] = None


# ---------- Dental Chart ----------
def _fdi_tooth(n: Optional[int]) -> Optional[int]:
    """FDI notation: quadrant 1-4 with teeth 1-8 (permanent), 5-8 with 1-5 (primary)."""
    if n is None:
        return n
    q, t = divmod(n, 10)
    if (1 <= q <= 4 and 1 <= t <= 8) or (5 <= q <= 8 and 1 <= t <= 5):
        return n
    raise ValueError(f"{n} isn't a valid FDI tooth number (e.g. 11-48, or 51-85 for primary teeth)")


ToothNumber = Annotated[int, AfterValidator(_fdi_tooth)]
OptionalToothNumber = Annotated[Optional[int], AfterValidator(_fdi_tooth)]


class DentalChartEntryCreate(BaseModel):
    patient_id: str
    tooth_number: ToothNumber
    surface: Optional[str] = None
    condition: ToothCondition
    notes: Optional[str] = None
    treatment_plan: Optional[str] = None


class DentalChartEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    tooth_number: int
    surface: Optional[str] = None
    condition: ToothCondition
    notes: Optional[str] = None
    treatment_plan: Optional[str] = None
    recorded_at: UtcDatetime


# ---------- Clinical Notes ----------
class ClinicalNoteCreate(BaseModel):
    patient_id: str
    appointment_id: Optional[str] = None
    note: str
    prescription: Optional[str] = None


class ClinicalNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    doctor_id: str
    appointment_id: Optional[str] = None
    note: str
    prescription: Optional[str] = None
    created_at: UtcDatetime
    doctor_name: Optional[str] = None
    doctor_qualification: Optional[str] = None
    doctor_registration_number: Optional[str] = None


# ---------- Billing ----------
class InvoiceItemCreate(BaseModel):
    description: str = Field(min_length=1)
    quantity: int = Field(default=1, gt=0)
    unit_price: float = Field(ge=0)
    tax_percent: float = Field(default=0.0, ge=0, le=100)


class InvoiceCreate(BaseModel):
    patient_id: str
    appointment_id: Optional[str] = None
    # An invoice with no lines totals zero, which then reads as "unpaid" forever.
    items: List[InvoiceItemCreate] = Field(min_length=1)
    discount: float = Field(default=0.0, ge=0)
    notes: Optional[str] = None
    # Optional payment taken at the counter while billing.
    payment: Optional["PaymentCreate"] = None


class InvoiceItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    description: str
    quantity: int
    unit_price: float
    tax_percent: float


# ---------- Treatment Plans ----------
class TreatmentPlanItemCreate(BaseModel):
    description: str
    tooth_number: OptionalToothNumber = None
    cost: float = 0.0
    status: Optional[TreatmentPlanItemStatus] = None


class TreatmentPlanItemUpdate(BaseModel):
    description: Optional[str] = None
    tooth_number: OptionalToothNumber = None
    cost: Optional[float] = None
    status: Optional[TreatmentPlanItemStatus] = None


class TreatmentPlanItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    description: str
    tooth_number: Optional[int] = None
    cost: float
    status: TreatmentPlanItemStatus


class TreatmentPlanCreate(BaseModel):
    patient_id: str
    title: str
    notes: Optional[str] = None
    items: List[TreatmentPlanItemCreate] = []


class TreatmentPlanUpdate(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None
    status: Optional[TreatmentPlanStatus] = None


class TreatmentPlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    title: str
    notes: Optional[str] = None
    status: TreatmentPlanStatus
    invoice_id: Optional[str] = None
    created_at: UtcDatetime
    updated_at: UtcDatetime
    items: List[TreatmentPlanItemOut] = []


# ---------- Patient Documents ----------
class PatientDocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    filename: str
    mime_type: Optional[str] = None
    category: DocumentCategory
    size_bytes: Optional[int] = None
    created_at: UtcDatetime
    url: Optional[str] = None  # short-lived signed URL, populated by the router


PaymentMethod = Literal["cash", "upi", "card", "bank_transfer", "insurance", "other"]


class PaymentCreate(BaseModel):
    # Without gt=0 a negative amount sails past the overpayment check and
    # drives amount_paid below zero.
    amount: float = Field(gt=0)
    method: PaymentMethod = "cash"
    reference: Optional[str] = None


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    amount: float
    method: str
    reference: Optional[str] = None
    paid_at: UtcDatetime


class InvoiceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    invoice_number: str
    patient_id: str
    patient_name: Optional[str] = None
    patient_phone: Optional[str] = None
    appointment_id: Optional[str] = None
    status: InvoiceStatus
    subtotal: float
    tax_total: float
    discount: float = 0.0
    total: float
    amount_paid: float
    notes: Optional[str] = None
    items: List[InvoiceItemOut] = []
    payments: List[PaymentOut] = []
    created_at: UtcDatetime


# ---------- Dashboard ----------
class BillingSummary(BaseModel):
    collected_today: float
    collected_this_month: float
    outstanding_total: float
    outstanding_count: int
    invoiced_this_month: float
    by_method_this_month: Dict[str, float]


class RevenueTrendPoint(BaseModel):
    date: str
    revenue: float


class StatusCount(BaseModel):
    status: str
    count: int


class UpcomingAppointment(AppointmentOut):
    patient_name: Optional[str] = None
    patient_phone: Optional[str] = None
    doctor_name: Optional[str] = None


class DashboardSummary(BaseModel):
    todays_appointments: int
    checked_in_today: int
    revenue_today: float
    outstanding_total: float
    outstanding_count: int = 0
    patients_total: int
    new_patients_this_month: int = 0
    revenue_this_month: float = 0.0
    upcoming_appointments: List[UpcomingAppointment]
    revenue_trend: List[RevenueTrendPoint] = []
    appointment_status_breakdown: List[StatusCount] = []
    today_schedule: List["AppointmentDetailOut"] = []
    attention: "AttentionDigest" = None  # type: ignore[assignment]


class AttentionItem(BaseModel):
    id: str
    title: str
    detail: Optional[str] = None
    patient_id: Optional[str] = None
    phone: Optional[str] = None


class AttentionDigest(BaseModel):
    lab_ready: List[AttentionItem] = []
    lab_overdue: List[AttentionItem] = []
    low_stock: List[AttentionItem] = []
    waitlist_waiting: int = 0
    recall_due: int = 0
    birthdays: List[AttentionItem] = []


from app.models import (
    StockMovementType, PurchaseOrderStatus, LabCaseStatus, LabCaseType,
    AttendanceStatus, LeaveStatus, WaitlistStatus, RecallCampaignStatus,
    MessageChannel, MessageStatus,
)


# ---------- Branches ----------
class BranchCreate(BaseModel):
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    is_headquarters: Optional[bool] = None


class BranchUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None
    is_headquarters: Optional[bool] = None


class BranchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    is_active: bool
    is_headquarters: bool = False
    created_at: Optional[UtcDatetime] = None


class BranchStats(BaseModel):
    patients: int
    staff: int
    doctors: int
    chairs: int
    revenue_collected: float
    outstanding: float


class BranchWithStats(BranchOut):
    stats: BranchStats


class BranchOverview(BaseModel):
    total_branches: int
    active_branches: int
    assigned_patients: int
    unassigned_patients: int
    total_chairs: int
    total_staff: int


# ---------- Inventory ----------
class VendorCreate(BaseModel):
    name: str
    contact_person: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None


class VendorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    contact_person: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    is_active: bool


class InventoryItemCreate(BaseModel):
    name: str
    category: Optional[str] = None
    unit: str = "unit"
    quantity_on_hand: float = 0.0
    reorder_threshold: float = 0.0
    unit_cost: float = 0.0
    vendor_id: Optional[str] = None
    expiry_date: Optional[date] = None
    batch_number: Optional[str] = None
    branch_id: Optional[str] = None


class InventoryItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    category: Optional[str] = None
    unit: str
    quantity_on_hand: float
    reorder_threshold: float
    unit_cost: float
    vendor_id: Optional[str] = None
    expiry_date: Optional[date] = None
    batch_number: Optional[str] = None
    branch_id: Optional[str] = None


class StockMovementCreate(BaseModel):
    item_id: str
    movement_type: StockMovementType
    quantity: float
    notes: Optional[str] = None


class StockMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    item_id: str
    movement_type: StockMovementType
    quantity: float
    notes: Optional[str] = None
    created_at: UtcDatetime


class PurchaseOrderItemCreate(BaseModel):
    item_id: str
    quantity_ordered: float
    unit_cost: float


class PurchaseOrderCreate(BaseModel):
    vendor_id: str
    notes: Optional[str] = None
    items: List[PurchaseOrderItemCreate]


class PurchaseOrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    item_id: str
    quantity_ordered: float
    quantity_received: float
    unit_cost: float


class PurchaseOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    vendor_id: str
    status: PurchaseOrderStatus
    notes: Optional[str] = None
    items: List[PurchaseOrderItemOut] = []
    created_at: UtcDatetime


class ReceiveStockRequest(BaseModel):
    purchase_order_item_id: str
    quantity_received: float


# ---------- Lab ----------
class LabCaseCreate(BaseModel):
    patient_id: str
    doctor_id: str
    case_type: LabCaseType
    external_lab_name: Optional[str] = None
    tooth_numbers: Optional[str] = None
    notes: Optional[str] = None
    expected_delivery: Optional[date] = None


class LabCaseUpdate(BaseModel):
    status: Optional[LabCaseStatus] = None
    external_lab_name: Optional[str] = None
    notes: Optional[str] = None
    expected_delivery: Optional[date] = None


class LabCaseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    doctor_name: Optional[str] = None
    doctor_id: str
    case_type: LabCaseType
    status: LabCaseStatus
    external_lab_name: Optional[str] = None
    tooth_numbers: Optional[str] = None
    notes: Optional[str] = None
    submitted_at: UtcDatetime
    expected_delivery: Optional[date] = None
    delivered_at: Optional[UtcDatetime] = None


# ---------- Staff / HR ----------
class AttendanceCreate(BaseModel):
    user_id: str
    date: date
    status: AttendanceStatus = AttendanceStatus.PRESENT
    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    notes: Optional[str] = None


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    date: date
    status: AttendanceStatus
    check_in: Optional[datetime] = None
    check_out: Optional[datetime] = None
    notes: Optional[str] = None


class LeaveRequestCreate(BaseModel):
    start_date: date
    end_date: date
    reason: Optional[str] = None


class LeaveRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    user_name: Optional[str] = None
    start_date: date
    end_date: date
    reason: Optional[str] = None
    status: LeaveStatus
    created_at: UtcDatetime


class ShiftAssignmentCreate(BaseModel):
    user_id: str
    branch_id: Optional[str] = None
    day_of_week: int
    start_time: str
    end_time: str


class ShiftAssignmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    branch_id: Optional[str] = None
    day_of_week: int
    start_time: str
    end_time: str


# ---------- Waitlist ----------
class WaitlistEntryCreate(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    preferred_date: Optional[date] = None
    reason: Optional[str] = None


class WaitlistEntryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    patient_name: Optional[str] = None
    patient_phone: Optional[str] = None
    doctor_name: Optional[str] = None
    doctor_id: Optional[str] = None
    preferred_date: Optional[date] = None
    reason: Optional[str] = None
    status: WaitlistStatus
    created_at: UtcDatetime


# ---------- CRM ----------
class RecallCampaignCreate(BaseModel):
    name: str
    description: Optional[str] = None
    target_criteria: Optional[str] = None
    patient_ids: List[str] = []
    # Also add every patient not seen in this many months (see /reminders/recall-due).
    due_months: Optional[int] = Field(default=None, ge=1, le=60)


class RecallCampaignOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    description: Optional[str] = None
    target_criteria: Optional[str] = None
    status: RecallCampaignStatus
    target_count: int = 0
    contacted_count: int = 0
    created_at: UtcDatetime


class ReferralCreate(BaseModel):
    referring_patient_id: Optional[str] = None
    referred_name: str
    referred_phone: Optional[str] = None


class ReferralOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    referring_patient_id: Optional[str] = None
    referring_patient_name: Optional[str] = None
    referred_name: str
    referred_phone: Optional[str] = None
    converted: bool
    converted_patient_id: Optional[str] = None
    created_at: UtcDatetime


# ---------- Communication ----------
class SendMessageRequest(BaseModel):
    patient_id: Optional[str] = None
    channel: MessageChannel
    recipient: str
    subject: Optional[str] = None
    body: str


class MessageLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: Optional[str] = None
    channel: MessageChannel
    recipient: str
    subject: Optional[str] = None
    body: str
    status: MessageStatus
    error: Optional[str] = None
    created_at: UtcDatetime


from app.models import IntegrationProvider


# ---------- Integrations ----------
class IntegrationConfigCreate(BaseModel):
    config: Dict[str, str]


class IntegrationConfigOut(BaseModel):
    provider: IntegrationProvider
    is_active: bool
    configured_fields: List[str]  # field names only — never return secret values
    updated_at: UtcDatetime


class IntegrationTestResult(BaseModel):
    success: bool
    message: str


from app.models import (
    VoiceCallDirection, VoiceCallPurpose, VoiceCallStatus, VoiceCallOutcome, CallScheduleStatus,
)


# ---------- AI Voice Receptionist ----------
class VoiceCallLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: Optional[str] = None
    patient_name: Optional[str] = None
    appointment_id: Optional[str] = None
    campaign_target_id: Optional[str] = None
    direction: VoiceCallDirection
    purpose: VoiceCallPurpose
    status: VoiceCallStatus
    outcome: Optional[VoiceCallOutcome] = None
    provider: str
    provider_call_id: Optional[str] = None
    to_number: str
    language: Optional[str] = None
    voice_persona: Optional[str] = None
    transcript: Optional[str] = None
    recording_url: Optional[str] = None
    structured_result: Optional[dict] = None
    error: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    started_at: Optional[UtcDatetime] = None
    ended_at: Optional[UtcDatetime] = None
    duration_seconds: Optional[int] = None
    cost: Optional[float] = None
    created_at: UtcDatetime


class CallScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    patient_id: str
    appointment_id: Optional[str] = None
    campaign_target_id: Optional[str] = None
    purpose: VoiceCallPurpose
    run_at: datetime
    status: CallScheduleStatus
    attempts: int
    max_attempts: int
    last_attempt_at: Optional[UtcDatetime] = None
    created_at: UtcDatetime


class VoicePersonaSettingsUpdate(BaseModel):
    default_language: Optional[str] = None
    supported_languages: Optional[List[str]] = None
    voice_persona_id: Optional[str] = None
    phone_number_id: Optional[str] = None
    persona_name: Optional[str] = None
    greeting_script: Optional[str] = None
    review_link: Optional[str] = None


class VoicePersonaSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    default_language: str
    supported_languages: Optional[List[str]] = None
    voice_persona_id: Optional[str] = None
    phone_number_id: Optional[str] = None
    persona_name: Optional[str] = None
    greeting_script: Optional[str] = None
    review_link: Optional[str] = None
    updated_at: Optional[UtcDatetime] = None


class CampaignTriggerRequest(BaseModel):
    run_at: Optional[datetime] = None


class PlaceCallRequest(BaseModel):
    patient_id: str
    purpose: VoiceCallPurpose = VoiceCallPurpose.REMINDER_CUSTOM
    appointment_id: Optional[str] = None
    simulate: bool = False  # demo mode: log a realistic call without dialing via Vapi


InvoiceCreate.model_rebuild()

DashboardSummary.model_rebuild()
