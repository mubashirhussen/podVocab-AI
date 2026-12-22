from app.core.config import get_settings
from app.providers.base import BaseLLMProvider, BaseSTTProvider
from app.providers.llm_provider import MockLLMProvider, OpenAICompatibleLLMProvider
from app.providers.stt_provider import (
    DeepgramSTTProvider,
    MockSTTProvider,
    OpenAIWhisperSTTProvider,
)


def get_llm_provider() -> BaseLLMProvider:
    settings = get_settings()
    if settings.llm_provider == "mock":
        return MockLLMProvider()
    return OpenAICompatibleLLMProvider(settings)


def get_stt_provider() -> BaseSTTProvider:
    settings = get_settings()
    if settings.stt_provider == "mock":
        return MockSTTProvider()
    if settings.stt_provider == "deepgram":
        return DeepgramSTTProvider(settings)
    return OpenAIWhisperSTTProvider(settings)
