import { DEFAULT_SETTINGS } from '../utils/constants.js';

export async function getSettings() {
  const data = await chrome.storage.local.get(['settings']);
  return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getLocalDictionary() {
  const data = await chrome.storage.local.get(['dictionary']);
  return Array.isArray(data.dictionary) ? data.dictionary : [];
}

export async function setLocalDictionary(items) {
  await chrome.storage.local.set({ dictionary: items });
}

export async function upsertLocalTerm(termObj) {
  const list = await getLocalDictionary();
  const norm = (termObj.term || '').trim().toLowerCase();
  const idx = list.findIndex((i) => (i.term || '').trim().toLowerCase() === norm);
  const now = new Date().toISOString();

  if (idx >= 0) {
    const existing = list[idx];
    const contexts = Array.isArray(existing.contexts) ? [...existing.contexts] : [];
    if (
      termObj.original_context &&
      !contexts.some((c) => c.context === termObj.original_context && c.timestamp === termObj.timestamp)
    ) {
      contexts.push({
        context: termObj.original_context,
        source_website: termObj.source_website || '',
        source_title: termObj.source_title || '',
        timestamp: termObj.timestamp || '',
        date_seen: now
      });
    }
    const updated = {
      ...existing,
      ...termObj,
      id: existing.id,
      contexts,
      occurrence_count: (existing.occurrence_count || 1) + 1,
      date_discovered: existing.date_discovered || now,
      last_seen: now,
      last_updated: now
    };
    list.splice(idx, 1);
    list.unshift(updated);
    await setLocalDictionary(list);
    return updated;
  }

  const created = {
    id: termObj.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    term: termObj.term,
    pronunciation: termObj.pronunciation || '',
    simple_definition: termObj.simple_definition || '',
    detailed_explanation: termObj.detailed_explanation || termObj.simple_definition || '',
    contextual_meaning: termObj.contextual_meaning || termObj.simple_definition || '',
    category: termObj.category || 'Other',
    example: termObj.example || termObj.real_world_example || '',
    example_sentence: termObj.example_sentence || '',
    related_terms: termObj.related_terms || [],
    difficulty_level: termObj.difficulty_level || 'Intermediate',
    source_website: termObj.source_website || '',
    source_title: termObj.source_title || '',
    timestamp: termObj.timestamp || '',
    contexts: termObj.original_context
      ? [
          {
            context: termObj.original_context,
            source_website: termObj.source_website || '',
            source_title: termObj.source_title || '',
            timestamp: termObj.timestamp || '',
            date_seen: now
          }
        ]
      : [],
    date_discovered: termObj.date_discovered || now,
    last_updated: now,
    last_seen: now,
    user_notes: termObj.user_notes || '',
    favorite: Boolean(termObj.favorite),
    understood: Boolean(termObj.understood),
    known: Boolean(termObj.known),
    familiarity_status: termObj.familiarity_status || (termObj.known ? 'Mastered' : 'Learning'),
    needs_revision: termObj.needs_revision !== undefined ? Boolean(termObj.needs_revision) : true,
    review_count: termObj.review_count || 0,
    occurrence_count: termObj.occurrence_count || 1,
    part_of_speech: termObj.part_of_speech || 'Noun',
    synonyms: termObj.synonyms || [],
    antonyms: termObj.antonyms || [],
    confidence: termObj.confidence ?? 0.85,
    confidence_level: termObj.confidence_level || 'High',
    provisional: Boolean(termObj.provisional)
  };
  list.unshift(created);
  await setLocalDictionary(list);
  return created;
}

export async function getSessionState() {
  const data = await chrome.storage.local.get(['sessionState']);
  return {
    status: 'idle', // idle | listening | paused | muted | error
    mode: 'captions', // captions | tab_audio
    tabId: null,
    tabTitle: '',
    detectedCount: 0,
    recentTerms: [],
    lastError: '',
    ...(data.sessionState || {})
  };
}

export async function setSessionState(partial) {
  const current = await getSessionState();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ sessionState: next });
  return next;
}
