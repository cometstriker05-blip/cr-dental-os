from app import storage
from app.config import settings


def test_new_style_secret_key_goes_on_the_apikey_header(monkeypatch):
    monkeypatch.setattr(settings, "supabase_service_key", "sb_secret_abc123")
    assert storage._headers() == {"apikey": "sb_secret_abc123"}


def test_legacy_service_role_jwt_is_also_sent_as_bearer(monkeypatch):
    monkeypatch.setattr(settings, "supabase_service_key", "eyJhbGciOi.payload.sig")
    assert storage._headers() == {"apikey": "eyJhbGciOi.payload.sig", "Authorization": "Bearer eyJhbGciOi.payload.sig"}
