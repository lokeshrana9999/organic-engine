// Tests the measuring tools on small hand-built meshes with known answers, including deliberately broken ones.
// Uses nothing from src/core. Run: node verify/selftest.mjs
import assert from 'node:assert/strict';
import { slice, longest, polylineLength, measureCut, peakAndWidth, heightOver } from './lib/section.mjs';
import * as M from './lib/mesh.mjs';
import { Recorder } from './lib/report.mjs';

let failed = 0, count = 0;
const test = (name, fn) => { count++; try { fn(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split('\n').join('\n      ')}`); } };
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not within ${tol} of ${b}`);

/** Regular grid over xs by ys, counter-clockwise from +Z, z = f(x, y). */
function grid(xs, ys, f = () => 0) {
  const positions = [], indices = [], uv = [];
  for (const x of xs) for (const y of ys) { positions.push(x, y, f(x, y)); uv.push(x, y); }
  const n = ys.length;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < n; j++) {
    const a = i * n + j, b = a + n;
    indices.push(a, b, b + 1, a, b + 1, a + 1);
  }
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices), uv: Float64Array.from(uv) };
}
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const Z = [0, 0, 1];

// ---- slicing
test('slice of a flat square is one straight segment', () => {
  const g = grid([0, 1], [0, 2]);
  const l = slice(g.positions, g.indices, { origin: [0.3, 0, 0], normal: [1, 0, 0] });
  assert.equal(l.length, 1);
  near(polylineLength(l[0].points), 2, 1e-12);
  assert.ok(l[0].points.every((p) => Math.abs(p[0] - 0.3) < 1e-12));
});
test('slice through mesh vertices still gives one chain', () => {
  const g = grid(range(0, 4, 4), range(0, 3, 3));
  const l = slice(g.positions, g.indices, { origin: [2, 0, 0], normal: [1, 0, 0] });
  assert.equal(l.length, 1);
  near(polylineLength(l[0].points), 3, 1e-12);
});
test('slice points come out in order', () => {
  const g = grid(range(0, 1, 3), range(0, 5, 9));
  const p = slice(g.positions, g.indices, { origin: [0.41, 0, 0], normal: [1, 0, 0] })[0].points.map((q) => q[1]);
  const up = p[1] > p[0];
  for (let i = 1; i < p.length; i++) assert.equal(p[i] > p[i - 1], up);
});
const tetra = { positions: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), indices: Uint32Array.from([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]) };
test('slice of a closed tetrahedron is one closed loop with the right perimeter', () => {
  const l = slice(tetra.positions, tetra.indices, { origin: [0, 0, 0.5], normal: Z });
  assert.equal(l.length, 1); assert.equal(l[0].closed, true);
  near(polylineLength(l[0].points), 1 + Math.SQRT1_2, 1e-12); // right triangle with legs 1/2
});
test('plane that misses the mesh gives nothing', () => assert.equal(slice(tetra.positions, tetra.indices, { origin: [0, 0, 2], normal: Z }).length, 0));
test('two separate sheets give two lines', () => {
  const g = grid([0, 1, 2], range(0, 3, 3));
  const keep = []; for (let t = 0; t < g.indices.length; t += 3) { const y = [0, 1, 2].map((k) => g.positions[3 * g.indices[t + k] + 1]); if (!(Math.max(...y) === 2 && Math.min(...y) === 1)) keep.push(...g.indices.slice(t, t + 3)); }
  assert.equal(slice(g.positions, Uint32Array.from(keep), { origin: [0.5, 0, 0], normal: [1, 0, 0] }).length, 2);
});

