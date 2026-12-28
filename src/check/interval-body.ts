// The checker's own view of a mesh in motion: seams welded, zero-area seam triangles
// dropped, and the result split into connected bodies.

import type { CheckSubject } from '../contract/types.ts';
import { unionFind } from './prepare.ts';

export type Point = [number, number, number];

export interface Body {
  closed: boolean;
  /** Welded vertex ids, one for each vertex the body uses. */
  vertices: number[];
  /** Triangle ids of the welded mesh. */
  triangles: number[];
}

export interface MovingMesh {
  /** Welded positions at both ends. Every vertex moves on the straight line between them. */
  p0: Float64Array;
  p1: Float64Array;
  indices: Uint32Array;
  /** Part of each triangle, and the triangle it was in the subject's mesh. */
  part: Uint16Array;
  source: Uint32Array;
  bodyOf: Uint32Array;
  bodies: Body[];
  /** Largest distance between two vertices that are declared to be one point, mm. */
  seamGap: number;
}

export function lerp(a: number, b: number, u: number): number {
  return u === 0 ? a : u === 1 ? b : (1 - u) * a + u * b;
}

export function pointAt(p0: Float64Array, p1: Float64Array, v: number, u: number): Point {
  const o = 3 * v;
  return [lerp(p0[o], p1[o], u), lerp(p0[o + 1], p1[o + 1], u), lerp(p0[o + 2], p1[o + 2], u)];
}

/** Both subjects must already have been compared: only their positions may differ. */
export function buildMovingMesh(from: CheckSubject, to: CheckSubject): MovingMesh {
  const mesh = from.mesh;
  const a = mesh.positions, b = to.mesh.positions;
  const nv = a.length / 3;

  // Weld by the declared point id, not by position: parts that merely touch must stay apart.
  const slot = new Map<number, number>();
  const weld = new Uint32Array(nv);
  const first: number[] = [];
  let seamGap = 0;
  for (let v = 0; v < nv; v++) {
    const id = mesh.pointId[v];
    let w = slot.get(id);
    if (w === undefined) { w = first.length; slot.set(id, w); first.push(v); }
    weld[v] = w;
    const f = 3 * first[w], o = 3 * v;
    for (const p of [a, b]) seamGap = Math.max(seamGap, Math.hypot(p[o] - p[f], p[o + 1] - p[f + 1], p[o + 2] - p[f + 2]));
  }
  const p0 = new Float64Array(3 * first.length), p1 = new Float64Array(3 * first.length);
  first.forEach((v, w) => { for (let k = 0; k < 3; k++) { p0[3 * w + k] = a[3 * v + k]; p1[3 * w + k] = b[3 * v + k]; } });

  // A triangle with two corners on one point (the pole of a chart) has no surface at any time.
  const indices: number[] = [], part: number[] = [], source: number[] = [];
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const x = weld[mesh.indices[3 * t]], y = weld[mesh.indices[3 * t + 1]], z = weld[mesh.indices[3 * t + 2]];
    if (x === y || y === z || z === x) continue;
    indices.push(x, y, z);
    part.push(mesh.trianglePart[t]);
    source.push(t);
  }
  const { bodyOf, bodies } = splitBodies(indices, first.length);
  return { p0, p1, indices: Uint32Array.from(indices), part: Uint16Array.from(part), source: Uint32Array.from(source), bodyOf, bodies, seamGap };
}

function splitBodies(indices: number[], nv: number): { bodyOf: Uint32Array; bodies: Body[] } {
  const { find, join } = unionFind(nv);
  for (let i = 0; i < indices.length; i += 3) {
    join(indices[i], indices[i + 1]);
    join(indices[i], indices[i + 2]);
  }
  const label = new Map<number, number>();
  const bodies: Body[] = [];
  const bodyOf = new Uint32Array(indices.length / 3);
  const seen = new Uint8Array(nv);
  // Uses of each directed edge. A closed, consistently wound surface uses every one once each way.
  const uses = new Map<number, number>();
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i], w = indices[i % 3 === 2 ? i - 2 : i + 1];
    uses.set(v * nv + w, (uses.get(v * nv + w) ?? 0) + 1);
  }
  for (let t = 0; t < bodyOf.length; t++) {
    const r = find(indices[3 * t]);
    let c = label.get(r);
    if (c === undefined) { c = bodies.length; label.set(r, c); bodies.push({ closed: true, vertices: [], triangles: [] }); }
    bodyOf[t] = c;
    const body = bodies[c];
    body.triangles.push(t);
    for (let k = 0; k < 3; k++) {
      const v = indices[3 * t + k], w = indices[3 * t + (k + 1) % 3];
      if (!seen[v]) { seen[v] = 1; body.vertices.push(v); }
      if (uses.get(v * nv + w) !== 1 || uses.get(w * nv + v) !== 1) body.closed = false;
    }
  }
  return { bodyOf, bodies };
}

