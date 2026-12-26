// Seeded random meshes with an independent oracle. The claim under test is one
// sided and strict: never `closed` when the oracle finds any way through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../../src/inspect/index.js';
import { transformSnapshot } from '../../src/core/snapshot.js';
import { ALLOWED, D, JOIN_PAIRS, Soup, addSheet, bend, bentStations, lift, range, seal, sheets, snapshot } from './inspect-meshes.js';

function seeded(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ZS = [-0.3, -0.2, -0.12, -0.04, 0.04, 0.12, 0.2, 0.3];
const bandMaterial = (x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : 1);
const allPairs = [1, 3, 4].flatMap((a) => [11, 13, 14].map((b) => ({ a, b, hinge: false })));
const declared = { ...seal(), surfaceA: [1], surfaceB: [11] };

/**
 * B is flat, A is grounded except at lifted grid nodes. A band triangle is in
 * contact exactly when all its corners are down. Oracle: can one walk from the
 * inside to the outside over lifted triangles, stepping even through single
 * points, and is there a station without contact?
 */
function oracle(s, lifted, nx) {
  const idx = s.arrays.indices.data, mat = s.arrays.materialIds.data, pos = s.arrays.positions.data;
  const up = [], reached = new Set(), covered = new Uint8Array(nx);
  for (let t = 0; t < mat.length; t++) {
    if (mat[t] !== 1) continue;
    const v = [idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]];
    if (v.some((q) => lifted.has(q))) up.push(v);
    else covered[Math.floor(((Math.min(...v.map((q) => pos[3 * q])) + D) * nx) / (2 * D) + 0.5)] = 1;
  }
  for (const v of up.flat()) if (Math.abs(pos[3 * v + 2] + 0.2) < 1e-9) reached.add(v);
  for (let grown = true; grown;) { grown = false; for (const v of up) if (v.some((q) => reached.has(q)) && !v.every((q) => reached.has(q))) { v.forEach((q) => reached.add(q)); grown = true; } }
  const through = [...reached].some((v) => Math.abs(pos[3 * v + 2] - 0.2) < 1e-9);
  return { through, everyStation: covered.every(Boolean) };
}

function lifted(rnd, nx, share, amount, bOptions) {
  const soup = new Soup();
  const grid = addSheet(soup, 'A', { xs: range(nx), zs: ZS, height: (x, z) => (Math.abs(z) > 0.25 ? 0.1 : 0), material: bandMaterial, flipDiagonal: rnd() < 0.5 });
  const set = new Set();
  for (const col of grid) for (let k = 1; k < ZS.length - 1; k++) if (rnd() < share) { set.add(col[k]); soup.p[3 * col[k] + 1] = amount(rnd); }
  addSheet(soup, 'B', { height: () => 0, zs: ZS, material: bandMaterial, xs: range(nx), ...bOptions });
  return { s: snapshot(soup, { allowedPairs: allPairs, seal: declared }), set };
}

test('random lifted patterns, equal cuts: closed exactly when the oracle finds no way through', () => {
  const rnd = seeded(11), tally = { closed: 0, other: 0 };
  for (let i = 0; i < 160; i++) {
    const { s, set } = lifted(rnd, 6, 0.03 + 0.25 * rnd(), (r) => 10 ** (-1 - 5 * r()));
    const o = oracle(s, set, 6), r = inspect(s), tight = !o.through && o.everyStation;
    assert.equal(r.verdict === 'closed', tight, `case ${i}: ${r.verdict} ${JSON.stringify(o)} ${JSON.stringify(r.reasons)}`);
    assert.notEqual(r.verdict, 'fault', `case ${i}: ${JSON.stringify(r.reasons)}`);
    tally[tight ? 'closed' : 'other']++;
  }
  assert.ok(tally.closed > 20 && tally.other > 20, JSON.stringify(tally));
});

