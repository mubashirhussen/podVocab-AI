const toggleActive = document.getElementById('toggle-active');
const termsCountEl = document.getElementById('terms-count');
const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');
const tabTitleEl = document.getElementById('tab-title');
const errorEl = document.getElementById('popup-error');

const lookupInput = document.getElementById('lookup-input');
const lookupResult = document.getElementById('lookup-result');
const addForm = document.getElementById('add-word-form');

const chkSilent = document.getElementById('chk-silent-captions');
const chkPauseClick = document.getElementById('chk-pause-click');
const chkSpeakInstead = document.getElementById('chk-speak-instead');
const diffLabel = document.getElementById('diff-label');

let glossaryCount = 0;

function showError(msg) {
  errorEl.textContent = msg || '';
  errorEl.style.display = msg ? 'block' : 'none';
}

function renderFilterButtons(filter) {
  const map = { All: 'All Tough', Heavy: 'Heavy (2+)', Expert: 'Expert (3)' };
  diffLabel.textContent = map[filter] || 'All Tough';
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === filter);
  });
}

function renderState(session, settings, dictionary) {
  const status = session?.status || 'idle';
  toggleActive.checked = status === 'listening';
  statusDot.className = `dot ${status}`;
  statusText.textContent =
    status === 'listening'
      ? 'Active • Listening'
      : status === 'paused'
      ? 'Active • Paused'
      : 'Idle';

  const totalTerms = glossaryCount + (dictionary?.length || 0);
  termsCountEl.textContent = `${totalTerms} built-in & custom terms`;

  const d = session?.diagnostics || {};
  const diagEl = document.getElementById('diag-line');
  if (diagEl) {
    diagEl.textContent =
      status === 'listening'
        ? `Captions: ${d.captionAvailability || 'checking'} • Mode: ${d.backendConnectivity || 'local_nlp'} • Saved: ${dictionary?.length || 0}`
        : `Pipeline: Idle • Saved: ${dictionary?.length || 0}`;
  }

  chkSpeakInstead.checked = settings?.speakInsteadOfPodcast !== false;
  chkSilent.checked = settings?.silentCaptions !== false;
  chkPauseClick.checked = Boolean(settings?.pauseOnTermClick);
  renderFilterButtons(settings?.difficultyFilter || 'All');
  showError(session?.lastError || '');
}

async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.title) {
    tabTitleEl.textContent = tab.title;
  }
  const res = await chrome.runtime.sendMessage({ type: 'GET_FULL_STATE' });
  if (res?.ok) {
    glossaryCount = res.glossaryCount || 0;
    renderState(res.session, res.settings, res.dictionary);
  }
}

toggleActive.addEventListener('change', async () => {
  showError('');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (toggleActive.checked) {
    const res = await chrome.runtime.sendMessage({ type: 'START_LISTENING', tab, mode: 'captions' });
    if (!res?.ok) showError(res?.error);
  } else {
    await chrome.runtime.sendMessage({ type: 'STOP_LISTENING' });
  }
  refresh();
});

document.getElementById('btn-show-aside').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    await chrome.tabs.sendMessage(tab.id, { type: 'SHOW_ASIDE_PANEL' }).catch(() => {});
  }
});

document.getElementById('btn-side-panel').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
  window.close();
});

// Quick Dictionary Lookup
async function runQuickLookup() {
  const term = lookupInput.value.trim();
  if (!term) return;
  lookupResult.style.display = 'block';
  lookupResult.textContent = 'Looking up...';

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const res = await chrome.runtime.sendMessage({
    type: 'QUICK_LOOKUP',
    term,
    sourceTitle: tab?.title || '',
    sourceWebsite: tab?.url || ''
  });

  if (!res?.ok || !res.entry) {
    lookupResult.textContent = res?.error || `No definition found for "${term}". Use + Add Word to save it.`;
    return;
  }

  const e = res.entry;
  lookupResult.textContent = '';
  const strong = document.createElement('strong');
  strong.textContent = e.pronunciation ? `${e.term} (${e.pronunciation})` : e.term;
  const p = document.createElement('div');
  p.style.marginTop = '4px';
  p.textContent = e.simple_definition;
  lookupResult.append(strong, p);

  // Also display the searched word & its meaning on the active video/podcast screen
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: 'SHOW_EXPLAINED_TERM_ON_PAGE', explanation: e }).catch(() => {});
  }
}

document.getElementById('btn-lookup').addEventListener('click', runQuickLookup);
lookupInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runQuickLookup();
});

// + Add Word inline form
document.getElementById('btn-toggle-add').addEventListener('click', () => {
  addForm.classList.toggle('open');
});
document.getElementById('btn-cancel-add').addEventListener('click', () => {
  addForm.classList.remove('open');
});
document.getElementById('btn-save-add').addEventListener('click', async () => {
  const term = document.getElementById('add-term').value.trim();
  const pronunciation = document.getElementById('add-pron').value.trim();
  const difficulty = document.getElementById('add-diff').value;
  const meaning = document.getElementById('add-meaning').value.trim();
  if (!term || !meaning) {
    showError('Please enter both a term and a meaning.');
    return;
  }
  showError('');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await chrome.runtime.sendMessage({
    type: 'SAVE_TERM',
    term: {
      term,
      pronunciation,
      difficulty_level: difficulty,
      simple_definition: meaning,
      category: 'General Knowledge',
      source_title: tab?.title || '',
      source_website: tab?.url || ''
    }
  });
  document.getElementById('add-term').value = '';
  document.getElementById('add-pron').value = '';
  document.getElementById('add-meaning').value = '';
  addForm.classList.remove('open');
  refresh();
});

// Difficulty filter + checkboxes
document.querySelectorAll('.seg-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const filter = btn.dataset.filter;
    const diffMap = { All: 'Beginner', Heavy: 'Intermediate', Expert: 'Advanced' };
    await chrome.runtime.sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { difficultyFilter: filter, difficultyLevel: diffMap[filter] || 'Intermediate' }
    });
    refresh();
  });
});

chkSpeakInstead.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { speakInsteadOfPodcast: chkSpeakInstead.checked }
  });
});
chkSilent.addEventListener('change', () => {
  chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings: { silentCaptions: chkSilent.checked } });
});
chkPauseClick.addEventListener('change', () => {
  chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', settings: { pauseOnTermClick: chkPauseClick.checked } });
});

// Footer navigation
document.getElementById('open-dict').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dictionary/dictionary.html') });
});
document.getElementById('open-rev').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('revision/revision.html') });
});
document.getElementById('open-settings').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('settings/settings.html') });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'SESSION_UPDATED') refresh();
});

refresh();
