import re
import time
from collections import defaultdict, deque
from fastapi import Header, HTTPException, Request, status
from app.core.config import get_settings

# In-memory sliding window rate limiter keyed by client IP
_request_log: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limiter() -> None:
    _request_log.clear()


async def enforce_rate_limit(request: Request) -> None:
    settings = get_settings()
    limit = settings.rate_limit_per_minute
    if limit <= 0:
        return
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = _request_log[client_ip]
    while window and (now - window[0]) > 60.0:
        window.popleft()
    if len(window) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait before sending more requests.",
        )
    window.append(now)


async def verify_api_token(x_podvocab_token: str | None = Header(default=None)) -> None:
    settings = get_settings()
    if not settings.backend_api_token:
        return
    if x_podvocab_token != settings.backend_api_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-PodVocab-Token header.",
        )


_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def sanitize_untrusted_text(text: str, max_len: int = 12000) -> str:
    """Strip control characters and truncate untrusted transcript text to mitigate prompt injection."""
    cleaned = _CONTROL_CHARS_RE.sub(" ", text or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_len]
