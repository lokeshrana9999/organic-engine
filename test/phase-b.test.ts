// Phase B as one whole: the plants an agent will ask for, built from recipes and judged by the checker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../src/check/index.ts';
import type { CheckReport } from '../src/contract/types.ts';
import { buildRecipe, emptyRecipe, type Built, type Recipe } from '../src/recipe/index.ts';

const show = (r: CheckReport): string => JSON.stringify(r.items.filter((i) => i.outcome !== 'pass').map((i) => [i.name, i.outcome, i.issues.slice(0, 3)]));
const plant = (parts: Record<string, unknown>, detail: Recipe['detail'] = {}): { built: Built; report: CheckReport } => {
  const got = buildRecipe({ ...emptyRecipe(), detail, parts: parts as Recipe['parts'] });
  assert.ok(got.ok, JSON.stringify(got.issues));
  return { built: got.ok, report: check(got.ok.subject) };
};
const leaf = (part: string, at: number, around: number, more = {}): object => ({ type: 'leaf', on: { part, at, around }, ...more });

test('a forked stem with joined leaves and a flower with relief is one valid plant', () => {
  const { built, report } = plant({
    stem: { type: 'stem', length: 120, radius: [[0, 3.4], [1, 2]], relief: [{ pattern: 'ribs', height: 0.1, count: 8 }] },
    branch: { type: 'stem', on: { part: 'stem', at: 0.45, around: 120 }, angle: 40, length: 60, radius: [[0, 2], [1, 1.3]], bend: 20 },
    leaf1: leaf('stem', 0.25, 0, { length: 45, width: 16, relief: [{ pattern: 'veins', height: 0.25, count: 6 }] }),
    leaf2: leaf('branch', 0.5, 60, { length: 30, width: 11, angle: 50 }),
    flower: { type: 'flower', on: { part: 'stem', at: 1 }, size: 32, opening: 0.8, veins: 0.2 },
  }, { vertices: 40000 });
  assert.ok(report.valid, show(report));
  assert.equal(built.subject.joins.length, 4);
  assert.equal(built.owns.get('flower')!.length, 13);
  assert.ok(built.mesh.relief.some((h) => h > 0.05));
  assert.ok(report.items.find((i) => i.name === 'address')!.measured.recoveredShare >= 0.95);
});

test('a long leaf rests on a flattened stem', () => {
  const { report } = plant({ stem: { type: 'stem', length: 120, radius: 10, oval: 0.6, wander: 0 }, blade: { type: 'resting-leaf', on: { part: 'stem', at: 0.5, around: 20 } } });
  assert.ok(report.valid, show(report));
  assert.deepEqual(report.contacts.filter((c) => c.declared).map((c) => [c.a, c.b]), [['stem', 'blade']]);
  assert.ok(report.contacts.find((c) => c.b === 'blade')!.depth <= 0.02);
});

test('a flower stands on its stem closed, half open and open', () => {
  for (const opening of [0, 0.5, 1]) {
    const { report } = plant({ stem: { type: 'stem', length: 40, radius: 2 }, flower: { type: 'flower', on: { part: 'stem', at: 1 }, angle: 20, size: 42, opening } });
    assert.ok(report.valid, `${opening}: ${show(report)}`);
  }
});

test('a rounded body carries limbs and a head', () => {
  const { report } = plant({
    pod: { type: 'body', length: 60, sections: [{ at: 0.5, width: 30, height: 30 }] },
    arm: { type: 'stem', on: { part: 'pod', at: 0.5 }, angle: 80, length: 40, radius: 5 },
    cap: { type: 'body', on: { part: 'arm', at: 1 }, length: 26, sections: [{ at: 0.45, width: 20, height: 20 }] },
  });
  assert.ok(report.valid, show(report));
});
