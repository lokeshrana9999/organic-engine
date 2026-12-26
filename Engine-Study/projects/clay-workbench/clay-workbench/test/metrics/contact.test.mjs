import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactProbe, createTriangleIndex, branchOrder, compareBranchOrder, cameraRay } from '../../src/metrics/index.js';
import { triangleDistance2 } from '../../src/metrics/contact.js';
import { grid, join, sphere, move, flip, mesh, ortho, persp, rng } from './shapes.mjs';

const pair = [{ name: 'p', a: 0, b: 1 }];
const probe = (a, b, o = {}) => { const m = join(a, b); return contactProbe(m, pair, { labels: m.labels, ...o }).pairs[0]; };
const near = (x, y, e = 1e-9) => assert.ok(Math.abs(x - y) <= e, `${x} vs ${y}`);

test('closest: matches brute force, signs, borders, degenerate triangles', () => {
  const r = rng(1), m = sphere(2, 1), ix = createTriangleIndex(m);
  for (let i = 0; i < 300; i++) {
    const p = [r() * 3 - 1.5, r() * 3 - 1.5, r() * 3 - 1.5], c = ix.closest(p);
    let best = Infinity;
    for (let f = 0; f < 128; f++) best = Math.min(best, createTriangleIndex({ positions: m.positions, indices: m.indices.slice(3 * f, 3 * f + 3) }).closest(p).distance);
    near(c.distance, best, 1e-12); near(Math.hypot(...c.point.map((x, k) => x - p[k])), c.distance, 1e-12);
    if (Math.hypot(...p) > 1) assert.ok(c.signed > 0);
    if (Math.hypot(...p) < 0.85) assert.ok(c.signed < 0);
  }
  const g = createTriangleIndex(grid(2, 2));
  assert.deepEqual([g.closest([0.3, 0.4, -0.2]).signed, g.closest([0.3, 0.4, -0.2]).border], [-0.2, false]);
  assert.equal(g.closest([1.5, 0.5, 0.1]).border, true); assert.equal(g.closest([0.5, 0.5, 1]).border, false);
  assert.equal(g.closest([0, 0, 9], 1), null);
  const sliver = createTriangleIndex(mesh([[0, 0, 0], [2, 0, 0], [1, 0, 0]], [[0, 1, 2]]));
  near(sliver.closest([1.5, 1, 0]).distance, 1);
  const only = createTriangleIndex(join(grid(1, 1), move(grid(1, 1), [0, 0, 1])), { filter: (f) => f >= 2 });
  near(only.closest([0.5, 0.4, 0]).distance, 1); assert.equal(only.size, 2);
});

test('raycast: sorted, facing, exact hits on edges and vertices counted once', () => {
  const m = join(grid(4, 4), move(flip(grid(4, 4)), [0, 0, -1])), ix = createTriangleIndex(m);
  for (const [x, y] of [[0.3, 0.6], [0.5, 0.5], [0.25, 0.1], [0.4, 0.4]]) {
    const h = ix.raycast([x, y, 2], [0, 0, -2]);
    assert.equal(h.length, 2); near(h[0].t, 1); near(h[1].t, 1.5);
    assert.deepEqual([h[0].front, h[1].front], [true, false]);
  }
  assert.equal(ix.raycast([0.5, 0.5, 2], [0, 0, 1]).length, 0);
  // Coincident sheets give separate hits.
  assert.equal(createTriangleIndex(join(grid(2, 2), grid(2, 2))).raycast([0.5, 0.5, 1], [0, 0, -1]).length, 2);
  // No leaks through a closed mesh from any direction, including straight at vertices.
  const s = sphere(3), si = createTriangleIndex(s), r = rng(5);
  for (let i = 0; i < 2000; i++) {
    const v = 3 * Math.floor(r() * s.positions.length / 3), d = i % 2 ? [r() - 0.5, r() - 0.5, r() - 0.5] : Array.from(s.positions.slice(v, v + 3));
    const h = si.raycast([0, 0, 0], d);
    assert.equal(h.length, 1); assert.equal(h[0].front, false);
  }
});

test('planes at known gaps are classified with exact distances', () => {
  for (const [gap, cls] of [[0, 'touching'], [0.001, 'touching'], [0.05, 'near'], [0.1, 'near'], [0.2, 'apart'], [7, 'apart']]) {
    const r = probe(grid(13, 11), move(grid(9, 7, [0.1, 0.8]), [0, 0, gap]));
    near(r.minGap, gap, 1e-12); assert.equal(r.class, cls, `gap ${gap}`); assert.equal(r.crossings, 0); assert.equal(r.status, 'ok');
    assert.equal(Math.abs(Math.hypot(...r.witness.a.point.map((x, k) => x - r.witness.b.point[k])) - gap) < 1e-12, true);
    assert.ok(r.probeCount > 0);
    assert.equal(r.histogram.counts.reduce((s, x) => s + x, 0) + r.histogram.beyond, r.probeCount);
  }
});

