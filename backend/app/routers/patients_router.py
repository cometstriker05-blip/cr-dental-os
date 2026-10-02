import csv
import io
from datetime import datetime, date
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from sqlalchemy.orm import Session
from sqlalchemy import func, or_

from app.database import get_db
from app.enrich import contains_pattern
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.clock import clinic_now
from app.notifications import NotificationError

router = APIRouter(prefix="/api/patients", tags=["patients"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)


@router.post("", response_model=schemas.PatientOut)
def create_patient(
    payload: schemas.PatientCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
    ),
):
    data = payload.model_dump()
    data["full_name"] = (data["full_name"] or "").strip()
    data["phone"] = (data["phone"] or "").strip()
    if not data["full_name"] or not data["phone"]:
        raise HTTPException(status_code=400, detail="Name and phone number are required")
    patient = models.Patient(**data)
    db.add(patient)
    db.commit()
    return patient


@router.get("", response_model=List[schemas.PatientListOut])
def list_patients(
    search: Optional[str] = Query(None, description="Search by name or phone"),
    skip: int = 0,
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.Patient)
    if search and search.strip():
        term = search.strip()
        like = contains_pattern(term)
        digits = "".join(ch for ch in term if ch.isdigit())
        conditions = [models.Patient.full_name.ilike(like, escape="\\"), models.Patient.phone.ilike(like, escape="\\")]
        if len(digits) >= 4 and digits != term:
            # "98400 12345" should still find 9840012345.
            conditions.append(models.Patient.phone.ilike(f"%{digits}%"))
        q = q.filter(or_(*conditions))
    patients = q.order_by(models.Patient.created_at.desc()).offset(max(0, skip)).limit(max(1, min(limit, 200))).all()
    if not patients:
        return []

    ids = [p.id for p in patients]
    now = clinic_now()
    active = [models.AppointmentStatus.CANCELLED, models.AppointmentStatus.NO_SHOW]
    last_visits = dict(
        db.query(models.Appointment.patient_id, func.max(models.Appointment.start_time))
        .filter(models.Appointment.patient_id.in_(ids), models.Appointment.status.notin_(active),
                or_(models.Appointment.end_time < now,
                    models.Appointment.status == models.AppointmentStatus.COMPLETED))
        .group_by(models.Appointment.patient_id).all()
    )
    next_visits = dict(
        db.query(models.Appointment.patient_id, func.min(models.Appointment.start_time))
        .filter(models.Appointment.patient_id.in_(ids), models.Appointment.end_time >= now,
                models.Appointment.status.notin_(active + [models.AppointmentStatus.COMPLETED]))
        .group_by(models.Appointment.patient_id).all()
    )
    balances = dict(
        db.query(models.Invoice.patient_id, func.sum(models.Invoice.total - models.Invoice.amount_paid))
        .filter(models.Invoice.patient_id.in_(ids),
                models.Invoice.status.in_([models.InvoiceStatus.UNPAID, models.InvoiceStatus.PARTIALLY_PAID]))
        .group_by(models.Invoice.patient_id).all()
    )
    return [
        schemas.PatientListOut(
            **schemas.PatientOut.model_validate(p).model_dump(),
            last_visit=last_visits.get(p.id),
            next_visit=next_visits.get(p.id),
            balance_due=round(max(0.0, balances.get(p.id) or 0.0), 2),
        )
        for p in patients
    ]


@router.get("/{patient_id}", response_model=schemas.PatientOut)
def get_patient(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


@router.patch("/{patient_id}", response_model=schemas.PatientOut)
def update_patient(
    patient_id: str,
    payload: schemas.PatientUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(
        require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)
    ),
):
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(patient, field, value)
    db.commit()
    return patient


@router.delete("/{patient_id}")
def delete_patient(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN)),
):
    """
    Only for records created by mistake (duplicates, typos). A patient with any
    clinical or billing history can't be deleted — those records must be kept,
    and deleting would also fail on the foreign keys pointing at the patient.
    """
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    history = {
        "appointments": models.Appointment,
        "clinical notes": models.ClinicalNote,
        "invoices": models.Invoice,
        "treatment plans": models.TreatmentPlan,
        "chart entries": models.DentalChartEntry,
        "documents": models.PatientDocument,
        "lab cases": models.LabCase,
    }
    found = [label for label, model in history.items()
             if db.query(model).filter(model.patient_id == patient_id).first()]
    if found:
        raise HTTPException(
            status_code=409,
            detail=f"{patient.full_name} has {', '.join(found)} on file, so this record can't be deleted. "
                   "Medical and billing history must be kept.",
        )

    # Housekeeping rows that only exist to reach the patient.
    for model in (models.WaitlistEntry, models.CallSchedule, models.VoiceCallLog,
                  models.RecallCampaignTarget, models.MessageLog, models.ConsentDocument):
        db.query(model).filter(model.patient_id == patient_id).delete(synchronize_session=False)
    db.query(models.Referral).filter(models.Referral.referring_patient_id == patient_id).update(
        {"referring_patient_id": None}, synchronize_session=False)
    db.query(models.Referral).filter(models.Referral.converted_patient_id == patient_id).update(
        {"converted_patient_id": None}, synchronize_session=False)
    db.delete(patient)
    db.commit()
    return {"ok": True}


