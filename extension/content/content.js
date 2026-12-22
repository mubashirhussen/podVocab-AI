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
      speakingMediaEl.play().catch(() => {});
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
    if (!joined || joined.length < 15) return;

    const media = findActiveMedia();
    console.info('[CAPTIONS] Sending buffered caption segment:', joined.slice(0, 80));
    safeSendMessage({
      type: 'CAPTION_SEGMENT',
      text: joined,
      context: joined,
      sourceTitle: getSourceTitle(),
      timestamp: media ? formatTimestamp(media.currentTime) : ''
    });
  }

  function queueCaptionLine(line) {
    const clean = (line || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean === lastCaptionLine) return;

    // If YouTube progressively appends words to the same caption line, replace the prefix in buffer
    if (lastCaptionLine && clean.startsWith(lastCaptionLine) && captionBuffer.length > 0) {
      captionBuffer[captionBuffer.length - 1] = clean;
    } else {
      captionBuffer.push(clean);
    }
    lastCaptionLine = clean;
    console.debug('[CAPTIONS] New caption segment received:', clean);

    clearTimeout(bufferTimer);
    if (captionBuffer.join(' ').length >= 90 || /[.!?]$/.test(clean)) {
      flushCaptionBuffer();
    } else {
      bufferTimer = setTimeout(flushCaptionLineSafe, 2000);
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
          <span>Filter:</span>
          <select id="pv-level-select">
            <option value="Heavy">Intermediate &amp; Hard</option>
            <option value="Hard">Hard Only</option>
            <option value="Intermediate">Intermediate Only</option>
            <option value="All">All Levels</option>
            <option value="Unfamiliar">Unfamiliar Only</option>
          </select>
          <button type="button" class="pv-link-btn" id="pv-resume-podcast-btn" style="display:none; color:#ffffff; background:#2563eb; padding:2px 7px; border-radius:4px;">▶ Resume</button>
          <button type="button" class="pv-link-btn" id="pv-clear-btn">Clear</button>
          <button type="button" class="pv-link-btn" id="pv-open-dict-btn">Dictionary ↗</button>
        </div>
        <div id="pv-loading" class="pv-loading" style="display:none;">Analyzing terminology...</div>
        <div id="pv-error" class="pv-error" style="display:none;"></div>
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

    const levelSelect = panelEl.querySelector('#pv-level-select');
    levelSelect.value = 'Heavy';
    levelSelect.addEventListener('change', () => {
      renderExplanationCards();
    });

    panelEl.querySelector('#pv-clear-btn').addEventListener('click', () => {
      currentExplanations = [];
      renderExplanationCards();
    });

    panelEl.querySelector('#pv-resume-podcast-btn').addEventListener('click', () => {
      resumeAfterSpeaking();
    });

    panelEl.querySelector('#pv-open-dict-btn').addEventListener('click', () => {
      if (!isRuntimeAlive()) return;
      window.open(chrome.runtime.getURL('dictionary/dictionary.html'), '_blank');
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
        difficultyLevel: levelSelect.value,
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
    const filterVal = panelEl.querySelector('#pv-level-select')?.value || 'All';
    listEl.textContent = '';

    const visible = currentExplanations.filter((item) => {
      const lvl = item.difficulty_level === 'Advanced' ? 'Hard' : item.difficulty_level || 'Intermediate';
      if (filterVal === 'Unfamiliar') return !item.known;
      if (filterVal === 'Heavy') return lvl === 'Intermediate' || lvl === 'Hard';
      if (filterVal === 'All') return true;
      return lvl === filterVal;
    });

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'pv-empty';
      empty.textContent = 'Detected vocabulary and AI explanations will appear here while you watch.';
      listEl.appendChild(empty);
      return;
    }

    for (const item of visible) {
      const lvl = item.difficulty_level === 'Advanced' ? 'Hard' : item.difficulty_level || 'Intermediate';
      const card = document.createElement('div');
      card.className = 'pv-card';

      const head = document.createElement('div');
      head.className = 'pv-card-head';
      const title = document.createElement('strong');
      title.textContent = item.pronunciation ? `${item.term} (${item.pronunciation})` : item.term;
      const lvlBadge = document.createElement('span');
      lvlBadge.className = `pv-chip pv-lvl-${lvl.toLowerCase()}`;
      lvlBadge.textContent = lvl;
      head.append(title, lvlBadge);

      const simple = document.createElement('p');
      simple.className = 'pv-simple';
      simple.textContent = item.simple_definition;

      const ctx = document.createElement('p');
      ctx.className = 'pv-context';
      const tsText = item.timestamp ? ` [${item.timestamp}]` : '';
      ctx.textContent = item.contextual_meaning
        ? `In this sentence${tsText}: ${item.contextual_meaning}`
        : `Detected${tsText} • Auto-saved`;

      const detail = document.createElement('p');
      detail.className = 'pv-detail';
      detail.style.display = 'none';
      const synText = item.synonyms?.length ? ` • Synonyms: ${item.synonyms.join(', ')}` : '';
      detail.textContent = `${item.part_of_speech ? `[${item.part_of_speech}] ` : ''}${item.detailed_explanation || ''}${item.example_sentence ? ` Example: ${item.example_sentence}` : ''}${synText}`;

      const actions = document.createElement('div');
      actions.className = 'pv-card-actions';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'pv-mini-btn';
      toggleBtn.textContent = 'View Details';
      toggleBtn.addEventListener('click', () => {
        if (settings.pauseOnTermClick) {
          const media = findActiveMedia();
          if (media && !media.paused) media.pause();
        }
        const shown = detail.style.display !== 'none';
        detail.style.display = shown ? 'none' : 'block';
        toggleBtn.textContent = shown ? 'View Details' : 'Hide';
      });

      const familiarBtn = document.createElement('button');
      familiarBtn.type = 'button';
      familiarBtn.className = 'pv-mini-btn';
      familiarBtn.textContent = item.familiarity_status === 'Familiar' ? 'Familiar ✓' : 'Familiar';
      familiarBtn.addEventListener('click', async () => {
        item.familiarity_status = 'Familiar';
        await safeSendMessage({
          type: 'SAVE_TERM',
          term: {
            ...item,
            difficulty_level: lvl,
            familiarity_status: 'Familiar',
            source_website: location.href,
            source_title: getSourceTitle()
          }
        });
        renderExplanationCards();
      });

      const masteredBtn = document.createElement('button');
      masteredBtn.type = 'button';
      masteredBtn.className = 'pv-mini-btn';
      masteredBtn.textContent = item.familiarity_status === 'Mastered' ? 'Mastered ✓' : 'Mastered';
      masteredBtn.addEventListener('click', async () => {
        item.familiarity_status = 'Mastered';
        item.known = true;
        await safeSendMessage({
          type: 'SAVE_TERM',
          term: {
            ...item,
            difficulty_level: lvl,
            known: true,
            understood: true,
            familiarity_status: 'Mastered',
            needs_revision: false,
            source_website: location.href,
            source_title: getSourceTitle()
          }
        });
        currentExplanations = currentExplanations.filter((x) => x.term !== item.term);
        renderExplanationCards();
      });

      const favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'pv-mini-btn';
      favBtn.textContent = item.favorite ? '★' : '☆';
      favBtn.title = 'Favorite';
      favBtn.addEventListener('click', async () => {
        item.favorite = !item.favorite;
        await safeSendMessage({
          type: 'SAVE_TERM',
          term: {
            ...item,
            difficulty_level: lvl,
            favorite: item.favorite,
            source_website: location.href,
            source_title: getSourceTitle()
          }
        });
        renderExplanationCards();
      });

      actions.append(toggleBtn, familiarBtn, masteredBtn, favBtn);
      card.append(head, simple);
      if (item.contextual_meaning) card.append(ctx);
      card.append(detail, actions);
      listEl.appendChild(card);
    }
  }

  function prependExplanations(items) {
    if (!items?.length) return;
    ensurePanel();
    const seen = new Set(currentExplanations.map((x) => (x.term || '').toLowerCase()));
    const fresh = items.filter((it) => !seen.has((it.term || '').toLowerCase()));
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
              start: (ev.tStartMs || 0) / 1000,
              end: ((ev.tStartMs || 0) + (ev.dDurationMs || 3000)) / 1000,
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
    const segs = document.querySelectorAll('.ytp-caption-segment');
    if (!segs.length) return;
    const text = Array.from(segs)
      .map((s) => s.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return;
    if (!domCaptionConfirmed) {
      domCaptionConfirmed = true;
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
      safeSendMessage({ type: 'CAPTION_STATUS', available: true, source: 'youtube_silent_track' });
    } else if (location.hostname.includes('youtube.com')) {
      // Silent track failed: fall back to rendered captions in the player DOM.
      // Enable CC so subtitles appear, and let the observer/poll below confirm them.
      const ccBtn = document.querySelector('.ytp-subtitles-button');
      if (ccBtn && ccBtn.getAttribute('aria-pressed') === 'false') {
        ccBtn.click();
      }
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
      ensurePanel();
      setLoading(true);
    } else if (message.type === 'PROCESSING_FINISHED') {
      setLoading(false);
    } else if (message.type === 'NEW_EXPLANATIONS') {
      setLoading(false);
      setError('');
      const list = message.explanations || [];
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
