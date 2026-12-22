from abc import ABC, abstractmethod
from app.schemas.models import DifficultyLevel, ExplainedTerm, ExtractedTermCandidate


class ProviderConfigurationError(RuntimeError):
    """Raised when a required AI or STT provider credential is missing or invalid."""


class ProviderExecutionError(RuntimeError):
    """Raised when an upstream AI or STT provider call fails."""


class BaseLLMProvider(ABC):
    name: str = "base"

    @abstractmethod
    async def extract_terms(
        self,
        transcript: str,
        context: str,
        difficulty_level: DifficultyLevel,
        max_terms: int,
    ) -> list[ExtractedTermCandidate]:
        raise NotImplementedError

    @abstractmethod
    async def explain_term(
        self,
        term: str,
        transcript_context: str,
        difficulty_level: DifficultyLevel,
        timestamp: str,
    ) -> ExplainedTerm:
        raise NotImplementedError

    @abstractmethod
    async def test_connection(self) -> tuple[bool, str]:
        raise NotImplementedError


class BaseSTTProvider(ABC):
    name: str = "base"

    @abstractmethod
    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str,
        content_type: str,
        timestamp: str = "",
    ) -> dict:
        raise NotImplementedError

    @abstractmethod
    async def test_connection(self) -> tuple[bool, str]:
        raise NotImplementedError
