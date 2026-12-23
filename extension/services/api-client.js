import { getSettings } from '../services/storage.js';

async function requestWithRetry(path, options = {}, retries = 2) {
  const settings = await getSettings();
  const baseUrl = (settings.backendUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const headers = { ...(options.headers || {}) };
  if (settings.backendToken) {
    headers['X-PodVocab-Token'] = settings.backendToken;
  }

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
        signal: controller.signal
      });
      clearTimeout(timer);

      const contentType = res.headers.get('content-type') || '';
      const body = contentType.includes('application/json') ? await res.json() : await res.text();
      if (!res.ok) {
        const msg = typeof body === 'object' && body?.detail ? body.detail : `HTTP ${res.status}`;
        const err = new Error(msg);
        err.noRetry = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503;
        throw err;
      }
      return body;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (err?.noRetry) break;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export const apiClient = {
  health: () => requestWithRetry('/api/health', { method: 'GET' }, 0),
  testConnection: () =>
    requestWithRetry(
      '/api/settings/test-connection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test_llm: true, test_stt: true })
      },
      0
    ),
  processVocabulary: (payload) =>
    requestWithRetry('/api/vocabulary/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  lookupVocabulary: (payload) =>
    requestWithRetry('/api/vocabulary/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  processTranscript: (payload) =>
    requestWithRetry('/api/terminology/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  explainTerm: (payload) =>
    requestWithRetry('/api/terminology/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  transcribeChunk: async (blob, timestamp = '') => {
    const form = new FormData();
    form.append('file', blob, 'chunk.webm');
    form.append('timestamp', timestamp);
    return requestWithRetry('/api/transcribe', { method: 'POST', body: form }, 1);
  },
  listDictionary: (params = '') => requestWithRetry(`/api/dictionary${params}`, { method: 'GET' }, 1),
  saveDictionaryTerm: (payload) =>
    requestWithRetry('/api/dictionary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  updateDictionaryTerm: (id, patch) =>
    requestWithRetry(`/api/dictionary/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    }),
  deleteDictionaryTerm: (id) =>
    requestWithRetry(`/api/dictionary/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  submitRevision: (termId, understood) =>
    requestWithRetry('/api/revision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ term_id: termId, understood })
    }),
  getStatistics: () => requestWithRetry('/api/statistics', { method: 'GET' }, 1)
};
