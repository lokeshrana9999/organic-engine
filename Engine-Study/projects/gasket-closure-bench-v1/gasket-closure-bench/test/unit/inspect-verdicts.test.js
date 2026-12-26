import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../../src/inspect/index.js';
import { defaultPolicy, reverseEnumeration, transformSnapshot } from '../../src/core/snapshot.js';
import { ALLOWED, D, Soup, addSheet, bend, bentStations, codes, lift, raised, range, seal, sheets, snapshot } from './inspect-meshes.js';

const brief = (r) => JSON.stringify({ verdict: r.verdict, reasons: r.reasons.map((x) => `${x.code}:${x.count}`), path: r.path.status, fraction: r.coverage.fraction, failures: r.numerical.failures });
const expect = (r, verdict) => assert.equal(r.verdict, verdict, brief(r));
const measured = (s) => inspect(s, defaultPolicy(s, { mode: 'measured' }));

const closedCases = {
  'equal tessellation': () => sheets(),
  'opposite diagonals': () => sheets({ b: { flipDiagonal: true } }),
  'unequal tessellation': () => sheets({ a: { xs: range(12) }, b: { xs: range(7) } }),
  'shifted cuts and extra lines across the band': () => sheets({ a: { xs: range(9), zs: [-0.3, -0.2, -0.1, -0.03, 0.02, 0.1, 0.2, 0.3] }, b: { xs: [-D, -0.41, -0.2, 0.013, 0.3, D], zs: [-0.3, -0.2, -0.1, 0.055, 0.1, 0.2, 0.3], flipDiagonal: true } }),
  'curved, equal': () => sheets({ a: { place: bend(20) }, b: { place: bend(20) }, extra: { seal: seal(bentStations(20)) } }),
  'curved, unequal': () => sheets({ a: { place: bend(20), xs: range(48) }, b: { place: bend(20), xs: range(36), flipDiagonal: true }, extra: { seal: seal(bentStations(20)) } }),
  'non-planar conforming sheets': () => {
    const w = (x, z) => 0.05 * Math.sin(3 * x) + 0.1 * z * z + 0.04 * x * z;
    return sheets({ a: { height: (x, z) => w(x, z) + lift(z) }, b: { height: (x, z) => w(x, z) - lift(z) } });
  },
  'bands of different width': () => sheets({ b: { height: (x, z) => -Math.max(0, Math.abs(z) - 0.05) * 0.5, zs: [-0.3, -0.2, -0.1, -0.05, 0.05, 0.1, 0.2, 0.3] } }),
  'slanted plane, unequal cuts, bands of different width': () => sheets({ a: { xs: range(8), height: (x, z) => x / 2 + lift(z) }, b: { xs: range(16), height: (x, z) => x / 2 - Math.max(0, Math.abs(z) - 0.05) * 0.5, zs: [-0.3, -0.2, -0.1, -0.05, 0.05, 0.1, 0.2, 0.3] } }),
};
for (const [name, make] of Object.entries(closedCases)) test(`closed: ${name}`, () => {
  const s = make(), r = inspect(s);
  expect(r, 'closed');
  assert.equal(r.path.status, 'sealed');
  assert.ok(r.coverage.fraction > 1 - 1e-12 && r.coverage.endpoints.start && r.coverage.endpoints.end);
  assert.ok(r.coverage.middleHalf.minWidth > 0.09 && r.coverage.totalArea > 0.09, JSON.stringify(r.coverage.middleHalf));
  assert.ok(r.map.cells.length > 0 && r.map.contacts.length > 0);
  // Exact coincidence cannot be certified from uncertain coordinates.
  expect(measured(s), 'unresolved');
  expect(inspect(reverseEnumeration(s)), 'closed');
  expect(inspect(transformSnapshot(s, { scale: 128 })), 'closed'); // a power of two keeps coordinates exact
  JSON.stringify(r);
});

