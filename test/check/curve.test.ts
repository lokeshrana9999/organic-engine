// Motion along cubics whose crossings are known by hand: the document's triangle over a plate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCurve, checkInterval, type Controls } from '../../src/check/index.ts';
import type { CheckSubject, Vec3 } from '../../src/contract/types.ts';
import { box, shift, subject, type Shape } from './interval-fixtures.ts';

const PLATE: Shape = { name: 'plate', closed: false, positions: [-10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 0], indices: [0, 1, 2, 0, 2, 3] };
const FLAKE: Shape = { name: 'flake', closed: false, positions: [-1, -2, 0, 2, -1, 0, 0, 1, 0], indices: [0, 1, 2] };
/** The flake at the four control values of its height, the plate at rest. */
const over = (z: readonly number[], shape = FLAKE): [CheckSubject, CheckSubject, Controls] => {
  const [a, b, c, d] = z.map((h) => subject([PLATE, shape], [], { [shape.name]: shift([0, 0, h]) }));
  return [a, d, { second: b.mesh.positions, third: c.mesh.positions }];
};
/** Control values of a quadratic a + b t + c t², written as a cubic. */
const cubic = (a: number, b: number, c: number): number[] => [a, a + b / 3, a + (2 * b + c) / 3, a + b + c];

test('a triangle that dips through a plate and comes back is shown at both moments', () => {
  const item = checkCurve(...over(cubic(1, -8, 8))), [issue] = item.issues;
  assert.equal(item.outcome, 'fail');
  assert.deepEqual([issue.code, [...issue.parts].sort(), issue.during?.length], ['penetration', ['flake', 'plate'], 2]);
  for (const [i, t] of [0.5 - Math.SQRT1_2 / 2, 0.5 + Math.SQRT1_2 / 2].entries()) {
    const [a, b] = issue.during![i];
    assert.ok(a <= t && t <= b && b - a <= 1e-4, `${a} to ${b} should hold ${t}`);
  }
  const straight = checkInterval(...(over(cubic(1, -8, 8)).slice(0, 2) as [CheckSubject, CheckSubject]));
  assert.equal(straight.outcome, 'pass', 'both ends alone show nothing');
});

test('staying above is clear, and touching without passing through is not called clear', () => {
  assert.deepEqual([checkCurve(...over([1, 1, 1, 1])).outcome, checkCurve(...over(cubic(1, -3.9, 3.9))).outcome], ['pass', 'pass']);
  const item = checkCurve(...over(cubic(1, -4, 4))), [issue] = item.issues;
  assert.equal(item.outcome, 'unresolved');
  assert.equal(issue.during!.length, 1);
  assert.ok(issue.during![0][0] <= 0.5 && issue.during![0][1] >= 0.5 && issue.during![0][1] - issue.during![0][0] <= 1e-4);
});

test('a block that runs through a wall, or against its edge, is found; one that goes over it is clear', () => {
  const wall = box('wall', [-1, -5, 0], [1, 5, 4], [1, 4, 2]), block = box('block', [-6, -1, 1], [-4, 1, 2]), go = (xs: number[], zs: number[]): string => {
    const [a, b, c, d] = xs.map((x, i) => subject([wall, block], [], { block: shift([x, 0, zs[i]]) }));
    return checkCurve(a, d, { second: b.mesh.positions, third: c.mesh.positions }).outcome;
  };
  assert.equal(go([0, 3, 7, 10], [0, 0, 0, 0]), 'fail');
  assert.equal(go([0, 3, 7, 10], [0, 6, 6, 0]), 'pass');
  assert.equal(go([0, 3, 7, 10], [0, 4, 4, 0]), 'fail');
});

test('a sheet that folds through itself at an edge or a corner is found', () => {
  const leaf = (z: number, x: number): number[] => [0, 0, 0, 0, 4, 0, -4, 2, 0, x, 2, z];
  const flap = (rows: number[][], indices: number[]) => { const [a, b, c, d] = rows.map((positions) => subject([{ name: 'flap', closed: false, positions, indices }])); return checkCurve(a, d, { second: b.mesh.positions, third: c.mesh.positions }); };
  const shut = flap([leaf(3, -2), leaf(1, -3), leaf(-1, -3), leaf(-3, -2)], [0, 1, 2, 1, 0, 3]);
  assert.deepEqual([shut.outcome, shut.issues[0]?.code], ['fail', 'self-crossing']);
  assert.equal(flap([leaf(3, 2), leaf(1, 3), leaf(-1, 3), leaf(-3, 2)], [0, 1, 2, 1, 0, 3]).outcome, 'pass');
  // Two triangles on one corner: the tip of the second sinks through the first.
  const tip = (z: number): number[] => [0, 0, 0, 6, -3, 0, 6, 3, 0, 3, -0.3, z, 3, 0.3, z];
  assert.equal(flap([tip(2), tip(1), tip(1), tip(2)], [0, 1, 2, 0, 3, 4]).outcome, 'pass');
  assert.equal(flap([tip(2), tip(0), tip(0), tip(-2)], [0, 1, 2, 0, 3, 4]).outcome, 'fail');
});

test('a body that turns along a curve as a whole is clear with itself', () => {
  const ball = box('block', [-3, -2, -1], [3, 2, 1], [6, 4, 2]), at = (f: (p: Vec3) => Vec3) => subject([ball], [], { block: f });
  const slope = (p: Vec3): Vec3 => [p[0], p[1] + 0.35 * p[0], p[2] + 9];
  const [a, b, c, d] = [at((p) => p), at(slope), at((p) => [p[0] - 0.2 * p[1], p[1] + 0.5 * p[0], p[2] - 9]), at((p) => [p[0] - 0.3 * p[1], p[1] + 0.3 * p[0], p[2]])];
  assert.deepEqual(checkCurve(a, d, { second: b.mesh.positions, third: c.mesh.positions }).issues, []);
});

test('two parts that rest on each other keep doing so along a curve they go together, and one pushed deeper on the way is found', () => {
  const lower = box('lower', [0, 0, 0], [4, 4, 1]), upper = box('upper', [1, 1, 1], [3, 3, 2]), all = (z: number, more = 0) => subject([lower, upper], [{ a: 'lower', b: 'upper' }], { lower: shift([0, 0, z]), upper: shift([0, 0, z + more]) });
  const go = (z: number[], more = 0) => { const [a, b, c, d] = z.map((x, i) => all(x, i % 3 ? more : 0)); return checkCurve(a, d, { second: b.mesh.positions, third: c.mesh.positions }); };
  assert.equal(go([0, 0, 0, 0]).outcome, 'pass');
  assert.equal(go([0, 2, 2, 0]).outcome, 'pass');
  assert.equal(go([0, 2, 2, 0], -0.02).outcome, 'pass');
  const deep = go([0, 2, 2, 0], -0.04);
  assert.deepEqual([deep.outcome, deep.issues[0].code], ['fail', 'penetration']);
  // Away and back: they are apart on the way, and nothing is wrong with that.
  assert.equal(go([0, 0, 0, 0], 0.5).outcome, 'pass');
});

test('for straight motion too every undecided stretch is named', () => {
  const item = checkInterval(...(over([1, 1, 1, 0]).slice(0, 2) as [CheckSubject, CheckSubject]));
  assert.ok(item.outcome === 'fail' || item.issues.every((i) => i.during?.length), JSON.stringify(item));
  const none = checkInterval(...(over([1, 1, 1, 1]).slice(0, 2) as [CheckSubject, CheckSubject]), { maxPieces: 0 });
  assert.deepEqual([none.outcome, none.issues[0].during], ['unresolved', [[0, 1]]]);
});
