// Known-answer tests for the independent measuring library, including meshes with planted faults.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../verify/measure.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, want ${b} ± ${tol}`);
const make = (P, T, mats) => M.asMesh({ positions: P.flat(), triangles: T.flat(), triangleMaterialIds: mats });

/** Open tube along -z: rings of N, normals into the lumen, material 20. */
function tube({ N = 24, R = 10, rings = 11, H = 3, bend = () => [0, 0] } = {}) {
  const P = [], T = [], id = (j, i) => j * N + ((i + N) % N);
  for (let j = 0; j < rings; j++) { const [x, y] = bend(j / (rings - 1)); for (let i = 0; i < N; i++) { const a = (-2 * Math.PI * i) / N; P.push([x + R * Math.cos(a), y + R * Math.sin(a), -j * H]); } }
  for (let j = 0; j + 1 < rings; j++) for (let i = 0; i < N; i++) { T.push([id(j, i), id(j + 1, i), id(j, i + 1)], [id(j, i + 1), id(j + 1, i), id(j + 1, i + 1)]); }
  return { P, T, id, N, rings, H, mats: T.map(() => 20) };
}
const walk = (m, rings, H, extra = {}) => M.lumenWalk(m, M.topology(m), { start: [0, 0, 0], startDir: [0, 0, -1], end: extra.end ?? [0, 0, -(rings - 1) * H], endDir: [0, 0, -1], ...extra });
const cube = (s = 2, o = [0, 0, 0]) => { const P = []; for (const z of [0, s]) for (const [x, y] of [[0, 0], [s, 0], [s, s], [0, s]]) P.push([x + o[0], y + o[1], z + o[2]]);
  return { P, T: [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]] }; };

test('closed cube: Euler, volume, sections, dihedral, no faults', () => {
  const c = cube(), m = make(c.P, c.T), t = M.topology(m);
  assert.equal(t.euler, 2); assert.equal(t.boundaryLoops.length, 0); assert.equal(t.components.length, 1); assert.equal(t.maxFacesPerEdge, 2);
  assert.equal(t.inconsistentEdges.length, 0); assert.equal(t.multiFan.length, 0);
  near(M.signedVolume(m), 8, 1e-12); near(M.maxOver(M.dihedrals(m, t), t.eA.keys()).max, 90, 1e-9);
  assert.equal(M.selfIntersections(m).pairs.length, 0); assert.equal(M.tJunctions(m, t).length, 0);
  const s = M.section(m, { point: [0, 0, 0.7], normal: [0, 0, 1] }); assert.equal(s.loops.length, 1); assert.ok(s.loops[0].closed); near(M.loopMetrics(s.loops[0].points).area, 4, 1e-12);
  // through an edge and through a vertex, no jitter
  const diag = M.section(m, { point: [0, 0, 0], normal: [1, -1, 0] }); assert.equal(diag.offset, 0); assert.ok(diag.onPlaneVertices === 4); assert.ok(diag.loops.every((l) => l.closed)); near(M.loopMetrics(diag.loops[0].points).area, 4 * Math.SQRT2, 1e-9);
  const face = M.section(m, { point: [0, 0, 2], normal: [0, 0, 1] }); assert.equal(face.coplanar.length, 2); near(M.loopMetrics(face.loops[0].points).area, 4, 1e-12);
});

test('open tube: two loops, cylinder section area, lumen open with known clearance', () => {
  const d = tube(), m = make(d.P, d.T, d.mats), t = M.topology(m);
  assert.equal(t.boundaryLoops.length, 2); assert.equal(t.euler, 0); assert.equal(t.inconsistentEdges.length, 0); assert.equal(t.interior + t.boundaryEdges.length, t.nE);
  const poly = 0.5 * 24 * 100 * Math.sin((2 * Math.PI) / 24), s = M.section(m, { point: [0, 0, -9], normal: [0, 0, -1] });
  assert.equal(s.onPlaneVertices, 24); assert.equal(s.loops.length, 1); near(M.loopMetrics(s.loops[0].points).area, poly, 1e-9);
  const w = walk(m, d.rings, d.H); assert.ok(w.open, JSON.stringify(w.problems)); near(w.minClearance, 10 * Math.cos(Math.PI / 24), 0.02);
  // inward normals
  const n = M.triangleStats(m).normals, a = M.tri(m, 0)[0]; assert.ok(n[0] * a[0] + n[1] * a[1] < 0);
});

test('bent tube: route is derived, stays centred and reaches the offset outlet', () => {
  const d = tube({ rings: 21, bend: (s) => [12 * s * s * (3 - 2 * s), 0] }), m = make(d.P, d.T, d.mats);
  const w = walk(m, d.rings, d.H, { end: [12, 0, -60] }); assert.ok(w.open, JSON.stringify(w.problems)); assert.ok(w.minClearance > 8);
  near(w.stations.at(-1).point[0], 12, 0.6);
});