test('rotation by an arbitrary angle and 100x scale: equal sheets stay closed, unequal ones never become a false fault', () => {
  const move = { scale: 100, rotate: [[1, 2, -0.7], 37.3], translate: [3, -2, 1] };
  expect(inspect(transformSnapshot(closedCases['equal tessellation'](), move)), 'closed');
  expect(inspect(transformSnapshot(closedCases['non-planar conforming sheets'](), move)), 'closed');
  // Rounding destroys exact coplanarity of unmatched corners. That is undecidable, not open and not a crossing.
  expect(inspect(transformSnapshot(closedCases['unequal tessellation'](), move)), 'unresolved');
  expect(inspect(transformSnapshot(closedCases['unequal tessellation'](), { scale: 100 })), 'closed');
});

test('curved sheets whose diagonals disagree are not in contact everywhere', () => {
  const w = (x, z) => 0.1 * z * z + 0.04 * x * z;
  const r = inspect(sheets({ a: { height: (x, z) => w(x, z) + lift(z), flipDiagonal: true }, b: { height: (x, z) => w(x, z) - lift(z) } }));
  assert.ok(r.verdict === 'fault' || r.verdict === 'open', brief(r));
});

test('swapping the sides gives the same verdict', () => {
  for (const gap of [0, 0.01]) {
    const s = sheets({ a: raised(gap) });
    const st = s.seal.stations.map((x) => ({ ...x, normal: x.normal.map((v) => -v) }));
    const swapped = { ...s, seal: { ...s.seal, surfaceA: s.seal.surfaceB, surfaceB: s.seal.surfaceA, contactA: s.seal.contactB, contactB: s.seal.contactA, stations: st } };
    assert.equal(inspect(swapped).verdict, inspect(s).verdict);
    assert.equal(inspect(s).verdict, gap ? 'open' : 'closed');
  }
});

test('separated sheets are open, with a route and its clearance', () => {
  const r = inspect(sheets({ a: raised(0.02) }));
  expect(r, 'open');
  assert.equal(r.path.status, 'leak');
  assert.equal(r.counts.allowedContact, 0);
  assert.ok(Math.abs(r.path.minClearance - 0.02) < 1e-12, String(r.path.minClearance));
  assert.ok(r.path.route[0][2] < -0.19 && r.path.route.at(-1)[2] > 0.19);
  assert.equal(r.coverage.fraction, 0);
  assert.equal(r.coverage.firstFailingStation, 0);
});

test('a positive gap of 1e-6 D is open in exact mode and unresolved in measured mode', () => {
  for (const xs of [range(8), range(5)]) {
    const s = sheets({ a: { ...raised(1e-6 * D), xs } }), r = inspect(s);
    expect(r, 'open');
    assert.ok(codes(r).has('sub-tolerance-gap'));
    const e = r.events.find((x) => x.code === 'sub-tolerance-gap');
    assert.ok(e.class === 'separated' && Math.abs(e.gap - 5e-7) < 1e-12);
    assert.equal(r.counts.allowedContact, 0);
    const m = measured(s);
    expect(m, 'unresolved');
    assert.ok(codes(m).has('sub-tolerance'));
  }
});

test('noise of 1e-15 is unresolved, whichever way it points', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5);
  for (let k = 0; k < 5; k++) {
    const r = inspect(sheets({ a: raised(() => 2e-15 * rnd()), b: { xs: range(k + 4) } }));
    expect(r, 'unresolved');
    assert.ok(codes(r).has('below-floor'));
  }
  expect(inspect(sheets({ a: raised(1e-15) })), 'unresolved');
  expect(inspect(sheets({ a: raised(-1e-15) })), 'unresolved');
});

test('penetration is a fault', () => {
  for (const depth of [0.03, 1e-3, 1e-7, 1e-10]) {
    expect(inspect(sheets({ a: raised(-depth) })), 'fault');
    expect(inspect(sheets({ a: { ...raised(-depth), xs: range(5) } })), 'fault');
  }
  // Tilted through each other
  const r = inspect(sheets({ a: raised((x) => 0.02 * x) }));
  expect(r, 'fault');
  assert.ok(codes(r).has('transversal'));
});

