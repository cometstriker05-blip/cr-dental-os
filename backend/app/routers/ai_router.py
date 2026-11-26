"""AI endpoints: the assistant, its confirmation cards, and the admin's AI settings."""
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app import models
from app.ai import agent, client
from app.auth import get_current_user, require_roles
from app.database import get_db

router = APIRouter(prefix="/api/ai", tags=["ai"])

STAFF = (models.UserRole.ADMIN, models.UserRole.DOCTOR, models.UserRole.RECEPTIONIST)
MAX_AUDIO_B64 = 3_000_000          # about 60 s of 16 kHz mono WAV
CALLS_PER_10_MIN = 120             # model calls per person; a chat turn is usually 2-4


class ChatMessage(BaseModel):
    role: str
    text: str = ""


class ChatRequest(BaseModel):
    messages: List[ChatMessage] = []
    text: str = Field(default="", max_length=4000)
    audio: Optional[str] = None
    audio_mime: str = "audio/wav"
    page: Optional[str] = Field(default=None, max_length=200)
    conversation_id: Optional[str] = Field(default=None, max_length=64)
    # Outcomes of cards since the last reply, e.g. "Register a new patient: Patient registered."
    events: List[str] = Field(default=[], max_length=20)


class AiSettingsIn(BaseModel):
    assistant_enabled: Optional[bool] = None
    assistant_name: Optional[str] = Field(default=None, min_length=2, max_length=20, pattern=r"^[A-Za-z][A-Za-z ]*$")
    monthly_budget_usd: Optional[float] = Field(default=None, ge=0, le=5000)
    autopilot: Optional[dict] = None
    brief_recipients: Optional[str] = Field(default=None, max_length=500)


def _authorization(request: Request) -> str:
    return request.headers.get("authorization", "")


@router.get("/status")
def ai_status(db: Session = Depends(get_db), current_user: models.User = Depends(require_roles(*STAFF))):
    """Whether to show the assistant to this person."""
    s = client.status(db)
    settings = client.get_settings(db)
    return {"available": bool(client.private_ready(db) and settings.assistant_enabled), "configured": s["configured"],
            "name": (settings.assistant_name or "Nova").strip(),
            "assistant_enabled": settings.assistant_enabled, "provider": s["provider"], "private": s["private"]}


@router.post("/chat")
async def ai_chat(payload: ChatRequest, request: Request, db: Session = Depends(get_db),
                  current_user: models.User = Depends(require_roles(*STAFF))):
    if not payload.text.strip() and not payload.audio:
        raise HTTPException(status_code=400, detail="Type or say something first.")
    if payload.audio and len(payload.audio) > MAX_AUDIO_B64:
        raise HTTPException(status_code=400, detail="That recording is too long. Keep voice requests under a minute.")
    if payload.audio_mime not in ("audio/wav", "audio/ogg", "audio/mp3", "audio/mpeg", "audio/webm", "audio/flac"):
        raise HTTPException(status_code=400, detail="Unsupported audio format.")
    settings = client.get_settings(db)
    if not settings.assistant_enabled:
        raise HTTPException(status_code=403, detail="The assistant is switched off in Settings.")
    if not client.private_ready(db):
        raise HTTPException(status_code=503, detail="The assistant needs the private Google Cloud connection (Vertex AI), "
                                                    "which isn't set up yet.")
    recent = db.query(func.count(models.AiUsage.id)).filter(
        models.AiUsage.user_id == current_user.id, models.AiUsage.feature == "assistant",
        models.AiUsage.created_at >= datetime.utcnow() - timedelta(minutes=10)).scalar()
    if recent >= CALLS_PER_10_MIN:
        raise HTTPException(status_code=429, detail="That's a lot of requests in a short time. Try again in a few minutes.")
    try:
        return await agent.chat(request.app, _authorization(request), db, current_user,
                                [m.model_dump() for m in payload.messages], payload.text, payload.audio, payload.audio_mime,
                                payload.page, payload.conversation_id, payload.events)
    except client.AIError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/chat/stream")
