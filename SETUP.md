# PodVocab AI — Installation & Setup Guide

## A. Prerequisites
- Google Chrome (or Chromium-based browser)
- Python 3.10+
- An OpenAI-compatible API key (or Deepgram key for STT) — or use `LLM_PROVIDER=mock` and `STT_PROVIDER=mock` for local testing.

## B–F. Backend Setup (Windows PowerShell)
```powershell
cd PodVocab-AI\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```
Edit `PodVocab-AI\backend\.env` to configure:
- `LLM_PROVIDER=openai_compatible`, `LLM_API_KEY=<your-key>`, `LLM_MODEL=gpt-4o-mini`
- `STT_PROVIDER=openai_whisper` (or `deepgram`), `STT_API_KEY=<your-key>`

Start the FastAPI backend:
```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

## G. Test the Health Endpoint
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health"
```

## H–M. Install the Chrome Extension (Developer Mode)
> **Important:** Chrome loads the **extracted extension directory** (`PodVocab-AI/extension`), not the `.zip` file directly.

1. Extract `PodVocab-AI-Complete.zip` to a folder on your computer.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked**.
5. Select the extracted `PodVocab-AI\extension` folder (the directory containing `manifest.json`).
6. Click the **PodVocab AI** toolbar icon, open **Settings**, and click **Test Backend & AI Connection**.
7. Open a YouTube video or podcast, click **PodVocab AI**, choose **Captions** or **Tab Audio**, and click **Start**.

## N. Troubleshooting
- **503 Service Unavailable on extract/transcribe:** `LLM_API_KEY` or `STT_API_KEY` is missing in `backend/.env`.
- **Tab Audio blocked:** Ensure you enabled **Explicit consent for tab audio capture** in Settings and clicked **Start** from the extension popup on the active tab.
- **No captions detected on YouTube:** Enable YouTube subtitles (`CC`) or switch to **Tab Audio (Cloud STT)** mode.
