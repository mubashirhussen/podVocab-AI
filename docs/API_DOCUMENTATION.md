# PodVocab AI REST API Documentation

Base URL: `http://127.0.0.1:8000/api`

- `GET /health` — Service & provider configuration status
- `POST /transcribe` — Multipart audio chunk transcription (`file`, `timestamp`)
- `POST /terminology/extract` — Extract structured technical terms from transcript (`ExtractRequest`)
- `POST /terminology/explain` — Generate contextual explanation (`ExplainRequest`)
- `POST /terminology/process` — Extract + explain + optional `auto_save` (`ProcessTranscriptRequest`)
- `GET /dictionary` — List/search/filter/sort saved terms
- `POST /dictionary` — Add term (or append new context if term exists)
- `GET /dictionary/{term_id}` / `PUT /dictionary/{term_id}` / `DELETE /dictionary/{term_id}` — Term CRUD
- `GET /dictionary/export?format=json|csv` — Export dictionary
- `POST /dictionary/import` — Import JSON dictionary entries
- `GET /statistics` — Total discovered, learned, daily/weekly reviews, category breakdown
- `POST /revision` — Record flashcard review (`term_id`, `understood`)
- `GET /settings/providers` & `POST /settings/test-connection` — Provider status & connectivity test
