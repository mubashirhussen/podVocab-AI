import { getLocalDictionary, getSettings, saveSettings } from '../services/storage.js';
import { apiClient } from '../services/api-client.js';

const urlEl = document.getElementById('set-backend-url');
const tokenEl = document.getElementById('set-backend-token');
const diffEl = document.getElementById('set-difficulty');
const chunkEl = document.getElementById('set-chunk-ms');
const autoDetectEl = document.getElementById('set-autodetect');
const autoSaveEl = document.getElementById('set-autosave');
const consentEl = document.getElementById('set-consent');
const captionsEl = document.getElementById('set-prefer-captions');
const panelEl = document.getElementById('set-floating-panel');
const notifEl = document.getElementById('set-notifications');
const speakInsteadEl = document.getElementById('set-speak-instead');
const autoResumeEl = document.getElementById('set-auto-resume');
const statusEl = document.getElementById('conn-status');

async function load() {
  const s = await getSettings();
  urlEl.value = s.backendUrl || 'http://127.0.0.1:8000';
  tokenEl.value = s.backendToken || '';
  diffEl.value = s.difficultyLevel || 'Intermediate';
  chunkEl.value = s.chunkIntervalMs || 6000;
  autoDetectEl.checked = Boolean(s.autoDetect);
  autoSaveEl.checked = Boolean(s.autoSave);
  consentEl.checked = Boolean(s.audioCaptureConsent);
  captionsEl.checked = Boolean(s.preferCaptions);
  panelEl.checked = Boolean(s.showFloatingPanel);
  notifEl.checked = Boolean(s.notificationsEnabled);
  speakInsteadEl.checked = s.speakInsteadOfPodcast !== false;
  autoResumeEl.checked = s.autoResumeAfterMeaning !== false;
}

async function saveAll() {
  const next = {
    backendUrl: urlEl.value.trim() || 'http://127.0.0.1:8000',
    backendToken: tokenEl.value.trim(),
    difficultyLevel: diffEl.value,
    chunkIntervalMs: Math.max(3000, Math.min(15000, parseInt(chunkEl.value, 10) || 6000)),
    autoDetect: autoDetectEl.checked,
    autoSave: autoSaveEl.checked,
    audioCaptureConsent: consentEl.checked,
    preferCaptions: captionsEl.checked,
    showFloatingPanel: panelEl.checked,
    notificationsEnabled: notifEl.checked,
    speakInsteadOfPodcast: speakInsteadEl.checked,
    autoResumeAfterMeaning: autoResumeEl.checked
  };
  await saveSettings(next);
  await chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings: next });
  statusEl.textContent = 'Settings saved.';
}

document.getElementById('btn-save-settings').addEventListener('click', saveAll);

document.getElementById('btn-test-conn').addEventListener('click', async () => {
  await saveAll();
  statusEl.textContent = 'Testing connection...';
  try {
    const health = await apiClient.health();
    const test = await apiClient.testConnection();
    statusEl.textContent = `Backend: ${health.status} | LLM: ${test.llm_status} | STT: ${test.stt_status}`;
  } catch (err) {
    statusEl.textContent = `Connection failed: ${err?.message || 'Unable to reach backend'}`;
  }
});

document.getElementById('btn-export-all').addEventListener('click', async () => {
  const dict = await getLocalDictionary();
  const blob = new Blob([JSON.stringify({ terms: dict }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'podvocab-dictionary-backup.json';
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('btn-clear-data').addEventListener('click', async () => {
  if (!confirm('Clear all local dictionary and session data in this browser?')) return;
  await chrome.runtime.sendMessage({ type: 'CLEAR_LOCAL_DATA' });
  statusEl.textContent = 'Local dictionary and session data cleared.';
});

load();
