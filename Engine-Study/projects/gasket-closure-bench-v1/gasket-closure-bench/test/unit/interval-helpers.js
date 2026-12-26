// Small meshes and an independent exact sampler for the interval tests.
// The sampler shares no code with src/inspect: it interpolates on a BigInt grid and
// tests edges against triangles directly.

import { createSnapshot } from '../../src/core/snapshot.js';

export const LINEAR = { type: 'linear' };

/** mesh([{ points, faces, material }], options) -> snapshot. Parts do not share vertices. */
export function mesh(parts, { allowed = [[1, 2]], hinge = [] } = {}) {
  const positions = [], indices = [], materialIds = [];
  for (const { points, faces, material } of parts) {
    const base = positions.length / 3;
    for (const p of points) positions.push(...p);
    for (const [k, f] of faces.entries()) { indices.push(...f.map((v) => v + base)); materialIds.push(Array.isArray(material) ? material[k] : material); }
  }
  const ids = [...new Set([...materialIds, ...allowed.flat(), ...hinge.flat()])].sort();
  return createSnapshot({
    arrays: { positions, indices, materialIds },
    materials: ids.map((id) => ({ id, name: `m${id}`, side: id === 2 ? 'B' : 'A', role: 'band' })),
    allowedPairs: [...allowed.map(([a, b]) => ({ a, b, hinge: false })), ...hinge.map(([a, b]) => ({ a, b, hinge: true }))],
  });
}

export const moved = (points, d) => points.map((p) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
export const triangle = (points, material) => ({ points, faces: [[0, 1, 2]], material });

/** Flat rectangle at height y with nx * nz cells. up: normal +y, otherwise -y. */
export function sheet({ x = [-1, 1], z = [-1, 1], y = 0, nx = 2, nz = 2, up = true, material = 1, height = null }) {
  const points = [], faces = [];
  for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
    const px = x[0] + ((x[1] - x[0]) * i) / nx, pz = z[0] + ((z[1] - z[0]) * k) / nz;
    points.push([px, height ? height(px, pz) : y, pz]);
  }
  const id = (i, k) => i * (nz + 1) + k;
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const a = id(i, k), b = id(i + 1, k), c = id(i + 1, k + 1), d = id(i, k + 1);
    for (const t of [[a, d, c], [a, c, b]]) faces.push(up ? t : [t[0], t[2], t[1]]);
  }
  return { points, faces, material };
}

/** Closed axis-aligned box, normals outward. */
export function box(lo, hi, material) {
  const points = [];
  for (let k = 0; k < 8; k++) points.push([k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]]);
  const quads = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]];
  return { points, faces: quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]), material };
}

/** Every structural promise of a report, checked on any result. */
export function checkTiling(assert, report, t0 = 0, t1 = 1) {
  const s = report.segments;
  assert.equal(s[0].t0, t0);
  assert.equal(s[s.length - 1].t1, t1);
  s.forEach((x, k) => {
    assert.ok(x.t1 > x.t0, 'segments have positive length');
    if (k > 0) { assert.equal(x.t0, s[k - 1].t1, 'no holes'); assert.notEqual(x.state, s[k - 1].state, 'equal neighbours are merged'); }
  });
  for (const e of report.events) {
    assert.ok(e.bracket[0] < e.bracket[1], 'bracket has positive width');
    assert.ok(e.bracket[0] >= t0 && e.bracket[1] <= t1);
    assert.ok(['vertex-face', 'edge-edge'].includes(e.kind));
    assert.equal(e.vertices.length, 4);
  }
}

// --- independent exact sampling --------------------------------------------------

const f64 = new DataView(new ArrayBuffer(8));
function toBig(x, shift) { // x * 2^shift, exact for the magnitudes used in the tests
  f64.setFloat64(0, x);
  const raw = f64.getBigUint64(0), biased = Number((raw >> 52n) & 0x7ffn);
  if (x === 0) return 0n;
  const mantissa = (raw & ((1n << 52n) - 1n)) | (1n << 52n);
  const e = biased - 1075 + shift;
  if (biased === 0 || e < 0) throw new Error('sample grid too coarse');
  return (raw >> 63n ? -1n : 1n) * (mantissa << BigInt(e));
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sign = (x) => (x > 0n ? 1 : x < 0n ? -1 : 0);

// Segment pq against the closed triangle T: 2 strict pierce, 1 touch, 0 apart, null coplanar.
function edgeAgainst(p, q, T) {
  const n = cross(sub(T[1], T[0]), sub(T[2], T[0]));
  const a = sign(dot(n, sub(p, T[0]))), b = sign(dot(n, sub(q, T[0])));
  if (a === 0 && b === 0) return null;
  if (a * b > 0) return 0;
  const s = [0, 1, 2].map((k) => sign(dot(cross(sub(q, p), sub(T[k], p)), sub(T[(k + 1) % 3], p))));
  if (Math.min(...s) < 0 && Math.max(...s) > 0) return 0;
  return a * b < 0 && Math.min(...s.map(Math.abs)) > 0 ? 2 : 1;
}
function coplanarTouch(A, B) {
  const n = cross(sub(A[1], A[0]), sub(A[2], A[0]));
  const k = [0, 1, 2].find((c) => n[c] !== 0n);
  const o = (a, b, c) => { const v = cross(sub(b, a), sub(c, a))[k]; return sign(v); };
  const apart = (P, Q) => { // an edge of P with Q strictly outside
    const s = o(P[0], P[1], P[2]);
    return [0, 1, 2].some((e) => Q.every((q) => o(P[e], P[(e + 1) % 3], q) === -s));
  };
  return !apart(A, B) && !apart(B, A);
}

export class ExactSampler {
  constructor(snapshot0, snapshot1, shift = 80) {
    this.p0 = Array.from(snapshot0.arrays.positions.data, (x) => toBig(x, shift));
    this.p1 = Array.from(snapshot1.arrays.positions.data, (x) => toBig(x, shift));
    this.indices = snapshot0.arrays.indices.data;
  }

  /** 'cross' | 'touch' | 'apart' | 'degenerate' for one pair without shared vertices at u = m / 2^bits. */
  state(i, j, m, bits) {
    const M = BigInt(m), W = (1n << BigInt(bits)) - M;
    const tri = (t) => [0, 1, 2].map((c) => { const v = this.indices[3 * t + c] * 3; return [0, 1, 2].map((k) => this.p0[v + k] * W + this.p1[v + k] * M); });
    const A = tri(i), B = tri(j);
    for (const T of [A, B]) if (cross(sub(T[1], T[0]), sub(T[2], T[0])).every((x) => x === 0n)) return 'degenerate';
    let best = 0, coplanar = 0;
    for (const [P, Q] of [[A, B], [B, A]]) for (let e = 0; e < 3; e++) {
      const r = edgeAgainst(P[e], P[(e + 1) % 3], Q);
      if (r === null) coplanar++;
      else best = Math.max(best, r);
    }
    if (best === 2) return 'cross';
    if (best === 1 || (coplanar === 6 && coplanarTouch(A, B))) return 'touch';
    return 'apart';
  }
}

export function random(seed) { // mulberry32
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
