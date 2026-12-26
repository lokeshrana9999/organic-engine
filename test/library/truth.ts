// Slow, plain measurements used to prove what each library case really is. Written for the library
// alone and shares no code with src/check, so agreement between the two means something.
// Pairs are found by a sweep along one axis and tested one by one; nothing here is meant to be fast.

import { MARKS, NO_CHART } from '../../src/contract/types.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, len, mul, sub, unit } from '../support.ts';

const at = (a: Float64Array, i: number): Vec3 => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];
type Tri = [Vec3, Vec3, Vec3];
const tri = (m: Mesh, t: number): Tri => [at(m.positions, m.indices[3 * t]), at(m.positions, m.indices[3 * t + 1]), at(m.positions, m.indices[3 * t + 2])];
const normal2 = (t: Tri): Vec3 => cross(sub(t[1], t[0]), sub(t[2], t[0])); // length is twice the area
const pointOf = (m: Mesh, t: number, k: number) => m.pointId[m.indices[3 * t + k]];

export interface Topology {
  badNumbers: number; badIndices: number; degenerate: number;
  boundary: number; nonManifold: number; misWound: number;
  /** Vertices that share a pointId but not a place. */
  splitPoints: number;
  /** Smallest enclosed volume over the groups of joined parts; NaN when one is open. */
  volume: number;
  faults: number;
}

/** Joined parts count as one body. */
export function groups(s: CheckSubject): number[] {
  const names = s.mesh.parts.map((p) => p.name), g = names.map((_, i) => i);
  for (const j of s.joins) {
    const a = g[names.indexOf(j.a)], b = g[names.indexOf(j.b)];
    g.forEach((x, i) => { if (x === b) g[i] = a; });
  }
  return g;
}

export function topology(s: CheckSubject): Topology {
  const m = s.mesh, nV = m.positions.length / 3, nT = m.indices.length / 3;
  const r: Topology = { badNumbers: 0, badIndices: 0, degenerate: 0, boundary: 0, nonManifold: 0, misWound: 0, splitPoints: 0, volume: NaN, faults: 0 };
  for (const x of m.positions) if (!Number.isFinite(x)) r.badNumbers++;
  for (const i of m.indices) if (i >= nV) r.badIndices++;
  for (const p of m.trianglePart) if (p >= m.parts.length) r.badIndices++;
  if (r.badNumbers + r.badIndices) { r.faults = r.badNumbers + r.badIndices; return r; }
  const first = new Map<number, number>();
  for (let i = 0; i < nV; i++) {
    const f = first.get(m.pointId[i]);
    if (f === undefined) first.set(m.pointId[i], i); else if (len(sub(at(m.positions, i), at(m.positions, f))) > 1e-9) r.splitPoints++;
  }
  const g = groups(s), edges = new Map<string, { ahead: number; back: number; open: boolean }>();
  const vol = new Map<number, number>(), origin = at(m.positions, 0);
  for (let t = 0; t < nT; t++) {
    const T = tri(m, t), n = len(normal2(T)), size = Math.max(len(sub(T[1], T[0])), len(sub(T[2], T[1])), len(sub(T[0], T[2])));
    if (!(n > 1e-12 * size * size)) r.degenerate++;
    const part = m.trianglePart[t], closed = m.parts[part].closed;
    vol.set(g[part], (vol.get(g[part]) ?? 0) + dot(sub(T[0], origin), cross(sub(T[1], origin), sub(T[2], origin))) / 6);
    for (let k = 0; k < 3; k++) {
      const a = pointOf(m, t, k), b = pointOf(m, t, (k + 1) % 3), key = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edges.get(key) ?? { ahead: 0, back: 0, open: false };
      if (a < b) e.ahead++; else e.back++;
      if (!closed) e.open = true;
      edges.set(key, e);
    }
  }
  for (const e of edges.values()) {
    if (e.ahead + e.back === 1) { if (!e.open) r.boundary++; } else if (e.ahead + e.back > 2) r.nonManifold++; else if (e.ahead !== 1) r.misWound++;
  }
  const shut = [...vol].filter(([k]) => m.parts.every((p, i) => g[i] !== k || p.closed)).map(([, v]) => v);
  if (shut.length) r.volume = Math.min(...shut);
  r.faults = r.degenerate + r.boundary + r.nonManifold + r.misWound + r.splitPoints + (r.volume <= 0 ? 1 : 0);
  return r;
}

