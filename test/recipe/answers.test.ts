// Answers kept on disk may save time and nothing else.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Pool } from '../../src/jobs/pool.ts';
import { answered, keepAnswersIn } from '../../src/recipe/answers.ts';
import { emptyRecipe, type Recipe } from '../../src/recipe/index.ts';

test('an answer is found once, belongs to its question, and a spoilt file is found again', () => {
  const folder = mkdtempSync(join(tmpdir(), 'answers-')), isNumber = (x: unknown): x is number => typeof x === 'number';
  let found = 0;
  const ask = (q: unknown): number => answered(q, isNumber, () => ++found);
  assert.deepEqual([ask('a'), ask('a')], [1, 2]); // nowhere to keep it
  keepAnswersIn(folder);
  try {
    assert.deepEqual([ask('a'), ask('a'), ask('b'), ask('a')], [3, 3, 4, 3]);
    for (const f of readdirSync(folder)) writeFileSync(join(folder, f), '{"answer":');
    assert.equal(ask('a'), 5);
    for (const f of readdirSync(folder)) writeFileSync(join(folder, f), '{"answer":"no number"}');
    assert.equal(ask('a'), 6);
    keepAnswersIn(join(folder, readdirSync(folder)[0])); // a file, not a folder: nothing can be kept there
    assert.equal(ask('a'), 7);
  } finally { keepAnswersIn(); }
});

test('a flower comes out the same with kept answers as without', async () => {
  const cache = mkdtempSync(join(tmpdir(), 'answers-')), recipe: Recipe = { ...emptyRecipe(), detail: { vertices: 45000 }, parts: { stem: { type: 'stem', length: 30, radius: 2 }, flower: { type: 'flower', on: { part: 'stem', at: 1 }, size: 30, opening: 0.3 } } };
  const mesh = async (keep?: string): Promise<{ bytes: Uint8Array }> => {
    const pool = new Pool();
    try { const got = await pool.run('build', { recipe, bytes: true }, { cache: keep }); assert.ok('mesh' in got); return { bytes: got.mesh! }; } finally { await pool.close(); }
  };
  const plain = await mesh(), first = await mesh(cache), kept = readdirSync(cache).map((f) => readFileSync(join(cache, f), 'utf8')), again = await mesh(cache);
  assert.equal(kept.length, 2);
  assert.ok(Buffer.compare(plain.bytes, first.bytes) === 0 && Buffer.compare(plain.bytes, again.bytes) === 0);
});
