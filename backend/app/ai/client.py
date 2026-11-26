"""The one door to Gemini for every AI feature.

Provider order:
  1. Vertex AI on Google Cloud, when GOOGLE_CLOUD_PROJECT and a service-account
     key (GOOGLE_SERVICE_ACCOUNT_JSON, the whole JSON file) are set. Regional
     Vertex endpoints refuse plain API keys, so it has to be a service account. Paid Google Cloud terms: prompts aren't used to train models, and with
     VERTEX_LOCATION=asia-south1 requests are served from Mumbai.
  2. The Gemini API key saved in Settings -> Connected services (free tier).
     Google may use free-tier prompts to improve its products, so it suits
     made-up data only.

Within a provider, models are tried in order when one is busy, out of quota or
missing (free-tier 503s are common). Every call is metered in ai_usage, and a
monthly spending cap (Settings -> AI) stops calls before they cost money.
"""
import json
import os
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional

import httpx
from sqlalchemy import func
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from app import models
from app.database import SessionLocal

# Per 1M tokens (input, output), list prices used for the cost estimate only.
# Gemini 3.7/3.8 Flash are at introductory prices until 31 Dec 2026.
PRICES = {
    "gemini-3.8-flash": (0.75, 3.75),
    "gemini-3.7-flash": (0.75, 3.75),
    "gemini-3.5-flash": (1.50, 9.00),
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "gemini-3.1-flash-lite": (0.30, 2.50),
}
UNKNOWN_PRICE = (1.50, 9.00)

# Models per region, best first. asia-south1 (Mumbai) keeps data in India.
REGION_MODELS = {
    "asia-south1": ["gemini-3.5-flash", "gemini-3.5-flash-lite"],
    "global": ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash"],
}
STUDIO_MODELS = ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash-lite"]

RETRYABLE = (404, 429, 500, 502, 503, 504)
# Vertex's shared regional capacity runs out for moments at a time (429/503).
# Wait and retry the same model before moving on; most bursts clear in seconds.
BUSY = (429, 503)
BUSY_RETRY_WAITS = (0, 1.5, 4.0)


class AIError(Exception):
    """A failure worth showing to the person using the app, in plain words."""


@dataclass
class Route:
    provider: str          # vertex | studio
    model: str
    location: Optional[str]
    url: str
    headers: dict
    params: dict = field(default_factory=dict)


@dataclass
class Result:
    content: dict           # the model's content object, verbatim (keeps thought signatures)
    text: str
    function_calls: list    # [{"name", "args"}]
    model: str
    provider: str
    input_tokens: int
    output_tokens: int
    cost_usd: float
    location: Optional[str] = None


# ---------- configuration ----------

def vertex_settings() -> Optional[dict]:
    project = os.getenv("GOOGLE_CLOUD_PROJECT") or os.getenv("VERTEX_PROJECT_ID")
    sa_json = os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON")
    if not project or not sa_json:
        return None
    location = os.getenv("VERTEX_LOCATION", "asia-south1").strip() or "asia-south1"
    models_env = [m.strip() for m in os.getenv("AI_MODELS", "").split(",") if m.strip()]
    regions = [location]
    # Only leave the chosen region when the clinic has allowed it.
    if location != "global" and os.getenv("AI_ALLOW_GLOBAL", "").lower() == "true":
        regions.append("global")
    return {"project": project, "sa_json": sa_json, "regions": regions, "models": models_env}


def _studio_key(db: Session) -> Optional[str]:
    from app.document_scan import _get_gemini
    return _get_gemini(db)[0]


