import { apiClient } from '../services/api-client.js';
import {
  getLocalDictionary,
  getSessionState,
  getSettings,
  saveSettings,
  setLocalDictionary,
  setSessionState,
  upsertLocalTerm
} from '../services/storage.js';

const OFFSCREEN_PATH = 'audio/offscreen.html';
const recentTranscriptHashes = new Set();
const recentExtractedTerms = new Map(); // normalized term -> timestamp
let glossaryCache = null;
let backendLlmCooldownUntil = 0;

function findGlossaryMatch(low, glossaryMap) {
  if (glossaryMap.has(low)) return glossaryMap.get(low);
  const stems = [];
  if (low.endsWith('ies') && low.length > 4) stems.push(low.slice(0, -3) + 'y');
  if (low.endsWith('es') && low.length > 4) stems.push(low.slice(0, -2));
  if (low.endsWith('s') && low.length > 3) stems.push(low.slice(0, -1));
  if (low.endsWith('ied') && low.length > 4) stems.push(low.slice(0, -3) + 'y');
  if (low.endsWith('ed') && low.length > 4) {
    stems.push(low.slice(0, -2));
    stems.push(low.slice(0, -1)); // e.g. juxtaposed -> juxtapose
  }
  if (low.endsWith('ing') && low.length > 5) {
    stems.push(low.slice(0, -3));
    stems.push(low.slice(0, -3) + 'e'); // e.g. mitigating -> mitigate
  }
  for (const s of stems) {
    if (glossaryMap.has(s)) return glossaryMap.get(s);
  }
  return null;
}

