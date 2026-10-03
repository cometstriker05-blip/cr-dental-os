import json

import pytest

from app import document_scan
from app.notifications import NotificationError


class FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload
        self.text = json.dumps(payload)

    def json(self):
        return self._payload


def reply(obj, thought=None):
    parts = ([{"text": thought, "thought": True}] if thought else []) + [{"text": json.dumps(obj)}]
    return FakeResponse(200, {"candidates": [{"content": {"parts": parts}}]})


@pytest.fixture
def gemini_only(monkeypatch):
    monkeypatch.setattr(document_scan, "_get_anthropic_key", lambda db: None)
    monkeypatch.setattr(document_scan, "_get_gemini", lambda db: ("test-key", document_scan.DEFAULT_GEMINI_MODEL))


def test_reads_json_and_skips_thought_parts(monkeypatch, gemini_only):
    calls = []

    def post(url, json, headers, timeout):
        calls.append((url, json))
        return reply({"full_name": "Meena R"}, thought="Looking at the first line...")

    monkeypatch.setattr(document_scan.requests, "post", post)
    out = document_scan._vision_extract(None, b"img", "image/png", "prompt", "Reading")
    assert out == {"full_name": "Meena R"}
    url, body = calls[0]
    assert document_scan.DEFAULT_GEMINI_MODEL in url
    # Room for the model's thinking as well as the answer.
    assert body["generationConfig"]["maxOutputTokens"] >= 4096
    assert body["generationConfig"]["responseMimeType"] == "application/json"


def test_falls_back_when_preferred_model_is_unavailable(monkeypatch, gemini_only):
    urls = []

    def post(url, json, headers, timeout):
        urls.append(url)
        if document_scan.DEFAULT_GEMINI_MODEL in url:
            return FakeResponse(404, {"error": {"message": "model not found"}})
        return reply({"full_name": "Arun K"})

    monkeypatch.setattr(document_scan.requests, "post", post)
    assert document_scan._vision_extract(None, b"img", "image/png", "p", "Reading") == {"full_name": "Arun K"}
    assert document_scan.FALLBACK_GEMINI_MODELS[0] in urls[-1]


def test_busy_model_falls_back(monkeypatch, gemini_only):
    def post(url, json, headers, timeout):
        if document_scan.DEFAULT_GEMINI_MODEL in url:
            return FakeResponse(503, {"error": {"code": 503, "message": "This model is currently experiencing high demand.", "status": "UNAVAILABLE"}})
        return reply({"full_name": "Divya S"})

    monkeypatch.setattr(document_scan.requests, "post", post)
    assert document_scan._vision_extract(None, b"img", "image/png", "p", "Reading") == {"full_name": "Divya S"}


def test_bad_key_is_reported_not_retried(monkeypatch, gemini_only):
    urls = []

    def post(url, json, headers, timeout):
        urls.append(url)
        return FakeResponse(400, {"error": {"message": "API key not valid. Please pass a valid API key.", "status": "INVALID_ARGUMENT"}})

    monkeypatch.setattr(document_scan.requests, "post", post)
    with pytest.raises(NotificationError, match="400"):
        document_scan._vision_extract(None, b"img", "image/png", "p", "Reading")
    assert len(urls) == 1


def test_walks_the_whole_chain_when_models_are_busy(monkeypatch, gemini_only):
    urls = []
    last = document_scan.FALLBACK_GEMINI_MODELS[-1]

    def post(url, json, headers, timeout):
        urls.append(url)
        if last in url:
            return reply({"full_name": "Lakshmi N"})
        return FakeResponse(503, {"error": {"code": 503, "message": "high demand", "status": "UNAVAILABLE"}})

    monkeypatch.setattr(document_scan.requests, "post", post)
    assert document_scan._vision_extract(None, b"img", "image/png", "p", "Reading") == {"full_name": "Lakshmi N"}
    assert len(urls) == 1 + len(document_scan.FALLBACK_GEMINI_MODELS)
