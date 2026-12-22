import { getLocalDictionary, setLocalDictionary } from '../services/storage.js';
import { apiClient } from '../services/api-client.js';

let dictionary = [];
let currentItem = null;
let defVisible = false;

async function getRevisionLogs() {
  const data = await chrome.storage.local.get(['revisionLogs']);
  return Array.isArray(data.revisionLogs) ? data.revisionLogs : [];
}

async function addRevisionLog(termId, understood) {
  const logs = await getRevisionLogs();
  logs.push({ termId, understood, timestamp: new Date().toISOString() });
  await chrome.storage.local.set({ revisionLogs: logs });
}

function pickRandomTerm() {
  if (!dictionary.length) {
    currentItem = null;
    renderCard();
    return;
  }
  const pool = dictionary.filter((d) => d.needs_revision !== false);
  const source = pool.length ? pool : dictionary;
  const idx = Math.floor(Math.random() * source.length);
  currentItem = source[idx];
  defVisible = false;
  renderCard();
}

function renderCard() {
  const termEl = document.getElementById('fc-term');
  const catEl = document.getElementById('fc-cat');
  const diffEl = document.getElementById('fc-diff');
  const ansEl = document.getElementById('fc-answer');
  const toggleBtn = document.getElementById('btn-toggle-def');

  if (!currentItem) {
    termEl.textContent = 'No terms in your dictionary yet';
    catEl.textContent = 'Empty';
    diffEl.textContent = '-';
    ansEl.style.display = 'none';
    return;
  }

  termEl.textContent = currentItem.term;
  catEl.textContent = currentItem.category || 'Other';
  diffEl.textContent = currentItem.difficulty_level || 'Intermediate';
  ansEl.textContent = `${currentItem.simple_definition}${currentItem.example ? ` — Example: ${currentItem.example}` : ''}`;
  ansEl.style.display = defVisible ? 'block' : 'none';
  toggleBtn.textContent = defVisible ? 'Hide Definition' : 'Show Definition';
}

async function renderStats() {
  const logs = await getRevisionLogs();
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - 7 * 86400000);

  const daily = logs.filter((l) => (l.timestamp || '').startsWith(todayStr)).length;
  const weekly = logs.filter((l) => new Date(l.timestamp) >= weekAgo).length;

  document.getElementById('st-total').textContent = String(dictionary.length);
  document.getElementById('st-learned').textContent = String(dictionary.filter((d) => d.understood).length);
  document.getElementById('st-daily').textContent = String(daily);
  document.getElementById('st-weekly').textContent = String(weekly);

  const byCat = {};
  for (const d of dictionary) {
    const c = d.category || 'Other';
    if (!byCat[c]) byCat[c] = { total: 0, learned: 0 };
    byCat[c].total += 1;
    if (d.understood) byCat[c].learned += 1;
  }

  const catEl = document.getElementById('cat-progress');
  catEl.textContent = '';
  const entries = Object.entries(byCat);
  if (!entries.length) {
    catEl.textContent = 'No category data yet.';
    return;
  }
  for (const [cat, stats] of entries) {
    const row = document.createElement('div');
    row.className = 'cat-row';
    const left = document.createElement('span');
    left.textContent = cat;
    const right = document.createElement('strong');
    right.textContent = `${stats.learned} / ${stats.total} understood`;
    row.append(left, right);
    catEl.appendChild(row);
  }
}

async function markRevision(understood) {
  if (!currentItem) return;
  currentItem.understood = understood;
  currentItem.needs_revision = !understood;
  currentItem.review_count = (currentItem.review_count || 0) + 1;
  await setLocalDictionary(dictionary);
  await addRevisionLog(currentItem.id, understood);
  apiClient.submitRevision(currentItem.id, understood).catch(() => {});
  await renderStats();
  pickRandomTerm();
}

document.getElementById('btn-toggle-def').addEventListener('click', () => {
  defVisible = !defVisible;
  renderCard();
});
document.getElementById('btn-understood').addEventListener('click', () => markRevision(true));
document.getElementById('btn-needs-rev').addEventListener('click', () => markRevision(false));
document.getElementById('btn-next-random').addEventListener('click', pickRandomTerm);

(async () => {
  dictionary = await getLocalDictionary();
  await renderStats();
  pickRandomTerm();
})();
