# PodVocab AI User Guide & Troubleshooting

## Quick Start
1. Start the FastAPI backend (`uvicorn app.main:app --host 127.0.0.1 --port 8000`).
2. Load `PodVocab-AI/extension` in `chrome://extensions/` with Developer Mode enabled.
3. Open a YouTube video, click the PodVocab AI icon, and click **Start**.

## Common Issues
- **Backend unreachable:** Check `Backend API URL` in Settings (default `http://127.0.0.1:8000`).
- **Rate limit (HTTP 429):** Adjust `RATE_LIMIT_PER_MINUTE` in `backend/.env`.
- **Floating panel hidden:** Ensure **Show floating terminology panel** is enabled in Settings.