test('spheres at a known gap, against brute force over all triangle pairs', () => {
  const a = sphere(3, 1), b = move(sphere(2, 0.5), [1.1, 0.9, 0.8]), r = probe(a, b);
  let best = Infinity;
  const tri = (m, f) => Float64Array.from({ length: 9 }, (_, k) => m.positions[3 * m.indices[3 * f + Math.floor(k / 3)] + k % 3]);
  const B = Array.from({ length: b.indices.length / 3 }, (_, f) => tri(b, f)), out = new Float64Array(6);
  for (let f = 0; f < a.indices.length / 3; f++) { const t = tri(a, f); for (const u of B) best = Math.min(best, triangleDistance2(t, 0, u, 0, out)); }
  assert.ok(r.minGap >= Math.sqrt(best) - 1e-12 && r.minGap - Math.sqrt(best) <= r.gapError + 1e-12);
});

test('crossed bars: the gap lies between edges and faces with no vertex near it', () => {
  const r = probe(grid(1, 1, [-5, 5], [-0.1, 0.1]), move(grid(1, 1, [-0.1, 0.1], [-5, 5]), [0, 0, 0.03]), { probes: 0 });
  near(r.minGap, 0.03, 1e-12); assert.equal(r.class, 'near');
});

test('interpenetrating sheets', () => {
  // Bump of a coarse sheet through a flat one.
  const flat = grid(20, 20, [-1, 1], [-1, 1]);
  const dent = grid(40, 40, [-1, 1], [-1, 1], (x, y) => [x, y, 0.05 - 0.08 * Math.max(0, 1 - 4 * (x * x + y * y))]);
  for (const [a, b] of [[flat, dent], [dent, flat], [flip(flat), dent]]) {
    const r = probe(a, b);
    assert.equal(r.class, 'penetrating'); near(r.minGap, -0.03, 1e-4); assert.ok(r.crossings > 0);
  }
  // Perpendicular sheets, crossing exactly along mesh edges of both and also off them.
  for (const off of [0, 0.013]) {
    const wall = grid(8, 8, [-0.5, 0.5], [-0.3, 0.7], (x, z) => [x, off, z]);
    const r = probe(grid(16, 16, [-1, 1], [-1, 1]), wall);
    assert.equal(r.class, 'penetrating', `offset ${off}`); near(r.minGap, -0.3, 1e-9);
  }
  // Two big triangles that pierce each other with no vertex above the other's interior.
  const t = probe(mesh([[-5, -5, -1], [5, -5, -1], [0, 5, 1]], [[0, 1, 2]]), mesh([[-5, -5, 1], [5, -5, 1], [0, 5, -1]], [[0, 1, 2]]));
  assert.equal(t.class, 'penetrating');
  // A fine dent into a single quad: only the dent's own vertices can tell how deep it is.
  const c = probe(grid(1, 1, [-1, 1], [-1, 1]), dent);
  assert.equal(c.class, 'penetrating'); near(c.minGap, -0.03, 1e-4);
  // A wall whose lower border pokes through by rounding noise rests on the floor; it does not cut it.
  const n = probe(grid(16, 16, [-1, 1], [-1, 1]), grid(8, 8, [-0.5, 0.5], [-1e-15, 0.7], (x, z) => [x, 0.013, z]));
  assert.equal(n.class, 'touching'); near(n.minGap, 0, 1e-12);
  // Shallower than the touch tolerance is contact, but the crossing and the sign stay visible.
  const s = probe(flat, move(dent, [0, 0, 0.029]));
  assert.equal(s.class, 'touching'); assert.ok(s.minGap < 0 && s.crossings > 0);
});

test('beside a border is not penetration', () => {
  const sheet = grid(8, 8);
  // Curls around the border of the sheet: above on one end, below on the other, never crossing.
  const hook = grid(24, 4, [0, Math.PI], [0.2, 0.8], (a, y) => [1 + 0.05 * Math.sin(a), y, 0.05 * Math.cos(a)]);
  const h = probe(sheet, hook);
  assert.equal(h.class, 'near'); assert.equal(h.crossings, 0); near(h.minGap, 0.05, 1e-3);
  // Coplanar neighbour and a sheet hanging below just past the border.
  assert.equal(probe(sheet, move(sheet, [1.05, 0, -0.01])).class, 'near');
  const r = probe(sheet, grid(4, 4, [0, 1], [-0.5, 0.5], (y, z) => [1.01, y, z]));
  assert.equal(r.class, 'near'); near(r.minGap, 0.01, 1e-12);
  // Resting contact from either side, on vertices and edges.
  const roof = grid(8, 4, [0, 1], [0, 1], (x, y) => [x, y, Math.abs(x - 0.5)]);
  for (const m of [roof, move({ ...roof, positions: roof.positions.map((v, i) => (i % 3 === 2 ? -v : v)) }, [0, 0, 0])]) {
    const c = probe(sheet, m);
    assert.equal(c.class, 'touching'); near(c.minGap, 0, 1e-12);
  }
});

