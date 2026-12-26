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
