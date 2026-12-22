import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const extDir = fileURLToPath(new URL('../../extension', import.meta.url));

// 1. Validate manifest.json structure
const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
assert.ok(manifest.permissions.includes('storage'));
assert.ok(manifest.permissions.includes('tabCapture'));
assert.ok(manifest.permissions.includes('offscreen'));

// 2. Syntax-check all JS files in extension
function walkJs(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkJs(full));
    else if (entry.name.endsWith('.js')) results.push(full);
  }
  return results;
}

const jsFiles = walkJs(extDir);
assert.ok(jsFiles.length >= 8, 'Expected at least 8 extension JS files');
for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file]);
}

// 3. Mock chrome.storage.local and test storage.js upsert deduplication
const store = {};
globalThis.chrome = {
  storage: {
    local: {
      async get(keys) {
        const out = {};
        for (const k of keys) out[k] = store[k];
        return out;
      },
      async set(obj) {
        Object.assign(store, obj);
      }
    }
  }
};

const { upsertLocalTerm, getLocalDictionary } = await import(
  new URL('../../extension/services/storage.js', import.meta.url).href
);

await upsertLocalTerm({
  term: 'RAG',
  simple_definition: 'Retrieval-Augmented Generation',
  category: 'Artificial Intelligence',
  original_context: 'Context 1',
  timestamp: '01:00'
});

await upsertLocalTerm({
  term: 'rag',
  simple_definition: 'Retrieval-Augmented Generation',
  category: 'Artificial Intelligence',
  original_context: 'Context 2',
  timestamp: '05:30'
});

const dict = await getLocalDictionary();
assert.equal(dict.length, 1, 'Duplicate term should not create a second dictionary entry');
assert.equal(dict[0].contexts.length, 2, 'New context should be appended to existing entry');

console.log(`Extension tests passed (${jsFiles.length} JS files syntax-checked, storage deduplication verified).`);