@router.get("/{patient_id}/timeline")
def patient_timeline(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    from app.routers.appointments_router import _with_names
    from app.routers.billing_router import _out as invoices_out

    appointments = (
        db.query(models.Appointment)
        .filter(models.Appointment.patient_id == patient_id)
        .order_by(models.Appointment.start_time.desc())
        .all()
    )
    notes = (
        db.query(models.ClinicalNote)
        .filter(models.ClinicalNote.patient_id == patient_id)
        .order_by(models.ClinicalNote.created_at.desc())
        .all()
    )
    invoices = (
        db.query(models.Invoice)
        .filter(models.Invoice.patient_id == patient_id)
        .order_by(models.Invoice.created_at.desc())
        .all()
    )
    doctors = {
        u.id: u for u in db.query(models.User).filter(models.User.id.in_({n.doctor_id for n in notes}))
    } if notes else {}
    note_out = []
    for n in notes:
        item = schemas.ClinicalNoteOut.model_validate(n)
        doc = doctors.get(n.doctor_id)
        if doc:
            item.doctor_name = doc.name
            item.doctor_qualification = doc.qualification
            item.doctor_registration_number = doc.registration_number
        note_out.append(item)
    return {
        "appointments": _with_names(db, appointments),
        "clinical_notes": note_out,
        "invoices": invoices_out(db, invoices),
    }


@router.post("/scan")
async def scan_patient_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    """
    Extracts patient fields from a photo/scan of an old paper record.
    Returns extracted data WITHOUT saving anything — the frontend shows this
    in an editable form for staff to review and confirm before it becomes
    a real patient record.
    """
    if file.content_type not in ("image/jpeg", "image/png", "image/webp", "image/gif"):
        raise HTTPException(status_code=400, detail="Please upload a JPEG, PNG, WebP, or GIF image")

    image_bytes = await file.read()
    if len(image_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image too large (max 10MB)")

    from app.document_scan import extract_patient_from_image
    try:
        extracted = extract_patient_from_image(db, image_bytes, file.content_type)
    except NotificationError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return extracted


@router.post("/scribble")
async def read_scribble(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    """
    Reads a handwritten note drawn on a tablet (the digital appointment diary)
    and returns the patient + appointment fields it recognised. Saves NOTHING —
    the receptionist reviews and confirms in the UI first, since handwriting
    recognition is fallible and a wrong phone number is a real problem.
    """
    if file.content_type not in ("image/png", "image/jpeg", "image/webp"):
        raise HTTPException(status_code=400, detail="Scribble must be a PNG, JPEG, or WebP image")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Nothing was written yet")
    if len(image_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image too large (max 10MB)")

    from app.document_scan import extract_from_scribble
    try:
        return extract_from_scribble(db, image_bytes, file.content_type)
    except NotificationError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        # Defensive: never leak a raw 500/traceback to the client.
        raise HTTPException(status_code=500, detail="Handwriting recognition failed unexpectedly. Please try again.")


REQUIRED_CSV_COLUMNS = {"full_name", "phone"}
OPTIONAL_CSV_COLUMNS = {
    "date_of_birth", "gender", "email", "address", "medical_history", "dental_history",
    "allergies", "current_medications", "insurance_provider", "insurance_policy_number",
}


@router.post("/bulk-import")
async def bulk_import_patients(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.RECEPTIONIST)),
):
    """
    Bulk-imports patients from a CSV. Expected columns (header row required):
    full_name, phone are required; date_of_birth, gender, email, address,
    medical_history, dental_history, allergies, current_medications,
    insurance_provider, insurance_policy_number are optional.

    Rows with errors are skipped and reported — valid rows are still imported,
    so one bad row doesn't block the rest of the batch.
    """
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a .csv file")

    raw = await file.read()
    try:
        text = raw.decode("utf-8-sig")  # handles Excel's BOM-prefixed CSV exports
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="Could not read file as UTF-8 text")

    reader = csv.DictReader(io.StringIO(text))
    if reader.fieldnames is None:
        raise HTTPException(status_code=400, detail="CSV appears to be empty")

    missing_required = REQUIRED_CSV_COLUMNS - set(c.strip().lower() for c in reader.fieldnames)
    if missing_required:
        raise HTTPException(
            status_code=400,
            detail=f"CSV is missing required column(s): {sorted(missing_required)}. "
                   f"Required: {sorted(REQUIRED_CSV_COLUMNS)}",
        )

    created = 0
    errors = []
    total_rows = 0
    for row_num, row in enumerate(reader, start=2):  # row 1 is the header
        total_rows += 1
        row = {k.strip().lower(): (v.strip() if v else None) for k, v in row.items() if k}

        full_name = row.get("full_name")
        phone = row.get("phone")
        if not full_name or not phone:
            errors.append({"row": row_num, "error": "Missing required full_name or phone"})
            continue

        patient_data = {"full_name": full_name, "phone": phone}
        for col in OPTIONAL_CSV_COLUMNS:
            if row.get(col):
                patient_data[col] = row[col]

        if "date_of_birth" in patient_data:
            try:
                patient_data["date_of_birth"] = datetime.strptime(
                    patient_data["date_of_birth"], "%Y-%m-%d"
                ).date()
            except ValueError:
                errors.append({"row": row_num, "error": f"Invalid date_of_birth '{patient_data['date_of_birth']}', expected YYYY-MM-DD — row imported without this field"})
                del patient_data["date_of_birth"]

        try:
            patient = models.Patient(**patient_data)
            db.add(patient)
            db.commit()
            created += 1
        except Exception as e:
            db.rollback()
            errors.append({"row": row_num, "error": str(e)})

    return {"created": created, "errors": errors, "total_rows": total_rows}
