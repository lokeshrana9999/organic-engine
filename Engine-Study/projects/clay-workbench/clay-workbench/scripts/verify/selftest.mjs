// Self-test of the measuring library: right on known shapes, and loud on planted defects.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { topology, vertexNormals, len, sub, at } from './lib/mesh.mjs';
import { section, compare } from './lib/section.mjs';
import { raster, silhouette, shadingDifference } from './lib/raster.mjs';
import { triGrid, gap, classify, closestOnTriangle } from './lib/proximity.mjs';
import { geodesic, straightPath } from './lib/geodesic.mjs';
import { make, grid, sphere, merge, syntheticClay } from './lib/shapes.mjs';
import { loopStep, toLimit, coarse } from './lib/loop.mjs';
import { D, s5, heights, restProfile, localBump, wavelength, intervals, centreline, walkCurve, rootCoverage, locate, placeAnchor, attributeErrors } from './lib/measures.mjs';

const T = {}; const t = (n, f) => { T[n] = f; }; const near = (a, b, e, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} vs ${b} +-${e}`);
const ortho = (w, h, H) => ({ type: 'orthographic', position: [0, 0, 5], target: [0, 0, 0], up: [0, 1, 0], orthoHeight: H, width: w, height: h });

t('topology: closed sphere, open grid', () => {
  const s = topology(sphere(12)); assert.deepEqual([s.euler, s.boundaryEdges, s.components, s.failures], [2, 0, 1, 0]);
  const g = topology(grid(4, 3)); assert.deepEqual([g.euler, g.boundaryLoops, g.boundaryEdges, g.failures], [1, 1, 14, 0]);
});
t('topology flags a T-junction', () => assert.equal(topology(make([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0.5, 0, 0], [0, -1, 0], [1, -1, 0]], [[0, 1, 2], [0, 4, 3], [3, 4, 5], [3, 5, 1]])).tJunctions, 1));
t('topology flags non-manifold edge, vertex, flip, duplicate, degenerate, NaN, range', () => {
  const V = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, -1, 0]];
  assert.equal(topology(make(V, [[0, 1, 2], [1, 0, 3], [0, 1, 4]])).nonManifoldEdges, 1);
  assert.equal(topology(make([...V, [2, 2, 2]], [[0, 1, 2], [0, 3, 4]])).nonManifoldVertices, 1);
  assert.equal(topology(make(V, [[0, 1, 2], [0, 1, 4]])).inconsistentOrientation, 1);
  assert.equal(topology(make(V, [[0, 1, 2], [1, 2, 0]])).duplicateTriangles, 1);
  assert.ok(topology(make([[0, 0, 0], [1, 0, 0], [2, 0, 0]], [[0, 1, 2]])).degenerateTriangles === 1);
  assert.ok(topology(make([[NaN, 0, 0], [1, 0, 0], [2, 1, 0]], [[0, 1, 2]])).nonFinite === 1);
  assert.ok(topology(make(V, [[0, 1, 9]])).outOfRange === 1);
});
t('coincident open seam is not a T-junction but is two borders', () => { const a = grid(2, 2), b = grid(2, 2, (x, y) => [x + 1, y, 0]); const r = topology(merge(a, b)); assert.deepEqual([r.tJunctions, r.boundaryLoops, r.components], [0, 2, 2]); });
t('section of a sphere is one closed circle with chord error only', () => {
  const s = section(sphere(64), { point: [0, 0, 0.3], normal: [0.1, 0.2, 1] }); assert.equal(s.chains.length, 1); assert.ok(s.chains[0].closed);
  const d = 0.3 / Math.hypot(0.1, 0.2, 1); for (const p of s.chains[0].points) near(len(p), 1, 0.002); near(s.chains[0].points.reduce((a, p) => Math.max(a, len(p)), 0), 1, 1e-3); assert.ok(d > 0);
});
t('section through vertices exactly stays one open chain', () => { const s = section(grid(8, 8), { point: [0.5, 0, 0], normal: [1, 0, 0] }); assert.equal(s.chains.length, 1); near(len(sub(s.chains[0].points[0], s.chains[0].points.at(-1))), 1, 1e-12); });
t('section compare recovers a known offset and a one-sided spur', () => {
  const pl = { point: [0, 0.31, 0], normal: [0, 1, 0] }, A = section(grid(9, 9), pl), B = section(grid(5, 5, (x, y) => [x, y, 0.01]), pl), r = compare(A, B); near(r.max, 0.01, 1e-12); near(r.p95, 0.01, 1e-12);
  const S = section(merge(grid(9, 9), grid(4, 4, (x, y) => [x, y, 0.2], { x1: 0.02 })), pl), q = compare(S, A); near(q.max, 0.2, 1e-9); near(q.refToTest.max, 0, 1e-9); assert.ok(q.p95 < 0.2);
  assert.equal(compare({ chains: [] }, A).max, Infinity);
});
t('raster area, silhouette shift and vanished component', () => {
  const cam = ortho(400, 300, 3), sq = (dx, s = 1) => grid(2, 2, (x, y) => [s * (x - 0.5) + dx, s * (y - 0.5), 0]);
  const a = raster(sq(0), cam, { ss: 4 }); near(a.id.reduce((x, y) => x + y, 0) / 16, 10000, 60);
  const b = raster(sq(0.03), cam, { ss: 4 }); near(silhouette(a, b).maxPx, 3, 0.3);
  const two = merge(sq(0), grid(1, 1, (x, y) => [1.2 + 0.1 * x, 0.1 * y, 0]));
  assert.ok(silhouette(raster(sq(0), cam), raster(two, cam, { label: f => two.label[f] })).maxPx > 40);
});
t('perspective size and depth order', () => {
  const cam = { type: 'perspective', position: [0, 0, 4], target: [0, 0, 0], up: [0, 1, 0], fovY: 40, width: 600, height: 500 }, m = merge(grid(1, 1, (x, y) => [x - 0.5, y - 0.5, 0]), grid(1, 1, (x, y) => [0.4 * x - 0.2, 0.4 * y - 0.2, 1])), r = raster(m, cam, { label: f => m.label[f] });
  const k = 250 / Math.tan(20 * Math.PI / 180), n = l => r.id.reduce((s, x) => s + (x === l), 0) / 4; near(n(2), (0.4 * k / 3) ** 2, 95 /* one half-pixel per side */); near(n(1) + n(2), (k / 4) ** 2, 200);
});
t('normals and shading: tilt is seen, same tilt is not', () => {
  const cam = ortho(200, 200, 1.5), f = s => { const m = grid(4, 4, (x, y) => [x - 0.5, y - 0.5, s * x]); return raster(m, cam, { attr: vertexNormals(m), ss: 1 }); };
  near(shadingDifference(f(0), f(0), [1, 0, 0.1]).max, 0, 1e-9); const d = shadingDifference(f(0), f(0.1), [1, 0, 0]).p50; near(d, 0, 1e-9); near(shadingDifference(f(0), f(-0.1), [1, 0, 0]).p50, Math.sin(Math.atan(0.1)), 1e-6);
});
t('closest point against brute-force sampling', () => { const a = [0, 0, 0], b = [1, 0, 0.2], c = [0.3, 0.8, -0.1]; for (let s = 0; s < 60; s++) { const p = [Math.sin(s) * 1.5, Math.cos(2 * s) * 1.5, Math.sin(3 * s)]; let m = Infinity; for (let i = 0; i <= 80; i++) for (let j = 0; i + j <= 80; j++) { const u = i / 80, v = j / 80; m = Math.min(m, len(sub(p, [0, 1, 2].map(k => a[k] * (1 - u - v) + b[k] * u + c[k] * v)))); } const h = closestOnTriangle(p, a, b, c), d = len(sub(p, h.q)); assert.ok(d <= m + 1e-12 && m - d < 0.02); } });
t('grid closest equals brute force on a sphere', () => { const m = sphere(20), g = triGrid(m); for (let s = 0; s < 40; s++) { const p = [Math.sin(s) * 1.3, Math.cos(2 * s) * 1.3, Math.sin(5 * s)]; let b = Infinity; for (let f = 0; f < m.indices.length / 3; f++) b = Math.min(b, len(sub(p, closestOnTriangle(p, ...g.tri(f)).q))); near(g.closest(p).distance, b, 1e-12); } });
t('gap classes including crossing sheets', () => {
  const o = { touchTol: 0.002, nearTol: 0.1 }, A = grid(6, 6), S = z => grid(5, 7, (x, y) => [x + 0.05, y - 0.03, z]);
  assert.deepEqual([0.001, 0.05, 0.3].map(z => classify(gap(A, S(z)), o)), ['touching', 'near', 'apart']); near(gap(A, S(0.05)).minGap, 0.05, 1e-12);
  assert.equal(classify(gap(A, grid(1, 1, (x, y) => [0.1 + 0.8 * x, 0.4 + 0.01 * y, 0.3 - 0.6 * y + 0.001 * x])), o), 'penetrating');
});
t('geodesic follows a hairpin instead of jumping its gap', () => {
  const g = 0.1, R = g / 2, Lf = 1, tot = 2 * Lf + Math.PI * R; // flat, half circle, flat
  const m = grid(120, 12, (s, y) => { s *= tot; if (s < Lf) return [s, y, R]; if (s < Lf + Math.PI * R) { const a = (s - Lf) / R; return [Lf + R * Math.sin(a), y, R * Math.cos(a)]; } return [Lf - (s - Lf - Math.PI * R), y, -R]; }, { y1: 0.4 });
  const G = geodesic(m, { steiner: 3 }), r = G.run([{ face: 0, point: at(m.positions, 0) }]), far = 120; near(r.vertex(far), tot, 0.02 * tot); assert.ok(len(sub(at(m.positions, far), at(m.positions, 0))) < 0.11);
  const p = straightPath(m, triGrid(m), { face: 0, point: [0, 0, R] }, { face: 2 * 120 * 6 + 60, point: at(m.positions, 121 * 6 + 30) }, { samples: 30 }); near(p.length, Math.hypot(tot / 4, 0.2), 1e-3);
});
t('12-point Steiner graph over-estimates plane distance by under 0.4 %', () => {
  let s = 5; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32, n = 30, m = grid(n, n, (x, y) => [x + (x > 0 && x < 1 ? 0.25 / n * rnd() : 0), y + (y > 0 && y < 1 ? 0.25 / n * rnd() : 0), 0]), c = 15 * 31 + 15, p = at(m.positions, c), f = Math.floor(m.indices.indexOf(c) / 3), r = geodesic(m, { steiner: 12 }).run([{ face: f, point: p }]);
  let hi = 0, lo = 1; for (let v = 0; v < 961; v++) { const e = len(sub(at(m.positions, v), p)); if (e > 0) { hi = Math.max(hi, r.vertex(v) / e); lo = Math.min(lo, r.vertex(v) / e); } } assert.ok(hi < 1.004 && lo > 1 - 1e-12, `${lo} ${hi}`);
});
t('disconnected sheet is unreachable', () => { const m = merge(grid(4, 4), grid(4, 4, (x, y) => [x, y, 0.01])), r = geodesic(m).run([{ face: 0, point: [0, 0, 0] }]); assert.equal(r.vertex(30), Infinity); assert.ok(r.vertex(24) >= Math.SQRT2 - 1e-9 && r.vertex(24) < Math.SQRT2 * 1.01); });

t('groove recipe: wavelength, intervals and depth from a known profile', () => {
  const r = 0.1, fall = 0.6, n = 128, m = syntheticClay(n, p => -0.03 * s5((r - Math.abs(p[0] - 0.5)) / (r * fall))), h = heights(m), seed = [0.5, 0.4, 0];
  const b = localBump(restProfile(m, { point: [0, 0.4003, 0], normal: [0, 1, 0] }, h, null, seed), seed, 0.2), w = wavelength(b); near(w.lambda, 2 * r * fall, 0.004); near(w.peak, 0.03, 1e-9);
  const i = intervals(b, w.lambda); near(i.maxGap, (1 - 0.2384) / n, 1e-9); /* the section also meets the cell diagonals */ near(i.worst, 0.12 * n / 0.7616, 0.8);
  const coarse = syntheticClay(16, p => -0.03 * s5((r - Math.abs(p[0] - 0.5)) / (r * fall))), c = intervals(localBump(restProfile(coarse, { point: [0, 0.4003, 0], normal: [0, 1, 0] }, heights(coarse), null, seed), seed, 0.2), w.lambda); assert.ok(c.worst < 8, 'coarse mesh must fail');
});
t('turn recipe: arc length and crossings of a rounded corner', () => {
  const m = syntheticClay(64, () => 0), g = triGrid({ positions: m.rest, indices: m.indices }), A = [[0.2, 0.2, 0], [0.7, 0.2, 0], [0.7, 0.8, 0]].map(p => locate(m, g, p)); near(A[1].off, 0, 1e-12);
  for (const a of A) assert.ok(len(sub(placeAnchor(m, a.anchor).point, a.point)) < 1e-9);
  const c = centreline(m, A.map(a => a.anchor), 0.1); assert.equal(c.turns.length, 1); near(Math.abs(c.turns[0].angleDeg), 90, 0.05); near(c.turns[0].arcLength, 0.1 * Math.PI / 2, 1e-4);
  const mid = c.turns[0].points[120]; near(len(sub(mid, [0.6, 0.3, 0])), 0.1, 1e-4); const w = walkCurve(m, c.turns[0].points, heights(m), 0.0005); near(w.length, 0.157, 0.001); assert.ok(w.intervals >= 10 && w.worst >= 6, JSON.stringify(w.worst));
  assert.ok(walkCurve(syntheticClay(8, () => 0), c.turns[0].points, new Float64Array(81), 0.0005).worst < 6);
});
t('root coverage and attributes flag a hole, an overlap and a wrong UV', () => {
  const m = syntheticClay(8, () => 0), fx = { faces: [[0, 1, 2], [0, 2, 3]], material: [1, 2], region: [1, 1], cornerUV: [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]] };
  assert.equal(rootCoverage(m, 2).length, 0); assert.deepEqual(Object.values(attributeErrors(m, fx)).map(x => x.length), [0, 0, 0]);
  const cut = { ...m, faceRoot: m.faceRoot.slice(1), cornerBary: m.cornerBary.slice(9), faceId: m.faceId.slice(1) }; assert.equal(rootCoverage(cut, 2).length, 1);
  m.cornerUV[0] += 1e-6; m.faceMaterial[3] = 9; const e = attributeErrors(m, fx); assert.deepEqual([e.uv.length, e.material.length], [1, 1]);
});
t('Loop limit mask is invariant under Loop subdivision, irregular and border vertices included', () => {
  const V = [[0, 0, 1], [1, 0, 0.2], [0.4, 0.9, 0], [-0.7, 0.8, 0.3], [-1, -0.3, 0], [0.1, -1.1, 0.4], [1.5, 1, 0.3]], m = coarse({ vertices: V, faces: [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 1], [1, 6, 2]], corners: [6] }); let a = m, L = toLimit(m); for (let i = 0; i < 3; i++) { a = loopStep(a); const q = toLimit(a); for (let j = 0; j < V.length * 3; j++) near(q[j], L[j], 1e-14); }
  let b = m; for (let i = 0; i < 7; i++) b = loopStep(b); for (let j = 0; j < V.length * 3; j++) near(b.positions[j], L[j], 1e-3);
});

export function runSelfTest() { const rows = []; for (const [name, f] of Object.entries(T)) { try { f(); rows.push({ name, pass: true }); } catch (e) { rows.push({ name, pass: false, error: e.message.split('\n')[0] }); } } return rows; }
if (import.meta.url === pathToFileURL(process.argv[1]).href) { const r = runSelfTest(); for (const x of r) console.log(x.pass ? 'ok  ' : 'FAIL', x.name, x.error ?? ''); process.exit(r.every(x => x.pass) ? 0 : 1); }
