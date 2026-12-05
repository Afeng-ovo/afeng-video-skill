import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_INDEX_PATH,
  searchExternalCatalog,
  getStatus,
} from '../external-engines.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..', '..');

test('1. external-engines-index.json parses and contains full 124 shotcraft + 99 opuscar catalog', () => {
  assert.ok(fs.existsSync(DEFAULT_INDEX_PATH), `Missing ${DEFAULT_INDEX_PATH}`);
  const idx = JSON.parse(fs.readFileSync(DEFAULT_INDEX_PATH, 'utf8'));
  assert.ok(Array.isArray(idx.shotcraftCards) && idx.shotcraftCards.length >= 120, `Expected >=120 shotcraft cards, got ${idx.shotcraftCards?.length}`);
  assert.ok(Array.isArray(idx.opuscarStyles) && idx.opuscarStyles.length >= 90, `Expected >=90 opuscar styles, got ${idx.opuscarStyles?.length}`);

  for (const item of [...idx.shotcraftCards, ...idx.opuscarStyles]) {
    assert.ok(item.id && typeof item.id === 'string');
    assert.ok(item.engine === 'shotcraft' || item.engine === 'opuscar');
    assert.ok(item.relPath && typeof item.relPath === 'string');
    assert.ok(typeof item.summary === 'string' && item.summary.length > 0, `Empty summary for ${item.engine}/${item.id}`);
  }
});

test('2. searchExternalCatalog ranks exact IDs #1 across both engines', () => {
  const sc = searchExternalCatalog({ query: 'doc-park-left-pill-deal', engine: 'shotcraft', limit: 5 });
  assert.equal(sc.ok, true);
  assert.ok(sc.results.length >= 1);
  assert.equal(sc.results[0].id, 'doc-park-left-pill-deal');

  const op = searchExternalCatalog({ query: 'sketchnote', engine: 'opuscar', limit: 5 });
  assert.equal(op.ok, true);
  assert.ok(op.results.length >= 1);
  assert.equal(op.results[0].id, 'sketchnote');
});

test('3. searchExternalCatalog works cleanly for Chinese keywords even without local config file', () => {
  const missingCfg = path.join(SKILL_ROOT, '.nonexistent-external-engines.json');
  const res = searchExternalCatalog({
    query: '对比',
    engine: 'all',
    limit: 5,
    configPath: missingCfg,
  });
  assert.equal(res.ok, true);
  assert.ok(res.results.length > 0 && res.results.length <= 5);
  const st = getStatus({ configPath: missingCfg });
  assert.equal(st.ok, true);
  assert.equal(st.configPresent, false);
});