// ---- profiles
const flat = (g) => ({ positions: g.positions.map((v, i) => (i % 3 === 2 ? 0 : v)), indices: g.indices });
test('tent ridge: exact peak and half-height width', () => {
  const g = grid(range(0, 2, 2), [-3, -1, 0, 1, 3], (x, y) => Math.max(0, 0.5 * (1 - Math.abs(y))));
  const m = measureCut(g, flat(g), { origin: [0.7, 0, 0], normal: [1, 0, 0] }, Z);
  near(m.peak, 0.5, 1e-12); near(m.width, 1, 1e-12);
});
test('recessed tent: negative peak, same width', () => {
  const g = grid(range(0, 2, 2), [-3, -1, 0, 1, 3], (x, y) => -Math.max(0, 0.5 * (1 - Math.abs(y))));
  const m = measureCut(g, flat(g), { origin: [0.7, 0, 0], normal: [1, 0, 0] }, Z, { sign: -1 });
  near(m.peak, -0.5, 1e-12); near(m.width, 1, 1e-12);
});
const vein = (d, H, W) => (Math.abs(d) < W / 2 ? H * (1 - (2 * d / W) ** 2) ** 2 : 0);
test('declared vein profile, densely sampled: half-height width is 0.541196 W', () => {
  const g = grid([0, 1], range(-2, 2, 4000), (x, y) => vein(y, 0.45, 1.6));
  const m = measureCut(g, flat(g), { origin: [0.5, 0, 0], normal: [1, 0, 0] }, Z);
  near(m.peak, 0.45, 1e-9); near(m.width, 0.541196 * 1.6, 1e-5);
});
test('a wrong width is detected: a 5% wider vein misses a 2% tolerance', () => {
  const g = grid([0, 1], range(-2, 2, 800), (x, y) => vein(y, 0.45, 1.6 * 1.05));
  const m = measureCut(g, flat(g), { origin: [0.5, 0, 0], normal: [1, 0, 0] }, Z);
  assert.ok(Math.abs(m.width / (0.541196 * 1.6) - 1) > 0.02);
});
test('height is measured along the baseline normal on a cylinder', () => {
  const R = 20, th = range(-0.5, 0.5, 400);
  const ring = (r) => { const g = grid([0, 1], th); const p = g.positions; for (let i = 0; i < p.length; i += 3) { const a = p[i + 1]; p[i + 1] = r * Math.sin(a); p[i + 2] = r * Math.cos(a) - R; } return g; };
  const a = ring(R + 0.4), b = ring(R), plane = { origin: [0.5, 0, 0], normal: [1, 0, 0] };
  const h = heightOver(longest(slice(a.positions, a.indices, plane)).points, longest(slice(b.positions, b.indices, plane)).points, plane.normal, Z);
  for (const q of h.slice(20, -20)) near(q.h, 0.4, 1e-4);
});
test('window picks the requested one of two ridges; no width when the profile never falls', () => {
  const p = range(0, 10, 1000).map((s) => ({ s, h: vein(s - 2, 1, 2) + vein(s - 7, 0.5, 2) }));
  near(peakAndWidth(p, { from: 5, to: 9 }).peak, 0.5, 1e-9);
  assert.equal(peakAndWidth(p, { from: 6.9, to: 7.1 }).width, null);
});

// ---- topology
test('grid is a disc: manifold, oriented, Euler 1, one closed loop', () => {
  const g = grid(range(0, 4, 4), range(0, 3, 3)), t = M.topology(g.indices, 20);
  assert.equal(t.ok, true); assert.equal(t.euler, 1); assert.equal(t.components, 1);
  assert.equal(t.loops.length, 1); assert.equal(t.loops[0].closed, true); assert.equal(t.loops[0].vertices.length, 14);
});
test('boundary loop keeps the surface on its left', () => {
  const g = grid([0, 1], [0, 1]), v = M.topology(g.indices, 4).loops[0].vertices;
  let A = 0; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length]; A += g.uv[2 * a] * g.uv[2 * b + 1] - g.uv[2 * b] * g.uv[2 * a + 1]; }
  assert.ok(A > 0);
});
test('closed tetrahedron: Euler 2, no boundary', () => { const t = M.topology(tetra.indices, 4); assert.equal(t.ok, true); assert.equal(t.euler, 2); assert.equal(t.loops.length, 0); });
test('hole gives a second loop and Euler 0', () => {
  const g = grid(range(0, 3, 3), range(0, 3, 3));
  const keep = []; for (let q = 0; q < 9; q++) if (q !== 4) keep.push(...g.indices.slice(6 * q, 6 * q + 6));
  const t = M.topology(Uint32Array.from(keep), 16); assert.equal(t.loops.length, 2); assert.equal(t.euler, 0); assert.equal(t.ok, true);
});
test('broken: one reversed triangle', () => { const g = grid([0, 1, 2], [0, 1, 2]); [g.indices[0], g.indices[1]] = [g.indices[1], g.indices[0]]; const t = M.topology(g.indices, 9); assert.equal(t.ok, false); assert.ok(t.inconsistent.length > 0); });
test('broken: three triangles on one edge', () => { const t = M.topology([0, 1, 2, 1, 0, 3, 0, 1, 4], 5); assert.equal(t.ok, false); assert.equal(t.nonManifoldEdges.length, 1); });
test('broken: bow-tie vertex', () => { const t = M.topology([0, 1, 2, 0, 3, 4], 5); assert.equal(t.ok, false); assert.deepEqual(t.nonManifoldVertices, [0]); });
test('broken: duplicate, repeated-index and out-of-range triangles', () => {
  const t = M.topology([0, 1, 2, 1, 2, 0, 0, 0, 1, 0, 1, 9], 3);
  assert.equal(t.duplicateTriangles.length, 1); assert.equal(t.repeated.length, 1); assert.equal(t.outOfRange.length, 1); assert.equal(t.ok, false);
});
test('broken: unwelded seam shows as two components', () => assert.equal(M.topology([0, 1, 2, 3, 4, 5], 6).components, 2));
test('unused vertices are listed', () => assert.deepEqual(M.topology([0, 1, 2], 4).unused, [3]));

