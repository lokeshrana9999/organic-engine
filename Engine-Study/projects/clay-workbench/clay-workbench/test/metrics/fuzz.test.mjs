/** Seeded randomised comparisons against slow, independent implementations, plus purity and input-type checks. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/metrics/index.js';
import { triangleDistance2 } from '../../src/metrics/contact.js';
import { grid, join, sphere, move, rng, ortho, persp, mesh } from './shapes.mjs';

const soup = (r, n, size, c) => mesh(Array.from({ length: 3 * n }, (_, i) => { const t = Math.floor(i / 3); return c.map((x, k) => x + rand(t, k) + (r() - 0.5) * size); }), Array.from({ length: n }, (_, i) => [3 * i, 3 * i + 1, 3 * i + 2]));
const rand = (t, k) => ((Math.sin(t * 12.9898 + k * 78.233) * 43758.5453) % 1);
const tri = (m, f) => Float64Array.from({ length: 9 }, (_, k) => m.positions[3 * m.indices[3 * f + Math.floor(k / 3)] + k % 3]);

/** Does an edge of s pierce the interior of t? Independent of the interval method used by the library. */
function pierces(s, t) {
  const sub = (a, i, b, j) => [0, 1, 2].map((k) => a[i + k] - b[j + k]), cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const e1 = sub(t, 3, t, 0), e2 = sub(t, 6, t, 0);
  for (let i = 0; i < 9; i += 3) {
    const d = sub(s, (i + 3) % 9, s, i), h = cr(d, e2), a = dt(e1, h), q0 = sub(s, i, t, 0), u = dt(q0, h) / a, q = cr(q0, e1), v = dt(d, q) / a, w = dt(e2, q) / a;
    if (u >= 0 && v >= 0 && u + v <= 1 && w >= 0 && w <= 1) return true;
  }
  return false;
}

test('contact: crossing pairs and minimum distance agree with brute force on triangle soups', () => {
  let crossed = 0, apart = 0;
  for (let seed = 0; seed < 60; seed++) {
    const r = rng(seed), a = soup(r, 25, 0.5, [0, 0, 0]), b = soup(r, 25, 0.5, [seed % 3, 0.1, 0.2]), m = join(a, b), out = new Float64Array(6);
    let pairs = 0, best = Infinity;
    for (let i = 0; i < 25; i++) for (let j = 0; j < 25; j++) {
      const s = tri(a, i), t = tri(b, j);
      if (pierces(s, t) || pierces(t, s)) pairs++;
      best = Math.min(best, triangleDistance2(s, 0, t, 0, out));
    }
    const [p] = M.contactProbe(m, [{ a: 0, b: 1 }], { labels: m.labels }).pairs;
    assert.equal(p.crossings, pairs, `seed ${seed}`);
    if (pairs) { crossed++; assert.ok(p.minGap <= 0); } else {
      apart++;
      assert.ok(p.minGap >= Math.sqrt(best) - 1e-12 && p.minGap <= Math.sqrt(best) + p.gapError + 1e-12, `seed ${seed}`);
    }
  }
  assert.ok(crossed > 10 && apart > 10);
});

test('triangle distance agrees with dense sampling', () => {
  const r = rng(9), out = new Float64Array(6), N = 24;
  for (let n = 0; n < 40; n++) {
    const a = Float64Array.from({ length: 9 }, () => r()), b = Float64Array.from({ length: 9 }, (_, i) => r() + (i % 3 === 2 ? 1.1 : 0));
    const d = Math.sqrt(triangleDistance2(a, 0, b, 0, out)), T = M.createTriangleIndex({ positions: b, indices: [0, 1, 2] });
    let s = Infinity;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N - i; j++) s = Math.min(s, T.closest([0, 1, 2].map((k) => (a[k] * (N - i - j) + a[3 + k] * i + a[6 + k] * j) / N)).distance);
    assert.ok(d <= s + 1e-12 && d > s - 0.06);
    assert.ok(Math.abs(Math.hypot(out[0] - out[3], out[1] - out[4], out[2] - out[5]) - d) < 1e-12);
  }
});

