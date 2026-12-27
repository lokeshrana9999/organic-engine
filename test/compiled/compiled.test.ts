// The compiled library against the TypeScript formulas it stands in for, and the joins it lays against the checker.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { makeSheet, makeTube, type SheetSpec, type TubeSpec } from '../../src/carriers/index.ts';
import { check, hashSubject } from '../../src/check/index.ts';
import { compiledOf, compiledStrip, useCompiled } from '../../src/compiled/index.ts';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { manifoldJoin } from '../../src/join/index.ts';
import type { JoinInput } from '../../src/join/types.ts';
import { unite } from '../../src/join/union.ts';
import { surfaceLookup } from '../../src/mesh/index.ts';
import { SHAPES, built } from '../carriers/shapes.ts';
import { random } from '../support.ts';

after(() => useCompiled(true));
const make = (spec: TubeSpec | SheetSpec, compiled: boolean): Carrier => {
  useCompiled(compiled);
  const carrier = built('radius' in spec ? makeTube(spec) : makeSheet(spec));
  assert.equal(compiledOf(carrier) !== undefined, compiled);
  return carrier;
};

/** Largest difference between two lists of numbers, in shares of their size where that is above 1. */
const apart = (p: readonly number[], q: readonly number[]): number => Math.max(...p.map((x, i) => Math.abs(x - q[i]) / Math.max(1, Math.abs(x))));

test('the file was made from the source beside it', () => {
  const at = new URL('../../native/src/', import.meta.url), hash = createHash('sha256');
  for (const name of readdirSync(at).sort()) hash.update(readFileSync(new URL(name, at)));
  assert.equal(readFileSync(new URL('../../src/compiled/source.sha256', import.meta.url), 'utf8').trim(), hash.digest('hex'), 'run npm run compiled');
});

test('compiled tubes and sheets are the same surfaces as the ones in TypeScript', () => {
  const next = random(41), pick = (a: number, b: number): number => a + (b - a) * next(), point = (r: number, z: number): Vec3 => [pick(-r, r), pick(-r, r), z + pick(-4, 4)];
  for (let round = 0; round < 25; round++) {
    const tube: TubeSpec = { part: 'tube', points: [[0, 0, 0], point(6, 20), point(12, 45), point(12, 70)], radius: round % 2 ? pick(0.3, 2) : [[0, pick(1, 2.5)], [pick(0.3, 0.7), pick(1, 2)], [1, pick(0.4, 1.5)]], ...(round % 3 ? { up: [1, pick(-1, 1), 0] as Vec3 } : {}) };
    const sheet: SheetSpec = {
      part: 'sheet', length: pick(8, 60), width: [[0.1, pick(4, 6)], [0.5, pick(8, 14)], [0.85, pick(5, 7)]], baseRadius: pick(0.3, 0.8), tipRadius: pick(0.2, 0.8), thickness: pick(0.2, 0.5),
      base: { position: point(5, 0), direction: [0.2, pick(-1, 1), 1], facing: [1, 0.1, 0] }, bend: [[0, pick(-20, 20)], [0.5, pick(-60, 60)], [1, pick(-60, 60)]], sway: pick(-20, 20), twist: pick(-40, 40), cup: [[0, 0], [0.5, pick(-50, 50)], [1, 10]],
    };
    for (const spec of [tube, sheet]) {
      const ours = make(spec, true), reference = make(spec, false);
      for (const { id } of ours.charts) for (let i = 0; i < 80; i++) {
        // Borders and poles too, where a formula is most likely to differ.
        const [u, v] = [next(), next()].map((x) => (x < 0.05 ? 0 : x > 0.95 ? 1 : x)), p = ours.evaluate(id, u, v), q = reference.evaluate(id, u, v);
        for (const field of ['point', 'normal', 'du', 'dv', 'curvature'] as const) {
          const gap = apart(p[field], q[field]);
          assert.ok(gap < 1e-9, `${spec.part} ${round} ${id} at ${u}, ${v}: ${field} differs by ${gap}`);
        }
      }
    }
  }
});

test('shapes it does not know keep their own formulas', () => {
  useCompiled(true);
  for (const name of ['oval twisted limb', 'leaf', 'rolled petal', 'flower base', 'torso']) assert.equal(compiledOf(SHAPES[name]()), undefined, name);
  for (const name of ['stem', 'straight stem', 'needle leaf', 'tube widening at both ends']) assert.ok(compiledOf(SHAPES[name]()), name);
});

const STEM: TubeSpec = { part: 'stem', points: [[0, 0, 0], [0.4, 0, 20], [0, 0.3, 40]], radius: 3 }, EDGE = 0.7;
const SIDES: [string, TubeSpec | SheetSpec, number][] = [
  ['a stalk square to its stem', { part: 'side', points: [[1, 0, 20], [8, 0, 20], [16, 0, 23]], radius: 0.9 }, 0.9],
  ['a stalk at a steep slant', { part: 'side', points: [[0.5, 0, 16], [5, 1, 24], [9, 2, 34]], radius: [[0, 1.3], [1, 0.8]] }, 1.1],
  ['the narrow root of a leaf', { part: 'side', length: 24, width: [[0.05, 1.8], [0.25, 1.6], [0.6, 12]], baseRadius: 0.6, tipRadius: 0.4, thickness: 0.9, base: { position: [1.5, 0, 18], direction: [1, 0, 0.5], facing: [-0.5, 0, 1] } }, 0.8],
];
for (const [what, spec, radius] of SIDES) test(`the compiled strip rounds off ${what}, and so does the one in TypeScript`, () => {
  const joined = (compiled: boolean): string => {
    const a = make(STEM, compiled), b = make(spec, compiled), join = { a: 'stem', b: 'side', radius };
    const input: JoinInput = { a: { mesh: a.tessellate(EDGE), carrier: a }, b: { mesh: b.tessellate(EDGE), carrier: b }, join, edge: EDGE };
    if (compiled) {
      // The library must lay it itself: where it gives up, the TypeScript one steps in unseen.
      const loops = unite(input.a.mesh, input.b.mesh).loops, sides = [a, b].map((c, i) => ({ shape: compiledOf(c)!, mesh: [input.a.mesh, input.b.mesh][i], part: 0 }));
      assert.ok(loops.length && loops.every((loop) => compiledStrip([sides[0], sides[1]], loop, radius, 0.85 * radius, EDGE)));
    }
    const { mesh, issues } = manifoldJoin.join(input) as { mesh?: JoinInput['a']['mesh']; issues: unknown };
    assert.ok(mesh, JSON.stringify(issues));
    const report = check({ mesh, contacts: [], joins: [join], resolve: surfaceLookup([a, b]) });
    assert.ok(report.valid, JSON.stringify(report.items.filter((x) => x.outcome !== 'pass' && x.outcome !== 'skipped')));
    return hashSubject({ mesh, contacts: [], joins: [] });
  };
  assert.equal(joined(true), joined(true));
  joined(false);
});