// ---------------------------------------------------------------- crossings

/** Length of the line along which two triangles pass through each other; 0 when they only touch. */
export function crossingLength(A: Tri, B: Tri): number {
  const cut = (T: Tri, n: Vec3, d: number, scale: number): Vec3[] | undefined => {
    const h = T.map((p) => { const x = dot(n, p) - d; return Math.abs(x) < 1e-10 * scale ? 0 : x; });
    if (!(h.some((x) => x > 0) && h.some((x) => x < 0))) return undefined;
    const out: Vec3[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (h[i] === 0) out.push(T[i]); else if (h[i] * h[j] < 0) out.push(add(T[i], mul(sub(T[j], T[i]), h[i] / (h[i] - h[j]))));
    }
    return out;
  };
  // Work near the origin so distant parts keep their precision.
  const o = A[0], a = A.map((p) => sub(p, o)) as Tri, b = B.map((p) => sub(p, o)) as Tri;
  const na = unit(normal2(a)), nb = unit(normal2(b)), scale = Math.max(...a.map(len), ...b.map(len));
  const pa = cut(a, nb, dot(nb, b[0]), scale), pb = cut(b, na, dot(na, a[0]), scale);
  if (!pa || !pb || pa.length < 2 || pb.length < 2) return 0;
  const d = unit(cross(na, nb)), ia = pa.map((p) => dot(d, p)), ib = pb.map((p) => dot(d, p));
  const over = Math.min(Math.max(...ia), Math.max(...ib)) - Math.max(Math.min(...ia), Math.min(...ib));
  return over > 1e-9 * scale ? over : 0;
}

/** Area shared by two triangles that lie in one plane; 0 when they are not coplanar. */
export function coplanarOverlap(A: Tri, B: Tri): number {
  const n = unit(normal2(A)), nb = unit(normal2(B));
  if (Math.abs(dot(n, nb)) < 1 - 1e-9 || B.some((p) => Math.abs(dot(n, sub(p, A[0]))) > 1e-8)) return 0;
  const ex = unit(sub(A[1], A[0])), ey = cross(n, ex);
  const flat = (T: Tri) => T.map((p) => [dot(ex, sub(p, A[0])), dot(ey, sub(p, A[0]))]);
  let poly = flat(B);
  const a = flat(A); // counter-clockwise in this frame
  for (let i = 0; i < 3 && poly.length; i++) {
    const p = a[i], q = a[(i + 1) % 3], side = (x: number[]) => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
    const next: number[][] = [];
    poly.forEach((x, k) => {
      const y = poly[(k + 1) % poly.length], sx = side(x), sy = side(y);
      if (sx >= 0) next.push(x);
      if (sx * sy < 0) { const w = sx / (sx - sy); next.push([x[0] + w * (y[0] - x[0]), x[1] + w * (y[1] - x[1])]); }
    });
    poly = next;
  }
  let area = 0;
  poly.forEach((x, k) => { const y = poly[(k + 1) % poly.length]; area += (x[0] * y[1] - x[1] * y[0]) / 2; });
  return Math.abs(area);
}

/** Calls back for every pair of triangles whose boxes come within `gap`, t < s. */
export function nearPairs(m: Mesh, gap: number, f: (t: number, s: number) => void): void {
  const n = m.indices.length / 3, lo = new Float64Array(3 * n), hi = new Float64Array(3 * n), size = [0, 0, 0], all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const x = [0, 1, 2].map((c) => m.positions[3 * m.indices[3 * t + c] + k]);
    lo[3 * t + k] = Math.min(...x) - gap / 2; hi[3 * t + k] = Math.max(...x) + gap / 2;
    size[k] += hi[3 * t + k] - lo[3 * t + k];
    all[k] = Math.min(all[k], lo[3 * t + k]); all[k + 3] = Math.max(all[k + 3], hi[3 * t + k]);
  }
  // Sweep along the axis on which the boxes are smallest compared with the whole.
  const ratio = [0, 1, 2].map((k) => size[k] / (all[k + 3] - all[k] || 1)), ax = ratio.indexOf(Math.min(...ratio)), o1 = (ax + 1) % 3, o2 = (ax + 2) % 3;
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => lo[3 * a + ax] - lo[3 * b + ax] || a - b);
  let active: number[] = [];
  for (const t of order) {
    const start = lo[3 * t + ax];
    let k = 0;
    for (const s of active) {
      if (hi[3 * s + ax] < start) continue;
      active[k++] = s;
      if (lo[3 * t + o1] <= hi[3 * s + o1] && lo[3 * s + o1] <= hi[3 * t + o1] && lo[3 * t + o2] <= hi[3 * s + o2] && lo[3 * s + o2] <= hi[3 * t + o2]) f(Math.min(s, t), Math.max(s, t));
    }
    active.length = k;
    active.push(t);
  }
}

