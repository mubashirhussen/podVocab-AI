import { PREDEFINED_CATEGORIES } from '../utils/constants.js';
import { getLocalDictionary, getSettings, saveSettings, setLocalDictionary, upsertLocalTerm } from '../services/storage.js';
import { apiClient } from '../services/api-client.js';

let dictionary = [];
let customCategories = [];
let favOnly = false;

const gridEl = document.getElementById('dict-grid');
const summaryEl = document.getElementById('dict-summary');
const filterSearch = document.getElementById('filter-search');
const filterCat = document.getElementById('filter-category');
const filterDiff = document.getElementById('filter-difficulty');
const sortByEl = document.getElementById('sort-by');
const modal = document.getElementById('term-modal');

function getAllCategories() {
  return Array.from(new Set([...PREDEFINED_CATEGORIES, ...customCategories]));
}

function populateCategoryDropdowns() {
  const cats = getAllCategories();
  const currentFilter = filterCat.value;
  filterCat.innerHTML = '<option value="">All Categories</option>';
  const editCat = document.getElementById('edit-category');
  editCat.innerHTML = '';

  for (const c of cats) {
    const opt1 = document.createElement('option');
    opt1.value = c;
    opt1.textContent = c;
    filterCat.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = c;
    opt2.textContent = c;
    editCat.appendChild(opt2);
  }
  filterCat.value = currentFilter;
}

