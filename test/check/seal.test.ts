// Does a contact close a space off? Boxes and lids for which the answer follows from how they are made.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckSubject, SealDeclaration, SealFinding, Vec3 } from '../../src/contract/types.ts';
import { codes, item, subject, type Piece } from './shapes.ts';
import { lidded, rimSeal, slotSeal, slotted } from './seal-fixtures.ts';

const sealed = (pieces: Piece[], seal: SealDeclaration): CheckSubject => {
  const [a, b] = pieces.map((p) => p.name);
  return subject(pieces, { contacts: [{ a, b }], rules: [{ name: 'on', a: { name: a, parts: [a] }, b: { name: b, parts: [b] }, is: 'must' }], seals: [seal] });
};
const judge = (pieces: Piece[], seal: SealDeclaration): { valid: boolean; found: SealFinding; codes: string[] } => { const r = check(sealed(pieces, seal)); return { valid: r.valid, found: r.seals![0], codes: codes(r, 'seals') }; };

/** A leak names its place, and its line runs from one side to the other without ever going into a part. */
function leak(pieces: Piece[], seal: SealDeclaration, near: (p: Vec3) => boolean): SealFinding {
  const { valid, found, codes: said } = judge(pieces, seal);
  assert.deepEqual([valid, found.state, said], [false, 'leaks', ['seal-leaks']]);
  assert.ok(near(found.at!), `the place is ${found.at}`);
  assert.deepEqual([found.line![0], found.line!.at(-1)], [seal.from, seal.to]);
  return found;
}

test('a slot closed along both sides and both ends keeps the inside apart from the outside', () => {
  const { valid, found } = judge(slotted(), slotSeal);
  assert.deepEqual([valid, found.state], [true, 'closed']);
  // What lies against each other: 32 x 6 of the strip, less the slot of 30 x 2 under it.
  assert.ok(Math.abs(found.coveredMm2 - 132) < 0.03 * 132, `${found.coveredMm2}`);
  assert.equal(judge(slotted({ lift: -0.01 }), slotSeal).found.state, 'closed');
});

test('a plate on a round rim keeps them apart, and covers 44 pi of it', () => {
  for (const lift of [0, -0.015]) {
    const { valid, found } = judge(lidded({ lift }), rimSeal);
    assert.deepEqual([valid, found.state], [true, 'closed']);
    assert.ok(Math.abs(found.coveredMm2 / (44 * Math.PI) - 1) < 0.01, `${found.coveredMm2}`);
  }
});

test('either end left open is a leak there', () => {
  leak(slotted({ from: -12 }), slotSeal, (p) => p[2] >= 11.9 && Math.abs(p[0]) <= 15);
  leak(slotted({ to: 12 }), slotSeal, (p) => p[2] >= 11.9 && Math.abs(p[0]) <= 15);
});

test('a pinhole of 0.1 mm and a gap of 0.005 mm all round are leaks, with how much room there is', () => {
  const hole = leak(slotted({ notch: 0.1 }), slotSeal, (p) => Math.abs(p[0] - 3) < 0.06 && p[1] > 0.9 && p[1] < 3.1 && p[2] >= 12 && p[2] <= 12.4);
  assert.ok(Math.abs(hole.roomMm! - 0.1) < 1e-4);
  const gap = leak(slotted({ lift: 0.005 }), slotSeal, (p) => Math.max(Math.abs(p[1]), Math.abs(p[0]) / 15) >= 0.99 && p[2] >= 12 && p[2] <= 12.005);
  assert.ok(Math.abs(gap.roomMm! - 0.005) < 1e-4);
  const ring = leak(lidded({ lift: 0.005 }), rimSeal, (p) => { const r = Math.hypot(p[0], p[1]); return r > 9.9 && r < 12.1; });
  assert.ok(Math.abs(ring.roomMm! - 0.005) < 1e-4);
});

test('a sector missing from the rim is a leak within it', () => {
  // The way goes through the lower sector: some point of it lies there, between the radii of the rim.
  const { line } = leak(lidded({ sector: 0.5 }), rimSeal, (p) => p[2] >= 9 && p[2] <= 10);
  assert.ok(line!.some((p, i) => i && [0, 0.25, 0.5, 0.75, 1].some((s) => { const q = p.map((x, k) => line![i - 1][k] + s * (x - line![i - 1][k])), r = Math.hypot(q[0], q[1]), a = Math.atan2(q[1], q[0]); return r > 10 && r < 12 && a > 0.2 && a < 0.9; })), JSON.stringify(line));
});

test('a seam that touches only in its middle leaks, though the rule holds', () => {
  const r = check(sealed(slotted({ middleOnly: true }), slotSeal));
  assert.equal(item(r, 'rules').outcome, 'pass');
  assert.equal(r.seals![0].state, 'leaks');
  assert.equal(r.valid, false);
});

test('a strip pushed 0.1 mm into the box closes it and is not valid', () => {
  const r = check(sealed(slotted({ lift: -0.1 }), slotSeal));
  assert.deepEqual([r.valid, item(r, 'penetration').outcome, r.seals![0].state], [false, 'fail', 'closed']);
});

test('two places on the same side are never kept apart, and one inside the material is undecided', () => {
  assert.equal(judge(slotted(), { ...slotSeal, to: [10, 5, 6] }).found.state, 'leaks');
  const r = check(sealed(slotted(), { ...slotSeal, from: [0, -9, 6] }));
  assert.deepEqual([r.valid, r.seals![0].state, item(r, 'seals').outcome, codes(r, 'seals')], [false, 'unresolved', 'unresolved', ['seal-unresolved']]);
});

test('a seal without a rule that says must, or without its places, is no declaration', () => {
  const good = sealed(slotted(), slotSeal);
  for (const seals of [[{ ...slotSeal, rule: 'other' }], [{ ...slotSeal, from: [0, 0] }], {}]) assert.deepEqual(codes(check({ ...good, seals } as unknown as CheckSubject), 'seals'), ['bad-declaration']);
  assert.notEqual(check(good).subjectHash, check({ ...good, seals: undefined }).subjectHash);
});