test('faces that have passed each other completely are a fault although no triangles meet', () => {
  const flat = (y) => ({ height: () => y });
  const r = inspect(sheets({ a: flat(-0.05), b: flat(0.05) }));
  expect(r, 'fault');
  assert.deepEqual([...new Set(r.events.map((e) => e.code))], ['passed-through']);
  assert.ok(r.events.every((e) => Math.abs(e.gap + 0.1) < 1e-12));
});

test('a solid wholly inside another is a fault, a cavity wall is not', () => {
  const make = (inner) => { const s = new Soup(); addSheet(s, 'A'); addSheet(s, 'B'); s.box([2, 2, 2], [4, 4, 4], 99); inner(s); return inspect(snapshot(s)); };
  const r = make((s) => s.box([2.5, 2.5, 2.5], [3, 3, 3], 99));
  expect(r, 'fault');
  assert.ok(codes(r).has('enclosed'));
  expect(make((s) => { const n = s.tri.length; s.box([2.5, 2.5, 2.5], [3, 3, 3], 99); for (let i = n; i < s.tri.length; i += 3) [s.tri[i], s.tri[i + 1]] = [s.tri[i + 1], s.tri[i]]; }), 'closed');
  expect(make((s) => s.box([5, 5, 5], [6, 6, 6], 99)), 'closed');
});

test('duplicate faces with the same orientation are a fault', () => {
  const s = sheets({ also: (soup) => {
    const [a, b, c] = soup.tri.slice(0, 3).map((v) => soup.v(...soup.p.slice(3 * v, 3 * v + 3)));
    soup.t(a, b, c, soup.mat[0]);
  } });
  const r = inspect(s);
  expect(r, 'fault');
  assert.ok(codes(r).has('duplicate-same-orientation') && !codes(r).has('enclosed'));
  const same = sheets({ also: (soup) => soup.t(...soup.tri.slice(0, 3), soup.mat[0]) });
  const q = inspect(same);
  expect(q, 'fault');
  assert.equal(q.topology.duplicateTriangles, 1);
});

