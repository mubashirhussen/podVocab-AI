# PodVocab AI Troubleshooting

- **Extension won't load:** Make sure you selected the `extension/` folder containing `manifest.json`, not the outer `PodVocab-AI/` folder or the `.zip` file.
- **503 Provider Not Configured:** Add `LLM_API_KEY` (and `STT_API_KEY` if using Cloud Audio) to `backend/.env` and restart `uvicorn`.
- **No audio transcribed in Tab Audio mode:** Verify **Explicit consent for tab audio capture** is checked in Settings and audio is playing in the active tab.
