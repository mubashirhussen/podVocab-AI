# Publishing PodVocab AI to Chrome Web Store & Microsoft Edge Add-ons

Use **`PodVocab-AI-Store-Upload.zip`** (built by `scripts/package-store.py`, with `manifest.json` at the root of the ZIP) for **both** stores.

---

## 1. Store Listing Details (Copy & Paste)

- **Name:** `PodVocab AI — Podcast, Speech & YouTube Vocabulary Assistant`
- **Category:** `Education`
- **Language:** `English`
- **Short Description (under 132 chars):**
  `Automatically detect advanced English words while watching YouTube, podcasts, speeches & communication classes.`
- **Detailed Description:**
  > PodVocab AI helps students, professionals, and English learners understand unfamiliar, C1/C2, and advanced vocabulary while listening to **podcasts, speeches, lectures, interviews, and communication classes** on YouTube and supported web players.
  >
  > **Key Features:**
  > - **Automatic Word Detection:** Monitors live captions (or permitted tab audio) and detects unfamiliar C1/C2 and rare English words without manual searching.
  > - **Instant Meanings & Spoken Explanations:** Displays plain-English meanings in a clean floating panel and can pause playback to speak the meaning aloud, then resume.
  > - **Manual Search Fallback:** Look up any missed word directly from the floating panel or popup.
  > - **Personal Dictionary & Flashcards:** Automatically saves discovered words (with deduplication), lets you export JSON/CSV, and includes a Revision flashcard mode.
- **Privacy Policy URL:**
  `https://github.com/mubashirhussen/podVocab-AI/blob/main/docs/PRIVACY.md`
- **Support / Homepage URL:**
  `https://github.com/mubashirhussen/podVocab-AI`

---

## 2. Permission Justifications (Required for Store Review)

- `storage`: Saves user preferences and the personal vocabulary dictionary locally.
- `activeTab` / `tabs`: Identifies the active video/podcast tab and opens the Dictionary/Revision/Settings pages.
- `tabCapture` / `offscreen`: Captures active tab audio only after explicit user consent for speech-to-text when captions are unavailable, while preserving audio playback.
- `scripting`: Enables caption/transcript interaction on user-activated media tabs.
- `sidePanel`: Opens the Personal Dictionary in Chrome's Side Panel.
- **Host permissions (`podvocab-ai.vercel.app`, `api.dictionaryapi.dev`, `en.wikipedia.org`):** Used solely to look up word definitions and process transcript segments.

---

## 3. Publish on Chrome Web Store
1. Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) and sign in (one-time \$5 registration fee if new).
2. Click **New Item** → Upload **`PodVocab-AI-Store-Upload.zip`**.
3. Fill in the **Store Listing**, **Privacy** (justifications + Privacy Policy URL above), and upload screenshots (1280×800 or 640×400).
4. Click **Submit for Review**. Once approved, you receive your public `https://chromewebstore.google.com/detail/...` link.

## 4. Publish on Microsoft Edge Add-ons
1. Go to [Microsoft Partner Center — Edge Add-ons](https://partner.microsoft.com/dashboard/microsoftedge/overview) and register (free).
2. Click **Create new extension** → Upload the **same `PodVocab-AI-Store-Upload.zip`**.
3. Paste the same listing details, Privacy Policy URL, and screenshots, then click **Publish**. Once approved, you receive your public `https://microsoftedge.microsoft.com/addons/detail/...` link.
