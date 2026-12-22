import os
import sys
import tempfile
from pathlib import Path
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.security import reset_rate_limiter  # noqa: E402
from app.database.db import init_db  # noqa: E402
from app.main import create_app  # noqa: E402


def test_end_to_end_audio_to_dictionary_export(monkeypatch):
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = os.path.join(tmpdir, "integration.db")
        monkeypatch.setenv("DATABASE_PATH", db_path)
        monkeypatch.setenv("LLM_PROVIDER", "mock")
        monkeypatch.setenv("STT_PROVIDER", "mock")
        monkeypatch.setenv("BACKEND_API_TOKEN", "")
        get_settings.cache_clear()
        reset_rate_limiter()
        init_db(db_path)

        app = create_app()
        with TestClient(app) as client:
            # 1. Simulate audio chunk transcription
            tr = client.post(
                "/api/transcribe",
                files={"file": ("tab.webm", b"audio-bytes", "audio/webm")},
                data={"timestamp": "04:20"},
            )
            assert tr.status_code == 200
            transcript_text = tr.json()["text"]

            # 2. Process transcript -> extract & explain & auto-save
            proc = client.post(
                "/api/terminology/process",
                json={
                    "transcript": transcript_text,
                    "source_title": "Engineering Podcast",
                    "source_website": "https://www.youtube.com/watch?v=demo",
                    "timestamp": "04:20",
                    "auto_save": True,
                },
            )
            assert proc.status_code == 200
            assert len(proc.json()["explanations"]) >= 1

            # 3. Verify persistence & export
            items = client.get("/api/dictionary").json()
            assert len(items) >= 1
            csv_export = client.get("/api/dictionary/export?format=csv")
            assert csv_export.status_code == 200
            assert "Engineering Podcast" in csv_export.text
        get_settings.cache_clear()