test('one sheet with flipped winding never passes, nor both', () => {
  const a = inspect(sheets({ a: { flipWinding: true } }));
  expect(a, 'fault');
  assert.ok(codes(a).has('duplicate-same-orientation'));
  const both = inspect(sheets({ a: { flipWinding: true }, b: { flipWinding: true } }));
  expect(both, 'fault');
  assert.ok(codes(both).has('normal-not-opposing'));
  // A single flipped triangle
  const s = sheets(), i = s.arrays.materialIds.data.indexOf(1) * 3, idx = s.arrays.indices.data;
  [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  assert.notEqual(inspect(s).verdict, 'closed');
});

test('forbidden pairs are a fault, and a prohibition beats a permission', () => {
  const r = inspect(sheets({ extra: { allowedPairs: [] } }));
  expect(r, 'fault');
  assert.ok(codes(r).has('forbidden-pair'));
  expect(inspect(sheets({ extra: { forbiddenPairs: [{ a: 11, b: 1 }] } })), 'fault');
  // Debris resting exactly on the outer strip of A
  const touching = sheets({ also: (s) => s.box([-0.1, 1, -0.1], [0.1, 2, 0.1], 99) });
  expect(inspect(touching), 'closed');
});

test('welded sheets are a fault', () => {
  const soup = new Soup();
  addSheet(soup, 'A'); addSheet(soup, 'B');
  const seen = new Map();
  soup.tri = soup.tri.map((v) => { const k = soup.p.slice(3 * v, 3 * v + 3).join(); if (!seen.has(k)) seen.set(k, v); return seen.get(k); });
  const r = inspect(snapshot(soup));
  expect(r, 'fault');
  assert.ok(codes(r).has('welded'));
  assert.equal(r.counts.allowedContact, 0);
});

test('a single welded vertex is already a fault', () => {
  const soup = new Soup();
  const a = addSheet(soup, 'A'), b = addSheet(soup, 'B');
  soup.tri = soup.tri.map((v) => (v === b[4][2] ? a[4][2] : v));
  const r = inspect(snapshot(soup));
  expect(r, 'fault');
  assert.equal(r.events.filter((e) => e.code === 'welded').length, 1);
});

/** One strip folded over: lower leg faces up, upper leg faces down, joined by a round bend at the far side. */
function hairpin(gap, hinge) {
  const soup = new Soup(), xs = range(6);
  // Profile in (z, y), from the lower outer lip through the bend to the upper outer lip.
  const profile = [[-0.3, -0.1], [-0.2, -0.05], [-0.1, 0], [0.1, 0], [0.2, -0.05], [0.35, -0.05], [0.4, 0.0], [0.35, 0.05], [0.2, 0.05], [0.1, gap], [-0.1, gap], [-0.2, 0.05 + gap], [-0.3, 0.1 + gap]];
  const mats = [13, 12, 11, 12, 14, 99, 99, 4, 2, 1, 2, 3];
  if (hinge) { /* crease instead of a bend is tested separately */ }
  const g = xs.map((x) => profile.map(([z, y]) => soup.v(x, y, z)));
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < profile.length; k++) soup.q(g[i][k], g[i][k + 1], g[i + 1][k + 1], g[i + 1][k], mats[k]);
  return snapshot(soup);
}
test('a folded hairpin closes on itself', () => {
  const r = inspect(hairpin(0));
  expect(r, 'closed');
  assert.equal(r.topology.components, 1);
  expect(inspect(hairpin(1e-3)), 'open');
  expect(inspect(hairpin(-1e-3)), 'fault');
});

/** Crease: two flaps sharing one edge, folded to the given opening. */
function crease(open, hinge) {
  const soup = new Soup();
  addSheet(soup, 'A', { xs: range(8) }); addSheet(soup, 'B', { xs: range(8) });
  const o = 2, e0 = soup.v(o, 0, 0), e1 = soup.v(o, 0, 1), a = soup.v(o + 1, open, 0.5), b = soup.v(o + 1, 0, 0.5);
  soup.t(e0, a, e1, 1); // faces down
  soup.t(e1, b, e0, 11); // faces up
  if (open < 0) soup.p[3 * a + 1] = open;
  return snapshot(soup, { allowedPairs: ALLOWED.map((p) => (p.a === 1 && p.b === 11 ? { ...p, hinge } : p)) });
}
test('neighbours folded shut: inversion, or contact when declared as a hinge', () => {
  const inverted = inspect(crease(0, false));
  expect(inverted, 'fault');
  assert.ok(inverted.events.some((e) => e.code === 'adjacent-inversion' && e.adjacency === 'edge'));
  const hinged = inspect(crease(0, true));
  expect(hinged, 'closed');
  assert.ok(hinged.events.some((e) => e.code === 'hinge-contact'));
  expect(inspect(crease(0.2, false)), 'closed');
  expect(inspect(crease(1e-15, true)), 'unresolved');
});

test('neighbours sharing one vertex and overlapping are an inversion', () => {
  const s = sheets({ also: (soup) => {
    const o = soup.v(2, 0, 0);
    soup.t(o, soup.v(3, 0, 0), soup.v(3, 0, 1), 99);
    soup.t(o, soup.v(2.5, 0, 0.7), soup.v(3, 0, 0.1), 99);
  } });
  const r = inspect(s);
  expect(r, 'fault');
  assert.ok(r.events.some((e) => e.code === 'adjacent-inversion' && e.adjacency === 'vertex'));
});

