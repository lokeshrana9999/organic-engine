// Pair classification against a brute-force reference in exact rational
// arithmetic that shares no code path with the fast version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelator, overlapPolygon, polygonArea, REL } from '../../src/inspect/tritri.js';
import { buildMesh } from '../../src/inspect/topology.js';
import { toIntegerGrid } from '../../src/inspect/predicates.js';

// --- reference: clip one triangle by the other as homogeneous integer points [x, y, z, w], w > 0
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const value = (n, o, p) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - dot(n, o) * p[3]; // sign of n.(p-o)
const blend = (p, vp, q, vq) => { const m = [0, 1, 2, 3].map((k) => p[k] * vq - q[k] * vp); return m[3] < 0n ? m.map((x) => -x) : m; };
const same = (p, q) => [0, 1, 2].every((k) => p[k] * q[3] === q[k] * p[3]);
const unique = (l) => l.filter((p, i) => !l.slice(0, i).some((q) => same(p, q)));

function clip(poly, n, o, keepZeroOnly) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], a = value(n, o, p), b = value(n, o, q);
    if (keepZeroOnly ? a === 0n : a >= 0n) out.push(p);
    if ((a > 0n && b < 0n) || (a < 0n && b > 0n)) out.push(blend(p, a, q, b));
  }
  return unique(out);
}
function reference(A, B) {
  const n1 = cross(sub(A[1], A[0]), sub(A[2], A[0])), n2 = cross(sub(B[1], B[0]), sub(B[2], B[0]));
  const s2 = B.map((p) => dot(n1, sub(p, A[0]))), s1 = A.map((p) => dot(n2, sub(p, B[0])));
  let part = clip(B.map((p) => [...p, 1n]), n1, A[0], true);
  for (let k = 0; k < 3 && part.length; k++) part = clip(part, cross(n1, sub(A[(k + 1) % 3], A[k])), A[k], false);
  if (!part.length) return REL.DISJOINT;
  if (part.length === 1) return REL.POINT;
  const [p, q] = part, u = [0, 1, 2].map((k) => q[k] * p[3] - p[k] * q[3]);
  const wide = part.slice(2).some((r) => cross(u, [0, 1, 2].map((k) => r[k] * p[3] - p[k] * r[3])).some((x) => x !== 0n));
  if (wide) return REL.AREA;
  const both = (s) => s.some((x) => x > 0n) && s.some((x) => x < 0n);
  return both(s1) && both(s2) ? REL.CROSS : REL.SEGMENT;
}

function relateBoth(points, tri = [0, 1, 2, 3, 4, 5]) {
  const mesh = buildMesh({ arrays: { positions: { data: Float64Array.from(points.flat()) }, indices: { data: Uint32Array.from(tri) }, materialIds: { data: new Uint32Array(2) } } });
  if (mesh.degenerate.length) return null;
  const { relate, R } = createRelator(mesh);
  return { ab: relate(0, 1), ba: relate(1, 0), mesh, relate, R };
}

function seeded(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function run(name, count, point, slivers = false) {
  test(name, () => {
    const rnd = seeded(20240611), seen = [0, 0, 0, 0, 0];
    for (let i = 0; i < count; i++) {
      const pts = point(rnd, i), got = relateBoth(pts);
      if (!got) continue;
      const g = toIntegerGrid(pts).points, want = reference(g.slice(0, 3), g.slice(3));
      assert.equal(got.ab, want, `case ${i}: ${JSON.stringify(pts)}`);
      assert.equal(got.ba, want, `case ${i} swapped: ${JSON.stringify(pts)}`);
      if (want === REL.AREA) { got.relate(0, 1); 
        // A last-bit sliver may lose its area to rounding. The relation itself stays exact.
        const area = polygonArea(overlapPolygon(got.mesh, 0, 1, got.R));
        assert.ok(slivers ? area >= 0 : area > 0, `case ${i}`);
      }
      seen[want]++;
    }
    return seen;
  });
}
const small = (rnd, n) => Math.floor(rnd() * n);
run('small integer coordinates hit every kind of tangency', 30000, (r) => Array.from({ length: 6 }, () => [small(r, 4), small(r, 4), small(r, 3)]));
run('coplanar pairs on a skew plane', 12000, (r) => Array.from({ length: 6 }, () => { const a = small(r, 5), b = small(r, 5); return [a, b, a + 2 * b]; }));
run('coordinates that are not exactly representable decimals', 8000, (r) => Array.from({ length: 6 }, () => [0.1 * small(r, 4), 0.3 * small(r, 4), 0.7 * small(r, 2)]), true);
run('nearly coplanar pairs with last-bit noise', 8000, (r) => Array.from({ length: 6 }, () => { const x = small(r, 5) / 7, y = small(r, 5) / 7; return [x, y, 0.3 * x + 0.1 * y]; }));
run('generic triangles', 4000, (r) => Array.from({ length: 6 }, () => [r(), r(), r()]));

test('the random families really contain all outcomes', () => {
  const rnd = seeded(5), seen = new Set();
  for (let i = 0; i < 4000; i++) { const g = relateBoth(Array.from({ length: 6 }, () => [small(rnd, 4), small(rnd, 4), small(rnd, 3)])); if (g) seen.add(g.ab); }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
});