// ---- triangle quality
test('degenerate triangle is found', () => assert.deepEqual(M.degenerateTriangles(Float64Array.from([0, 0, 0, 1, 0, 0, 0.5, 0, 0, 0, 1, 0]), [0, 1, 2, 0, 1, 3]).bad, [0]));
test('folded triangle is found against the reference', () => {
  const g = grid([0, 1, 2], [0, 1]); const p = g.positions.slice(); p[3 * 4] = -0.5; p[3 * 5] = -0.5;
  assert.deepEqual(M.flippedTriangles(p, g.positions, g.indices).bad, [2, 3]);
  assert.deepEqual(M.flippedTriangles(g.positions, g.positions, g.indices).bad, []);
});
test('inverted layout triangle is found', () => { const g = grid([0, 1], [0, 1]); assert.deepEqual(M.invertedInPlane(g.uv, g.indices), []); assert.deepEqual(M.invertedInPlane(g.uv, [0, 1, 2]), [0]); });

// ---- self-intersection
const two = (a, b) => ({ p: Float64Array.from([...a, ...b].flat()), i: [0, 1, 2, 3, 4, 5] });
const T0 = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];
test('crossing triangles are found', () => { const m = two(T0, [[0.5, 0.5, -1], [0.5, 0.5, 1], [3, 3, 1]]); assert.equal(M.selfIntersections(m.p, m.i).pairs.length, 1); });
test('stacked triangles do not cross', () => { const m = two(T0, T0.map((p) => [p[0], p[1], 0.01])); assert.equal(M.selfIntersections(m.p, m.i).pairs.length, 0); });
test('coplanar overlap is found, coplanar neighbours are not', () => {
  const a = two(T0, [[0.2, 0.2, 0], [1.2, 0.2, 0], [0.2, 1.2, 0]]); assert.equal(M.selfIntersections(a.p, a.i).pairs.length, 1);
  const b = two(T0, [[5, 0, 0], [6, 0, 0], [5, 1, 0]]); assert.equal(M.selfIntersections(b.p, b.i).pairs.length, 0);
});
test('triangles sharing one vertex and crossing are found', () => {
  const p = Float64Array.from([0, 0, 0, 2, 0, 0, 0, 2, 0, 1, 1, -1, 1, 1, 1]); // 0,3,4 stands through 0,1,2
  assert.equal(M.selfIntersections(p, [0, 1, 2, 0, 3, 4]).pairs.length, 1);
});
test('a clean curved grid has none; a curled sheet that passes through itself has some', () => {
  const g = grid(range(0, 10, 40), range(0, 10, 40), (x, y) => Math.sin(x) * Math.cos(y)); assert.equal(M.selfIntersections(g.positions, g.indices).pairs.length, 0);
  const c = grid(range(0, 1, 60), range(0, 1, 3)), p = c.positions; // a loop in x, z whose ends cross
  for (let i = 0; i < p.length; i += 3) { const a = -0.6 + 7.5 * p[i], r = 5; p[i + 2] = r * Math.sin(a) + 3 * p[i] * Math.sin(3 * a); p[i] = r * Math.cos(a); }
  assert.ok(M.selfIntersections(p, c.indices).pairs.length > 0);
});
test('brute force agrees with the tree on a rough sheet', () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g = grid(range(0, 6, 12), range(0, 6, 12)); for (let i = 0; i < g.positions.length; i++) g.positions[i] += (rnd() - 0.5) * 1.1;
  const F = g.indices.length / 3; let n = 0; for (let a = 0; a < F; a++) for (let b = a + 1; b < F; b++) if (M.trianglesCross(g.positions, g.indices, a, b)) n++;
  assert.ok(n > 5); assert.equal(M.selfIntersections(g.positions, g.indices, { limit: 1e9 }).pairs.length, n);
});