test('random lifted patterns, unequal cuts: never closed when the oracle finds a way through', () => {
  const rnd = seeded(12);
  let closed = 0, tight = 0;
  for (let i = 0; i < 100; i++) {
    const { s, set } = lifted(rnd, 6, 0.02 + 0.1 * rnd(), (r) => 10 ** (-1 - 5 * r()), { xs: range(4 + Math.floor(rnd() * 6)), zs: rnd() < 0.5 ? ZS : [-0.3, -0.2, 0.013, 0.2, 0.3] });
    const o = oracle(s, set, 6), r = inspect(s), ok = !o.through && o.everyStation;
    if (r.verdict === 'closed') { closed++; assert.ok(ok, `false pass in case ${i}: ${JSON.stringify(o)}`); }
    assert.notEqual(r.verdict, 'fault', `case ${i}: ${JSON.stringify(r.reasons)}`);
    if (ok) tight++;
  }
  assert.ok(closed > 0.7 * tight && closed > 10, `${closed} of ${tight}`);
});

test('any grounded node pushed into the opposing sheet is never closed, down to the last bit', () => {
  const rnd = seeded(13);
  for (let i = 0; i < 120; i++) {
    const depth = 10 ** (-1 - 15 * rnd());
    const s = i % 2 ? sheets({ a: { xs: range(7), zs: ZS }, b: { xs: range(7), zs: ZS } }) : sheets({ a: { xs: range(7), zs: ZS }, b: { xs: range(5) } });
    const p = s.arrays.positions.data, side = rnd() < 0.5 || i % 2 === 0;
    // A's grounded nodes come first; B's follow and have the same layout for equal cuts.
    const nodes = [];
    for (let v = 0; v < 8 * ZS.length; v++) if (p[3 * v + 1] === 0 && Math.abs(p[3 * v + 2]) < 0.1) nodes.push(v);
    const v = nodes[Math.floor(rnd() * nodes.length)] + (side ? 0 : 8 * ZS.length);
    p[3 * v + 1] += side ? -depth : depth;
    const r = inspect(s);
    assert.ok(depth > 1e-13 ? r.verdict === 'fault' : r.verdict === 'fault' || r.verdict === 'unresolved', `case ${i}, depth ${depth}: ${r.verdict}`);
  }
});

test('random rigid motions and scales never create a false pass or a false fault', () => {
  const rnd = seeded(14);
  for (let i = 0; i < 40; i++) {
    const move = { scale: 10 ** (4 * rnd() - 2), rotate: [[rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], 360 * rnd()], translate: [rnd(), rnd(), rnd()] };
    const gap = i % 2 ? 1e-3 : 0;
    const s = transformSnapshot(sheets({ a: { xs: range(5), height: (x, z) => lift(z) + gap }, b: { xs: range(i % 4 < 2 ? 5 : 4) } }), move);
    const { verdict, reasons } = inspect(s);
    if (gap) assert.equal(verdict, 'open', JSON.stringify(reasons));
    else assert.equal(verdict, i % 4 < 2 ? 'closed' : 'unresolved', JSON.stringify(reasons));
  }
});

test('curved sheets with random cuts in both directions stay closed', () => {
  const rnd = seeded(15);
  for (let i = 0; i < 150; i++) {
    const deg = 5 + 40 * rnd(), cuts = () => [-0.3, -0.2, -0.1, ...(rnd() < 0.7 ? [-0.09 + 0.18 * rnd()] : []), 0.1, 0.2, 0.3];
    const irregular = (n) => [-D, ...Array.from({ length: n }, () => -D + 2 * D * rnd()).sort((a, b) => a - b), D];
    // Half of the cases continue beyond the span, so faces also meet across the slanted ends.
    const more = i % 2 ? (xs) => [-D - 0.1, ...xs, D + 0.1] : (xs) => xs;
    const material = (x, z) => (Math.abs(x) > D ? 5 : z < -0.2 ? 3 : z > 0.2 ? 4 : Math.abs(z) < 0.1 ? 1 : 2);
    const s = sheets({
      a: { place: bend(deg), xs: more(irregular(6)), zs: cuts(), material }, b: { place: bend(deg), xs: more(irregular(9)), zs: cuts(), flipDiagonal: rnd() < 0.5, material },
      extra: { seal: seal(bentStations(deg)), allowedPairs: [...ALLOWED, ...JOIN_PAIRS] },
    });
    const r = inspect(s);
    assert.ok(r.verdict === 'closed', `case ${i}: ${r.verdict} ${JSON.stringify(r.reasons)}`);
  }
});