const touching = (m: Mesh, t: number, s: number): boolean => {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (pointOf(m, t, i) === pointOf(m, s, j)) return true;
  return false;
};

export interface Crossings {
  /** Pairs inside one part, and pairs of joined parts, that pass through each other. */
  self: number;
  /** Pairs inside one part that lie on each other in one plane, facing opposite or the same way. */
  flat: number;
  /** Crossing pairs between parts that are not joined, by "a|b" part index. */
  between: Map<string, number>;
  /** Part pairs with faces lying on each other and looking the same way: the bodies overlap there. */
  aligned: Set<string>;
}

export function crossings(s: CheckSubject): Crossings {
  const m = s.mesh, g = groups(s), r: Crossings = { self: 0, flat: 0, between: new Map(), aligned: new Set() };
  nearPairs(m, 0, (t, u) => {
    if (touching(m, t, u)) return;
    const A = tri(m, t), B = tri(m, u), p = m.trianglePart[t], q = m.trianglePart[u], k = `${Math.min(p, q)}|${Math.max(p, q)}`;
    if (crossingLength(A, B) > 0) {
      if (g[p] === g[q]) r.self++; else r.between.set(k, (r.between.get(k) ?? 0) + 1);
    } else if ((p === q || g[p] !== g[q]) && coplanarOverlap(A, B) > 1e-9) {
      if (p === q) r.flat++; else if (dot(normal2(A), normal2(B)) > 0) r.aligned.add(k);
    }
  });
  return r;
}

// ---------------------------------------------------------------- distance and depth

export function closestOnTriangle(p: Vec3, [a, b, c]: Tri): Vec3 {
  const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), nn = dot(n, n), ap = sub(p, a);
  // Foot on the plane if it falls inside, else the best foot on the three edges.
  const v = dot(cross(ap, ac), n) / nn, w = dot(cross(ab, ap), n) / nn;
  if (v >= 0 && w >= 0 && v + w <= 1) return add(a, add(mul(ab, v), mul(ac, w)));
  let best = a, d = Infinity;
  for (const [x, y] of [[a, b], [b, c], [c, a]]) {
    const e = sub(y, x), h = Math.min(1, Math.max(0, dot(sub(p, x), e) / dot(e, e))), q = add(x, mul(e, h)), l = len(sub(p, q));
    if (l < d) { d = l; best = q; }
  }
  return best;
}

function segmentDistance(p: Vec3, q: Vec3, a: Vec3, b: Vec3): number {
  const u = sub(q, p), v = sub(b, a), w = sub(p, a), A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w), det = A * C - B * B;
  if (det > 1e-14 * A * C) {
    const s = (B * E - C * D) / det, t = (A * E - B * D) / det;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return len(sub(add(p, mul(u, s)), add(a, mul(v, t))));
  }
  return Infinity; // the nearest points lie at an end, which the point tests cover
}

export function triangleDistance(A: Tri, B: Tri): number {
  if (crossingLength(A, B) > 0) return 0;
  let d = Infinity;
  for (const p of A) d = Math.min(d, len(sub(p, closestOnTriangle(p, B))));
  for (const p of B) d = Math.min(d, len(sub(p, closestOnTriangle(p, A))));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    d = Math.min(d, segmentDistance(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]));
    for (const [e, f] of [[A[i], B[j]], [A[i], B[(j + 1) % 3]], [A[(i + 1) % 3], B[j]]] as const) d = Math.min(d, len(sub(e, f)));
  }
  return d;
}

