import test from 'node:test';
import assert from 'node:assert/strict';
import { build, defaultFixture, defaultRequest, heartFixture } from '../src/core/index.js';
import { sameArray } from './helpers.js';

const NONE = 0xffffffff, DEG = 180 / Math.PI;
const veinsOnly = (fixture, patch = {}, params = {}) => {
  const r = defaultRequest(fixture), veins = r.layers.find((l) => l.type === 'veins');
  r.layers = [{ ...veins, ...patch, params: { ...veins.params, ...params } }]; r.checks = { selfIntersection: false };
  return r;
};

/**
 * Slope that leaks out of the veins: at points inside the triangles beside a vein, but outside every
 * footprint, the angle between the interpolated normal and the exact one, weighted by area. The exact
 * normals come from the core itself, evaluated at those points as extra vertices.
 */
function leak(request, fixture) {
  const result = build(request, fixture), { addresses: A, indices: I, normals: N, rest: X, layerHeights: { veins: H } } = result.mesh, n = H.length;
  const weights = [[0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6], [0.45, 0.45, 0.1], [0.45, 0.1, 0.45], [0.1, 0.45, 0.45], [1 / 3, 1 / 3, 1 / 3]], extra = [], from = [];
  for (let t = 0; t < I.length; t += 3) {
    const q = [I[t], I[t + 1], I[t + 2]];
    if (q.every((p) => H[p] === 0) || q.some((p) => A[2 * p] < 0 || A[2 * p] > 0.985)) continue;
    for (const w of weights) { extra.push(w.reduce((s, a, k) => s + a * A[2 * q[k]], 0), w.reduce((s, a, k) => s + a * A[2 * q[k] + 1], 0)); from.push([q, w]); }
  }
  const addresses = Float64Array.from([...A, ...extra]);
  const exact = build(request, fixture, { previous: { mesh: { ...result.mesh, addresses, parentage: new Uint32Array(addresses.length).fill(NONE) }, networks: result.networks }, freeze: true });
  const E = exact.mesh.normals, all = [];
  from.forEach(([q, w], k) => {
    const i = n + k;
    if (Math.abs(exact.mesh.layerHeights.veins[i]) > 1e-9) return;
    const v = [0, 1, 2].map((c) => w.reduce((s, a, j) => s + a * N[3 * q[j] + c], 0)), dot = v[0] * E[3 * i] + v[1] * E[3 * i + 1] + v[2] * E[3 * i + 2];
    const [a, b, c] = q.map((p) => 2 * p);
    all.push([Math.acos(Math.min(1, dot / Math.hypot(...v))) * DEG, (X[b] - X[a]) * (X[c + 1] - X[a + 1]) - (X[b + 1] - X[a + 1]) * (X[c] - X[a])]);
  });
  all.sort((a, b) => a[0] - b[0]);
  const total = all.reduce((s, a) => s + a[1], 0);
  let sum = 0;
  return all.find((a) => (sum += a[1]) >= 0.95 * total)[0];
}

test('vein feet are mesh edges: no slope leaks out of the veins (it was 9 degrees and looked like teeth)', () => {
  const ovate = defaultFixture(), heart = heartFixture();
  for (const [name, r, f] of [['junction example', veinsOnly(ovate, { strength: 0.8 }, { count: 5, width: 2.4 }), ovate], ['ovate', veinsOnly(ovate), ovate], ['heart', veinsOnly(heart), heart]]) {
    const angle = leak(r, f);
    assert.ok(angle < 0.5, `${name}: 95 % of the leaf beside the veins is within ${angle.toFixed(2)} degrees`);
  }
});

test('fitting to the feet does not depend on the vein height, and fitted vertices claim no parents', () => {
  const f = defaultFixture(), low = build(veinsOnly(f, { strength: 0.1 }), f).mesh, high = build(veinsOnly(f, { strength: 0.9 }), f).mesh;
  sameArray(low.addresses, high.addresses, 'addresses'); sameArray(low.indices, high.indices, 'indices');
  let roots = 0;
  for (let i = 0; i < low.parentage.length; i += 2) {
    const p = low.parentage[i], q = low.parentage[i + 1];
    assert.equal(p === NONE, q === NONE);
    if (p === NONE) { roots++; continue; }
    if (low.addresses[2 * p] < 1 && low.addresses[2 * q] < 1) assert.equal(low.addresses[i + 1], (low.addresses[2 * p + 1] + low.addresses[2 * q + 1]) / 2);
  }
  assert.ok(roots > 1000);
});
