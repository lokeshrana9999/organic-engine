import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { makeTube, makeBulk } from 'file:///E:/projects/personal/engine/src/carriers/index.ts';
import { assemble, surfaceLookup } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import { carrierObstacle, makeLeaf, facesOf } from 'file:///E:/projects/personal/engine/src/solvers/leaf/index.ts';
import * as S from 'file:///E:/projects/personal/engine/vendor/study/leaf/core/index.js';
export { makeTube, makeBulk, carrierObstacle, makeLeaf, facesOf };
export const study: any = S;
export type V = [number, number, number];
export const rng = (seed: number) => {
  let a = (seed * 7919 + 12345) >>> 0;
  return () => { a = (a + 0x9e3779b9) >>> 0; let t = a ^ (a >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); return ((t ^ (t >>> 15)) >>> 0) / 4294967296; };
};
export const add = (a: any, b: any, k = 1): V => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const dot = (a: any, b: any) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: any, b: any): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: any): V => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

/** Signed distance to an ellipse by bisection (Eberly). No solver code. */
export function ellipse(a: number, b: number, x: number, y: number): number {
  if (a < b) return ellipse(b, a, y, x);
  x = Math.abs(x); y = Math.abs(y);
  const inside = (x / a) ** 2 + (y / b) ** 2 < 1;
  let qx: number, qy: number;
  if (a - b < 1e-12) return Math.hypot(x, y) - a;
  if (y > 0 && x > 0) {
    let lo = -b * b + b * y, hi = -b * b + Math.hypot(a * x, b * y);
    for (let i = 0; i < 100; i++) { const t = (lo + hi) / 2; if (((a * x) / (t + a * a)) ** 2 + ((b * y) / (t + b * b)) ** 2 > 1) lo = t; else hi = t; }
    const t = (lo + hi) / 2; qx = (a * a * x) / (t + a * a); qy = (b * b * y) / (t + b * b);
  } else if (y > 0) { qx = 0; qy = b; } else if (a * x < a * a - b * b) { qx = (a * a * x) / (a * a - b * b); qy = b * Math.sqrt(Math.max(0, 1 - (qx / a) ** 2)); } else { qx = a; qy = 0; }
  return (inside ? -1 : 1) * Math.hypot(x - qx, y - qy);
}

/** Least distance over the leaf's faces and long sides: dense grid, then pattern search from the worst dozen. */
export function deepest(leaf: any, dist: (p: any) => number, nv = 1300, nu = 40) {
  const all: [number, string, number, number][] = [];
  for (const [c, a] of [['front', nu], ['back', nu], ['left', 3], ['right', 3]] as const)
    for (let i = 0; i <= nv; i++) for (let j = 0; j <= a; j++) { const u = j / a, v = i / nv; all.push([dist(leaf.evaluate(c, u, v).point), c, u, v]); }
  all.sort((p, q) => p[0] - q[0]);
  let best = all[0];
  for (const s of all.slice(0, 12)) {
    let [d, c, u, v] = s, h = 1 / nv;
    for (let k = 0; k < 60 && h > 1e-8; k++) {
      let ok = false;
      for (const [x, y] of [[8, 0], [-8, 0], [0, 1], [0, -1]]) {
        const U = Math.min(1, Math.max(0, u + x * h)), W = Math.min(1, Math.max(0, v + y * h)), e = dist(leaf.evaluate(c, U, W).point);
        if (e < d) { d = e; u = U; v = W; ok = true; }
      }
      if (!ok) h /= 2;
    }
    if (d < best[0]) best = [d, c, u, v];
  }
  return { d: best[0], c: best[1], u: best[2], v: best[3] };
}

/** Signed distance to any carrier: full grid, then a shrinking pattern search on evaluate() only. */
export function brute(carrier: any, NU = 96, NV = 300) {
  const ch = carrier.charts[0].id, P: number[] = [];
  for (let i = 0; i <= NV; i++) for (let j = 0; j < NU; j++) P.push(...carrier.evaluate(ch, j / NU, i / NV).point);
  const n = P.length / 3, A = Float64Array.from(P);
  return (p: any): number => {
    let m = Infinity, w = 0;
    for (let k = 0; k < n; k++) { const d = (A[3 * k] - p[0]) ** 2 + (A[3 * k + 1] - p[1]) ** 2 + (A[3 * k + 2] - p[2]) ** 2; if (d < m) { m = d; w = k; } }
    let u = (w % NU) / NU, v = Math.floor(w / NU) / NV, h = 1, d = Math.sqrt(m);
    for (let k = 0; k < 400 && h > 1e-8; k++) {
      let ok = false;
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        let U = u + (x * h) / NU; U -= Math.floor(U);
        const W = Math.min(1, Math.max(0, v + (y * h) / NV)), q = carrier.evaluate(ch, U, W).point, e = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (e < d) { d = e; u = U; v = W; ok = true; break; }
      }
      if (!ok) h /= 2;
    }
    const s = carrier.evaluate(ch, u, v);
    return dot(add(p, s.point, -1), s.normal) < 0 ? -d : d;
  };
}

export function verdict(leaf: any, stem: any, e1: number, e2: number) {
  const a = assemble([stem.tessellate(e2), leaf.tessellate(e1)]) as any;
  if (a.status !== 'ok') throw new Error(a.issues[0].message);
  const r = check({ mesh: a.mesh, contacts: [{ a: leaf.part, b: stem.part }], joins: [], resolve: surfaceLookup([leaf, stem]) });
  return { valid: r.valid, state: r.contacts[0]?.state, depth: r.contacts[0]?.depth, tris: a.mesh.indices.length / 3, bad: r.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved').map((i) => `${i.name}:${i.outcome}:${i.issues[0]?.message}`) };
}

/** Half axes of an oval of ratio k with the girth of a circle of radius r. */
export function oval(r: number, k: number) {
  let s = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * 2 * Math.PI; s += Math.hypot(Math.sin(t), Math.cos(t) / k) / n; }
  return { a: r / s, b: r / s / k };
}

/** Straight flattened stem along ax through c, half axis a along up. Its analytic distance holds between the ends. */
export function flat(a: number, b: number, c: V, ax: V, up: V, half = 90) {
  const t = unit(ax), x = unit(add(up, t, -dot(up, t))), y = cross(t, x);
  const m = makeTube({ part: 'stem', points: [add(c, t, -half), add(c, t, half)], radius: a, oval: b / a, up: x }) as any;
  if (m.status !== 'ok') throw new Error(JSON.stringify(m.issues));
  return { carrier: m.carrier, dist: (p: any) => { const q = add(p, c, -1); return Math.abs(dot(q, t)) > half ? Infinity : ellipse(a, b, dot(q, x), dot(q, y)); } };
}
export const med = (t: number[], q = 0.5) => [...t].sort((x, y) => x - y)[Math.floor(q * (t.length - 1))];