/**
 * Rows of rectangular cells, each either flat on B or lifted. A node or edge
 * midpoint is grounded only when one of its cells is, so two lifted neighbours
 * share a truly open edge.
 */
function patches(xs, zs, isDown) {
  const soup = new Soup(), all = [-0.3, ...zs, 0.3], nx = xs.length - 1, nz = all.length - 1;
  addSheet(soup, 'B', { height: () => 0, xs, zs: all, material: (x, z) => (z < zs[0] ? 3 : z > zs.at(-1) ? 4 : 1) });
  const down = (i, k) => i >= 0 && i < nx && k >= 1 && k < nz - 1 && isDown(i, k - 1);
  const known = new Map();
  // Points on a double-resolution lattice; odd coordinates are midpoints.
  const at = (p, q) => {
    const key = p * 1000 + q;
    if (!known.has(key)) {
      const near = (m) => (m % 2 ? [(m - 1) / 2] : [m / 2 - 1, m / 2]);
      const grounded = near(p).some((i) => near(q).some((k) => down(i, k)));
      const mid = (l, m) => (m % 2 ? (l[(m - 1) / 2] + l[(m + 1) / 2]) / 2 : l[m / 2]);
      known.set(key, soup.v(mid(xs, p), grounded ? 0 : 0.02, mid(all, q)));
    }
    return known.get(key);
  };
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const m = k === 0 ? 3 : k === nz - 1 ? 4 : 1, p = 2 * i, q = 2 * k;
    const ring = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]; // counter-clockwise seen from below
    ring.forEach(([a, b], n) => { const [c, d] = ring[(n + 1) % 8]; soup.t(at(p + a, q + b), at(p + c, q + d), at(p + 1, q + 1), m); });
  }
  return snapshot(soup, { allowedPairs: [1, 3, 4].flatMap((a) => [11, 13, 14].map((b) => ({ a, b, hinge: false }))), seal: { ...seal(), surfaceA: [1], surfaceB: [11] } });
}
const cells = range(4), rows = [-0.2, 0, 0.2];
test('patch grid: all down is closed', () => {
  expect(inspect(patches(cells, rows, () => true)), 'closed');
  expect(inspect(patches(cells, rows, (i, k) => k === 0)), 'closed');
});

test('patches meeting in a single point do not seal', () => {
  const r = inspect(patches(cells, rows, (i, k) => (i < 2 ? k === 0 : k === 1)));
  assert.notEqual(r.path.status, 'sealed');
  expect(r, 'unresolved');
  assert.ok(codes(r).has('thin-channel'));
});

test('staggered patches cover every station and still leak', () => {
  // Three rows, the middle one lifted all along: a corridor joins the two offset gaps.
  const zs = [-0.21, -0.07, 0.07, 0.21];
  const r = inspect(patches(range(6), zs, (i, k) => (k === 0 ? i !== 1 : k === 2 ? i !== 4 : false)));
  assert.ok(r.coverage.fraction > 1 - 1e-12 && r.coverage.interruptions.length === 0);
  expect(r, 'open');
  assert.equal(r.path.status, 'leak');
  assert.ok(codes(r).has('leak-route'));
  assert.ok(r.path.route.length > 4 && r.path.s[1] - r.path.s[0] > 0.3);
});

/** Contact ends short of the span end by w. */
const shortened = (w, xs) => sheets({ a: { xs: xs ?? [...range(6, -D, D - w), D], height: (x, z) => lift(z) + (x > D - w + 1e-15 ? 0.01 : 0) } });
test('a thin leak at one end is found and located', () => {
  for (const w of [0.05, 1e-3, 2e-5]) {
    const r = inspect(shortened(w));
    expect(r, 'open');
    assert.equal(r.path.status, 'leak');
    assert.ok(r.path.bandS[0] > 1 - w - 1e-9, JSON.stringify(r.path.bandS));
    assert.equal(r.coverage.endpoints.end, false);
    assert.equal(r.coverage.endpoints.start, true);
    const gap = r.coverage.interruptions.at(-1);
    assert.ok(gap.nearEnd === 'end' && gap.class === 'open' && Math.abs(gap.length - w) < 1e-9);
  }
  // An interruption shorter than the tolerance is not certified as open by coverage alone.
  assert.notEqual(inspect(shortened(1e-6)).verdict, 'closed');
});