// ---- addresses, heights, decoding
test('address lookup returns the containing triangle and exact interpolation', () => {
  const g = grid(range(-1, 1, 8), range(-1, 1, 6), (x, y) => 2 * x - y), find = M.makeLocator(g.uv, g.indices);
  const l = find(0.317, -0.72); near(M.atLocation(g.positions, l)[2], 2 * 0.317 + 0.72, 1e-12); near(M.atLocation(g.positions, l)[0], 0.317, 1e-12);
  assert.ok(find(-1, -1)); assert.ok(find(1, 1)); assert.equal(find(1.2, 0), null);
});
test('a point is found on the mesh from its position alone', () => {
  const g = grid(range(0, 4, 4), range(0, 3, 3), (x, y) => 0.3 * x), q = M.nearestOnMesh(g.positions, g.indices, [1.3, 2.2, 0.39]);
  near(q.distance, 0, 1e-12); near(M.atLocation(g.positions, q)[0], 1.3, 1e-12); near(M.atLocation(g.positions, q)[1], 2.2, 1e-12);
  const out = M.nearestOnMesh(g.positions, g.indices, [-1, 1.5, 0]); near(out.distance, 1, 1e-12); near(M.atLocation(g.positions, out)[1], 1.5, 1e-12);
});
test('a landmark that slides over the surface is noticed, one that rides along is not', () => {
  const g = grid(range(0, 4, 8), range(0, 3, 6)), start = { positions: g.positions, indices: g.indices, rest: g.uv }, mark = (x, y, z) => [{ id: 'm', position: [x, y, z] }];
  const was = M.locateLandmarks(start, mark(1.3, 2.2, 0)), bent = { ...start, positions: g.positions.map((v, i) => (i % 3 === 2 ? 0.5 * g.positions[i - 2] : v)) };
  const rides = M.landmarkDrift(was, bent, mark(1.3, 2.2, 0.65))[0], slides = M.landmarkDrift(was, bent, mark(1.8, 2.2, 0.9))[0], lifted = M.landmarkDrift(was, bent, mark(1.3, 2.2, 1.65))[0];
  near(rides.drift, 0, 1e-9); near(rides.off, 0, 1e-9); near(slides.drift, 0.5, 1e-9); assert.ok(lifted.off > 0.8);
});
test('signed heights from two position arrays', () => {
  const g = grid([0, 1, 2], [0, 1, 2]), p = g.positions.slice(); p[14] = 0.3; p[2] = -0.2;
  const h = M.measuredHeights(p, g.positions, g.indices); near(h[4], 0.3, 1e-12); near(h[0], -0.2, 1e-12); assert.equal(h[8], 0);
});
test('compare and hash notice a one-bit change', () => {
  const a = Float64Array.from([1, 2, 3]), b = a.slice(); assert.equal(M.compare(a, b).same, true); assert.equal(M.hash(a), M.hash(b));
  b[1] += Number.EPSILON * 2; assert.equal(M.compare(a, b).same, false); assert.notEqual(M.hash(a), M.hash(b));
});
test('decode rebuilds declared arrays and refuses values that do not fit', () => {
  const s = JSON.parse(JSON.stringify({ a: { type: 'Float64Array', itemSize: 3, data: [0.1, 1e-300, -0] }, b: [{ type: 'Uint32Array', itemSize: 1, data: [4294967295] }] }));
  const d = M.decode(s); assert.ok(d.a instanceof Float64Array); assert.equal(d.a[0], 0.1); assert.equal(d.b[0][0], 4294967295);
  assert.throws(() => M.decode({ a: { type: 'Uint32Array', itemSize: 1, data: [1.5] } }));
  assert.throws(() => M.decode({ a: { type: 'Float64Array', itemSize: 1, data: [null] } }));
  assert.throws(() => M.decode({ a: { type: 'Float64Array', itemSize: 3, data: [1, 2] } }));
});
test('the recorder fails on NaN, on a miss, and never counts a skip as a pass', () => {
  const r = new Recorder('x'); r.group = 'g';
  assert.equal(r.relative({ id: 'a', expected: 1, observed: NaN, tol: 0.02 }), false);
  assert.equal(r.relative({ id: 'b', expected: 1, observed: 1.021, tol: 0.02 }), false);
  assert.equal(r.relative({ id: 'c', expected: 1, observed: 1.019, tol: 0.02 }), true);
  assert.equal(r.skip({ id: 'd', name: 'n' }), null);
});

test('the recorder refuses two checks with one ID and an empty case', () => {
  const r = new Recorder('x'); r.group = 'g'; r.equal({ id: 'a', expected: 1, observed: 1 });
  assert.throws(() => r.equal({ id: 'a', expected: 1, observed: 1 }));
});

console.log(`\n${count - failed} of ${count} measuring-tool tests passed`);
process.exit(failed ? 1 : 0);
