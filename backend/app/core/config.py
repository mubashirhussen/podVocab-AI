import os
from functools import lru_cache
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    def __init__(self) -> None:
        self.app_env: str = os.getenv("APP_ENV", "development")
        self.host: str = os.getenv("HOST", "127.0.0.1")
        self.port: int = int(os.getenv("PORT", "8000"))

        raw_origins = os.getenv(
            "ALLOWED_ORIGINS",
            "http://localhost:8000,http://127.0.0.1:8000,chrome-extension://*",
        )
        self.allowed_origins: list[str] = [
            o.strip() for o in raw_origins.split(",") if o.strip()
        ]
        self.backend_api_token: str = os.getenv("BACKEND_API_TOKEN", "").strip()
        self.rate_limit_per_minute: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "60"))
        self.max_audio_bytes: int = int(os.getenv("MAX_AUDIO_BYTES", str(15 * 1024 * 1024)))
        self.max_transcript_chars: int = int(os.getenv("MAX_TRANSCRIPT_CHARS", "12000"))

        default_db = "/tmp/podvocab.db" if os.getenv("VERCEL") else str(BASE_DIR / "podvocab.db")
        db_path = os.getenv("DATABASE_PATH", default_db)
        self.database_path: str = db_path

        # Providers
        self.llm_provider: str = os.getenv("LLM_PROVIDER", "openai_compatible").strip()
        self.llm_api_key: str = os.getenv("LLM_API_KEY", "").strip()
        self.llm_base_url: str = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        self.llm_model: str = os.getenv("LLM_MODEL", "gpt-4o-mini").strip()

        self.stt_provider: str = os.getenv("STT_PROVIDER", "openai_whisper").strip()
        self.stt_api_key: str = os.getenv("STT_API_KEY", "").strip()
        self.stt_base_url: str = os.getenv("STT_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        self.stt_model: str = os.getenv("STT_MODEL", "whisper-1").strip()


@lru_cache()
def get_settings() -> Settings:
    return Settings()