const trianglesOf = (m: Mesh, keep: (t: number) => boolean): Tri[] => {
  const out: Tri[] = [];
  for (let t = 0; t < m.indices.length / 3; t++) if (keep(t)) out.push(tri(m, t));
  return out;
};
const partTriangles = (m: Mesh, p: number) => trianglesOf(m, (t) => m.trianglePart[t] === p);

/** Smallest distance between two sets of triangles, by trying every pair. */
export function setDistance(A: Tri[], B: Tri[]): number {
  const ball = (T: Tri) => { const c = mul(add(add(T[0], T[1]), T[2]), 1 / 3); return { c, r: Math.max(...T.map((p) => len(sub(p, c)))) }; };
  const a = A.map(ball), b = B.map(ball);
  let d = Infinity;
  A.forEach((T, i) => B.forEach((U, j) => { if (len(sub(a[i].c, b[j].c)) - a[i].r - b[j].r < d) d = Math.min(d, triangleDistance(T, U)); }));
  return d;
}

/** Distance between two named charts of one part, for gaps between a sheet's own faces. */
export function chartDistance(s: CheckSubject, part: string, a: string, b: string): number {
  const m = s.mesh, p = m.parts.findIndex((q) => q.name === part), id = (c: string) => m.parts[p].charts.findIndex((x) => x.id === c);
  const pick = (c: number) => trianglesOf(m, (t) => m.trianglePart[t] === p && m.vertexChart[m.indices[3 * t]] === c);
  return setDistance(pick(id(a)), pick(id(b)));
}

/** Share of the full solid angle the surface covers seen from p: 1 inside a body, 0 outside. */
export function winding(p: Vec3, T: Tri[]): number {
  let w = 0;
  for (const t of T) {
    const a = sub(t[0], p), b = sub(t[1], p), c = sub(t[2], p), la = len(a), lb = len(b), lc = len(c);
    w += 2 * Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
  }
  return w / (4 * Math.PI);
}

/**
 * How far A reaches into B: the largest distance to B's surface over points of A inside B. Points are
 * sampled, n steps to a triangle side, so the answer can only be too small. Where the overlap is much
 * smaller than the triangles, 4 steps can miss it; ask for more there.
 */
function reach(A: Tri[], B: Tri[], n: number): number {
  const lo = [0, 1, 2].map((k) => Math.min(...B.map((t) => Math.min(t[0][k], t[1][k], t[2][k])))), hi = [0, 1, 2].map((k) => Math.max(...B.map((t) => Math.max(t[0][k], t[1][k], t[2][k]))));
  const seen = new Set<string>();
  let deepest = 0;
  for (const t of A) for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
    const p = add(add(mul(t[0], i / n), mul(t[1], j / n)), mul(t[2], (n - i - j) / n));
    if (p.some((x, k) => x <= lo[k] || x >= hi[k])) continue;
    const key = p.map((x) => x.toFixed(9)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    let d = Infinity;
    for (const b of B) { d = Math.min(d, len(sub(p, closestOnTriangle(p, b)))); if (d <= deepest) break; }
    if (d > deepest && d > 1e-9 && winding(p, B) > 0.5) deepest = d;
  }
  return deepest;
}

export interface PairFact { a: string; b: string; declared: boolean; crossings: number; depth: number; /** 0 when they touch or cross. */ gap: number; state: 'apart' | 'resting' | 'fault' }

/** Every pair of parts that are not joined, classed by the rule in D31. */
export function pairs(s: CheckSubject, cross: Crossings, steps = 4): PairFact[] {
  const m = s.mesh, g = groups(s), T = m.parts.map((_, p) => partTriangles(m, p)), out: PairFact[] = [];
  for (let a = 0; a < T.length; a++) for (let b = a + 1; b < T.length; b++) {
    if (g[a] === g[b]) continue;
    const A = m.parts[a].name, B = m.parts[b].name;
    const declared = s.contacts.some((c) => (c.a === A && c.b === B) || (c.a === B && c.b === A));
    const crossings = cross.between.get(`${a}|${b}`) ?? 0, depth = Math.max(reach(T[a], T[b], steps), reach(T[b], T[a], steps));
    const gap = depth > 0 || crossings > 0 ? 0 : setDistance(T[a], T[b]);
    // At large coordinates two faces meant to touch are only equal to within rounding.
    const state = gap > 1e-7 ? 'apart' : declared && depth <= MARKS.restingDepth && !cross.aligned.has(`${a}|${b}`) ? 'resting' : 'fault';
    out.push({ a: A, b: B, declared, crossings, depth, gap, state });
  }
  return out;
}