const JS_STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'already', 'always', 'among', 'another',
  'anything', 'around', 'because', 'become', 'before', 'behind', 'being', 'below', 'between',
  'beyond', 'cannot', 'could', 'doing', 'during', 'either', 'enough', 'every', 'everyone',
  'everything', 'following', 'found', 'further', 'getting', 'going', 'having', 'herself',
  'himself', 'however', 'including', 'instead', 'itself', 'known', 'likely', 'little',
  'maybe', 'might', 'myself', 'neither', 'never', 'nothing', 'often', 'other', 'others',
  'ourselves', 'people', 'perhaps', 'possible', 'probably', 'quite', 'rather', 'really',
  'right', 'should', 'since', 'someone', 'something', 'sometimes', 'still', 'their',
  'theirs', 'themselves', 'there', 'these', 'they', 'thing', 'things', 'think', 'those',
  'though', 'through', 'today', 'together', 'toward', 'towards', 'under', 'until',
  'using', 'usually', 'where', 'whereas', 'whether', 'which', 'while', 'without', 'would',
  'yourself', 'yourselves', 'actually', 'basically', 'literally', 'welcome', 'channel',
  'subscribe', 'video', 'podcast', 'episode', 'thanks', 'thank', 'please', 'question',
  // Common everyday A1-B1 words that should NOT be detected as Intermediate/Hard vocabulary
  'drinks', 'drink', 'coffee', 'work', 'working', 'works', 'worked', 'decide', 'decided',
  'invest', 'invested', 'investing', 'construction', 'constructions', 'build', 'building',
  'market', 'markets', 'school', 'office', 'family', 'friend', 'friends', 'person',
  'system', 'systems', 'change', 'changes', 'number', 'numbers', 'create', 'created',
  'reason', 'moment', 'course', 'answer', 'result', 'results', 'growth', 'simple',
  'double', 'single', 'chance', 'choice', 'future', 'public', 'sector', 'nature',
  'common', 'strong', 'normal', 'matter', 'social', 'design', 'record', 'finish',
  'report', 'return', 'happen', 'expect', 'remain', 'appear', 'follow', 'provide',
  'include', 'require', 'suggest', 'develop', 'improve', 'manage', 'believe', 'explain',
  'discuss', 'support', 'control', 'present', 'produce', 'receive', 'achieve', 'mention',
  'consider', 'continue', 'remember', 'discover', 'increase', 'decrease', 'compare',
  'connect', 'protect', 'collect', 'prepare', 'prevent', 'respect', 'confirm', 'deliver',
  'replace', 'explore', 'balance', 'benefit', 'feature', 'project', 'program', 'process',
  'product', 'service', 'company', 'country', 'problem', 'subject', 'example', 'pattern',
  'concept', 'context', 'article', 'chapter', 'section', 'version', 'history', 'science',
  'student', 'teacher', 'manager', 'partner', 'customer', 'million', 'billion', 'percent',
  'morning', 'evening', 'weekend', 'minutes', 'seconds', 'hundred', 'thousand', 'better',
  'certain', 'general', 'special', 'similar', 'serious', 'popular', 'natural', 'medical',
  'digital', 'central', 'current', 'private', 'foreign', 'various', 'perfect', 'exactly',
  'finally', 'quickly', 'slowly', 'clearly', 'simply', 'nearly', 'hardly', 'merely',
  'mostly', 'deeply', 'highly', 'widely', 'closely', 'directly', 'recently', 'suddenly',
  'constantly', 'especially', 'completely', 'definitely', 'thinking', 'talking', 'looking',
  'coming', 'making', 'taking', 'starting', 'running', 'playing', 'watching', 'listening',
  'reading', 'writing', 'learning', 'helping', 'trying', 'asking', 'telling', 'showing',
  'calling', 'moving', 'living', 'feeling', 'leaving', 'keeping', 'putting', 'turning',
  'bringing', 'holding', 'setting', 'giving', 'finding', 'knowing', 'saying', 'seeing',
  'wanting', 'needing', 'whether', 'already', 'several',
  'beautiful', 'wonderful', 'powerful', 'helpful', 'thankful', 'peaceful', 'colorful',
  'continuous', 'continuously', 'improving', 'everything', 'anything', 'nothing',
  'everyone', 'someone', 'understand', 'understanding', 'important', 'different',
  'interesting', 'comfortable', 'impossible', 'available', 'necessary', 'excellent',
  'fantastic', 'amazing', 'surprised', 'excited', 'obviously', 'naturally', 'seriously',
  'generally', 'specially', 'originally', 'normally', 'currently', 'frequently',
  'immediately', 'completely', 'absolutely', 'definitely', 'particularly', 'effectively',
  'successfully', 'significantly', 'increasingly', 'traditional', 'professional',
  'international', 'environment', 'information', 'technology', 'experience', 'government',
  'community', 'communities', 'everybody', 'management', 'development', 'organization',
  'improvement', 'improvements', 'developments', 'governments', 'movements', 'investments',
  'agreements', 'agreement', 'statements', 'statement', 'environments', 'achievements',
  'achievement', 'treatments', 'treatment', 'equipment', 'departments', 'department',
  'apartments', 'apartment', 'arguments', 'argument', 'moments', 'documents', 'document',
  'payments', 'payment', 'requirements', 'assessments', 'assessment', 'commitments',
  'population', 'populations', 'situation', 'situations', 'condition', 'conditions',
  'direction', 'directions', 'attention', 'education', 'collection', 'generation'
]);

function classifyWordJS(word) {
  const low = word.toLowerCase();
  if (/^[A-Z0-9-]{2,6}$/.test(word)) return 'Intermediate';
  if (
    /(ology|ological|asticity|morphism|ization|cognition|genous|position|ubiquit|equivoc|epistem|paradox|dichotom|heuristic|stochastic)/i.test(
      low
    ) ||
    low.length >= 12
  ) {
    return 'Hard';
  }
  if (/(tion|sion|ment|bility|ance|ence|ify|ize|ous|ive|ism|tude)$/i.test(low) || low.length >= 9) {
    return 'Intermediate';
  }
  return 'Beginner';
}

