# PodVocab AI Architecture

1. **Chrome Extension (`extension/`)**:
   - `background/service-worker.js`: Central coordinator managing session state, offscreen audio lifecycle, transcript deduplication, and backend API calls.
   - `audio/offscreen.js`: Captures permitted tab audio via `chrome.tabCapture`, preserves original playback via `AudioContext.destination`, and streams 6s WebM chunks to `/api/transcribe`.
   - `content/content.js`: Observes YouTube captions, buffers segments, and renders the draggable 3-color Floating Terminology Panel.
   - `popup/`, `dictionary/`, `revision/`, `settings/`: Consistent Dark Navy / White / Blue UI pages backed by `chrome.storage.local` + FastAPI sync.
2. **FastAPI Backend (`backend/`)**:
   - `app/providers/`: Pluggable `BaseLLMProvider` & `BaseSTTProvider` with `OpenAICompatibleLLMProvider`, `OpenAIWhisperSTTProvider`, `DeepgramSTTProvider`, and `Mock*` providers.
   - `app/core/security.py`: Sliding-window rate limiter, optional `X-PodVocab-Token` auth, and untrusted transcript sanitization.
   - `app/database/db.py` & `app/services/dictionary_service.py`: SQLite WAL persistence with duplicate-safe context merging and revision tracking.