def status(db: Session) -> dict:
    """What the Settings page shows: which provider, where, and whether data stays private."""
    v = vertex_settings()
    if v:
        return {"configured": True, "provider": "vertex", "region": v["regions"][0],
                "models": v["models"] or REGION_MODELS.get(v["regions"][0], REGION_MODELS["global"]),
                "private": True, "india_only": v["regions"] == ["asia-south1"]}
    if _studio_key(db):
        return {"configured": True, "provider": "studio", "region": None, "models": STUDIO_MODELS,
                "private": False, "india_only": False}
    return {"configured": False, "provider": None, "region": None, "models": [], "private": False, "india_only": False}


def private_ready(db: Session) -> bool:
    """Features that read whole patient records (assistant, morning brief) only run
    on a provider whose terms keep prompts out of model training: Vertex AI. The
    free Gemini key qualifies only if AI_ALLOW_FREE_TIER=true (demo installs)."""
    s = status(db)
    return bool(s["configured"] and (s["private"] or os.getenv("AI_ALLOW_FREE_TIER", "").lower() == "true"))


def require_private(db: Session) -> None:
    if not private_ready(db):
        raise AIError("The assistant needs the private Google Cloud connection (Vertex AI). "
                      "An admin can set it up; the free Gemini key isn't used for patient records.")


_token_lock = threading.Lock()
_token_cache = {"token": None, "expires": 0.0}


def _vertex_token(sa_json: str) -> str:
    with _token_lock:
        if _token_cache["token"] and time.time() < _token_cache["expires"] - 300:
            return _token_cache["token"]
        from google.oauth2 import service_account
        import google.auth.transport.requests
        try:
            info = json.loads(sa_json)
        except json.JSONDecodeError:
            raise AIError("The Google Cloud key (GOOGLE_SERVICE_ACCOUNT_JSON) isn't valid JSON. Paste the whole key file.")
        try:
            creds = service_account.Credentials.from_service_account_info(
                info, scopes=["https://www.googleapis.com/auth/cloud-platform"])
            creds.refresh(google.auth.transport.requests.Request())
        except Exception as e:
            raise AIError(f"Google Cloud refused the service-account key ({type(e).__name__}). "
                          "Check GOOGLE_SERVICE_ACCOUNT_JSON holds the whole key file and the account has the Vertex AI User role.")
        _token_cache["token"] = creds.token
        _token_cache["expires"] = creds.expiry.timestamp() if creds.expiry else time.time() + 3000
        return creds.token


def routes(db: Session) -> list[Route]:
    v = vertex_settings()
    if v:
        out = []
        auth_headers = {"Authorization": f"Bearer {_vertex_token(v['sa_json'])}"}
        for region in v["regions"]:
            host = "aiplatform.googleapis.com" if region == "global" else f"{region}-aiplatform.googleapis.com"
            for model in v["models"] or REGION_MODELS.get(region, REGION_MODELS["global"]):
                url = (f"https://{host}/v1/projects/{v['project']}/locations/{region}"
                       f"/publishers/google/models/{model}:generateContent")
                out.append(Route("vertex", model, region, url, dict(auth_headers)))
        return out
    key = _studio_key(db)
    if key:
        models_env = [m.strip() for m in os.getenv("AI_MODELS", "").split(",") if m.strip()]
        return [Route("studio", m, None,
                      f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
                      {"x-goog-api-key": key}) for m in models_env or STUDIO_MODELS]
    raise AIError("AI isn't set up yet. An admin can connect Google Cloud (Vertex AI) or a Gemini key in Settings.")


# ---------- budget and metering ----------

AI_TABLES = ["ai_settings", "ai_usage", "ai_actions", "autopilot_events", "ai_briefs", "ai_conversations"]
_tables_checked: set = set()  # schemas already checked this process


def _ensure_tables(db: Session) -> None:
    """Production doesn't auto-create schema (see app.main), so the first AI
    request after a deploy creates the AI tables once, in the requesting
    clinic's schema. Idempotent; a racing instance that loses just finds them there."""
    from app.database import Base
    db.rollback()
    try:
        Base.metadata.create_all(bind=db.get_bind(), tables=[Base.metadata.tables[t] for t in AI_TABLES], checkfirst=True)
    except Exception:
        pass
    # Columns added to AI tables after they first shipped.
    bind = db.get_bind()
    if bind.dialect.name == "postgresql":
        from sqlalchemy import text as _text
        try:
            with bind.begin() as conn:
                conn.execute(_text("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS assistant_name VARCHAR"))
        except Exception:
            pass