async function loadGlossary() {
  if (glossaryCache) return glossaryCache;
  try {
    const res = await fetch(chrome.runtime.getURL('data/glossary.json'));
    const arr = await res.json();
    glossaryCache = Array.isArray(arr) ? arr : [];
  } catch {
    glossaryCache = [];
  }
  return glossaryCache;
}

function hashText(text) {
  return (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

async function ensureOffscreenDocument() {
  const existing = await chrome.offscreen.hasDocument?.();
  if (existing) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['USER_MEDIA'],
    justification: 'Capture permitted active tab audio while preserving playback for transcription.'
  });
}

function broadcastState(session, settings) {
  chrome.runtime.sendMessage({ type: 'SESSION_UPDATED', session, settings }).catch(() => { });
  if (session?.tabId) {
    chrome.tabs.sendMessage(session.tabId, { type: 'SESSION_UPDATED', session, settings }).catch(() => { });
  }
}

async function lookupOnlineFallback(term, context = '', difficultyLevel = 'Intermediate', timestamp = '') {
  const q = (term || '').trim().toLowerCase();
  const [dict, glossary] = await Promise.all([getLocalDictionary(), loadGlossary()]);

  const localHit = dict.find((d) => (d.term || '').trim().toLowerCase() === q);
  if (localHit) return localHit;

  const glossaryHit = glossary.find((g) => (g.term || '').trim().toLowerCase() === q);
  if (glossaryHit) {
    return {
      ...glossaryHit,
      detailed_explanation: glossaryHit.simple_definition,
      contextual_meaning: context ? `Used in context: ${context.slice(0, 140)}` : glossaryHit.simple_definition,
      real_world_example: '',
      example_sentence: '',
      related_terms: [],
      original_context: context,
      timestamp
    };
  }

  // Free Dictionary API fallback
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term.trim())}`);
    if (res.ok) {
      const data = await res.json();
      const first = Array.isArray(data) ? data[0] : null;
      const m = first?.meanings?.[0];
      const def = m?.definitions?.[0]?.definition;
      if (def) {
        return {
          term: first.word || term,
          simple_definition: def,
          detailed_explanation: def,
          contextual_meaning: context || def,
          real_world_example: m?.definitions?.[0]?.example || '',
          example_sentence: m?.definitions?.[0]?.example || '',
          category: m?.partOfSpeech || 'General Knowledge',
          related_terms: [],
          difficulty_level: difficultyLevel,
          original_context: context,
          timestamp
        };
      }
    }
  } catch { }

  // Wikipedia REST Summary fallback
  try {
    const slug = encodeURIComponent(term.trim().replace(/\s+/g, '_'));
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.extract && data.type !== 'disambiguation') {
        const sentences = data.extract.match(/[^.!?]+[.!?]+/g) || [data.extract];
        const concise = sentences.slice(0, 2).join(' ').trim();
        return {
          term: data.title || term,
          simple_definition: concise,
          detailed_explanation: data.extract,
          contextual_meaning: context || concise,
          real_world_example: '',
          example_sentence: '',
          category: 'General Knowledge',
          related_terms: [],
          difficulty_level: difficultyLevel,
          original_context: context,
          timestamp
        };
      }
    }
  } catch { }

  return null;
}

async function extractTermsOffline(
  text,
  context = '',
  difficultyLevel = 'Intermediate',
  timestamp = '',
  difficultyFilter = 'Heavy'
) {
  console.info('[VOCABULARY] Extraction started (local NLP + online dictionary fallback).');
  const glossary = await loadGlossary();
  const glossaryMap = new Map(glossary.map((g) => [(g.term || '').toLowerCase(), g]));
  const lower = (text || '').toLowerCase();
  const candidates = [];
  const seen = new Set();
  const now = Date.now();

  const passesFilter = (lvl) => {
    const norm = lvl === 'Advanced' ? 'Hard' : lvl || 'Intermediate';
    if (difficultyFilter === 'Expert') return norm === 'Hard';
    if (difficultyFilter === 'Heavy') return norm === 'Intermediate' || norm === 'Hard';
    return true;
  };

  // 1. Fast O(1) lookup for multiword C1/C2 phrases in glossary
  for (const g of glossary) {
    const key = (g.term || '').toLowerCase();
    if (!key || !key.includes(' ')) continue;
    if (lower.includes(key)) {
      if (!passesFilter(g.difficulty_level || classifyWordJS(g.term))) continue;
      seen.add(key);
      candidates.push({ term: g.term, preset: g, confidence: 0.94 });
    }
  }

  // 2. Tokenize transcript once: prioritize C1/C2 glossary words, then genuinely rare/hard words
  const tokens = (text || '').match(/\b[A-Za-z][A-Za-z0-9-]{1,}\b/g) || [];
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    const baseNoLy = low.endsWith('ly') && low.length > 5 ? low.slice(0, -2) : low;
    const baseNoIng = low.endsWith('ing') && low.length > 5 ? low.slice(0, -3) : low;
    const baseNoS = low.endsWith('s') && low.length > 4 ? low.slice(0, -1) : low;
    const baseNoMents = low.replace(/ments?$/, '');
    if (
      seen.has(low) ||
      JS_STOPWORDS.has(low) ||
      JS_STOPWORDS.has(baseNoLy) ||
      JS_STOPWORDS.has(baseNoIng) ||
      JS_STOPWORDS.has(baseNoIng + 'e') ||
      JS_STOPWORDS.has(baseNoS) ||
      JS_STOPWORDS.has(baseNoMents) ||
      JS_STOPWORDS.has(baseNoMents + 'e')
    ) {
      continue;
    }
    // Never repeat a word already detected in this listening session
    if (recentExtractedTerms.has(low)) continue;

    const preset = findGlossaryMatch(low, glossaryMap);
    if (preset) {
      if (!passesFilter(preset.difficulty_level || classifyWordJS(tok))) continue;
      seen.add(low);
      candidates.push({ term: preset.term, preset, confidence: 0.94 });
      if (candidates.length >= 6) break;
      continue;
    }

    const isAcronym = /^[A-Z]{2,6}$/.test(tok) && !['THE', 'AND', 'FOR', 'YOU', 'ARE', 'NOT', 'USA'].includes(tok);
    const isMidProper = tok[0] === tok[0].toUpperCase() && !isAcronym && !text.startsWith(tok);
    // Reject common everyday suffixes (-ly, -ful, -less, -ing, -ed, -ness, -er) for non-glossary words
    const hasEverydaySuffix = /(ly|ful|less|ing|ed|ness|er|est)$/i.test(low);
    const hasHardSuffix = /(ology|ological|asticity|morphism|cognition|genous|position|ization|itious|acious|escent|ment|tude)$/i.test(low);
    if (!isAcronym && (isMidProper || hasEverydaySuffix || (low.length < 10 && !hasHardSuffix))) continue;

    const estLevel = classifyWordJS(tok);
    if (!passesFilter(estLevel)) continue;

    seen.add(low);
    candidates.push({ term: tok, preset: null, confidence: isAcronym ? 0.82 : 0.78 });
    if (candidates.length >= 6) break;
  }

  console.info(`[VOCABULARY] ${candidates.length} candidate terms identified.`);
  if (!candidates.length) return [];

  const resolved = await Promise.all(
    candidates.slice(0, 4).map(async (c) => {
      recentExtractedTerms.set(c.term.toLowerCase(), now);
      if (c.preset) {
        return {
          ...c.preset,
          detailed_explanation: c.preset.simple_definition,
          contextual_meaning: context ? `In this discussion: ${context.slice(0, 140)}` : c.preset.simple_definition,
          real_world_example: '',
          example_sentence: '',
          related_terms: [],
          difficulty_level: c.preset.difficulty_level || classifyWordJS(c.term),
          original_context: context,
          timestamp,
          confidence: c.confidence,
          confidence_level: 'High'
        };
      }
      const looked = await lookupOnlineFallback(c.term, context, classifyWordJS(c.term), timestamp);
      if (!looked) return null;
      return {
        ...looked,
        difficulty_level: looked.difficulty_level || classifyWordJS(c.term),
        confidence: c.confidence,
        confidence_level: 'Medium'
      };
    })
  );

  const valid = resolved.filter(Boolean);
  console.info(`[CLASSIFICATION] Difficulty levels assigned for ${valid.length} term(s).`);
  return valid;
}

async function handleTranscriptText(text, meta = {}) {
  const session = await getSessionState();
  if (session.status !== 'listening') return { ok: true, skipped: true };

  const clean = hashText(text);
  if (!clean || clean.length < 4 || recentTranscriptHashes.has(clean)) {
    return { ok: true, duplicate: true };
  }
  recentTranscriptHashes.add(clean);
  if (recentTranscriptHashes.size > 150) {
    const first = recentTranscriptHashes.values().next().value;
    recentTranscriptHashes.delete(first);
  }

  const settings = await getSettings();
  if (!settings.autoDetect) return { ok: true, autoDetectOff: true };

  try {
    if (session.tabId) {
      chrome.tabs.sendMessage(session.tabId, { type: 'PROCESSING_STARTED' }).catch(() => { });
    }

    let explanations = [];
    let backendOnline = false;
    const canTryBackend = Date.now() >= backendLlmCooldownUntil;
    try {
      if (!canTryBackend) throw new Error('Backend LLM in cooldown');
      const targetLevel =
        settings.difficultyFilter === 'Expert'
          ? 'Hard'
          : settings.difficultyFilter === 'Heavy'
            ? 'Intermediate'
            : 'All';
      const res = await apiClient.processVocabulary({
        transcript: text,
        context: meta.context || text,
        learner_level: targetLevel,
        source_website: meta.sourceWebsite || '',
        source_title: meta.sourceTitle || session.tabTitle || '',
        timestamp: meta.timestamp || '',
        auto_save: Boolean(settings.autoSave)
      });
      backendOnline = true;
      explanations = res?.items || [];
      console.info(`[AI] Backend returned ${explanations.length} contextual explanation(s).`);
    } catch (err) {
      if (canTryBackend && /429|503|quota/i.test(err?.message || '')) {
        backendLlmCooldownUntil = Date.now() + 70000;
      }
      console.info('[VOCABULARY] Using local C1/C2 NLP + dictionary fallback.');
      explanations = await extractTermsOffline(
        text,
        meta.context || text,
        settings.difficultyLevel || 'Intermediate',
        meta.timestamp || '',
        settings.difficultyFilter || 'Heavy'
      );
      if (!explanations.length) {
        const qData = await chrome.storage.local.get(['offlineQueue']);
        const queue = Array.isArray(qData.offlineQueue) ? qData.offlineQueue : [];
        queue.push({ text, meta, queuedAt: Date.now() });
        await chrome.storage.local.set({ offlineQueue: queue.slice(-25) });
      }
    }

    const diagUpdate = {
      ...(session.diagnostics || {}),
      transcriptionStatus: 'active',
      backendConnectivity: backendOnline ? 'connected' : 'offline_fallback',
      extractionStatus: explanations.length ? `extracted (${explanations.length})` : 'no_new_terms',
      meaningStatus: explanations.length ? 'generated' : 'idle',
      storageStatus: settings.autoSave && explanations.length ? 'saved' : (session.diagnostics?.storageStatus || 'idle')
    };

    if (explanations.length) {
      const localDict = await getLocalDictionary();
      const masteredSet = new Set(
        localDict
          .filter((d) => d.familiarity_status === 'Mastered')
          .map((d) => (d.term || '').toLowerCase())
      );

      if (settings.autoSave) {
        for (const exp of explanations) {
          await upsertLocalTerm({
            ...exp,
            source_website: meta.sourceWebsite || '',
            source_title: meta.sourceTitle || session.tabTitle || '',
            original_context: meta.context || text
          });
        }
        console.info(`[DICTIONARY] Saved ${explanations.length} vocabulary item(s) automatically.`);
      }

      const displayList = explanations.filter(
        (exp) => !masteredSet.has((exp.term || '').toLowerCase())
      );

      const updatedRecent = [...displayList, ...(session.recentTerms || [])].slice(0, 15);
      const nextSession = await setSessionState({
        detectedCount: (session.detectedCount || 0) + displayList.length,
        recentTerms: updatedRecent,
        diagnostics: diagUpdate,
        lastError: ''
      });

      const targetTabId = meta.senderTabId || nextSession.tabId;
      if (targetTabId && displayList.length) {
        console.info('[DISPLAY] Delivering vocabulary to floating panel.');
        chrome.tabs
          .sendMessage(targetTabId, {
            type: 'NEW_EXPLANATIONS',
            explanations: displayList,
            session: nextSession
          })
          .catch(() => { });
      }
      broadcastState(nextSession, settings);
      return { ok: true, explanations: displayList };
    } else {
      const nextSession = await setSessionState({ diagnostics: diagUpdate });
      const targetTabId = meta.senderTabId || nextSession.tabId;
      if (targetTabId) {
        chrome.tabs.sendMessage(targetTabId, { type: 'PROCESSING_FINISHED' }).catch(() => { });
      }
      broadcastState(nextSession, settings);
    }

    return { ok: true, explanations: [] };
  } catch (err) {
    const nextSession = await setSessionState({ lastError: err?.message || 'Processing failed' });
    broadcastState(nextSession, settings);
    return { ok: false, error: err?.message };
  }
}

async function startListening(tab, mode = 'captions') {
  const settings = await getSettings();
  if (!tab?.id) throw new Error('No active tab found.');

  if (mode === 'tab_audio') {
    if (!settings.audioCaptureConsent) {
      throw new Error('Explicit audio capture consent is required in Settings before capturing tab audio.');
    }
    await ensureOffscreenDocument();
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    const offRes = await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_START_CAPTURE',
      streamId,
      backendUrl: settings.backendUrl,
      backendToken: settings.backendToken,
      chunkIntervalMs: settings.chunkIntervalMs
    });
    if (!offRes?.ok) throw new Error(offRes?.error || 'Failed to start tab audio capture.');
  }

  const nextSession = await setSessionState({
    status: 'listening',
    mode,
    tabId: tab.id,
    tabTitle: tab.title || tab.url || 'Active Tab',
    lastError: ''
  });

  chrome.tabs.sendMessage(tab.id, { type: 'START_CONTENT_LISTENING', mode, settings }).catch(() => { });
  broadcastState(nextSession, settings);
  return nextSession;
}

async function stopListening() {
  const session = await getSessionState();
  const settings = await getSettings();
  recentExtractedTerms.clear();
  recentTranscriptHashes.clear();
  await chrome.runtime.sendMessage({ type: 'OFFSCREEN_STOP_CAPTURE' }).catch(() => { });
  if (session.tabId) {
    chrome.tabs.sendMessage(session.tabId, { type: 'STOP_CONTENT_LISTENING' }).catch(() => { });
  }
  const nextSession = await setSessionState({ status: 'idle', lastError: '' });
  broadcastState(nextSession, settings);
  return nextSession;
}

chrome.runtime.onInstalled.addListener(async () => {
  await getSettings();
  await getSessionState();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case 'GET_FULL_STATE': {
          const [settings, session, dictionary, glossary] = await Promise.all([
            getSettings(),
            getSessionState(),
            getLocalDictionary(),
            loadGlossary()
          ]);
          sendResponse({
            ok: true,
            settings,
            session,
            dictionary,
            glossaryCount: glossary.length
          });
          break;
        }
        case 'OPEN_SIDE_PANEL': {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab?.windowId && chrome.sidePanel?.open) {
            await chrome.sidePanel.open({ windowId: tab.windowId });
          }
          sendResponse({ ok: true });
          break;
        }
        case 'OPEN_DICTIONARY': {
          await chrome.tabs.create({ url: chrome.runtime.getURL('dictionary/dictionary.html') });
          sendResponse({ ok: true });
          break;
        }
        case 'QUICK_LOOKUP': {
          const q = (message.term || '').trim().toLowerCase();
          const [dict, glossary, settings] = await Promise.all([
            getLocalDictionary(),
            loadGlossary(),
            getSettings()
          ]);
          const localHit = dict.find((d) => (d.term || '').trim().toLowerCase() === q);
          if (localHit) {
            sendResponse({ ok: true, entry: localHit });
            break;
          }
          const glossaryHit = glossary.find((g) => (g.term || '').trim().toLowerCase() === q);
          if (glossaryHit) {
            sendResponse({ ok: true, entry: glossaryHit });
            break;
          }
          try {
            const explained = await apiClient.explainTerm({
              term: message.term,
              transcript_context: '',
              difficulty_level: settings.difficultyLevel || 'Intermediate',
              source_website: message.sourceWebsite || '',
              source_title: message.sourceTitle || '',
              timestamp: ''
            });
            sendResponse({ ok: true, entry: explained });
          } catch {
            const fallback = await lookupOnlineFallback(
              message.term,
              '',
              settings.difficultyLevel || 'Intermediate',
              ''
            );
            if (fallback) {
              sendResponse({ ok: true, entry: fallback });
            } else {
              sendResponse({ ok: false, error: `No definition found for "${message.term}".` });
            }
          }
          break;
        }
        case 'UPDATE_SETTINGS': {
          const settings = await saveSettings(message.settings || {});
          const session = await getSessionState();
          broadcastState(session, settings);
          sendResponse({ ok: true, settings });
          break;
        }
        case 'START_LISTENING': {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          const session = await startListening(message.tab || activeTab, message.mode || 'captions');
          sendResponse({ ok: true, session });
          break;
        }
        case 'PAUSE_LISTENING': {
          await chrome.runtime.sendMessage({ type: 'OFFSCREEN_PAUSE_CAPTURE' }).catch(() => { });
          const session = await setSessionState({ status: 'paused' });
          broadcastState(session, await getSettings());
          sendResponse({ ok: true, session });
          break;
        }
        case 'RESUME_LISTENING': {
          await chrome.runtime.sendMessage({ type: 'OFFSCREEN_RESUME_CAPTURE' }).catch(() => { });
          const session = await setSessionState({ status: 'listening' });
          broadcastState(session, await getSettings());
          sendResponse({ ok: true, session });
          break;
        }
        case 'MUTE_PROCESSING': {
          const muted = Boolean(message.muted);
          await chrome.runtime.sendMessage({ type: 'OFFSCREEN_MUTE_PROCESSING', muted }).catch(() => { });
          const session = await setSessionState({ status: muted ? 'muted' : 'listening' });
          broadcastState(session, await getSettings());
          sendResponse({ ok: true, session });
          break;
        }
        case 'STOP_LISTENING': {
          const session = await stopListening();
          sendResponse({ ok: true, session });
          break;
        }
        case 'CAPTION_STATUS': {
          const session = await getSessionState();
          const diag = {
            ...(session.diagnostics || {}),
            captionAvailability: message.available ? `available (${message.source})` : 'unavailable'
          };
          await setSessionState({ diagnostics: diag });
          console.info(`[CAPTIONS] Availability: ${diag.captionAvailability}`);
          broadcastState(session, await getSettings());
          if (!message.available && session.status === 'listening' && session.mode === 'captions') {
            const settings = await getSettings();
            if (settings.audioCaptureConsent) {
              const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
              if (activeTab?.id) {
                console.info('[AUDIO] Captions unavailable; switching to Tab Audio capture.');
                await startListening(activeTab, 'tab_audio');
              }
            }
          }
          sendResponse({ ok: true });
          break;
        }
        case 'CAPTION_SEGMENT': {
          const res = await handleTranscriptText(message.text, {
            context: message.context,
            senderTabId: sender.tab?.id,
            sourceWebsite: sender.tab?.url || '',
            sourceTitle: message.sourceTitle || sender.tab?.title || '',
            timestamp: message.timestamp || ''
          });
          sendResponse(res);
          break;
        }
        case 'TRANSCRIPT_FROM_AUDIO': {
          const session = await getSessionState();
          const res = await handleTranscriptText(message.text, {
            timestamp: message.timestamp || '',
            sourceTitle: session.tabTitle || ''
          });
          sendResponse(res);
          break;
        }
        case 'EXPLAIN_SINGLE_TERM': {
          const settings = await getSettings();
          let explained = null;
          try {
            explained = await apiClient.explainTerm({
              term: message.term,
              transcript_context: message.context || '',
              difficulty_level: message.difficultyLevel || settings.difficultyLevel || 'Intermediate',
              source_website: message.sourceWebsite || sender.tab?.url || '',
              source_title: message.sourceTitle || sender.tab?.title || '',
              timestamp: message.timestamp || ''
            });
          } catch {
            explained = await lookupOnlineFallback(
              message.term,
              message.context || '',
              message.difficultyLevel || settings.difficultyLevel || 'Intermediate',
              message.timestamp || ''
            );
          }
          if (explained) {
            if (settings.autoSave) {
              await upsertLocalTerm({
                ...explained,
                source_website: message.sourceWebsite || sender.tab?.url || '',
                source_title: message.sourceTitle || sender.tab?.title || '',
                original_context: message.context || ''
              });
            }
            sendResponse({ ok: true, explanation: explained });
          } else {
            sendResponse({ ok: false, error: `No definition found for "${message.term}".` });
          }
          break;
        }
        case 'SAVE_TERM': {
          const termPayload = message.term;
          const localSaved = await upsertLocalTerm(termPayload);
          try {
            const remoteSaved = await apiClient.saveDictionaryTerm({
              term: localSaved.term,
              simple_definition: localSaved.simple_definition,
              detailed_explanation: localSaved.detailed_explanation,
              contextual_meaning: localSaved.contextual_meaning,
              category: localSaved.category,
              example: localSaved.example,
              example_sentence: localSaved.example_sentence,
              related_terms: localSaved.related_terms,
              difficulty_level: localSaved.difficulty_level,
              source_website: localSaved.source_website,
              source_title: localSaved.source_title,
              timestamp: localSaved.timestamp,
              original_context: termPayload.original_context || ''
            });
            await upsertLocalTerm(remoteSaved);
          } catch {
            // Local-first: keep saved locally even if backend is offline
          }
          sendResponse({ ok: true, item: localSaved });
          break;
        }
        case 'AUDIO_CAPTURE_ERROR': {
          const session = await setSessionState({ status: 'error', lastError: message.error || 'Audio error' });
          broadcastState(session, await getSettings());
          sendResponse({ ok: true });
          break;
        }
        case 'DELETE_LOCAL_TERM': {
          const target = (message.term || '').trim().toLowerCase();
          const dict = await getLocalDictionary();
          const removed = dict.filter((d) => (d.term || '').trim().toLowerCase() === target);
          const next = dict.filter((d) => (d.term || '').trim().toLowerCase() !== target);
          await setLocalDictionary(next);
          for (const r of removed) {
            if (r.id) apiClient.deleteDictionaryTerm(r.id).catch(() => { });
          }
          const session = await getSessionState();
          const nextRecent = (session.recentTerms || []).filter(
            (r) => (r.term || '').trim().toLowerCase() !== target
          );
          await setSessionState({ recentTerms: nextRecent });
          sendResponse({ ok: true });
          break;
        }
        case 'CLEAR_LOCAL_DATA': {
          await setLocalDictionary([]);
          await setSessionState({ detectedCount: 0, recentTerms: [], lastError: '' });
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Service worker error' });
    }
  })();
  return true;
});
