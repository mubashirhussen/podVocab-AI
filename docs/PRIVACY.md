# PodVocab AI Privacy & Security

- **No Keys in Extension:** All LLM and STT API keys live exclusively in `backend/.env` and are never shipped in the extension or ZIP.
- **Explicit Consent:** Tab audio capture requires explicit user consent in Settings and user-initiated activation in the popup.
- **Playback Preservation:** Tab audio is routed through `AudioContext.destination` so media continues playing normally.
- **Prompt Injection Defense:** Transcript text is sanitized and wrapped in `<transcript>` data delimiters; LLM responses are strictly validated with Pydantic.
- **Data Control:** Users can export or delete all local and backend dictionary data at any time.