def get_settings(db: Session) -> models.AiSettings:
    tenant = db.info.get("tenant")
    key = tenant.schema if tenant is not None else None
    if key not in _tables_checked:  # once per clinic per server start: picks up AI tables added in later releases
        _ensure_tables(db)
        _tables_checked.add(key)
    try:
        row = db.query(models.AiSettings).first()
    except (ProgrammingError, OperationalError):
        _ensure_tables(db)
        row = db.query(models.AiSettings).first()
    if not row:
        row = models.AiSettings(assistant_enabled=True, monthly_budget_usd=25.0, autopilot={})
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def month_spend(db: Session) -> float:
    start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return float(db.query(func.coalesce(func.sum(models.AiUsage.cost_usd), 0.0))
                 .filter(models.AiUsage.created_at >= start).scalar() or 0.0)


def check_budget(db: Session) -> None:
    if os.getenv("AI_DISABLED", "").lower() == "true":
        raise AIError("AI features are switched off for this clinic.")
    cap = get_settings(db).monthly_budget_usd or 0
    if cap > 0 and month_spend(db) >= cap:
        raise AIError("This month's AI spending limit has been reached. An admin can raise it in Settings -> AI.")


def estimate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    price_in, price_out = PRICES.get(model, UNKNOWN_PRICE)
    if datetime.utcnow() >= datetime(2027, 1, 1) and model in ("gemini-3.8-flash", "gemini-3.7-flash"):
        price_in, price_out = price_in * 2, price_out * 2
    return round(input_tokens / 1e6 * price_in + output_tokens / 1e6 * price_out, 6)


def _side_session(db: Session) -> Session:
    """A separate session on the same clinic's tables, so metering commits independently."""
    from sqlalchemy.orm import Session as _S
    side = _S(bind=db.get_bind(), expire_on_commit=False)
    side.info.update(db.info)
    return side


def _record(db_or_none, user_id, feature, route: Route, usage: dict, ok=True, error=None) -> float:
    inp = int(usage.get("promptTokenCount") or 0)
    out = int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0)
    cost = estimate_cost(route.model, inp, out)
    db = _side_session(db_or_none) if db_or_none is not None else SessionLocal()
    try:
        db.add(models.AiUsage(user_id=user_id, feature=feature, provider=route.provider, model=route.model,
                              location=route.location, input_tokens=inp, output_tokens=out, cost_usd=cost,
                              ok=ok, error=(error or "")[:300] or None))
        db.commit()
    except Exception:
        db.rollback()  # metering must never break the feature
    finally:
        db.close()
    return cost


# ---------- calls ----------

def _body(contents, system, tools, json_output, max_output_tokens, temperature):
    body = {"contents": contents, "generationConfig": {"maxOutputTokens": max_output_tokens}}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    if tools:
        body["tools"] = [{"functionDeclarations": tools}]
    if json_output:
        body["generationConfig"]["responseMimeType"] = "application/json"
    if temperature is not None:
        body["generationConfig"]["temperature"] = temperature
    return body


