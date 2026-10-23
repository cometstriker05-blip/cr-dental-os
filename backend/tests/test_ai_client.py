import json

import pytest

from app import models
from app.ai import client as ai
from app import document_scan

SA = json.dumps({"type": "service_account", "client_email": "x@y.iam.gserviceaccount.com"})


@pytest.fixture
def vertex(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "dos-pro")
    monkeypatch.setenv("GOOGLE_SERVICE_ACCOUNT_JSON", SA)
    monkeypatch.delenv("VERTEX_LOCATION", raising=False)
    monkeypatch.delenv("AI_ALLOW_GLOBAL", raising=False)
    monkeypatch.delenv("AI_MODELS", raising=False)
    monkeypatch.setattr(ai, "_vertex_token", lambda sa: "tok")


class Resp:
    def __init__(self, status, body):
        self.status_code, self._body, self.text = status, body, json.dumps(body)

    def json(self):
        return self._body


def ok(text="OK", usage=(1200, 80)):
    return Resp(200, {"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}}],
                      "usageMetadata": {"promptTokenCount": usage[0], "candidatesTokenCount": usage[1]}})


class FakeHttp:
    def __init__(self, replies):
        self.replies, self.urls = list(replies), []

    def __call__(self, *a, **k):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def post(self, url, json=None, headers=None, params=None):
        self.urls.append(url)
        return self.replies.pop(0)


def test_routes_stay_in_mumbai_unless_global_is_allowed(vertex, db, monkeypatch):
    urls = [r.url for r in ai.routes(db)]
    assert all(u.startswith("https://asia-south1-aiplatform.googleapis.com/v1/projects/dos-pro/locations/asia-south1/") for u in urls)
    monkeypatch.setenv("AI_ALLOW_GLOBAL", "true")
    assert any("/locations/global/" in r.url for r in ai.routes(db))
    assert ai.status(db)["india_only"] is False


def test_a_busy_moment_is_retried_on_the_same_model(vertex, db, monkeypatch):
    monkeypatch.setattr(ai, "BUSY_RETRY_WAITS", (0, 0, 0))
    http = FakeHttp([Resp(429, {"error": {"message": "Resource exhausted"}}), ok("hello")])
    monkeypatch.setattr(ai.httpx, "Client", http)
    res = ai.generate(db, [{"role": "user", "parts": [{"text": "hi"}]}], feature="test")
    assert res.text == "hello" and res.model == ai.REGION_MODELS["asia-south1"][0] and len(http.urls) == 2


def test_still_busy_moves_to_the_next_model_then_says_busy(vertex, db, monkeypatch):
    monkeypatch.setattr(ai, "BUSY_RETRY_WAITS", (0, 0, 0))
    busy = lambda: Resp(429, {"error": {"message": "Resource exhausted"}})
    monkeypatch.setattr(ai.httpx, "Client", FakeHttp([busy() for _ in range(6)]))
    with pytest.raises(ai.AIError, match="busy right now"):
        ai.generate(db, [{"role": "user", "parts": [{"text": "hi"}]}], feature="test")
    failed = db.query(models.AiUsage).filter(models.AiUsage.ok == False).one()  # noqa: E712
    assert "429" in failed.error


def test_busy_model_falls_through_and_usage_is_metered(vertex, db, monkeypatch):
    monkeypatch.setattr(ai, "BUSY_RETRY_WAITS", (0,))
    http = FakeHttp([Resp(503, {"error": {"message": "high demand"}}), ok("hello")])
    monkeypatch.setattr(ai.httpx, "Client", http)
    res = ai.generate(db, [{"role": "user", "parts": [{"text": "hi"}]}], feature="test")
    assert res.text == "hello" and res.model == ai.REGION_MODELS["asia-south1"][1]
    row = db.query(models.AiUsage).one()
    assert row.feature == "test" and row.location == "asia-south1" and row.cost_usd > 0


def test_bad_request_is_not_retried(vertex, db, monkeypatch):
    http = FakeHttp([Resp(400, {"error": {"message": "bad"}})])
    monkeypatch.setattr(ai.httpx, "Client", http)
    with pytest.raises(ai.AIError):
        ai.generate(db, [{"role": "user", "parts": [{"text": "hi"}]}], feature="test")
    assert len(http.urls) == 1


def test_cost_estimate_uses_list_prices():
    assert ai.estimate_cost("gemini-3.5-flash", 1_000_000, 0) == 1.5
    assert ai.estimate_cost("gemini-3.8-flash", 0, 1_000_000) in (3.75, 7.5)


def test_off_switch(monkeypatch, db):
    monkeypatch.setenv("AI_DISABLED", "true")
    with pytest.raises(ai.AIError):
        ai.check_budget(db)


def test_diary_uses_vertex_when_configured(vertex, db, monkeypatch):
    http = FakeHttp([ok('{"full_name": "Priya V", "phone": "9840123456"}')])
    monkeypatch.setattr(ai.httpx, "Client", http)
    out = document_scan._vision_extract(db, b"png", "image/png", "prompt", "Handwriting recognition")
    assert out["full_name"] == "Priya V"
    assert db.query(models.AiUsage).one().feature == "diary"


def test_ai_tables_are_created_on_first_use(db):
    from app.database import engine
    from sqlalchemy import inspect, text
    with engine.begin() as conn:
        for t in reversed(ai.AI_TABLES):
            conn.execute(text(f"DROP TABLE IF EXISTS {t}"))
    assert "ai_settings" not in inspect(engine).get_table_names()
    settings = ai.get_settings(db)
    assert settings.monthly_budget_usd == 25.0
    assert set(ai.AI_TABLES) <= set(inspect(engine).get_table_names())


def test_a_cut_off_answer_is_an_error_not_half_a_brief(vertex, db, monkeypatch):
    cut = Resp(200, {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"role": "model", "parts": [{"text": "- Yesterday's collections were"}]}}],
                     "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 5}})
    monkeypatch.setattr(ai.httpx, "Client", FakeHttp([cut]))
    with pytest.raises(ai.AIError, match="cut off"):
        ai.generate(db, [{"role": "user", "parts": [{"text": "hi"}]}], feature="brief")
