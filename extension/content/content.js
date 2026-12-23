// PodVocab AI Content Script & Floating Terminology Panel
(() => {
  if (window.__podvocabInjected) return;
  window.__podvocabInjected = true;

  let isListening = false;
  let sessionState = { status: 'idle', mode: 'captions' };
  let settings = { difficultyLevel: 'Intermediate', showFloatingPanel: true };
  let captionObserver = null;
  let captionBuffer = [];
  let bufferTimer = null;
  let lastCaptionLine = '';
  let panelEl = null;
  let isMinimized = false;
  let currentExplanations = [];
  let ytTrackCues = [];
  let ytLastCueIdx = -1;
  let ytVideoEl = null;
  let ytLoadedVideoId = '';
  let captionPollTimer = null;
  let domCaptionConfirmed = false;
  let wasPlayingBeforeSpeak = false;
  let speakingMediaEl = null;

  function resumeAfterSpeaking() {
    window.speechSynthesis?.cancel();
    const statusTxt = panelEl?.querySelector('#pv-status-text');
    if (statusTxt && sessionState.status === 'listening') statusTxt.textContent = 'Listening';
    const resumeBtn = panelEl?.querySelector('#pv-resume-podcast-btn');
    if (resumeBtn) resumeBtn.style.display = 'none';
    if (wasPlayingBeforeSpeak && speakingMediaEl && speakingMediaEl.paused) {
      speakingMediaEl.play().catch(() => { });
    }
    wasPlayingBeforeSpeak = false;
    speakingMediaEl = null;
  }

  function speakMeaningInsteadOfPodcast(item) {
    if (!item || settings.speakInsteadOfPodcast === false) return;
    if (!('speechSynthesis' in window)) return;

    speakingMediaEl = findActiveMedia();
    if (speakingMediaEl && !speakingMediaEl.paused) {
      wasPlayingBeforeSpeak = true;
      speakingMediaEl.pause();
    } else {
      wasPlayingBeforeSpeak = false;
    }

    const statusTxt = panelEl?.querySelector('#pv-status-text');
    if (statusTxt) statusTxt.textContent = `Speaking: ${item.term}`;
    const resumeBtn = panelEl?.querySelector('#pv-resume-podcast-btn');
    if (resumeBtn) resumeBtn.style.display = 'inline-block';

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(`${item.term}. ${item.simple_definition}`);
      utterance.rate = 1.0;
      utterance.onend = () => {
        if (settings.autoResumeAfterMeaning !== false) {
          resumeAfterSpeaking();
        }
      };
      utterance.onerror = () => {
        if (settings.autoResumeAfterMeaning !== false) {
          resumeAfterSpeaking();
        }
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      resumeAfterSpeaking();
    }
  }

  function findActiveMedia() {
    const els = Array.from(document.querySelectorAll('video, audio'));
    return els.find((el) => !el.paused && !el.ended) || els[0] || null;
  }

  function formatTimestamp(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function getSourceTitle() {
    const yt = document.querySelector('h1.ytd-watch-metadata yt-formatted-string');
    return yt?.textContent?.trim() || document.title.replace(/\s*-\s*YouTube$/, '').trim();
  }

  function isRuntimeAlive() {
    return typeof chrome !== 'undefined' && Boolean(chrome?.runtime?.id);
  }

  function safeSendMessage(msg) {
    if (!isRuntimeAlive()) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage(msg).catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  }

  function flushCaptionBuffer() {
    if (!isListening || sessionState.status !== 'listening' || !isRuntimeAlive()) return;
    const joined = captionBuffer.join(' ').replace(/\s+/g, ' ').trim();
    captionBuffer = [];
    if (!joined || joined.length < 4) return;

    const media = findActiveMedia();
    console.info('[CAPTIONS] Sending buffered caption segment:', joined.slice(0, 80));
    safeSendMessage({
      type: 'CAPTION_SEGMENT',
      text: joined,
      context: lastCaptionLine || joined,
      sourceTitle: getSourceTitle(),
      timestamp: media ? formatTimestamp(media.currentTime) : ''
    }).then((res) => {
      if (res?.ok && Array.isArray(res.explanations) && res.explanations.length) {
        setLoading(false);
        setError('');
        prependExplanations(res.explanations);
        speakMeaningInsteadOfPodcast(res.explanations[0]);
      }
    });
  }

  function showCaptionPreview(text) {
    const el = panelEl?.querySelector('#pv-caption-preview');
    if (!el) return;
    el.style.display = 'block';
    el.textContent = text;
  }

  function queueCaptionLine(line) {
    const clean = (line || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean === lastCaptionLine) return;

    // Extract only the new portion if YouTube scrolled or extended the previous caption line
    let toQueue = clean;
    if (lastCaptionLine) {
      if (clean.startsWith(lastCaptionLine)) {
        toQueue = clean.slice(lastCaptionLine.length).trim();
        // Replace partial prefix in buffer with the full line
        if (captionBuffer.length > 0 && lastCaptionLine.length < 40) {
          captionBuffer[captionBuffer.length - 1] = clean;
          toQueue = '';
        }
      } else {
        // Check tail-to-head overlap (YouTube scrolling line 2 -> line 1)
        const prevWords = lastCaptionLine.split(' ');
        const currWords = clean.split(' ');
        for (let k = Math.min(prevWords.length, currWords.length); k >= 2; k--) {
          if (prevWords.slice(-k).join(' ').toLowerCase() === currWords.slice(0, k).join(' ').toLowerCase()) {
            toQueue = currWords.slice(k).join(' ');
            break;
          }
        }
      }
    }

    lastCaptionLine = clean;
    showCaptionPreview(`Heard: ${clean}`);

    if (toQueue) {
      captionBuffer.push(toQueue);
    }

    clearTimeout(bufferTimer);
    if (captionBuffer.join(' ').length >= 35 || /[.!?]$/.test(clean)) {
      flushCaptionBuffer();
    } else {
      bufferTimer = setTimeout(flushCaptionLineSafe, 900);
    }
  }

  function flushCaptionLineSafe() {
    flushCaptionBuffer();
  }

  function ensurePanel() {
    if (!settings.showFloatingPanel) return null;
    if (panelEl && document.body.contains(panelEl)) return panelEl;

    panelEl = document.createElement('aside');
    panelEl.id = 'podvocab-panel';
    panelEl.setAttribute('aria-label', 'PodVocab AI Terminology Panel');

    panelEl.innerHTML = `
      <div class="pv-header" id="pv-drag-handle">
        <div class="pv-brand">
          <span class="pv-dot" id="pv-status-dot"></span>
          <span class="pv-title">PodVocab AI</span>
          <span class="pv-status-text" id="pv-status-text">Idle</span>
        </div>
        <div class="pv-header-actions">
          <button type="button" class="pv-icon-btn" id="pv-min-btn" title="Minimize/Maximize">_</button>
          <button type="button" class="pv-icon-btn" id="pv-close-btn" title="Close Panel">×</button>
        </div>
      </div>
      <div class="pv-body" id="pv-body">
        <div class="pv-controls-row">
          <input type="text" id="pv-search-input" placeholder="Explain term (e.g. RAG, EBITDA)..." />
          <button type="button" class="pv-btn" id="pv-search-btn">Explain</button>
        </div>
        <div class="pv-level-row">
          <button type="button" class="pv-link-btn" id="pv-resume-podcast-btn" style="display:none; color:#ffffff; background:#dc2626; padding:2px 7px; border-radius:4px;">▶ Resume</button>
          <button type="button" class="pv-link-btn" id="pv-clear-btn" style="margin-left:0;">Clear</button>
          <button type="button" class="pv-link-btn" id="pv-open-dict-btn">Dictionary ↗</button>
        </div>
        <div id="pv-loading" class="pv-loading" style="display:none;">Analyzing terminology...</div>
        <div id="pv-error" class="pv-error" style="display:none;"></div>
        <div id="pv-caption-preview" style="font-size:11px; color:#9ca3af; opacity:0.9; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:none;"></div>
        <div id="pv-list" class="pv-list">
          <div class="pv-empty">Detected terminology and AI explanations will appear here while you watch.</div>
        </div>
      </div>
    `;

    document.body.appendChild(panelEl);
    makeDraggable(panelEl, panelEl.querySelector('#pv-drag-handle'));

    panelEl.querySelector('#pv-min-btn').addEventListener('click', () => {
      isMinimized = !isMinimized;
      panelEl.querySelector('#pv-body').style.display = isMinimized ? 'none' : 'flex';
      panelEl.classList.toggle('pv-compact', isMinimized);
    });

    panelEl.querySelector('#pv-close-btn').addEventListener('click', () => {
      panelEl.remove();
      panelEl = null;
    });

    panelEl.querySelector('#pv-clear-btn').addEventListener('click', () => {
      currentExplanations = [];
      renderExplanationCards();
    });

    panelEl.querySelector('#pv-resume-podcast-btn').addEventListener('click', () => {
      resumeAfterSpeaking();
    });

    panelEl.querySelector('#pv-open-dict-btn').addEventListener('click', () => {
      safeSendMessage({ type: 'OPEN_DICTIONARY' });
    });

    const searchInput = panelEl.querySelector('#pv-search-input');
    const searchBtn = panelEl.querySelector('#pv-search-btn');
    const triggerManualExplain = async () => {
      const term = searchInput.value.trim();
      if (!term) return;
      searchInput.value = '';
      setLoading(true);
      setError('');
      const media = findActiveMedia();
      const res = await safeSendMessage({
        type: 'EXPLAIN_SINGLE_TERM',
        term,
        context: lastCaptionLine,
        difficultyLevel: settings.difficultyLevel || 'Intermediate',
        sourceWebsite: location.href,
        sourceTitle: getSourceTitle(),
        timestamp: media ? formatTimestamp(media.currentTime) : ''
      });
      setLoading(false);
      if (!res?.ok) {
        setError(res?.error || 'Could not explain term. Please refresh the page if you just reloaded the extension.');
        return;
      }
      prependExplanations([res.explanation]);
      speakMeaningInsteadOfPodcast(res.explanation);
    };

    searchBtn.addEventListener('click', triggerManualExplain);
    searchInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') triggerManualExplain();
    });

    return panelEl;
  }

  function makeDraggable(el, handle) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origRight = 20;
    let origTop = 80;

    handle.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = el.getBoundingClientRect();
      origRight = window.innerWidth - rect.right;
      origTop = rect.top;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const nextRight = Math.max(8, Math.min(window.innerWidth - 200, origRight - dx));
      const nextTop = Math.max(8, Math.min(window.innerHeight - 80, origTop + dy));
      el.style.right = `${nextRight}px`;
      el.style.top = `${nextTop}px`;
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  function setLoading(show) {
    const el = panelEl?.querySelector('#pv-loading');
    if (el) el.style.display = show ? 'block' : 'none';
  }

  function setError(msg) {
    const el = panelEl?.querySelector('#pv-error');
    if (!el) return;
    el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
  }

  function updateStatusUI() {
    if (!panelEl) return;
    const dot = panelEl.querySelector('#pv-status-dot');
    const txt = panelEl.querySelector('#pv-status-text');
    const status = sessionState.status || 'idle';
    dot.className = `pv-dot pv-${status}`;
    txt.textContent = status.charAt(0).toUpperCase() + status.slice(1);
    if (sessionState.lastError) setError(sessionState.lastError);
  }

  function renderExplanationCards() {
    if (!panelEl) return;
    const listEl = panelEl.querySelector('#pv-list');
    listEl.textContent = '';

    const visible = currentExplanations;

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'pv-empty';
      empty.textContent = 'Detected vocabulary and AI explanations will appear here while you watch.';
      listEl.appendChild(empty);
      return;
    }

    for (const item of visible) {
      const card = document.createElement('div');
      card.className = 'pv-card';

      const head = document.createElement('div');
      head.className = 'pv-card-head';
      const title = document.createElement('strong');
      title.textContent = item.term;
      head.append(title);

      const simple = document.createElement('p');
      simple.className = 'pv-simple';
      simple.textContent = item.simple_definition;

      const actions = document.createElement('div');
      actions.className = 'pv-card-actions';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pv-mini-btn';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        currentExplanations = currentExplanations.filter(
          (x) => (x.term || '').toLowerCase() !== (item.term || '').toLowerCase()
        );
        renderExplanationCards();
        await safeSendMessage({ type: 'DELETE_LOCAL_TERM', term: item.term });
      });

      actions.append(delBtn);
      card.append(head, simple, actions);
      listEl.appendChild(card);
    }
  }

  function prependExplanations(items) {
    if (!items?.length) return;
    ensurePanel();
    const seen = new Set(currentExplanations.map((x) => (x.term || '').toLowerCase()));
    const fresh = items.filter((it) => !seen.has((it.term || '').toLowerCase()));
    if (!fresh.length) return;
    currentExplanations = [...fresh, ...currentExplanations].slice(0, 20);
    renderExplanationCards();
  }

  function extractJsonArrayAfterKey(text, key) {
    const idx = text.indexOf(key);
    if (idx === -1) return null;
    const start = text.indexOf('[', idx + key.length);
    if (start === -1) return null;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }
    return null;
  }

  async function loadYouTubeCaptionTrack() {
    if (!location.hostname.includes('youtube.com')) return false;
    const urlParams = new URLSearchParams(location.search);
    const videoId = urlParams.get('v');
    if (!videoId) return false;
    if (ytLoadedVideoId === videoId && ytTrackCues.length) return true;

    try {
      const html = await fetch(location.href, { credentials: 'include' }).then((r) => r.text());
      const rawArray = extractJsonArrayAfterKey(html, '"captionTracks"');
      if (!rawArray) {
        console.info('[CAPTIONS] No captionTracks found in YouTube page.');
        return false;
      }
      const tracks = JSON.parse(rawArray);
      if (!Array.isArray(tracks) || !tracks.length) return false;
      const track =
        tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ||
        tracks.find((t) => t.languageCode?.startsWith('en')) ||
        tracks[0];
      if (!track?.baseUrl) return false;

      const cues = [];
      const jsonUrl = track.baseUrl.includes('fmt=') ? track.baseUrl : `${track.baseUrl}&fmt=json3`;
      const jsonText = await fetch(jsonUrl).then((r) => r.text()).catch(() => '');

      if (jsonText && jsonText.trim().startsWith('{')) {
        const json3 = JSON.parse(jsonText);
        for (const ev of json3?.events || []) {
          if (!Array.isArray(ev.segs)) continue;
          const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
          if (text) {
            cues.push({
              start: (ev.tStartMs || 0) / 7000,
              end: ((ev.tStartMs || 0) + (ev.dDurationMs || 3000)) / 7000,
              text
            });
          }
        }
      } else {
        // Fallback to XML timedtext format
        const xmlText = await fetch(track.baseUrl).then((r) => r.text()).catch(() => '');
        if (xmlText && xmlText.includes('<text')) {
          const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
          for (const node of Array.from(doc.querySelectorAll('text'))) {
            const start = parseFloat(node.getAttribute('start') || '0');
            const dur = parseFloat(node.getAttribute('dur') || '3');
            const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
            if (text) cues.push({ start, end: start + dur, text });
          }
        }
      }

      if (!cues.length) {
        console.info('[CAPTIONS] YouTube timedtext returned empty; falling back to player DOM captions.');
        return false;
      }

      ytTrackCues = cues;
      ytLastCueIdx = -1;
      ytLoadedVideoId = videoId;
      console.info(`[CAPTIONS] Loaded ${cues.length} silent YouTube caption cues (${track.languageCode}).`);
      return true;
    } catch (err) {
      console.info('[CAPTIONS] Silent track unavailable, falling back to player DOM captions:', err?.message);
      return false;
    }
  }

  function onYouTubeTimeUpdate() {
    if (!isListening || sessionState.status !== 'listening' || !ytTrackCues.length || !ytVideoEl) return;
    const t = ytVideoEl.currentTime;
    const idx = ytTrackCues.findIndex((c) => t >= c.start && t <= c.end + 0.5);
    if (idx >= 0 && idx !== ytLastCueIdx) {
      ytLastCueIdx = idx;
      queueCaptionLine(ytTrackCues[idx].text);
    }
  }

  function attachHtml5TextTracks() {
    const media = findActiveMedia();
    if (!media?.textTracks) return false;
    let attached = false;
    for (const track of Array.from(media.textTracks)) {
      attached = true;
      if (track.__podvocabAttached) continue;
      track.__podvocabAttached = true;
      if (track.mode === 'disabled') track.mode = 'hidden';
      track.addEventListener('cuechange', () => {
        if (!isListening || sessionState.status !== 'listening') return;
        const text = Array.from(track.activeCues || [])
          .map((c) => c.text)
          .join(' ')
          .replace(/<[^>]+>/g, '');
        if (text) queueCaptionLine(text);
      });
    }
    return attached;
  }

  function readVisibleYouTubeCaptions() {
    if (!isListening || sessionState.status !== 'listening') return;
    if (!ytVideoEl) ytVideoEl = findActiveMedia();
    let segs = document.querySelectorAll('.ytp-caption-segment');
    if (!segs.length) segs = document.querySelectorAll('.caption-visual-line');
    if (!segs.length) return;
    const text = Array.from(segs)
      .map((s) => s.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return;
    if (!domCaptionConfirmed) {
      domCaptionConfirmed = true;
      const statusTxt = panelEl?.querySelector('#pv-status-text');
      if (statusTxt) statusTxt.textContent = 'Listening • Captions OK';
      safeSendMessage({ type: 'CAPTION_STATUS', available: true, source: 'youtube_dom' });
    }
    queueCaptionLine(text);
  }

  async function startCaptionObserver() {
    if (captionObserver) captionObserver.disconnect();
    if (captionPollTimer) clearInterval(captionPollTimer);
    domCaptionConfirmed = false;

    // 1. Try silent YouTube captionTracks first (works even when CC is OFF)
    const hasSilentYt = await loadYouTubeCaptionTrack();
    ytVideoEl = findActiveMedia();
    if (hasSilentYt && ytVideoEl) {
      ytVideoEl.removeEventListener('timeupdate', onYouTubeTimeUpdate);
      ytVideoEl.addEventListener('timeupdate', onYouTubeTimeUpdate);
      const statusTxt = panelEl?.querySelector('#pv-status-text');
      if (statusTxt) statusTxt.textContent = 'Listening • Captions OK';
      safeSendMessage({ type: 'CAPTION_STATUS', available: true, source: 'youtube_silent_track' });
    } else if (location.hostname.includes('youtube.com')) {
      // Silent track failed: fall back to rendered captions in the player DOM.
      // Enable CC so subtitles appear, and let the observer/poll below confirm them.
      const ccBtn = document.querySelector('.ytp-subtitles-button');
      if (ccBtn && ccBtn.getAttribute('aria-pressed') === 'false') {
        ccBtn.click();
      }
      showCaptionPreview('Waiting for YouTube captions (ensure CC is enabled)...');
    }

    // 2. Attach HTML5 <track> listeners for non-YouTube podcast/video players
    const hasHtml5Tracks = attachHtml5TextTracks();

    // 3. Probe rendered captions immediately: this is the real source of truth
    //    when the silent timedtext track is unavailable (user-visible subtitles
    //    may exist even if .ytp-caption-segment had not been rendered yet).
    const hasDomCaptionsNow = document.querySelectorAll('.ytp-caption-segment').length > 0;
    if (hasDomCaptionsNow) {
      readVisibleYouTubeCaptions();
    } else if (!hasSilentYt && !hasHtml5Tracks) {
      if (location.hostname.includes('youtube.com')) {
        // Keep optimistic status so the popup does not claim subtitles are
        // missing while DOM observers are still waiting for the first cue.
        safeSendMessage({ type: 'CAPTION_STATUS', available: true, source: 'youtube_dom_pending' });
      } else {
        safeSendMessage({ type: 'CAPTION_STATUS', available: false, source: 'none' });
      }
    }

    // 3. Observe live YouTube DOM caption segments + 600ms poll fallback
    captionObserver = new MutationObserver(() => {
      readVisibleYouTubeCaptions();
    });
    captionObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    captionPollTimer = setInterval(readVisibleYouTubeCaptions, 600);
  }

  function stopCaptionObserver() {
    if (captionObserver) {
      captionObserver.disconnect();
      captionObserver = null;
    }
    if (captionPollTimer) {
      clearInterval(captionPollTimer);
      captionPollTimer = null;
    }
    if (ytVideoEl) {
      ytVideoEl.removeEventListener('timeupdate', onYouTubeTimeUpdate);
    }
    clearTimeout(bufferTimer);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'SHOW_ASIDE_PANEL') {
      settings.showFloatingPanel = true;
      ensurePanel();
      updateStatusUI();
      safeSendMessage({ type: 'GET_FULL_STATE' }).then((res) => {
        if (res?.ok && Array.isArray(res.session?.recentTerms) && res.session.recentTerms.length) {
          prependExplanations(res.session.recentTerms);
        }
      });
    } else if (message.type === 'START_CONTENT_LISTENING') {
      isListening = true;
      settings = { ...settings, ...(message.settings || {}) };
      sessionState = { ...sessionState, status: 'listening', mode: message.mode || 'captions' };
      ensurePanel();
      updateStatusUI();
      if (message.mode === 'captions') {
        startCaptionObserver();
      }
    } else if (message.type === 'STOP_CONTENT_LISTENING') {
      isListening = false;
      sessionState = { ...sessionState, status: 'idle' };
      stopCaptionObserver();
      resumeAfterSpeaking();
      updateStatusUI();
    } else if (message.type === 'SESSION_UPDATED') {
      if (message.session) sessionState = message.session;
      if (message.settings) settings = message.settings;
      isListening = sessionState.status === 'listening';
      updateStatusUI();
    } else if (message.type === 'PROCESSING_STARTED') {
      // Do not toggle #pv-loading height on background caption segments to prevent panel blinking
    } else if (message.type === 'PROCESSING_FINISHED') {
      setLoading(false);
    } else if (message.type === 'NEW_EXPLANATIONS' || message.type === 'SHOW_EXPLAINED_TERM_ON_PAGE') {
      setLoading(false);
      setError('');
      const list = message.explanations || (message.explanation ? [message.explanation] : []);
      console.info(`[DISPLAY] Delivering ${list.length} vocabulary item(s) to floating panel.`);
      prependExplanations(list);
      if (list.length) {
        speakMeaningInsteadOfPodcast(list[0]);
      }
    }
  });

  async function syncFromBackground() {
    const res = await safeSendMessage({ type: 'GET_FULL_STATE' });
    if (!res?.ok) return;
    settings = { ...settings, ...(res.settings || {}) };
    sessionState = res.session || sessionState;
    isListening = sessionState.status === 'listening';
    if (isListening) {
      ensurePanel();
      updateStatusUI();
      if (sessionState.mode === 'captions') {
        startCaptionObserver();
      }
    }
  }

  window.addEventListener('yt-navigate-finish', () => {
    ytTrackCues = [];
    ytLoadedVideoId = '';
    if (isListening && sessionState.mode === 'captions') {
      setTimeout(() => startCaptionObserver(), 800);
    }
  });

  syncFromBackground();
})();
