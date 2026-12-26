// A part joined to several others. Each blend belongs to the join it is nearest to; judged against another
// one, a smooth blend read as creased and a real crease was put down to the wrong pair.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { NO_CHART, type CheckSubject } from '../../src/contract/types.ts';
import { buildRecipe, emptyRecipe } from '../../src/recipe/index.ts';

const made = buildRecipe({ ...emptyRecipe(), detail: { edge: 1.5 }, parts: {
  stem: { type: 'stem', length: 80, radius: 3, wander: 0 },
  low: { type: 'stem', on: { part: 'stem', at: 0.3 }, angle: 60, length: 20, radius: 1.6 },
  high: { type: 'stem', on: { part: 'stem', at: 0.7, around: 180 }, angle: 60, length: 20, radius: 1.6 },
} });
assert.ok(made.ok, JSON.stringify(made.issues));
const subject: CheckSubject = made.ok.subject;
const joinOf = (s: CheckSubject) => check(s).items.find((i) => i.name === 'join')!;

test('two smooth joins on one stem pass', () => {
  const item = joinOf(subject);
  assert.equal(item.outcome, 'pass', JSON.stringify(item.issues));
});

test('a spoiled blend in one of them does not pass, and is put down to that one', () => {
  const { mesh } = subject, positions = mesh.positions.slice(), high = mesh.parts.findIndex((p) => p.name === 'high'), stem = mesh.parts.findIndex((p) => p.name === 'stem');
  // Pull the blend of the upper join in towards the seam's middle, which leaves a groove round it.
  const blend = Array.from(mesh.vertexChart.keys()).filter((v) => mesh.vertexChart[v] === NO_CHART && positions[3 * v + 2] > 40), n = blend.length;
  const c = [0, 1, 2].map((d) => blend.reduce((s, v) => s + positions[3 * v + d], 0) / n);
  for (const v of blend) for (let d = 0; d < 3; d++) positions[3 * v + d] += 0.12 * (c[d] - positions[3 * v + d]);
  assert.ok(n > 50 && high > 0 && stem === 0);
  const item = joinOf({ ...subject, mesh: { ...mesh, positions } });
  assert.ok(item.outcome === 'fail' || item.outcome === 'unresolved', JSON.stringify(item));
  assert.ok(item.issues.some((i) => i.parts.includes('high')), JSON.stringify(item.issues));
  assert.ok(!item.issues.some((i) => i.parts.includes('low')), JSON.stringify(item.issues));
});