async def ai_chat_stream(payload: ChatRequest, request: Request, db: Session = Depends(get_db),
                         current_user: models.User = Depends(require_roles(*STAFF))):
    """The assistant's turn as newline-delimited JSON events, so the screen can show
    and follow each step live (the assistant home page). Same checks as /chat."""
    import json as _json
    from fastapi.responses import StreamingResponse
    if not payload.text.strip() and not payload.audio:
        raise HTTPException(status_code=400, detail="Type or say something first.")
    if payload.audio and len(payload.audio) > MAX_AUDIO_B64:
        raise HTTPException(status_code=400, detail="That recording is too long. Keep voice requests under a minute.")
    settings = client.get_settings(db)
    if not settings.assistant_enabled:
        raise HTTPException(status_code=403, detail="The assistant is switched off in Settings.")
    if not client.private_ready(db):
        raise HTTPException(status_code=503, detail="The assistant needs the private Google Cloud connection (Vertex AI), "
                                                    "which isn't set up yet.")
    recent = db.query(func.count(models.AiUsage.id)).filter(
        models.AiUsage.user_id == current_user.id, models.AiUsage.feature == "assistant",
        models.AiUsage.created_at >= datetime.utcnow() - timedelta(minutes=10)).scalar()
    if recent >= CALLS_PER_10_MIN:
        raise HTTPException(status_code=429, detail="That's a lot of requests in a short time. Try again in a few minutes.")

    async def lines():
        try:
            async for event in agent.chat_events(request.app, _authorization(request), db, current_user,
                                                 [m.model_dump() for m in payload.messages], payload.text,
                                                 payload.audio, payload.audio_mime, payload.page,
                                                 payload.conversation_id, payload.events):
                yield _json.dumps(event, default=str) + "\n"
        except client.AIError as e:
            yield _json.dumps({"type": "error", "message": str(e)}) + "\n"
        except Exception:
            yield _json.dumps({"type": "error", "message": "Something went wrong. Please try again."}) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.post("/actions/{action_id}/confirm")
async def confirm(action_id: str, request: Request, db: Session = Depends(get_db),
                  current_user: models.User = Depends(require_roles(*STAFF))):
    return await agent.confirm_action(request.app, _authorization(request), db, current_user, action_id)


@router.post("/actions/{action_id}/cancel")
def cancel(action_id: str, db: Session = Depends(get_db), current_user: models.User = Depends(require_roles(*STAFF))):
    return agent.cancel_action(db, current_user, action_id)


# ---------- admin ----------

def _settings_out(db: Session) -> dict:
    s = client.get_settings(db)
    month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    rows = (db.query(models.AiUsage.feature, func.count(models.AiUsage.id), func.coalesce(func.sum(models.AiUsage.cost_usd), 0.0))
            .filter(models.AiUsage.created_at >= month_start).group_by(models.AiUsage.feature).all())
    return {
        "assistant_enabled": s.assistant_enabled,
        "assistant_name": (s.assistant_name or "Nova").strip(),
        "monthly_budget_usd": s.monthly_budget_usd,
        "autopilot": s.autopilot or {},
        "brief_recipients": s.brief_recipients,
        "status": client.status(db),
        "usage": {
            "month_cost_usd": round(sum(r[2] for r in rows), 4),
            "month_calls": int(sum(r[1] for r in rows)),
            "by_feature": [{"feature": r[0], "calls": int(r[1]), "cost_usd": round(float(r[2]), 4)} for r in rows],
        },
    }


@router.get("/settings")
def get_ai_settings(db: Session = Depends(get_db), current_user: models.User = Depends(require_roles(models.UserRole.ADMIN))):
    return _settings_out(db)


