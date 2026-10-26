"""
Lightweight audit logging middleware. Logs every non-GET request with the
authenticated user (if any), method, path, and status code. Best-effort:
failures to write the audit log never block the actual request.

The write runs as a background task after the response is sent, in the
threadpool — so staff never wait on it, and the (synchronous) database call
never stalls the event loop for other requests.
"""
from starlette.background import BackgroundTask
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from app.database import SessionLocal
from app import models


def _write(user_id, method: str, path: str, status_code: int, ip: str | None, source: str | None = None,
           tenant=None):
    try:
        from app import tenancy
        db = tenancy.session_for(tenant) if tenant is not None else SessionLocal()
        try:
            parts = path.strip("/").split("/")
            db.add(models.AuditLog(
                user_id=user_id,
                action=f"{method} {path}",
                resource_type=parts[1] if len(parts) > 1 else "unknown",
                resource_id=None,
                # "assistant" when the change was confirmed from an AI assistant card.
                details={"status_code": status_code, **({"source": source} if source else {})},
                ip_address=ip,
            ))
            db.commit()
        finally:
            db.close()
    except Exception:
        pass  # never let audit logging break the actual request


class AuditLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)

        if request.method != "GET" and request.url.path.startswith("/api/"):
            task = BackgroundTask(
                _write,
                getattr(request.state, "user_id", None),
                request.method,
                request.url.path,
                response.status_code,
                request.client.host if request.client else None,
                request.headers.get("x-dos-source"),
                getattr(request.state, "tenant", None),  # the clinic whose tables the request used
            )
            existing = response.background
            if existing is None:
                response.background = task
            else:
                async def both():
                    await existing()
                    await task()
                response.background = BackgroundTask(both)

        return response
