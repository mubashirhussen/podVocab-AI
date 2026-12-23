# PodVocab AI — Podcast & YouTube Vocabulary Assistant

[![Live Backend](https://img.shields.io/badge/Vercel-Live%20Backend-dc2626)](https://podvocab-ai.vercel.app/api/health)
[![Chrome Extension](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-0f1115)](./extension/manifest.json)

---

## 1. Problem Statement

When watching educational YouTube videos, podcasts, interviews, or technical talks, listeners frequently encounter unfamiliar, advanced (C1/C2), or domain-specific English words in the middle of a conversation. Pausing playback, opening a new tab, manually typing the word into a search engine, reading a long definition, and losing track of the discussion breaks focus and interrupts learning. Furthermore, without saving newly discovered words, learners quickly forget them.

**PodVocab AI** solves this by listening automatically while you watch or listen, detecting unfamiliar and advanced vocabulary in real time, pausing playback to display and speak the plain-English meaning aloud, and saving every word into a persistent personal dictionary.

---

## 2. Tech Stack

### Chrome Extension (`extension/`)
- **Platform:** Chrome Extensions **Manifest V3**
- **Languages & UI:** JavaScript (ES6+ Modules), HTML5, CSS3 (Dark Charcoal `#0f1115`, White `#ffffff`, Crimson Red `#dc2626`)
- **Chrome APIs:** `chrome.storage.local`, `chrome.tabs`, `chrome.tabCapture`, `chrome.offscreen`, `chrome.runtime`, `chrome.scripting`, `chrome.sidePanel`
- **Audio & Speech:** Web Audio API (`AudioContext` playback preservation), `MediaRecorder`, Web Speech Synthesis (`window.speechSynthesis`)
- **Offline / Local Vocabulary:** 1,045-word curated **C1/C2** vocabulary dataset (`glossary.json`) with stem/inflection matching + Free Dictionary API & Wikipedia REST API fallbacks

### Backend (`backend/`)
- **Framework:** Python **FastAPI** + **Pydantic v2**
- **NLP & AI:** Multi-stage NLP extractor (`vocabulary_nlp.py` + `c1_c2_vocabulary.csv`), OpenAI-compatible LLM provider (`gpt-4o-mini`), and Speech-to-Text provider abstraction (OpenAI `whisper-1` / Deepgram)
- **Storage & Security:** SQLite (WAL mode), sliding-window rate limiting, CORS restrictions, optional `X-PodVocab-Token` auth, and prompt-injection sanitization
- **Deployment & Testing:** Vercel (`@vercel/python`), `pytest` (15 passing tests), `node --check` & storage deduplication tests, and Precision/Recall/F1 evaluation

---

## 3. How It Is Used in the Real World

1. **YouTube Lectures, Podcasts & Interviews:**
   - Open any YouTube video or web podcast, click the **PodVocab AI** extension icon, and turn the **Listening** toggle **ON**.
   - As the speaker talks, PodVocab AI monitors live captions (or permitted tab audio) without interrupting your viewing flow.
2. **Instant Meaning Instead of the Podcast:**
   - When an unfamiliar C1/C2 or rare word (e.g., *juxtaposition*, *epistemology*, *encampment*, *zeitgeist*) is spoken, PodVocab AI automatically displays the word and its meaning in a clean floating panel, optionally pauses the video to speak the meaning aloud, and resumes playback when done.
3. **Manual Fallback for Missed Words:**
   - If you want to check any specific word or phrase, type it into the **Explain term** search bar in the floating panel or **Quick Dictionary Lookup** in the popup—the meaning appears on screen and is saved automatically.
4. **Long-Term Retention & Revision:**
   - Every detected or searched word is saved in your **Personal Dictionary** (deduplicated across sessions, searchable, and exportable as JSON or CSV) and can be practiced anytime using the built-in **Revision Flashcards**.

---

## 4. Description of the Extension

**PodVocab AI** is a Manifest V3 Chrome Extension and FastAPI companion designed as an automatic English vocabulary & terminology learning assistant:

- **Automatic Detection Without Clutter:** Ignores basic everyday words and focuses on C1/C2 and rare/unfamiliar vocabulary, presenting each word in a minimal card showing only the **Word**, its **Meaning**, and a **Delete** button.
- **Dual Input Paths:** Works via YouTube captions / HTML5 `<track>` subtitles out of the box, and supports **Tab Audio (Cloud STT)** via Chrome's `tabCapture` + offscreen `AudioContext` routing for podcasts without captions.
- **Zero-Friction Installation:** Packageable as `PodVocab-AI-Complete.zip` for **Chrome Developer Mode** (`chrome://extensions` → **Developer mode** → **Load unpacked** → select `PodVocab-AI/extension`). See [SETUP.md](./SETUP.md) for full backend and extension setup instructions.