test('hidden membrane sharing a ring: boundary looks right, three-sheet edges and lumen catch it', () => {
  const d = tube(), k = 5, c = d.P.length; d.P.push([0, 0, -k * d.H]); for (let i = 0; i < d.N; i++) d.T.push([d.id(k, i), d.id(k, i + 1), c]);
  const m = make(d.P, d.T), t = M.topology(m); assert.equal(t.boundaryLoops.length, 2); assert.equal(t.nonManifoldEdges.length, d.N); assert.equal(t.maxFacesPerEdge, 3); assert.ok(t.nonManifoldVertices.length >= d.N);
  const w = walk(m, d.rings, d.H); assert.ok(!w.open); assert.ok(w.obstructing.some((x) => x >= d.T.length - d.N));
});

function pillow(R, z, h, N = 12, base = 0) { // two fans on a shared rim: closed, manifold
  const P = []; for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; P.push([R * Math.cos(a), R * Math.sin(a), z]); } P.push([0, 0, z + h], [0, 0, z - h]);
  const T = []; for (let i = 0; i < N; i++) { const j = (i + 1) % N; T.push([base + i, base + j, base + N], [base + j, base + i, base + N + 1]); } return { P, T };
}
test('hidden closed pillow: every edge test passes, component count and lumen fail', () => {
  for (const z of [-13.1, -15, -14]) { const d = tube(), p = pillow(9, z, 0.2, 12, d.P.length), m = make([...d.P, ...p.P], [...d.T, ...p.T]), t = M.topology(m);
    assert.equal(t.boundaryLoops.length, 2); assert.equal(t.nonManifoldEdges.length, 0); assert.equal(t.inconsistentEdges.length, 0); assert.equal(t.multiFan.length, 0); assert.equal(M.selfIntersections(m).pairs.length, 0);
    assert.equal(t.components.length, 2); assert.equal(t.components[1].boundaryEdges, 0);
    const w = walk(m, d.rings, d.H); assert.ok(!w.open, `pillow at ${z}`); assert.ok(w.obstructing.every((x) => x >= d.T.length)); }
});

test('flipped triangle, duplicate face, bow-tie vertex', () => {
  const d = tube(); const T = d.T.map((x) => x.slice()); T[100].reverse(); let t = M.topology(make(d.P, T)); assert.equal(t.inconsistentEdges.length, 3);
  t = M.topology(make(d.P, [...d.T, d.T[7]])); assert.deepEqual(t.duplicateFaces, [[7, d.T.length]]);
  t = M.topology(make([[0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], [[0, 1, 2], [0, 3, 4]])); assert.deepEqual(t.multiFan, [0]); assert.equal(t.components.length, 2);
});

test('T-junction and coincident ring (a welded-looking crack)', () => {
  const m = make([[0, 0, 0], [2, 0, 0], [1, 2, 0], [1, 0, 0], [0, -2, 0], [2, -2, 0]], [[0, 1, 2], [0, 4, 3], [3, 4, 5], [3, 5, 1]]), t = M.topology(m);
  assert.deepEqual(M.tJunctions(m, t), [{ vertex: 3, edge: [0, 1] }]);
  const a = tube(), b = tube(), off = a.P.length, P = [...a.P, ...b.P.map(([x, y, z]) => [x, y, z - 30])], m2 = make(P, [...a.T, ...b.T.map((x) => x.map((i) => i + off))]), t2 = M.topology(m2), c = M.coincident(m2, t2);
  assert.equal(t2.boundaryLoops.length, 4); assert.equal(c.pairs.length, 24); assert.equal(c.rings, 1);
  assert.equal(M.coincident(make(a.P, a.T), M.topology(make(a.P, a.T))).pairs.length, 0);
});

test('self-intersection: crossing, one shared vertex, coplanar overlap, fold; touching neighbours are clean', () => {
  const hit = (P, T) => M.selfIntersections(make(P, T)).pairs.length, base = [[0, 0, 0], [4, 0, 0], [0, 4, 0]];
  assert.equal(hit([...base, [1, 1, -1], [1, 1, 1], [5, 5, 0.5]], [[0, 1, 2], [3, 4, 5]]), 1);
  assert.equal(hit([...base, [1, 1, 0.1], [1, 1, 1], [5, 5, 0.5]], [[0, 1, 2], [3, 4, 5]]), 0);
  assert.equal(hit([...base, [1, 1.2, -1], [1.2, 1, 1]], [[0, 1, 2], [0, 3, 4]]), 1);
  assert.equal(hit([...base, [1, 1, 0], [6, 1, 0], [1, 6, 0]], [[0, 1, 2], [3, 4, 5]]), 1);
  assert.equal(hit([...base, [1, 1, 0]], [[0, 1, 2], [1, 0, 3]]), 1, 'folded flat'); assert.equal(hit([...base, [1, -1, 0]], [[0, 1, 2], [1, 0, 3]]), 0);
  const d = tube(); assert.equal(hit(d.P, d.T), 0);
  const p = pillow(11, -14, 0.2, 12, d.P.length); assert.ok(hit([...d.P, ...p.P], [...d.T, ...p.T]) > 0, 'pillow through the wall');
});

test('ring in frame recovers width, length, bias and tilt of a tilted oval', () => {
  const f = { origin: [1, 2, 3], u: [1, 0, 0], v: [0, -1, 0], n: [0, 0, -1] }, tau = 12 / M.DEG, m = M.add(M.mul(f.n, Math.cos(tau)), M.mul(f.u, Math.sin(tau))), e = M.sub(M.mul(f.u, Math.cos(tau)), M.mul(f.n, Math.sin(tau))), g = M.cross(m, e);
  const C = M.add(f.origin, M.add(M.mul(f.n, 27), M.mul(f.u, 3))), ring = Array.from({ length: 60 }, (_, i) => { const a = (i * Math.PI) / 30; return M.add(C, M.add(M.mul(e, 17 * Math.cos(a)), M.mul(g, 14 * Math.sin(a)))); });
  const r = M.ringInFrame(ring, f); near(r.width, 34, 1e-9); near(r.length, 27, 1e-9); near(r.sideBias, 3, 1e-9); near(r.tiltDeg, 12, 1e-9); assert.ok(r.signedArea > 0); near(r.depthExtent, 28, 1e-9);
  assert.ok(M.ringInFrame(ring.slice().reverse(), f).signedArea < 0); near(M.ringInFrame(ring.slice().reverse(), f).tiltDeg, 12, 1e-9);
});

test('rigid fit recovers a planted flex', () => {
  const v = [0, -1, 0], a = 4 / M.DEG, c = Math.cos(a), s = Math.sin(a), rot = (p) => M.add(M.add(M.mul(p, c), M.mul(M.cross(v, p), s)), M.mul(v, M.dot(v, p) * (1 - c)));
  const A = Array.from({ length: 20 }, (_, i) => [26 * Math.cos(i), 26 * Math.sin(i), Math.cos(3 * i)]), B = A.map((p) => M.add(rot(p), [0, 0, 2.5]));
  const r = M.fitRigid(A, B); assert.ok(r.residual < 1e-9); near(M.rotationAbout(r.rotate, v, [1, 0, 0]), 4, 1e-9); near(r.apply([0, 0, 0])[2], 2.5, 1e-9);
});

test('fillet radius from sections of a torus quarter', () => {
  const N = 48, K = 8, R = 26, r = 6, P = [], T = []; for (let j = 0; j <= K; j++) { const b = (j * Math.PI) / 2 / K; for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N, q = R - r * Math.sin(b); P.push([q * Math.cos(a), q * Math.sin(a), -r * (1 - Math.cos(b))]); } }
  for (let j = 0; j < K; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N; T.push([j * N + i, j * N + N + i, j * N + k], [j * N + k, j * N + N + i, j * N + N + k]); }
  const m = make(P, T, T.map(() => 10)), c = M.filletRadii(m, { origin: [0, 0, 0], axis: [0, 0, -1], through: P.slice(0, N), materials: [10] });
  assert.equal(c.length, N); for (const x of c) { near(x.r, r, 0.01 * r); near(x.arcDeg, 90, 0.5); }
});