test('a last-bit overlap at the span end covers nothing', () => {
  // B is missing over the last tenth of the span and starts again one bit before its end.
  const soup = new Soup();
  addSheet(soup, 'A', { xs: [...range(6, -D, 0.4), D] });
  addSheet(soup, 'B', { xs: range(6, -D, 0.4) });
  addSheet(soup, 'B', { xs: [D - 2 ** -54, D + 0.1] });
  const r = inspect(snapshot(soup));
  expect(r, 'open');
  assert.equal(r.path.sides.A.status, 'leak', brief(r));
  assert.ok(r.coverage.interruptions.some((x) => x.class === 'open' && x.nearEnd === 'end' && Math.abs(x.length - 0.1) < 1e-9));
});

test('a channel far below the refinement resolution never counts as sealed', () => {
  // The band of A is cut by a groove of width w in the middle of its large triangles,
  // which B's triangles do not follow.
  for (const w of [1e-2, 1e-4, 1e-7, 1e-10]) {
    const s = sheets({ a: { xs: [-D, -w / 2, 0, w / 2, D], height: (x, z) => lift(z) + (x === 0 ? 0.01 : 0) }, b: { xs: range(3) } });
    const r = inspect(s);
    assert.ok(r.verdict === 'open' || r.verdict === 'unresolved', brief(r));
    assert.notEqual(r.path.status, 'sealed');
    // Side A resolves the groove with its own triangles.
    if (w > 1e-9) assert.equal(r.path.sides.A.status, 'leak');
    assert.notEqual(r.path.sides.B.status, 'sealed');
  }
});

test('too little refinement gives unresolved, never sealed', () => {
  const s = sheets({ a: { xs: range(5) }, b: { xs: range(3), zs: [-0.3, -0.2, 0.2, 0.3], height: (x, z) => (Math.abs(z) > 0.25 ? -0.1 : 0), material: (x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : 1) }, extra: { allowedPairs: [1, 2].flatMap((a) => [11, 12].map((b) => ({ a, b, hinge: false }))) } });
  const coarse = inspect(s, defaultPolicy(s, { path: { maxDepth: 0 } })), fine = inspect(s);
  expect(fine, 'closed');
  assert.ok(fine.path.depth > 0 && fine.path.history.length === fine.path.depth + 1);
  expect(coarse, 'unresolved');
  assert.ok(codes(coarse).has('thin-channel'));
});

test('a vertex lying exactly in the opposing surface hides no crossing', () => {
  // B is flat, A dips through it at one grid vertex column whose neighbours lie exactly on B:
  // no triangle pair of A and B crosses transversally along the flanks.
  const dip = (depth) => (x, z) => (Math.abs(x) < 1e-12 && Math.abs(z) < 1e-12 ? -depth : lift(z));
  const zs = [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3];
  const r = inspect(sheets({ a: { zs, height: dip(0.01) }, b: { zs } }));
  expect(r, 'fault');
  assert.ok(codes(r).has('coplanar-side-flip'), brief(r));
  // The same with a wedge of A passing along a whole edge of B
  const ridge = inspect(sheets({ a: { height: (x, z) => lift(z) + 0.05 * x }, b: { xs: [-D, 0, D] } }));
  expect(ridge, 'fault');
  assert.ok(codes(ridge).has('coplanar-side-flip') || codes(ridge).has('transversal'));
});