// ---------------------------------------------------------------- folds

export interface Folds { /** Triangles turned against the surface normal. */ turned: number; /** Largest relief as a share of the bend radius. */ reliefShare: number }

export function folds(m: Mesh): Folds {
  let turned = 0, reliefShare = 0;
  for (let t = 0; t < m.indices.length / 3; t++) {
    const c = [0, 1, 2].map((k) => m.indices[3 * t + k]);
    const n = add(add(at(m.surfaceNormals, c[0]), at(m.surfaceNormals, c[1])), at(m.surfaceNormals, c[2]));
    if (dot(normal2(tri(m, t)), n) < 0) turned++;
  }
  // Relief may be negative (a groove); bend is measured towards the side it goes to.
  for (let i = 0; i < m.relief.length; i++) reliefShare = Math.max(reliefShare, Math.abs(m.relief[i]) * m.bend[i]);
  return { turned, reliefShare };
}

// ---------------------------------------------------------------- joins

export interface JoinFact { shared: number; /** Largest turn of the side line across the join, degrees. */ angle: number; /** Farthest band vertex from the seam, mm. */ band: number; /** The same turn inside the band, away from the seam. */ inside: number; /** Mean distance of the seam from its middle, mm. */ radius: number }

export function joinFacts(s: CheckSubject, k: number): JoinFact {
  const m = s.mesh, j = s.joins[k], ids = [j.a, j.b].map((n) => m.parts.findIndex((p) => p.name === n));
  const uses = ids.map((p) => new Set([...m.indices].filter((_, i) => m.trianglePart[(i / 3) | 0] === p)));
  const seam = [...uses[0]].filter((v) => uses[1].has(v)), onSeam = new Set(seam);
  let band = 0;
  for (const u of uses) for (const v of u) if (m.vertexChart[v] === NO_CHART) band = Math.max(band, Math.min(...seam.map((q) => len(sub(at(m.positions, v), at(m.positions, q))))));
  // Library tubes are grids, so a line of equal u runs straight at the seam from both sides. The tangent
  // there comes from three points on one side only, which takes the curvature of that side out.
  /** Tangent at p0, pointing away from it, from the two next points along the line. */
  const away = (p0: Vec3, a: Vec3, b: Vec3): Vec3 => {
    const h1 = len(sub(a, p0)), h2 = h1 + len(sub(b, a)); // unequal steps
    return unit(add(mul(p0, -(h1 + h2) / (h1 * h2)), add(mul(a, h2 / (h1 * (h2 - h1))), mul(b, -h1 / (h2 * (h2 - h1))))));
  };
  const turn = (a: Vec3, b: Vec3): number => (Math.atan2(len(cross(a, b)), -dot(a, b)) * 180) / Math.PI;
  // Vertices of the band have no chart but keep their u and v, so the same lines can be followed through it.
  let inside = 0;
  for (const use of uses) {
    const lines = new Map<string, number[]>();
    for (const q of use) if (!onSeam.has(q) && (m.vertexChart[q] === 0 || m.vertexChart[q] === NO_CHART)) {
      const key = m.uv[2 * q].toFixed(9);
      lines.set(key, [...(lines.get(key) ?? []), q]);
    }
    for (const line of lines.values()) {
      const P = line.sort((x, y) => m.uv[2 * x + 1] - m.uv[2 * y + 1]).map((q) => at(m.positions, q));
      for (let i = 2; i + 2 < P.length; i++) if (m.vertexChart[line[i]] === NO_CHART) inside = Math.max(inside, turn(away(P[i], P[i - 1], P[i - 2]), away(P[i], P[i + 1], P[i + 2])));
    }
  }
  const ring = seam.map((v) => at(m.positions, v)), middle = mul(ring.reduce((x, y) => add(x, y), [0, 0, 0] as Vec3), 1 / (ring.length || 1));
  const radius = ring.reduce((sum, p) => sum + len(sub(p, middle)), 0) / (ring.length || 1);
  let angle = 0;
  for (const v of seam) {
    const p0 = at(m.positions, v);
    const tangent = uses.map((use) => {
      const near = [...use].filter((q) => !onSeam.has(q) && m.vertexChart[q] === 0 && Math.abs(m.uv[2 * q] - m.uv[2 * v]) < 1e-9)
        .map((q) => ({ p: at(m.positions, q), d: len(sub(at(m.positions, q), p0)) })).sort((a, b) => a.d - b.d);
      if (near.length < 2) return undefined;
      return away(p0, near[0].p, near[1].p);
    });
    if (tangent[0] && tangent[1]) angle = Math.max(angle, turn(tangent[0], tangent[1]));
  }
  return { shared: seam.length, angle, band, inside, radius };
}