test('dimple: blind disc with its depth; a hole punched in it is noticed', () => {
  const N = 12, P = [], T = [], mats = []; for (const [R, z] of [[6, 0], [3, 0], [1.5, 2]]) for (let i = 0; i < N; i++) P.push([R * Math.cos((2 * Math.PI * i) / N), R * Math.sin((2 * Math.PI * i) / N), z]); P.push([0, 0, 2.5]);
  for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N; T.push([j * N + i, j * N + k, j * N + N + i], [j * N + k, j * N + N + k, j * N + N + i]); mats.push(j ? 2 : 1, j ? 2 : 1); }
  for (let i = 0; i < N; i++) { T.push([2 * N + i, 2 * N + ((i + 1) % N), 3 * N]); mats.push(2); }
  let m = make(P, T, mats), d = M.dimpleState(m, M.topology(m), 2, 1); assert.ok(d.blind); near(d.depth, 2.5, 1e-12); assert.equal(d.deepest, 3 * N);
  m = make(P, T.slice(0, -1), mats.slice(0, -1)); assert.ok(!M.dimpleState(m, M.topology(m), 2, 1).blind);
});

test('triangle quality: equilateral is 1, sliver is small, NaN is caught', () => {
  near(M.triangleStats(make([[0, 0, 0], [1, 0, 0], [0.5, Math.sqrt(3) / 2, 0]], [[0, 1, 2]])).minQuality, 1, 1e-12);
  assert.ok(M.triangleStats(make([[0, 0, 0], [1, 0, 0], [0.5, 0.001, 0]], [[0, 1, 2]])).minQuality < 0.01);
  assert.equal(M.triangleStats(make([[0, 0, 0], [1, 0, 0], [NaN, 1, 0]], [[0, 1, 2]])).finite, false);
});

test('joint loop is found from materials, not from published loops', () => {
  const d = tube({ rings: 6 }), mats = d.T.map((_, i) => (i < 2 * d.N * 2 ? 11 : 20)), m = make(d.P, d.T, mats), j = M.materialJoint(m, M.topology(m), (x) => x === 11, (x) => x === 20);
  assert.equal(j.loops.length, 1); assert.equal(j.broken.length, 0); assert.ok(j.loops[0].every((i) => i >= 2 * d.N && i < 3 * d.N));
});