test('a separate spike crossing the surface exactly through its vertices is a fault', () => {
  // Two tetrahedra-like cones joined in a waist triangle that lies exactly in B's plane.
  for (const y of [0.3, -0.3]) {
    const soup = new Soup();
    addSheet(soup, 'B', { height: () => 0 });
    const w = [[2, 0, 0], [2.2, 0, 0], [2.1, 0, 0.2]].map((p) => soup.v(...p));
    const top = soup.v(2.1, 0.3, 0.07), low = soup.v(2.1, y === 0.3 ? -0.3 : 0.3, 0.07);
    void low; void top;
    addSheet(soup, 'A');
    const flat = [[1.5, 0, -1], [3, 0, -1], [2.2, 0, 1.5]].map((p) => soup.v(...p));
    soup.t(flat[0], flat[2], flat[1], 11); // normal +y
    for (let i = 0; i < 3; i++) {
      const a = w[i], b = w[(i + 1) % 3];
      soup.t(b, a, top, 1); soup.t(a, b, low, 1);
    }
    const r = inspect(snapshot(soup));
    assert.notEqual(r.verdict, 'closed', brief(r));
    if (y === 0.3) { expect(r, 'fault'); assert.ok(codes(r).has('coplanar-side-flip')); }
  }
});

test('isolated touches: a tip on a face, from outside and from inside the material', () => {
  const make = (up) => {
    const soup = new Soup();
    addSheet(soup, 'A'); addSheet(soup, 'B');
    const f = [[2, 0, -1], [4, 0, -1], [3, 0, 2]].map((p) => soup.v(...p));
    soup.t(f[0], f[2], f[1], 11); // faces up
    const apex = soup.v(3, 0, 0.1), h = up ? 0.5 : -0.5;
    const ring = [[2.8, h, 0], [3.2, h, 0], [3, h, 0.4]].map((p) => soup.v(...p));
    for (let i = 0; i < 3; i++) { const a = ring[i], b = ring[(i + 1) % 3]; if (up) soup.t(apex, a, b, 1); else soup.t(apex, b, a, 1); }
    if (up) soup.t(ring[0], ring[2], ring[1], 1); else soup.t(ring[0], ring[1], ring[2], 1);
    return inspect(snapshot(soup));
  };
  const outside = make(true);
  assert.ok(outside.events.some((e) => e.code === 'point-touch' && e.class === 'allowed-contact' && e.area === 0), brief(outside));
  expect(outside, 'closed'); // the seal itself is untouched by the harmless tip
  expect(make(false), 'fault');
});

test('contact along a line only is no closure', () => {
  // A roof ridge resting on flat B
  const s = sheets({ a: { zs: [-0.3, -0.2, 0, 0.2, 0.3], height: (x, z) => Math.abs(z) * 0.5, material: (x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : 1) }, b: { height: () => 0, xs: range(5) } });
  const r = inspect(s);
  expect(r, 'open');
  assert.equal(r.coverage.totalArea, 0);
  assert.equal(r.path.status, 'unresolved');
  assert.ok(r.events.some((e) => e.code === 'edge-touch'));
  // The ridge on a mesh line of B, too
  const t = sheets({ a: { zs: [-0.3, -0.2, 0, 0.2, 0.3], height: (x, z) => Math.abs(z) * 0.5, material: (x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : 1) }, b: { height: () => 0, zs: [-0.3, -0.2, 0, 0.2, 0.3], material: (x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : 1) } });
  assert.notEqual(inspect(t).path.status, 'sealed');
  assert.notEqual(inspect(t).path.status, 'leak');
  expect(inspect(t), 'open');
});

test('a hole in the middle of a sealing face prevents closure', () => {
  const s = sheets(), keep = [];
  const mats = s.arrays.materialIds.data;
  let dropped = 0;
  for (let t = 0; t < mats.length; t++) if (mats[t] === 1 && t > 40 && dropped < 2) dropped++; else keep.push(t);
  const pick = (d, n) => keep.flatMap((t) => Array.from(d.subarray(n * t, n * t + n)));
  const holed = snapshot(Object.assign(new Soup(), { p: Array.from(s.arrays.positions.data), tri: pick(s.arrays.indices.data, 3), mat: pick(mats, 1) }));
  const r = inspect(holed);
  assert.notEqual(r.verdict, 'closed', brief(r));
  assert.ok(codes(r).has('undeclared-boundary'));
});

