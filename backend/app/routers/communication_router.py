from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app import models, schemas
from app.auth import get_current_user, require_roles
from app.notifications import send_email, send_sms, send_whatsapp, NotificationError

router = APIRouter(prefix="/api/communication", tags=["communication"])

STAFF_ROLES = (models.UserRole.ADMIN, models.UserRole.RECEPTIONIST, models.UserRole.DOCTOR)


@router.post("/send", response_model=schemas.MessageLogOut)
def send_message(
    payload: schemas.SendMessageRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF_ROLES)),
):
    log = models.MessageLog(
        patient_id=payload.patient_id,
        channel=payload.channel,
        recipient=payload.recipient,
        subject=payload.subject,
        body=payload.body,
        status=models.MessageStatus.QUEUED,
    )
    db.add(log)
    db.flush()

    try:
        if payload.channel == models.MessageChannel.EMAIL:
            send_email(db, payload.recipient, payload.subject or "Message from your dental clinic", payload.body)
        elif payload.channel == models.MessageChannel.SMS:
            send_sms(db, payload.recipient, payload.body)
        elif payload.channel == models.MessageChannel.WHATSAPP:
            send_whatsapp(db, payload.recipient, payload.body)
        log.status = models.MessageStatus.SENT
        log.sent_at = datetime.utcnow()
    except NotificationError as e:
        log.status = models.MessageStatus.FAILED
        log.error = str(e)

    db.commit()
    db.refresh(log)
    return log


@router.get("/logs", response_model=List[schemas.MessageLogOut])
def list_logs(
    patient_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    q = db.query(models.MessageLog)
    if patient_id:
        q = q.filter(models.MessageLog.patient_id == patient_id)
    return q.order_by(models.MessageLog.created_at.desc()).limit(100).all()
