import httpx
from app.core.config import Settings
from app.providers.base import (
    BaseSTTProvider,
    ProviderConfigurationError,
    ProviderExecutionError,
)


class OpenAIWhisperSTTProvider(BaseSTTProvider):
    name = "openai_whisper"

    def __init__(self, settings: Settings) -> None:
        self.api_key = settings.stt_api_key or settings.llm_api_key
        self.base_url = settings.stt_base_url
        self.model = settings.stt_model

    def _require_key(self) -> None:
        if not self.api_key:
            raise ProviderConfigurationError(
                "STT_API_KEY is not configured. Set STT_API_KEY in backend/.env to enable cloud speech-to-text."
            )

    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str,
        content_type: str,
        timestamp: str = "",
    ) -> dict:
        self._require_key()
        headers = {"Authorization": f"Bearer {self.api_key}"}
        files = {"file": (filename or "chunk.webm", audio_bytes, content_type or "audio/webm")}
        data = {"model": self.model, "response_format": "json"}
        async with httpx.AsyncClient(timeout=45.0) as client:
            res = await client.post(
                f"{self.base_url}/audio/transcriptions",
                headers=headers,
                files=files,
                data=data,
            )
        if res.status_code in (401, 403):
            raise ProviderConfigurationError("STT provider rejected credentials (401/403).")
        if res.status_code >= 400:
            raise ProviderExecutionError(f"STT provider error ({res.status_code}): {res.text[:250]}")
        payload = res.json()
        return {
            "text": (payload.get("text") or "").strip(),
            "timestamp": timestamp,
            "language": payload.get("language", "en"),
            "provider": self.name,
        }

    async def test_connection(self) -> tuple[bool, str]:
        self._require_key()
        headers = {"Authorization": f"Bearer {self.api_key}"}
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(f"{self.base_url}/models", headers=headers)
        if res.status_code == 200:
            return True, f"STT provider connected ({self.model})"
        return False, f"STT provider returned status {res.status_code}"


class DeepgramSTTProvider(BaseSTTProvider):
    name = "deepgram"

    def __init__(self, settings: Settings) -> None:
        self.api_key = settings.stt_api_key
        self.model = settings.stt_model or "nova-2"

    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str,
        content_type: str,
        timestamp: str = "",
    ) -> dict:
        if not self.api_key:
            raise ProviderConfigurationError("STT_API_KEY is not configured for Deepgram.")
        headers = {
            "Authorization": f"Token {self.api_key}",
            "Content-Type": content_type or "audio/webm",
        }
        url = f"https://api.deepgram.com/v1/listen?model={self.model}&smart_format=true"
        async with httpx.AsyncClient(timeout=45.0) as client:
            res = await client.post(url, headers=headers, content=audio_bytes)
        if res.status_code in (401, 403):
            raise ProviderConfigurationError("Deepgram rejected credentials (401/403).")
        if res.status_code >= 400:
            raise ProviderExecutionError(f"Deepgram error ({res.status_code}): {res.text[:250]}")
        data = res.json()
        transcript = (
            data.get("results", {})
            .get("channels", [{}])[0]
            .get("alternatives", [{}])[0]
            .get("transcript", "")
        )
        return {
            "text": transcript.strip(),
            "timestamp": timestamp,
            "language": "en",
            "provider": self.name,
        }

    async def test_connection(self) -> tuple[bool, str]:
        if not self.api_key:
            return False, "STT_API_KEY not configured"
        return True, f"Deepgram configured (model: {self.model})"


class MockSTTProvider(BaseSTTProvider):
    name = "mock"

    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str,
        content_type: str,
        timestamp: str = "",
    ) -> dict:
        if not audio_bytes:
            raise ProviderExecutionError("Empty audio chunk.")
        return {
            "text": "Today we are discussing RAG pipelines and Kubernetes scaling.",
            "timestamp": timestamp,
            "language": "en",
            "provider": self.name,
        }

    async def test_connection(self) -> tuple[bool, str]:
        return True, "Mock STT provider is active."