/** Triangles on each side of an undirected edge. Built on first use: only touching neighbours ask. */
export function edgeLookup(indices: Uint32Array, nv: number): (v: number, w: number) => number[] {
  let map: Map<number, number[]> | undefined;
  const key = (v: number, w: number) => Math.min(v, w) * nv + Math.max(v, w);
  return (v, w) => {
    if (!map) {
      map = new Map();
      for (let i = 0; i < indices.length; i++) {
        const k = key(indices[i], indices[i % 3 === 2 ? i - 2 : i + 1]);
        const list = map.get(k);
        if (list) list.push((i - (i % 3)) / 3); else map.set(k, [(i - (i % 3)) / 3]);
      }
    }
    return map.get(key(v, w)) ?? [];
  };
}

/** How many times the given triangles wrap around p: 1 inside a closed body, 0 outside. */
export function winding(p: Point, triangles: readonly number[], corner: (t: number, k: number) => Point): number {
  let sum = 0;
  for (const t of triangles) {
    const A = corner(t, 0), B = corner(t, 1), C = corner(t, 2);
    const ax = A[0] - p[0], ay = A[1] - p[1], az = A[2] - p[2];
    const bx = B[0] - p[0], by = B[1] - p[1], bz = B[2] - p[2];
    const cx = C[0] - p[0], cy = C[1] - p[1], cz = C[2] - p[2];
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const det = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    sum += Math.atan2(det, den);
  }
  return sum / (2 * Math.PI);
}

/** Six times the signed volume. Negative for the wall of a cavity, which faces inwards. */
export function signedVolume(triangles: readonly number[], corner: (t: number, k: number) => Point): number {
  const o = corner(triangles[0], 0);
  let sum = 0;
  for (const t of triangles) {
    const [a, b, c] = [0, 1, 2].map((k) => { const x = corner(t, k); return [x[0] - o[0], x[1] - o[1], x[2] - o[2]]; });
    sum += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sum;
}

/** From how many of its own sizes away a cluster of triangles counts as one, how far off a whole number the sum may then be, and how many triangles are not split further. */
const FAR_OFF = 5, SURELY = 0.1, FEW = 8;
/**
 * The same number as `winding` rounded, for a surface that is asked about at many places: triangles far off are taken together. Where
 * that leaves the sum off a whole number, every triangle counts by itself.
 */
export function windingsOf(triangles: readonly number[], corner: (t: number, k: number) => Point): (p: Point) => number {
  const n = triangles.length, at = new Float64Array(9 * n), order = Uint32Array.from({ length: n }, (_, i) => i);
  triangles.forEach((t, i) => { for (let k = 0; k < 3; k++) { const c = corner(t, k); for (let d = 0; d < 3; d++) at[9 * i + 3 * k + d] = c[d]; } });
  const middle = (i: number, d: number): number => (at[9 * i + d] + at[9 * i + 3 + d] + at[9 * i + 6 + d]) / 3;
  interface Cluster { from: number; to: number; c: Point; area: Point; reach: number; parts?: [Cluster, Cluster] }
  const build = (from: number, to: number): Cluster => {
    const area: [number, number, number] = [0, 0, 0], c: [number, number, number] = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let whole = 0;
    for (let q = from; q < to; q++) {
      const i = order[q], o = 9 * i, u = [0, 1, 2].map((d) => at[o + 3 + d] - at[o + d]), v = [0, 1, 2].map((d) => at[o + 6 + d] - at[o + d]), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(x[0], x[1], x[2]) / 2;
      whole += size;
      for (let d = 0; d < 3; d++) { const m = middle(i, d); area[d] += x[d] / 2; c[d] += size * m; lo[d] = Math.min(lo[d], m); hi[d] = Math.max(hi[d], m); }
    }
    for (let d = 0; d < 3; d++) c[d] = whole > 0 ? c[d] / whole : (lo[d] + hi[d]) / 2;
    let reach = 0;
    for (let q = from; q < to; q++) for (let k = 0; k < 3; k++) { const o = 9 * order[q] + 3 * k; reach = Math.max(reach, Math.hypot(at[o] - c[0], at[o + 1] - c[1], at[o + 2] - c[2])); }
    if (to - from <= FEW) return { from, to, c, area, reach };
    const d = [0, 1, 2].reduce((a, b) => (hi[b] - lo[b] > hi[a] - lo[a] ? b : a)), half = (from + to) >> 1;
    order.subarray(from, to).sort((i, j) => middle(i, d) - middle(j, d) || i - j);
    return { from, to, c, area, reach, parts: [build(from, half), build(half, to)] };
  };
  const root = build(0, n);
  return (p) => {
    let sum = 0;
    const open = [root];
    for (let x = open.pop(); x; x = open.pop()) {
      const a = x.c[0] - p[0], b = x.c[1] - p[1], c = x.c[2] - p[2], far = Math.sqrt(a * a + b * b + c * c);
      if (far > FAR_OFF * x.reach) sum += (x.area[0] * a + x.area[1] * b + x.area[2] * c) / (4 * Math.PI * far * far * far);
      else if (x.parts) open.push(x.parts[0], x.parts[1]);
      else for (let q = x.from; q < x.to; q++) sum += winding(p, [0], (_, k) => { const o = 9 * order[q] + 3 * k; return [at[o], at[o + 1], at[o + 2]]; });
    }
    return Math.round(Math.abs(sum - Math.round(sum)) <= SURELY ? sum : winding(p, triangles, corner));
  };
}
