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
        db_path = os.path.join(tmpdir, "test_vocab.db")
        monkeypatch.setenv("DATABASE_PATH", db_path)
        monkeypatch.setenv("LLM_PROVIDER", "mock")
        monkeypatch.setenv("STT_PROVIDER", "mock")
        monkeypatch.setenv("BACKEND_API_TOKEN", "")
        monkeypatch.setenv("RATE_LIMIT_PER_MINUTE", "200")
        get_settings.cache_clear()
        reset_rate_limiter()
        init_db(db_path)

        app = create_app()
        with TestClient(app) as c:
            yield c
        get_settings.cache_clear()


def test_three_level_classification_and_autosave(client):
    res = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": "To improve system resilience, we need better implementation and deterministic epistemology.",
            "source_title": "Systems Podcast",
            "timestamp": "10:15",
            "auto_save": True,
        },
    )
    assert res.status_code == 200
    items = {i["term"].lower(): i for i in res.json()["items"]}

    assert items["improve"]["difficulty_level"] == "Beginner"
    assert items["resilience"]["difficulty_level"] == "Intermediate"
    assert items["implementation"]["difficulty_level"] == "Intermediate"
    assert items["deterministic"]["difficulty_level"] == "Hard"
    assert items["epistemology"]["difficulty_level"] == "Hard"
    assert len(res.json()["saved_ids"]) >= 4


def test_context_dependent_meaning_and_reclassify(client):
    res = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": "The neural model weights were trained on large text corpora.",
            "auto_save": True,
        },
    )
    assert res.status_code == 200
    items = res.json()["items"]
    model_item = next(i for i in items if i["term"].lower() == "model")
    assert "AI/ML" in model_item["contextual_meaning"]

    saved = client.get("/api/vocabulary?search=model").json()
    term_id = saved[0]["id"]

    reclass = client.post(
        "/api/vocabulary/reclassify",
        json={
            "term_id": term_id,
            "new_context": "Our business subscription revenue model relies on recurring margin.",
        },
    )
    assert reclass.status_code == 200
    assert "business context" in reclass.json()["contextual_meaning"].lower()


def test_acronyms_multiword_and_duplicate_occurrence_count(client):
    p1 = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": "Cognitive dissonance can affect zero-trust architecture and RAG.",
            "source_title": "Ep 1",
            "timestamp": "01:00",
            "auto_save": True,
        },
    )
    assert p1.status_code == 200
    terms1 = {i["term"].lower() for i in p1.json()["items"]}
    assert "cognitive dissonance" in terms1
    assert "zero-trust" in terms1
    assert "rag" in terms1

    # Second occurrence should increment occurrence_count without creating a duplicate row
    p2 = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": "We improved RAG latency again.",
            "source_title": "Ep 2",
            "timestamp": "05:00",
            "auto_save": True,
        },
    )
    assert p2.status_code == 200
    rag_rows = [r for r in client.get("/api/vocabulary?search=RAG").json() if r["term"].lower() == "rag"]
    assert len(rag_rows) == 1
    assert rag_rows[0]["occurrence_count"] == 2


def test_manual_lookup_and_misspelled_uncertainty(client):
    good = client.post(
        "/api/vocabulary/lookup",
        json={"term": "superposition", "context": "Quantum bits exist in superposition.", "save": True},
    )
    assert good.status_code == 200
    assert good.json()["difficulty_level"] == "Hard"
    assert good.json()["uncertain"] is False

    bad = client.post(
        "/api/vocabulary/lookup",
        json={"term": "epistemolgy", "save": True},
    )
    assert bad.status_code == 200
    assert bad.json()["uncertain"] is True
    assert bad.json()["confidence_level"] == "Low"
    assert "Epistemology" in bad.json()["spelling_suggestions"]


def test_batch_process_statistics_and_known_filter(client):
    batch = client.post(
        "/api/vocabulary/batch-process",
        json={
            "segments": [
                {"transcript": "We must improve reliability.", "auto_save": True},
                {"transcript": "Stochastic optimization scales Kubernetes.", "auto_save": True},
            ]
        },
    )
    assert batch.status_code == 200
    assert len(batch.json()) == 2

    stats = client.get("/api/vocabulary/statistics").json()
    assert stats["total_detected"] >= 3
    assert stats["beginner_count"] >= 1
    assert stats["hard_count"] >= 1

    all_items = client.get("/api/vocabulary").json()
    first_id = all_items[0]["id"]
    upd = client.put(f"/api/vocabulary/{first_id}", json={"known": True, "understood": True})
    assert upd.status_code == 200
    assert upd.json()["known"] is True

    known_only = client.get("/api/vocabulary?known=true").json()
    assert any(i["id"] == first_id for i in known_only)


def test_juxtaposition_superposition_and_mastered_familiarity(client):
    sentence = "And so these things exist in a juxtaposition or superposition."
    res = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": sentence,
            "source_title": "Nikhil Kamath x Balaji Srinivasan",
            "timestamp": "14:22",
            "auto_save": True,
        },
    )
    assert res.status_code == 200
    items = {i["term"].lower(): i for i in res.json()["items"]}
    assert "juxtaposition" in items
    assert "superposition" in items
    assert items["juxtaposition"]["difficulty_level"] == "Hard"
    assert items["superposition"]["difficulty_level"] == "Hard"
    assert items["juxtaposition"]["simple_definition"]
    assert items["superposition"]["simple_definition"]

    # Mark juxtaposition as Mastered; next encounter should increment occurrence_count but omit it from live items
    saved = client.get("/api/vocabulary?search=juxtaposition").json()
    jux_id = saved[0]["id"]
    client.put(f"/api/vocabulary/{jux_id}", json={"familiarity_status": "Mastered", "known": True})

    res2 = client.post(
        "/api/vocabulary/process",
        json={"transcript": sentence, "timestamp": "16:00", "auto_save": True},
    )
    assert res2.status_code == 200
    terms2 = {i["term"].lower() for i in res2.json()["items"]}
    assert "juxtaposition" not in terms2
    assert "superposition" in terms2

    updated_jux = client.get(f"/api/vocabulary/{jux_id}").json()
    assert updated_jux["occurrence_count"] == 2


def test_excludes_basic_words_for_intermediate_and_hard_filter(client):
    res = client.post(
        "/api/vocabulary/process",
        json={
            "transcript": "We had coffee and drinks at work before we decide to invest in constructions, yet the juxtaposition and epistemology remain profound.",
            "learner_level": "Intermediate",
            "auto_save": False,
        },
    )
    assert res.status_code == 200
    terms = {i["term"].lower() for i in res.json()["items"]}
    for basic in ("drinks", "coffee", "work", "decide", "invest", "constructions"):
        assert basic not in terms
    assert "juxtaposition" in terms
    assert "epistemology" in terms
    assert "profound" in terms