test('side flips when a sheet has passed completely through', () => {
  const a = grid(4, 4), up = probe(move(a, [0, 0, 0.05]), a), down = probe(move(a, [0, 0, -0.05]), a);
  assert.deepEqual([up.class, down.class], ['near', 'near']); assert.deepEqual([up.side, down.side], [1, -1]);
});

test('selection forms, adjacency and unusable selections', () => {
  const m = join(grid(4, 4), move(grid(4, 4), [0, 0, 0.05]));
  const faceRegion = m.labels.map((l, f) => (l === 0 && f < 16 ? 7 : l + 8));
  const cm = { ...m, faceComponent: m.labels, faceRegion };
  const forms = [{ a: { component: 0 }, b: { component: [1] } }, { a: (f) => f < 32, b: (f) => f >= 32 }, { a: { labels: m.labels, ids: 0 }, b: { labels: m.labels, ids: new Set([1]) } }, { a: { region: [7, 8] }, b: { region: 9 } }];
  for (const r of contactProbe(cm, forms).pairs) { near(r.minGap, 0.05, 1e-12); assert.equal(r.class, 'near'); }
  const [adj, over, none] = contactProbe(cm, [{ a: { region: 7 }, b: { region: 8 } }, { a: { component: 0 }, b: { region: 7 } }, { a: { component: 5 }, b: { component: 0 } }]).pairs;
  assert.equal(adj.adjacent, true);
  assert.deepEqual([over.status, over.class, none.status, none.class], ['overlap', null, 'empty', null]);
  assert.throws(() => contactProbe(m, [{ a: { component: 0 }, b: { component: 1 } }]), TypeError);
  assert.throws(() => contactProbe(cm, [{ a: 'x', b: 1 }]), TypeError);
});

test('branch order keys, ties and jitter stability', () => {
  const m = join(grid(2, 2, [-1, 1], [-1, 1]), move(flip(grid(2, 2, [-1, 1], [-1, 1])), [0, 0, -0.5]));
  const [a, b] = branchOrder(m, [{ origin: [0.3, 0.2, 5], direction: [0, 0, -1] }, { origin: [3, 0, 5], direction: [0, 0, -1] }], m.labels);
  assert.deepEqual([a.key, a.tie, b.key], ['0+|1-', false, '']);
  const same = join(grid(1, 1), grid(1, 1));
  const [t] = branchOrder(same, [{ origin: [0.3, 0.2, 5], direction: [0, 0, -1] }], same.labels);
  assert.deepEqual([t.key, t.tie], ['0+=1+', true]);
});

test('compareBranchOrder: swap is caught, sub-jitter edge shifts are not', () => {
  const s = (z, dx = 0) => move(grid(4, 4, [-3, 3], [-3, 3]), [dx, 0, z]), c = ortho();
  const ref = join(s(0), s(0.1)), swapped = join(s(0.1), s(0));
  const o = { labelsRef: ref.labels, labelsTest: ref.labels };
  const same = compareBranchOrder(ref, ref, c, o);
  assert.deepEqual([same.changed, same.rays, same.stable + same.unstable, same.status], [0, 1536, 1536, 'ok']);
  const sw = compareBranchOrder(ref, swapped, c, o);
  assert.ok(sw.changed > 300); assert.deepEqual([sw.witnesses[0].ref, sw.witnesses[0].test], ['1+|0+', '0+|1+']);
  // Put the border 0.4 px beside a column of rays: those rays are unstable and must not count.
  const x = 1440 / 48 * 33.5, edge = (x - 720 + 0.4) / 100 - 3;
  const r1 = join(s(0, edge), s(0.1)), r2 = join(s(0, edge - 0.008), s(0.1));
  const j = compareBranchOrder(r1, r2, c, o);
  assert.equal(j.changed, 0); assert.ok(j.unstableChanged > 0);
  const big = compareBranchOrder(r1, join(s(0, edge - 0.35), s(0.1)), c, o);
  assert.ok(big.changed > 0);
  // The same border seen from the other side: this time only the test mesh, not the reference, changes within a pixel.
  const back = compareBranchOrder(join(s(0, edge + 0.02), s(0.1)), join(s(0, edge - 0.008), s(0.1)), c, o);
  assert.equal(back.changed, 0); assert.ok(back.unstableChanged > 0);
  const gone = compareBranchOrder(ref, join(s(0), move(s(0), [100, 0, 0])), persp(), o);
  assert.ok(gone.changed > 0);
  const off = move(ref, [500, 0, 0]);
  assert.equal(compareBranchOrder(off, off, c).status, 'empty');
});