test('missing inside or outside declaration is never sealed', () => {
  const s = sheets({ extra: { seal: { ...seal(), outside: { materials: [], loops: [] } } } });
  const r = inspect(s);
  expect(r, 'unresolved');
  assert.ok(r.numerical.failures.some((f) => f.code === 'boundary-not-found'));
  expect(inspect(sheets({ extra: { seal: null } })), 'unresolved');
});

test('degenerate triangles are reported and block closure', () => {
  const r = inspect(sheets({ also: (s) => s.t(s.v(5, 0, 0), s.v(6, 0, 0), s.v(7, 0, 0), 99) }));
  expect(r, 'unresolved');
  assert.equal(r.topology.degenerateTriangles, 1);
  assert.ok(r.numerical.failures.some((f) => f.code === 'degenerate-triangle'));
});

test('bad input gives a report, not an exception', () => {
  const s = sheets();
  for (const bad of [null, undefined, 5, {}, { ...s, arrays: {} }, { ...s, version: '9.0.0' }]) assert.equal(inspect(bad).verdict, 'invalid-input');
  const nan = sheets(); nan.arrays.positions.data[4] = NaN;
  assert.equal(inspect(nan).reasons[0].code, 'non-finite');
  for (const policy of [null, 7, { mode: 'fuzzy' }, { tolerance: -1 }, { tolerance: NaN }, { D: 0 }, { path: { maxDepth: 2.5 } }, { normalDotMax: 0.5 }]) assert.equal(inspect(s, policy).verdict, 'invalid-input', JSON.stringify(policy));
  const st = { ...s, seal: { ...s.seal, stations: [s.seal.stations[0], s.seal.stations[0]] } };
  assert.equal(inspect(st).verdict, 'invalid-input');
});

test('the input is not modified and provenance is never read', () => {
  const s = sheets(), before = JSON.stringify(s);
  inspect(s);
  assert.equal(JSON.stringify(s), before);
  Object.defineProperty(s, 'provenance', { get() { throw new Error('provenance was read'); }, enumerable: true });
  expect(inspect(s), 'closed');
});

test('ridges that touch in one vertex: harmless when apart, never certified when one runs into the other', () => {
  // A roof over B, ridges crossing at the origin of an extra pair of patches next to the seal.
  const make = (tilt) => {
    const soup = new Soup();
    addSheet(soup, 'A'); addSheet(soup, 'B');
    const at = (x, y, z) => soup.v(x + 3, y, z);
    // A: ridge along x, faces rising to both sides. B: ridge along z, faces falling.
    const a = at(0, 0, 0), a0 = at(-1, tilt, 0), a1 = at(1, -tilt, 0), a2 = at(0, 0.3, 1), a3 = at(0, 0.3, -1);
    for (const [p, q] of [[a0, a3], [a3, a1], [a1, a2], [a2, a0]]) soup.t(a, p, q, 1);
    const b = at(0, 0, 0), b0 = at(0, 0, -1), b1 = at(0, 0, 1), b2 = at(1, -0.3, 0), b3 = at(-1, -0.3, 0);
    for (const [p, q] of [[b1, b2], [b2, b0], [b0, b3], [b3, b1]]) soup.t(b, p, q, 11);
    return inspect(snapshot(soup));
  };
  const flat = make(0);
  expect(flat, 'closed');
  assert.equal(flat.events.filter((e) => e.code === 'point-touch').length, 16);
  expect(make(0.1), 'closed'); // ridge A leans along its own line, still between B's falling faces
  assert.notEqual(make(0.5).verdict, 'closed');
});