function render() {
  const q = filterSearch.value.trim().toLowerCase();
  const cat = filterCat.value;
  const diff = filterDiff.value;
  const sort = sortByEl.value;

  const normLevel = (lvl) => (lvl === 'Advanced' ? 'Hard' : lvl || 'Intermediate');
  document.getElementById('ds-total').textContent = String(dictionary.length);
  document.getElementById('ds-beg').textContent = String(dictionary.filter((d) => normLevel(d.difficulty_level) === 'Beginner').length);
  document.getElementById('ds-int').textContent = String(dictionary.filter((d) => normLevel(d.difficulty_level) === 'Intermediate').length);
  document.getElementById('ds-hard').textContent = String(dictionary.filter((d) => normLevel(d.difficulty_level) === 'Hard').length);
  document.getElementById('ds-learned').textContent = String(dictionary.filter((d) => d.known || d.understood).length);
  document.getElementById('ds-rev').textContent = String(dictionary.filter((d) => !d.known && d.needs_revision !== false).length);

  const filtered = dictionary.filter((item) => {
    if (favOnly && !item.favorite) return false;
    if (cat && item.category !== cat) return false;
    if (diff && normLevel(item.difficulty_level) !== normLevel(diff)) return false;
    if (!q) return true;
    return (
      (item.term || '').toLowerCase().includes(q) ||
      (item.simple_definition || '').toLowerCase().includes(q) ||
      (item.user_notes || '').toLowerCase().includes(q)
    );
  });

  filtered.sort((a, b) => {
    if (sort === 'alpha_asc') return a.term.localeCompare(b.term);
    if (sort === 'alpha_desc') return b.term.localeCompare(a.term);
    if (sort === 'date_asc') return (a.date_discovered || '').localeCompare(b.date_discovered || '');
    return (b.date_discovered || '').localeCompare(a.date_discovered || '');
  });

  summaryEl.textContent = `${filtered.length} of ${dictionary.length} terms shown`;
  gridEl.textContent = '';

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'card';
    empty.style.gridColumn = '1 / -1';
    empty.style.textAlign = 'center';
    empty.style.color = 'var(--text-muted)';
    empty.textContent = 'No matching terminology found. Start listening or add a term manually.';
    gridEl.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement('article');
    card.className = 'card term-card';

    const head = document.createElement('div');
    head.className = 'term-head';
    const h3 = document.createElement('h3');
    h3.className = 'term-title';
    h3.textContent = item.term;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = item.category || 'Other';
    head.append(h3, badge);

    const def = document.createElement('p');
    def.style.margin = '0';
    def.style.color = 'var(--text-secondary)';
    def.textContent = item.simple_definition;

    const meta = document.createElement('div');
    meta.className = 'term-meta';
    const ctxCount = (item.contexts || []).length;
    meta.textContent = `${item.difficulty_level || 'Intermediate'}${item.source_title ? ` • ${item.source_title.slice(0, 32)}` : ''}${ctxCount > 1 ? ` • ${ctxCount} contexts` : ''}`;

    const actions = document.createElement('div');
    actions.className = 'term-actions';

    const favBtn = document.createElement('button');
    favBtn.className = 'btn-secondary';
    favBtn.style.padding = '5px 9px';
    favBtn.textContent = item.favorite ? '★ Favorited' : '☆ Favorite';
    favBtn.addEventListener('click', async () => {
      item.favorite = !item.favorite;
      await setLocalDictionary(dictionary);
      apiClient.updateDictionaryTerm(item.id, { favorite: item.favorite }).catch(() => {});
      render();
    });

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-secondary';
    editBtn.style.padding = '5px 9px';
    editBtn.textContent = 'View / Edit';
    editBtn.addEventListener('click', () => openModal(item));

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-secondary';
    delBtn.style.padding = '5px 9px';
    delBtn.style.marginLeft = 'auto';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete "${item.term}" from your dictionary?`)) return;
      dictionary = dictionary.filter((d) => d.id !== item.id);
      await setLocalDictionary(dictionary);
      apiClient.deleteDictionaryTerm(item.id).catch(() => {});
      render();
    });

    actions.append(favBtn, editBtn, delBtn);
    card.append(head, def, meta, actions);
    gridEl.appendChild(card);
  }
}

function openModal(item = null) {
  document.getElementById('modal-title').textContent = item ? `Edit: ${item.term}` : 'Add Terminology';
  document.getElementById('edit-id').value = item?.id || '';
  document.getElementById('edit-term').value = item?.term || '';
  document.getElementById('edit-category').value = item?.category || 'Other';
  document.getElementById('edit-difficulty').value = item?.difficulty_level || 'Intermediate';
  document.getElementById('edit-simple').value = item?.simple_definition || '';
  document.getElementById('edit-detail').value = item?.detailed_explanation || '';
  document.getElementById('edit-context-meaning').value = item?.contextual_meaning || '';
  document.getElementById('edit-example').value = item?.example || '';
  document.getElementById('edit-notes').value = item?.user_notes || '';

  const occEl = document.getElementById('edit-occurrences');
  const contexts = item?.contexts || [];
  occEl.textContent = contexts.length
    ? `Recorded in ${contexts.length} context(s): ${contexts.map((c) => c.source_title || c.timestamp || 'Session').join(', ')}`
    : '';
  modal.classList.add('open');
}

document.getElementById('btn-add-term').addEventListener('click', () => openModal(null));
document.getElementById('modal-close').addEventListener('click', () => modal.classList.remove('open'));
document.getElementById('modal-cancel').addEventListener('click', () => modal.classList.remove('open'));

document.getElementById('modal-save').addEventListener('click', async () => {
  const id = document.getElementById('edit-id').value;
  const term = document.getElementById('edit-term').value.trim();
  const simple = document.getElementById('edit-simple').value.trim();
  if (!term || !simple) {
    alert('Term and Simple Definition are required.');
    return;
  }

  const payload = {
    id: id || undefined,
    term,
    category: document.getElementById('edit-category').value,
    difficulty_level: document.getElementById('edit-difficulty').value,
    simple_definition: simple,
    detailed_explanation: document.getElementById('edit-detail').value.trim() || simple,
    contextual_meaning: document.getElementById('edit-context-meaning').value.trim() || simple,
    example: document.getElementById('edit-example').value.trim(),
    user_notes: document.getElementById('edit-notes').value.trim()
  };

  if (id) {
    const idx = dictionary.findIndex((d) => d.id === id);
    if (idx >= 0) {
      dictionary[idx] = { ...dictionary[idx], ...payload, last_updated: new Date().toISOString() };
      await setLocalDictionary(dictionary);
      apiClient.updateDictionaryTerm(id, payload).catch(() => {});
    }
  } else {
    await upsertLocalTerm(payload);
    dictionary = await getLocalDictionary();
    apiClient.saveDictionaryTerm(payload).catch(() => {});
  }

  modal.classList.remove('open');
  render();
});

document.getElementById('btn-add-cat').addEventListener('click', async () => {
  const name = prompt('Enter custom category name:');
  if (!name || !name.trim()) return;
  const clean = name.trim();
  if (!customCategories.includes(clean)) {
    customCategories.push(clean);
    await saveSettings({ customCategories });
    populateCategoryDropdowns();
  }
});

document.getElementById('btn-fav-only').addEventListener('click', (e) => {
  favOnly = !favOnly;
  e.target.style.borderColor = favOnly ? 'var(--accent-blue)' : '';
  render();
});

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

document.getElementById('btn-export-json').addEventListener('click', () => {
  download('podvocab-dictionary.json', JSON.stringify({ terms: dictionary }, null, 2), 'application/json');
});

document.getElementById('btn-export-csv').addEventListener('click', () => {
  const header = ['Term', 'Category', 'Difficulty', 'Simple Definition', 'Detailed Explanation', 'Example', 'Source Title', 'Timestamp', 'Notes'];
  const rows = dictionary.map((d) =>
    [d.term, d.category, d.difficulty_level, d.simple_definition, d.detailed_explanation, d.example, d.source_title, d.timestamp, d.user_notes]
      .map((v) => `"${String(v || '').replace(/"/g, '""')}"`)
      .join(',')
  );
  download('podvocab-dictionary.csv', [header.join(','), ...rows].join('\n'), 'text/csv');
});

document.getElementById('input-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const items = Array.isArray(parsed) ? parsed : parsed.terms || [];
    for (const item of items) {
      if (item.term && item.simple_definition) {
        await upsertLocalTerm(item);
      }
    }
    dictionary = await getLocalDictionary();
    render();
    alert(`Imported ${items.length} term(s).`);
  } catch {
    alert('Invalid JSON file.');
  }
});

filterSearch.addEventListener('input', render);
filterCat.addEventListener('change', render);
filterDiff.addEventListener('change', render);
sortByEl.addEventListener('change', render);

(async () => {
  const settings = await getSettings();
  customCategories = settings.customCategories || [];
  populateCategoryDropdowns();
  dictionary = await getLocalDictionary();
  render();
})();
