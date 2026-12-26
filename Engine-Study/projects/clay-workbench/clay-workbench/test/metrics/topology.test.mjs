import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topologyReport } from '../../src/metrics/index.js';
import { grid, join, sphere, mesh, flip, move } from './shapes.mjs';

const names = (r) => r.failures.map((f) => f.name);

test('sphere, disc and annulus: euler, loops, orientation', () => {
  const s = topologyReport(sphere(3));
  assert.deepEqual([s.euler, s.components, s.boundaryEdges, s.boundaryLoops, s.ok], [2, 1, 0, 0, true]);
  const d = topologyReport(grid(4, 3));
  assert.deepEqual([d.euler, d.boundaryEdges, d.boundaryLoops, d.ok], [1, 14, 1, true]);
  assert.ok(d.loops[0].closed && d.loops[0].vertices.length === 14);
  // Surface on the left: the outer loop of a +Z disc runs counter-clockwise.
  const g = grid(4, 3), v = d.loops[0].vertices;
  let area = 0;
  for (let i = 0; i < v.length; i++) { const a = 3 * v[i], b = 3 * v[(i + 1) % v.length]; area += g.positions[a] * g.positions[b + 1] - g.positions[b] * g.positions[a + 1]; }
  assert.ok(Math.abs(area / 2 - 1) < 1e-12);
  const hole = grid(3, 3); hole.indices = hole.indices.filter((_, i) => i < 24 || i >= 30);
  const h = topologyReport(hole);
  assert.deepEqual([h.euler, h.boundaryLoops, h.ok], [0, 2, true]);
  const two = topologyReport(join(grid(2, 2), sphere(1)));
  assert.deepEqual([two.components, two.euler, two.ok], [2, 3, true]);
});

test('non-manifold edge, bow-tie vertex, flipped, duplicate and degenerate triangles', () => {
  const fin = topologyReport(mesh([[0, 0, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1]], [[0, 2, 1], [0, 1, 3], [0, 1, 4]]));
  assert.deepEqual([fin.nonManifoldEdges, fin.witnesses.nonManifoldEdges[0].edge], [1, [0, 1]]);
  assert.equal(fin.ok, false);
  const bow = topologyReport(mesh([[0, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 0, 0], [-1, -1, 0]], [[0, 1, 2], [0, 3, 4]]));
  assert.deepEqual([bow.nonManifoldVertices, bow.witnesses.nonManifoldVertices[0].vertex, bow.boundaryLoops], [1, 0, 2]);
  const g = grid(2, 1), f = g.indices.slice(); [f[0], f[1]] = [f[1], f[0]];
  assert.ok(topologyReport({ positions: g.positions, indices: f }).inconsistentOrientation > 0);
  const dup = topologyReport({ positions: g.positions, indices: Uint32Array.from([...g.indices, g.indices[1], g.indices[2], g.indices[0]]) });
  assert.equal(dup.duplicateTriangles, 1); assert.ok(names(dup).includes('nonManifoldEdges'));
  const deg = topologyReport(mesh([[0, 0, 0], [1, 0, 0], [2, 0, 0], [0, 1, 0]], [[0, 1, 2], [0, 1, 1], [0, 2, 3]]));
  assert.equal(deg.degenerateTriangles, 2);
  const bad = topologyReport({ positions: Float64Array.from([0, 0, 0, 1, 0, 0, NaN, 0, 0]), indices: Uint32Array.from([0, 1, 9, 0, 1, 2]) });
  assert.deepEqual([bad.invalidTriangles, bad.nonFiniteVertices, bad.ok], [1, 1, false]);
});

test('T-junction: exact, off-chord and multi-vertex; both sides connected', () => {
  // Left: one big triangle pair with edge (1,2). Right: the same edge split at 6 (and 7).
  const make = (mids) => {
    const P = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [2, 0, 0], [2, 1, 0], ...mids], T = [[0, 1, 2], [0, 2, 3]];
    const chain = [1, ...mids.map((_, i) => 6 + i), 2];
    for (let i = 0; i + 1 < chain.length; i++) T.push([chain[i], 4, chain[i + 1]]);
    T.push([4, 5, 2]);
    return mesh(P, T);
  };
  for (const [mids, n] of [[[[1, 0.5, 0]], 1], [[[1, 0.5, 0.03]], 1], [[[1, 0.25, 0.01], [1, 0.5, 0.02], [1, 0.75, 0.01]], 3]]) {
    const r = topologyReport(make(mids));
    assert.equal(r.tJunctions, n); assert.deepEqual(r.witnesses.tJunctions[0].edge.slice().sort(), [1, 2]);
    // By index the crack also splits the fans at its two ends.
    assert.deepEqual(names(r), ['nonManifoldVertices', 'tJunctions']);
  }
});