test('wrapping around a border while resting on the sheet is touching, even with rounding noise', () => {
  for (const eps of [0, 1e-15, -1e-15]) {
    // Lies on the sheet, runs past its border and curls back 0.05 below it.
    const curl = grid(40, 4, [0, 1.2], [0.2, 0.8], (t, y) => {
      if (t < 0.6) return [0.5 + t, y, eps];
      const a = Math.min(Math.PI, (t - 0.6) / 0.025), rest = Math.max(0, t - 0.6 - Math.PI * 0.025);
      return [1.1 + 0.025 * Math.sin(a) - rest, y, -0.025 + 0.025 * Math.cos(a) + eps];
    });
    const m = join(grid(8, 8), curl), [p] = M.contactProbe(m, [{ a: 0, b: 1 }], { labels: m.labels }).pairs;
    assert.equal(p.class, 'touching', `eps ${eps}: ${p.minGap}`);
  }
});

test('section: every crossed face contributes exactly once, on random and on vertex-aligned planes', () => {
  const m = join(sphere(3), grid(12, 12, [-1, 1], [-1, 1], (x, y) => [x, y, 0.2 * Math.sin(4 * x * y)])), r = rng(4), P = m.positions, I = m.indices;
  for (let n = 0; n < 60; n++) {
    const v = (k) => { const i = 3 * Math.floor(r() * P.length / 3); return Array.from(P.slice(i, i + 3)); };
    const point = n % 2 ? v() : [r() - 0.5, r() - 0.5, r() - 0.5];
    const normal = n % 4 === 1 ? [0, 0, 1] : [r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...normal);
    const s = M.sectionMesh(m, { point, normal }), faces = s.polylines.flatMap((p) => Array.from(p.faces));
    assert.equal(new Set(faces).size, faces.length); assert.equal(s.segmentCount, faces.length);
    let expected = 0, strict = 0;
    for (let f = 0; f < I.length / 3; f++) {
      const d = [0, 1, 2].map((k) => { const o = 3 * I[3 * f + k]; return (P[o] - point[0]) * (normal[0] / l) + (P[o + 1] - point[1]) * (normal[1] / l) + (P[o + 2] - point[2]) * (normal[2] / l); });
      if (Math.max(...d) >= 0 && Math.min(...d) < 0) expected++;
      if (Math.max(...d) > 1e-12 && Math.min(...d) < -1e-12) strict++;
    }
    assert.ok(faces.length <= expected && faces.length >= strict);
    for (const p of s.polylines) {
      const labels = new Set(Array.from(p.faces, (f) => m.labels[f]));
      assert.equal(labels.size, 1);
      if (labels.has(0)) assert.ok(p.closed); // the sphere has no border to end on
    }
  }
});

test('inputs are not modified, results repeat exactly, ordinary arrays work', () => {
  const a = join(sphere(2), move(grid(6, 6), [0, 0, 1.02])), before = JSON.stringify([Array.from(a.positions), Array.from(a.indices)]);
  const plain = { positions: Array.from(a.positions), indices: Array.from(a.indices), labels: Array.from(a.labels) }, c = persp();
  const run = (m) => JSON.stringify([
    M.sectionMesh(m, { point: [0, 0.2, 0], normal: [0, 1, 0.1] }).polylines.map((p) => [Array.from(p.points), Array.from(p.faces)]), M.topologyReport(m),
    M.silhouetteDeviation(m, { positions: m.positions, indices: m.indices.slice(3) }, c, { labelsRef: m.labels, labelsTest: m.labels.slice(1) }),
    M.contactProbe(m, [{ a: 0, b: 1 }], { labels: m.labels }), M.compareBranchOrder(m, m, c, { labelsRef: m.labels, labelsTest: m.labels }),
  ]);
  const first = run(a);
  M.silhouetteDeviation(sphere(1), sphere(3), ortho({ width: 300, height: 300 })); // dirty the scratch buffers
  assert.equal(run(a), first); assert.equal(run(plain), first);
  assert.equal(JSON.stringify([Array.from(a.positions), Array.from(a.indices)]), before);
});
