// The general help, hints and errors speak of shapes, not of one kind of object. Presets and worked examples may name things.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { describe, INSTRUCTIONS } from '../../src/mcp/words.ts';
import { GENERAL } from '../../src/recipe/types.ts';

const WORDS = /\b(leaf|leaves|stems?|stalks?|petals?|flowers?|buds?|seats?|veins?|plants?|creatures?|body|bodies|limbs?)\b/gi;
const src = fileURLToPath(new URL('../../src', import.meta.url));

/** Places in general help that have to name a preset or an older setting for it to be used. */
const ALLOWED = [/^start\.topics\./, /^recipe\.recipe\.kind: /, /\.relief\.each\.fields\.(pattern|count): /];

test('general help names no objects', () => {
  const found: string[] = [], look = (at: string, x: unknown): void => {
    if (typeof x === 'string') { for (const line of x.split(/(?<=\.)\s/)) for (const [word] of line.matchAll(WORDS)) if (!ALLOWED.some((allowed) => allowed.test(`${at}: ${line}`))) found.push(`${at}: '${word}' in ${line.slice(0, 100)}`); } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) look(`${at}.${k}`, v);
  };
  look('instructions', INSTRUCTIONS);
  const { topics } = describe() as { topics: string[] };
  for (const t of ['start', 'recipe', 'effects', 'networks', 'places', 'openings', 'copies', 'touches', 'rules', 'strokes', 'operations', 'scripts', 'sliders', 'clips', 'comparing', 'checks', 'examples', ...GENERAL]) { assert.ok(t === 'start' || topics.includes(t), t); const { examples: _, ...d } = describe(t) as Record<string, unknown>; look(t, d); }
  assert.deepEqual(found, []);
});

/** Files whose texts belong to a preset or its solver, or are examples. `body` in the checker is a closed surface. */
const OWN = /recipe\/(presets|parts|types)\.ts$|mcp\/examples\.ts$|^check\//;
test('every answer of describe is short enough to arrive whole', () => { for (const t of (describe() as { topics: string[] }).topics) assert.ok(JSON.stringify(describe(t)).length <= 11_000, t); });

test('general code says nothing about objects in its messages and hints', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|html)$/.test(p) ? [p] : []; }), found: string[] = [];
  for (const file of walk(src)) {
    const name = file.slice(src.length + 1);
    if (OWN.test(name)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\/?\*)/.test(line)) return;
      for (const [text] of line.replace(/\/\*.*?\*\//g, '').matchAll(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g)) if (/ /.test(text)) for (const [word] of text.replace(/\$\{[^}]*\}/g, '').matchAll(WORDS)) found.push(`${name}:${i + 1} '${word}' in ${text.slice(0, 100)}`);
    });
  }
  assert.deepEqual(found, []);
});