test('T-junction in a refined grid with a hanging row; clean grid and thin strips are not flagged', () => {
  // Lower half n columns, upper half 2n, sharing only the even vertices of the middle row.
  const n = 8, P = [], T = [], id = new Map();
  const v = (x, y) => { const k = `${x},${y}`; if (!id.has(k)) id.set(k, P.push([x / (2 * n), y / 4, 0]) - 1); return id.get(k); };
  const quad = (a, b, c, d) => T.push([a, b, c], [a, c, d]);
  for (let i = 0; i < n; i++) quad(v(2 * i, 0), v(2 * i + 2, 0), v(2 * i + 2, 1), v(2 * i, 1));
  for (let i = 0; i < 2 * n; i++) quad(v(i, 1), v(i + 1, 1), v(i + 1, 2), v(i, 2));
  assert.equal(topologyReport(mesh(P, T)).tJunctions, n);
  assert.equal(topologyReport(grid(16, 4)).tJunctions, 0);
  assert.equal(topologyReport(grid(6, 1, [0, 1], [0, 0.002])).tJunctions, 0);
  assert.equal(topologyReport(mesh([[0, 0, 0], [1, 0, 0], [0.5, 0.01, 0]], [[0, 1, 2]])).tJunctions, 0);
});

test('open seam: coincident borders are reported, declared hanging vertices are not failures', () => {
  // A tube whose seam is split 4 times on one side and 8 on the other, joined along the back.
  const tube = (n, a0, a1) => grid(12, n, [a0, a1], [0, 1], (a, y) => [Math.cos(a), y, Math.sin(a)]);
  const same = tube(4, 0, 2 * Math.PI), ends = same.positions; // snap the seam to identical coordinates
  for (let j = 0; j <= 4; j++) for (let k = 0; k < 3; k++) ends[3 * (j * 13 + 12) + k] = ends[3 * j * 13 + k];
  const r = topologyReport(same);
  assert.deepEqual([r.coincidentBorders.edges, r.coincidentBorders.undeclared, r.tJunctions, r.ok], [8, 8, 0, true]);
  // Same tube, but one seam side gets extra vertices.
  const P = Array.from({ length: 65 }, (_, i) => Array.from(ends.slice(3 * i, 3 * i + 3))), T = [];
  for (let i = 0; i < same.indices.length; i += 3) T.push(Array.from(same.indices.slice(i, i + 3)));
  const left = [0], prot = [];
  for (let j = 0; j < 4; j++) {
    const a = j * 13, b = a + 13, m = P.push([P[a][0], (P[a][1] + P[b][1]) / 2, P[a][2]]) - 1;
    const t = T.findIndex((q) => q.includes(a) && q.includes(b)), c = T[t].find((x) => x !== a && x !== b), i = T[t].indexOf(a);
    const next = T[t][(i + 1) % 3] === b;
    T[t] = next ? [a, m, c] : [m, a, c]; T.push(next ? [m, b, c] : [b, m, c]);
    left.push(m, b); prot.push(a, m, m, b, j * 13 + 12, b + 12);
  }
  const u = topologyReport(mesh(P, T));
  assert.equal(u.tJunctions, 4); assert.equal(u.ok, false);
  for (const o of [{ protectedEdges: prot }, { declaredBorders: prot }]) {
    const d = topologyReport({ ...mesh(P, T), ...o });
    assert.deepEqual([d.tJunctions, d.coincidentBorders.declaredHanging, d.ok], [0, 4, true]);
  }
});

test('protection does not excuse a real crack, and missing protected edges fail', () => {
  const m = mesh([[0, 0, 0], [1, 0, 0], [1, 1, 0], [2, 0, 0], [1, 0.5, 0]], [[0, 1, 2], [1, 3, 4], [4, 3, 2]]);
  assert.equal(topologyReport({ ...m, protectedEdges: [1, 2, 1, 4, 4, 2] }).tJunctions, 1);
  const r = topologyReport({ ...grid(2, 2), protectedEdges: [0, 1, 0, 8] });
  assert.equal(r.missingProtectedEdges, 1); assert.deepEqual(r.witnesses.missingProtectedEdges[0].edge, [0, 8]);
});

test('sheets that touch but share no index are separate components without failures', () => {
  const r = topologyReport(join(grid(2, 2), grid(3, 3)));
  assert.deepEqual([r.components, r.tJunctions, r.ok], [2, 0, true]);
  assert.equal(topologyReport(flip(move(sphere(2), [1, 2, 3]))).ok, true);
});

test('high-valence apex', () => {
  const n = 5000, P = [[0, 0, 0]], T = [];
  for (let i = 0; i < n; i++) { P.push([Math.cos(i / n * 2 * Math.PI), Math.sin(i / n * 2 * Math.PI), 0]); T.push([0, i + 1, (i + 1) % n + 1]); }
  const r = topologyReport(mesh(P, T));
  assert.deepEqual([r.euler, r.boundaryEdges, r.ok], [1, n, true]);
});
