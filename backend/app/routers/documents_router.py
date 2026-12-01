from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app import storage

router = APIRouter(prefix="/api/documents", tags=["documents"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)

MAX_BYTES = 25 * 1024 * 1024  # 25 MB — comfortably covers OPG/CBCT stills


def _with_url(doc: models.PatientDocument, db: Session = None) -> schemas.PatientDocumentOut:
    out = schemas.PatientDocumentOut.model_validate(doc)
    out.url = storage.signed_url(doc.storage_path, db=db)
    return out


@router.post("", response_model=schemas.PatientDocumentOut)
async def upload_document(
    patient_id: str = Form(...),
    category: models.DocumentCategory = Form(models.DocumentCategory.OTHER),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    patient = db.query(models.Patient).filter(models.Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File too large (max 25 MB)")
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        # Other clinics' files sit under their own folder in the shared bucket.
        tenant = db.info.get("tenant")
        folder = f"clinics/{tenant.slug}/{patient_id}" if tenant is not None and tenant.schema else patient_id
        path = storage.upload_file(folder, file.filename or "file", data, file.content_type or "application/octet-stream", db=db)
    except storage.StorageError as e:
        raise HTTPException(status_code=400, detail=str(e))

    doc = models.PatientDocument(
        patient_id=patient_id,
        filename=file.filename or "file",
        mime_type=file.content_type,
        category=category,
        storage_path=path,
        size_bytes=len(data),
        uploaded_by=current_user.id,
    )
    db.add(doc)
    db.commit()
    return _with_url(doc, db)


@router.get("", response_model=List[schemas.PatientDocumentOut])
def list_documents(
    patient_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.PatientDocument)
    if patient_id:
        q = q.filter(models.PatientDocument.patient_id == patient_id)
    docs = q.order_by(models.PatientDocument.created_at.desc()).all()
    return [_with_url(d, db) for d in docs]


@router.delete("/{doc_id}")
def delete_document(
    doc_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    doc = db.query(models.PatientDocument).filter(models.PatientDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    try:
        storage.delete_file(doc.storage_path, db=db)
    except storage.StorageError:
        pass  # DB row still gets removed even if the object is already gone
    db.delete(doc)
    db.commit()
    return {"ok": True}


files_router = APIRouter(tags=["documents"])


@files_router.get("/api/files/{path:path}")
def serve_file(path: str, exp: int, sig: str, db: Session = Depends(get_db)):
    """A patient file kept in the database, behind a signed link that expires."""
    from fastapi.responses import Response
    if not storage.verify(path, exp, sig):
        raise HTTPException(status_code=403, detail="This link has expired. Reopen the file from the patient's record.")
    row = db.get(models.StoredFile, path)
    if not row:
        raise HTTPException(status_code=404, detail="File not found")
    return Response(row.data, media_type=row.content_type or "application/octet-stream",
                    headers={"Cache-Control": "private, max-age=600", "Content-Disposition": "inline"})