@router.put("/settings")
def save_ai_settings(payload: AiSettingsIn, db: Session = Depends(get_db),
                     current_user: models.User = Depends(require_roles(models.UserRole.ADMIN))):
    s = client.get_settings(db)
    data = payload.model_dump(exclude_unset=True)
    if "autopilot" in data:
        from app.ai.autopilot import AUTOMATIONS
        data["autopilot"] = {k: bool(v) for k, v in (data["autopilot"] or {}).items() if k in AUTOMATIONS}
    for key, value in data.items():
        setattr(s, key, value)
    s.updated_by = current_user.id
    db.commit()
    return _settings_out(db)


@router.post("/test")
def test_ai(db: Session = Depends(get_db), current_user: models.User = Depends(require_roles(models.UserRole.ADMIN))):
    started = datetime.utcnow()
    try:
        res = client.generate(db, [{"role": "user", "parts": [{"text": "Reply with just: OK"}]}],
                              feature="test", user_id=current_user.id, max_output_tokens=1024)
    except client.AIError as e:
        return {"success": False, "message": str(e)}
    ms = int((datetime.utcnow() - started).total_seconds() * 1000)
    where = {"asia-south1": "Mumbai, India", "global": "Google's global servers", None: "Google AI Studio free tier"}.get(
        res.location, res.location)
    return {"success": True, "message": f"Connected: {res.model} answered in {ms} ms ({where}).", "model": res.model}


# ---------- autopilot ----------

@router.api_route("/autopilot/cron", methods=["GET", "POST"])
async def autopilot_cron(request: Request, db: Session = Depends(get_db)):
    """Vercel Cron, once a day. Same secret as the other scheduled job."""
    from app.routers.voice_router import _cron_authorized
    if not _cron_authorized(request):
        raise HTTPException(status_code=401, detail="Invalid or missing cron secret")
    from app.ai import autopilot
    from app import tenancy
    results = {}
    for tenant in tenancy.all_tenants():  # every active clinic, each with its own switches
        if not tenant.active:
            continue
        with tenancy.tenant_session(tenant) as tdb:
            try:
                results[tenant.slug] = await autopilot.run(request.app, tdb)
            except Exception as e:  # one clinic's problem mustn't stop the others
                results[tenant.slug] = {"error": f"{type(e).__name__}: {e}"[:200]}
    # One clinic (the usual single-clinic install): keep the flat shape.
    return next(iter(results.values())) if len(results) == 1 else results


@router.post("/autopilot/run")
async def autopilot_run_now(request: Request, automation: Optional[str] = None, db: Session = Depends(get_db),
                            current_user: models.User = Depends(require_roles(models.UserRole.ADMIN))):
    """Run one automation (or all switched-on ones) now, from Settings. Ignores the Monday-only rule."""
    from app.ai import autopilot
    if automation and automation not in autopilot.AUTOMATIONS:
        raise HTTPException(status_code=400, detail="Unknown automation")
    try:
        return await autopilot.run(request.app, db, only=[automation] if automation else None, force=bool(automation))
    except client.AIError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/autopilot")
def autopilot_overview(db: Session = Depends(get_db), current_user: models.User = Depends(require_roles(models.UserRole.ADMIN))):
    from app.ai import autopilot
    enabled = client.get_settings(db).autopilot or {}
    events = db.query(models.AutopilotEvent).order_by(models.AutopilotEvent.created_at.desc()).limit(30).all()
    return {
        "automations": [{"key": k, "enabled": bool(enabled.get(k)), **v} for k, v in autopilot.AUTOMATIONS.items()],
        "events": [{"automation": e.automation, "summary": e.summary, "ok": e.ok, "created_at": e.created_at.isoformat() + "Z"}
                   for e in events],
    }


@router.get("/brief")
def latest_brief(db: Session = Depends(get_db),
                 current_user: models.User = Depends(require_roles(models.UserRole.ADMIN, models.UserRole.DOCTOR))):
    from app.clock import clinic_today
    brief = db.query(models.AiBrief).order_by(models.AiBrief.created_at.desc()).first()
    if not brief or brief.brief_date < clinic_today() - timedelta(days=1):
        return {"brief": None}
    return {"brief": {"date": brief.brief_date.isoformat(), "text": brief.text, "today": brief.brief_date == clinic_today()}}
