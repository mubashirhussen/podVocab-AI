# PodVocab AI Backend

FastAPI service powering speech-to-text transcription, AI terminology extraction/explanation, and SQLite dictionary persistence.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