def _parse(db: Session, route: Route, data: dict, user_id, feature) -> Result:
    candidates = data.get("candidates") or []
    if not candidates:
        reason = (data.get("promptFeedback") or {}).get("blockReason")
        raise AIError(f"The AI declined to answer{f' ({reason})' if reason else ''}. Try rephrasing.")
    if candidates[0].get("finishReason") == "MAX_TOKENS" and not any(
            "functionCall" in p for p in (candidates[0].get("content") or {}).get("parts", [])):
        _record(db, user_id, feature, route, data.get("usageMetadata") or {}, ok=False, error="cut off at MAX_TOKENS")
        raise AIError("The AI's answer was cut off before it finished. Try a narrower question.")
    content = candidates[0].get("content") or {"role": "model", "parts": []}
    content.setdefault("role", "model")
    parts = content.get("parts") or []
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    calls = [{"name": p["functionCall"]["name"], "args": p["functionCall"].get("args") or {},
              "id": p["functionCall"].get("id")} for p in parts if "functionCall" in p]
    usage = data.get("usageMetadata") or {}
    cost = _record(db, user_id, feature, route, usage)
    return Result(content, text, calls, route.model, route.provider,
                  int(usage.get("promptTokenCount") or 0),
                  int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0), cost,
                  route.location)


def _error_text(resp) -> str:
    try:
        return (resp.json().get("error") or {}).get("message") or resp.text[:300]
    except Exception:
        return resp.text[:300]


def _fail(source_db, user_id, feature, errors: list, statuses: list):
    """Log the technical detail for the admin; tell staff something they can act on."""
    db = _side_session(source_db) if source_db is not None else SessionLocal()
    try:
        db.add(models.AiUsage(user_id=user_id, feature=feature, provider="vertex" if vertex_settings() else "studio",
                              model="-", ok=False, error=" | ".join(errors)[:300]))
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()
    if statuses and all(s in BUSY for s in statuses):
        raise AIError("Google's AI service is busy right now. Please try again in a minute.")
    raise AIError("The AI service couldn't answer right now. " + " | ".join(errors)[:600])


def generate(db: Session, contents: list, *, feature: str, user_id: Optional[str] = None, system: str = None,
             tools: list = None, json_output=False, max_output_tokens=8192, temperature=None,
             timeout=90.0) -> Result:
    """Synchronous call (diary, scans, background jobs)."""
    check_budget(db)
    body = _body(contents, system, tools, json_output, max_output_tokens, temperature)
    errors, statuses = [], []
    with httpx.Client(timeout=timeout) as http:
        for route in routes(db):
            for wait in BUSY_RETRY_WAITS:
                if wait:
                    time.sleep(wait)
                resp = http.post(route.url, json=body, headers=route.headers, params=route.params)
                if resp.status_code not in BUSY:
                    break
            if resp.status_code == 200:
                return _parse(db, route, resp.json(), user_id, feature)
            statuses.append(resp.status_code)
            errors.append(f"{route.model}@{route.location or 'studio'}: {resp.status_code} {_error_text(resp)}")
            if resp.status_code not in RETRYABLE:
                break
    _fail(db, user_id, feature, errors, statuses)


async def agenerate(db: Session, contents: list, *, feature: str, user_id: Optional[str] = None, system: str = None,
                    tools: list = None, json_output=False, max_output_tokens=8192, temperature=None,
                    timeout=90.0) -> Result:
    """Async call (the assistant, which also makes in-app requests while it works)."""
    import anyio
    check_budget(db)
    body = _body(contents, system, tools, json_output, max_output_tokens, temperature)
    route_list = await anyio.to_thread.run_sync(routes, db)  # token refresh is blocking
    errors, statuses = [], []
    async with httpx.AsyncClient(timeout=timeout) as http:
        for route in route_list:
            for wait in BUSY_RETRY_WAITS:
                if wait:
                    await anyio.sleep(wait)
                resp = await http.post(route.url, json=body, headers=route.headers, params=route.params)
                if resp.status_code not in BUSY:
                    break
            if resp.status_code == 200:
                return _parse(db, route, resp.json(), user_id, feature)
            statuses.append(resp.status_code)
            errors.append(f"{route.model}@{route.location or 'studio'}: {resp.status_code} {_error_text(resp)}")
            if resp.status_code not in RETRYABLE:
                break
    _fail(db, user_id, feature, errors, statuses)