// ---------------------------------------------------------------- addresses

export interface AddressFact { outOfRange: number; /** Largest distance to the point the address names, mm. */ error: number; /** Share of the area outside blend bands whose address is recovered, in the part where it is least. */ share: number }

export function addresses(s: CheckSubject): AddressFact {
  const m = s.mesh, n = m.vertexPart.length, good = new Uint8Array(n);
  const r: AddressFact = { outOfRange: 0, error: 0, share: 1 };
  for (let i = 0; i < n; i++) {
    const part = m.parts[m.vertexPart[i]], c = m.vertexChart[i];
    if (c === NO_CHART) continue;
    const chart = part?.charts[c], u = m.uv[2 * i], v = m.uv[2 * i + 1];
    if (!chart || !(u >= 0 && u <= 1 && v >= 0 && v <= 1)) { r.outOfRange++; continue; }
    if (!s.resolve) { good[i] = 1; continue; }
    const p = s.resolve(part.name, chart.id, u, v);
    if (!p) continue;
    const e = len(sub(p, at(m.positions, i)));
    r.error = Math.max(r.error, e);
    if (e <= MARKS.addressError) good[i] = 1;
  }
  // A part that is joined to nothing has no blend band, so there a missing address is a lost one.
  const joined = new Set(s.joins.flatMap((j) => [j.a, j.b]));
  const whole = m.parts.map(() => 0), found = m.parts.map(() => 0);
  for (let t = 0; t < m.indices.length / 3; t++) {
    const c = [0, 1, 2].map((k) => m.indices[3 * t + k]);
    if (joined.has(m.parts[m.trianglePart[t]].name) && c.some((i) => m.vertexChart[i] === NO_CHART)) continue;
    const area = len(normal2(tri(m, t)));
    whole[m.trianglePart[t]] += area;
    if (c.every((i) => good[i])) found[m.trianglePart[t]] += area;
  }
  r.share = Math.min(...whole.map((w, p) => (w ? found[p] / w : 1)));
  return r;
}

// ---------------------------------------------------------------- verdict

export interface Truth {
  failing: string[];
  topology: Topology;
  crossings?: Crossings;
  pairs: PairFact[];
  folds?: Folds;
  joins: JoinFact[];
  address?: AddressFact;
}

export function truth(s: CheckSubject): Truth {
  const failing: string[] = [], top = topology(s);
  if (top.faults) failing.push('topology');
  // Nothing else can be measured on a mesh with broken numbers.
  if (top.badNumbers || top.badIndices) return { failing, topology: top, pairs: [], joins: [] };
  const c = crossings(s), p = pairs(s, c), f = folds(s.mesh), a = addresses(s), j = s.joins.map((_, k) => joinFacts(s, k));
  if (c.self + c.flat) failing.push('self-crossing');
  if (f.turned || f.reliefShare >= 1) failing.push('fold');
  if (p.some((x) => x.state === 'fault')) failing.push('penetration');
  if (j.some((x, k) => !x.shared || x.angle > MARKS.joinAngleDeg || x.inside > MARKS.joinAngleDeg || s.joins[k].radius > 1.1 * x.radius || x.band > MARKS.bandRadii * s.joins[k].radius * (1 + 1e-9))) failing.push('join');
  if (a.outOfRange || a.share < MARKS.addressShare) failing.push('address');
  if (s.caps && (s.mesh.indices.length / 3 > s.caps.triangles || (s.bones ?? 0) > s.caps.bones)) failing.push('caps');
  return { failing, topology: top, crossings: c, pairs: p, folds: f, joins: j, address: a };
}
