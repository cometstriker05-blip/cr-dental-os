"""
Lightweight audit logging middleware. Logs every non-GET request with the
authenticated user (if any), method, path, and status code. Best-effort:
failures to write the audit log never block the actual request.
"""
import json
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from app.database import SessionLocal
from app import models


class AuditLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)

        if request.method != "GET" and request.url.path.startswith("/api/"):
            try:
                user_id = getattr(request.state, "user_id", None)
                db = SessionLocal()
                try:
                    db.add(models.AuditLog(
                        user_id=user_id,
                        action=f"{request.method} {request.url.path}",
                        resource_type=request.url.path.strip("/").split("/")[1] if "/" in request.url.path.strip("/") else "unknown",
                        resource_id=None,
                        details={"status_code": response.status_code},
                        ip_address=request.client.host if request.client else None,
                    ))
                    db.commit()
                finally:
                    db.close()
            except Exception:
                pass  # never let audit logging break the actual request

        return response
