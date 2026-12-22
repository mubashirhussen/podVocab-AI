import os
import tempfile
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.security import reset_rate_limiter
from app.database.db import init_db
from app.main import create_app


@pytest.fixture()
def client(monkeypatch):
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = os.path.join(tmpdir, "test_podvocab.db")
        monkeypatch.setenv("DATABASE_PATH", db_path)
        monkeypatch.setenv("LLM_PROVIDER", "mock")
        monkeypatch.setenv("STT_PROVIDER", "mock")
        monkeypatch.setenv("BACKEND_API_TOKEN", "")
        monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "100")
        get_settings.cache_clear()
        reset_rate_limiter()
        init_db(db_path)

        app = create_app()
        with TestClient(app) as c:
            yield c
        get_settings.cache_clear()


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["llm_provider"] == "mock"
    assert data["stt_provider"] == "mock"


def test_transcribe_mock_and_empty_error(client):
    res = client.post(
        "/api/transcribe",
        files={"file": ("chunk.webm", b"fake-audio-bytes", "audio/webm")},
        data={"timestamp": "01:12"},
    )
    assert res.status_code == 200
    assert "RAG" in res.json()["text"]
    assert res.json()["timestamp"] == "01:12"

    empty_res = client.post(
        "/api/transcribe",
        files={"file": ("empty.webm", b"", "audio/webm")},
    )
    assert empty_res.status_code == 400


def test_extract_and_explain_terminology(client):
    ext = client.post(
        "/api/terminology/extract",
        json={
            "transcript": "We use RAG with an LLM and deploy it on Kubernetes.",
            "difficulty_level": "Intermediate",
        },
    )
    assert ext.status_code == 200
    terms = [t["term"] for t in ext.json()["terms"]]
    assert "RAG" in terms

    exp = client.post(
        "/api/terminology/explain",
        json={
            "term": "RAG",
            "transcript_context": "We use RAG to ground LLM responses.",
            "difficulty_level": "Beginner",
            "timestamp": "02:15",
        },
    )
    assert exp.status_code == 200
    body = exp.json()
    assert body["term"] == "RAG"
    assert body["difficulty_level"] == "Beginner"
    assert body["timestamp"] == "02:15"


def test_process_transcript_autosave_and_duplicate_context(client):
    res1 = client.post(
        "/api/terminology/process",
        json={
            "transcript": "Our RAG pipeline reduces hallucinations.",
            "source_title": "AI Podcast Ep 1",
            "source_website": "https://youtube.com/watch?v=1",
            "timestamp": "03:00",
            "auto_save": True,
        },
    )
    assert res1.status_code == 200
    assert len(res1.json()["saved_ids"]) >= 1

    # Second occurrence in another context should NOT create a duplicate row
    res2 = client.post(
        "/api/terminology/process",
        json={
            "transcript": "In enterprise search, RAG retrieves private docs.",
            "source_title": "AI Podcast Ep 2",
            "source_website": "https://youtube.com/watch?v=2",
            "timestamp": "08:45",
            "auto_save": True,
        },
    )
    assert res2.status_code == 200

    dict_res = client.get("/api/dictionary?search=RAG")
    assert dict_res.status_code == 200
    rag_items = [i for i in dict_res.json() if i["term"].upper() == "RAG"]
    assert len(rag_items) == 1
    assert len(rag_items[0]["contexts"]) == 2


def test_dictionary_crud_export_import_and_revision(client):
    create = client.post(
        "/api/dictionary",
        json={
            "term": "EBITDA",
            "simple_definition": "Earnings Before Interest, Taxes, Depreciation, and Amortization.",
            "category": "Business",
            "difficulty_level": "Intermediate",
        },
    )
    assert create.status_code == 201
    term_id = create.json()["id"]

    # Update notes & favorite
    upd = client.put(
        f"/api/dictionary/{term_id}",
        json={"favorite": True, "user_notes": "Key SaaS valuation metric"},
    )
    assert upd.status_code == 200
    assert upd.json()["favorite"] is True

    # Revision
    rev = client.post("/api/revision", json={"term_id": term_id, "understood": True})
    assert rev.status_code == 200
    assert rev.json()["understood"] is True
    assert rev.json()["review_count"] == 1

    # Statistics
    stats = client.get("/api/statistics").json()
    assert stats["total_discovered"] == 1
    assert stats["total_learned"] == 1
    assert stats["daily_reviews"] == 1

    # Export JSON & CSV
    exp_json = client.get("/api/dictionary/export?format=json")
    assert exp_json.status_code == 200
    assert exp_json.json()["count"] == 1

    exp_csv = client.get("/api/dictionary/export?format=csv")
    assert exp_csv.status_code == 200
    assert "EBITDA" in exp_csv.text

    # Delete
    del_res = client.delete(f"/api/dictionary/{term_id}")
    assert del_res.status_code == 200

    # Import
    imp_res = client.post(
        "/api/dictionary/import",
        json={
            "terms": [
                {
                    "term": "Zero-Trust",
                    "simple_definition": "Never trust, always verify security model.",
                    "category": "Cybersecurity",
                }
            ]
        },
    )
    assert imp_res.status_code == 200
    assert imp_res.json()["imported_count"] == 1


def test_missing_credentials_returns_503(client, monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "openai_compatible")
    monkeypatch.setenv("LLM_API_KEY", "")
    get_settings.cache_clear()

    res = client.post(
        "/api/terminology/extract",
        json={"transcript": "Kubernetes orchestrates containers."},
    )
    assert res.status_code == 503


def test_api_token_auth_and_rate_limit(client, monkeypatch):
    monkeypatch.setenv("BACKEND_API_TOKEN", "secret-token")
    monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "2")
    get_settings.cache_clear()
    reset_rate_limiter()

    unauth = client.get("/api/health")
    assert unauth.status_code == 401

    reset_rate_limiter()
    ok1 = client.get("/api/health", headers={"X-PodVocab-Token": "secret-token"})
    ok2 = client.get("/api/health", headers={"X-PodVocab-Token": "secret-token"})
    limited = client.get("/api/health", headers={"X-PodVocab-Token": "secret-token"})
    assert ok1.status_code == 200
    assert ok2.status_code == 200
    assert limited.status_code == 429
