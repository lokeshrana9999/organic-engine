// Rules, seals and walls between two frames (#61): what moves together keeps its contact, and what lets go on the way is found.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkCurve, checkRules, type Controls } from '../../src/check/index.ts';
import type { CheckItem, CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { lidded, rimSeal, slotSeal, slotted } from './seal-fixtures.ts';
import { box, subject, type Piece } from './shapes.ts';

type Move = (p: Vec3, part: string) => Vec3;
const moved = (mesh: Mesh, move: Move): Float64Array => { const out = mesh.positions.slice(); for (let v = 0; v < out.length / 3; v++) out.set(move([out[3 * v], out[3 * v + 1], out[3 * v + 2]], mesh.parts[mesh.vertexPart[v]].name), 3 * v); return out; };
const sealed = (pieces: Piece[], seals: CheckSubject['seals'], more: object = {}): CheckSubject => {
  const [a, b] = pieces.map((p) => p.name);
  return subject(pieces, { contacts: [{ a, b }], rules: [{ name: 'on', a: { name: a, parts: [a] }, b: { name: b, parts: [b] }, is: 'must' as const, ...more }], seals });
};
/** From a mesh to where `end` puts it, with the inner control points of every path. */
const over = (s: CheckSubject, second: Move, third: Move, end: Move): [CheckSubject, CheckSubject, Controls] => [s, { ...s, mesh: { ...s.mesh, positions: moved(s.mesh, end) } }, { second: moved(s.mesh, second), third: moved(s.mesh, third) }];
const same: Move = (p) => p;
const passes = (i: CheckItem): void => assert.equal(i.outcome, 'pass', JSON.stringify(i));
/** A gentle twist and a shift, for all parts alike. */
const swing = (by: number): Move => ([x, y, z]) => { const a = 0.002 * by * z; return [x * Math.cos(a) - y * Math.sin(a) + 0.4 * by, x * Math.sin(a) + y * Math.cos(a), z + 0.3 * by]; };

test('two seated surfaces with the same movement hold their contact, and the seal between them is certified', () => {
  for (const [pieces, seal] of [[slotted({ lift: -0.01 }), slotSeal], [lidded({ lift: -0.01 }), rimSeal]] as const) {
    const s = sealed(pieces, [seal]), step = over(s, swing(0.8), swing(-0.5), swing(1));
    assert.ok(check(step[1]).valid);
    passes(checkCurve(...step));
    passes(checkRules(...step));
  }
});

test('a lift of 0.1 mm between frames that are the same is found, with its bracket', () => {
  const s = sealed(lidded({ lift: -0.01 }), [rimSeal]), up: Move = ([x, y, z], part) => [x, y, part === s.mesh.parts[1].name ? z + 0.147 : z], got = checkRules(...over(s, up, up, same));
  assert.equal(got.outcome, 'fail');
  const [rule, seal] = got.issues;
  assert.deepEqual([rule.code, seal.code], ['rule-broken', 'seal-leaks']);
  // The lid stands 3 u (1 - u) 0.147 mm higher than at the frames, where it is pressed in by 0.01 mm.
  const off = (mm: number): number => (1 - Math.sqrt(1 - (4 * mm) / (3 * 0.147))) / 2;
  assert.ok(Math.abs(seal.during![0][0] - off(0.01)) < 0.005 && Math.abs(seal.during![0][1] - 1 + off(0.01)) < 0.005, JSON.stringify([seal.during, off(0.01)]));
  assert.ok(Math.abs(rule.during![0][0] - off(0.03)) < 0.005, JSON.stringify([rule.during, off(0.03)]));
});

test('what comes too near between frames is found, and what keeps its distance is certified', () => {
  const s = subject([box('low', [0, 0, 0], [10, 10, 10]), box('high', [0, 0, 10.5], [10, 10, 20])], { rules: [{ name: 'free', a: { name: 'low', parts: ['low'] }, b: { name: 'high', parts: ['high'] }, is: 'never', gap: 0.3 }] });
  const down = (by: number): Move => ([x, y, z], part) => [x, y, part === 'high' ? z - by : z];
  passes(checkRules(...over(s, down(0.2), down(0.2), same)));
  const got = checkRules(...over(s, down(0.4), down(0.4), same));
  assert.equal(got.outcome, 'fail');
  assert.match(got.issues[0].message, /'free'.*at least 0\.3 mm/);
  assert.ok(got.issues[0].during![0][0] > 0.15 && got.issues[0].during![0][1] < 0.85, JSON.stringify(got.issues[0].during));
});
