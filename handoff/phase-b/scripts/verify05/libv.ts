// Independent measuring of a joined mesh. Uses nothing from test/joint, src/join or src/check except where named.
import { createHash } from 'node:crypto';
type V = [number, number, number];
export const NO = 0xffff;
const sub = (a: any, b: any): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: any, b: any): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: any, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: any, b: any): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: any, b: any): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: any): number => Math.sqrt(dot(a, a));
const unit = (a: any): V => mul(a, 1 / len(a));
const dist = (a: any, b: any): number => len(sub(a, b));
const DEG = 180 / Math.PI;
const ang = (a: any, b: any): number => Math.atan2(len(cross(a, b)), dot(a, b)) * DEG;
export const at = (P: any, i: number): V => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];

export function sha(mesh: any): string {
  const h = createHash('sha256');
  for (const k of ['positions', 'indices', 'trianglePart', 'vertexPart', 'vertexChart', 'uv', 'pointId', 'surfaceNormals', 'relief', 'bend']) {
    const a = mesh[k]; h.update(k); h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  h.update(JSON.stringify(mesh.parts));
  return h.digest('hex');
}

const orient = (a: V, b: V, c: V, d: V): number => dot(sub(a, d), cross(sub(b, d), sub(c, d)));
function segTri(p: V, q: V, a: V, b: V, c: V): V | undefined {
  const s = orient(a, b, c, p), t = orient(a, b, c, q);
  if (!(s * t < 0)) return undefined;
  const x = orient(p, q, a, b), y = orient(p, q, b, c), z = orient(p, q, c, a);
  if (!((x > 0 && y > 0 && z > 0) || (x < 0 && y < 0 && z < 0))) return undefined;
  const k = s / (s - t);
  return add(p, mul(sub(q, p), k));
}

export class Grid {
  m = new Map<string, number[]>(); s: number;
  constructor(s: number) { this.s = s; }
  range(lo: V, hi: V, f: (k: string) => void) {
    const c = (x: number) => Math.floor(x / this.s);
    for (let x = c(lo[0]); x <= c(hi[0]); x++) for (let y = c(lo[1]); y <= c(hi[1]); y++) for (let z = c(lo[2]); z <= c(hi[2]); z++) f(`${x},${y},${z}`);
  }
  put(i: number, pts: V[]) { const [lo, hi] = box(pts); this.range(lo, hi, (k) => { const l = this.m.get(k); if (l) l.push(i); else this.m.set(k, [i]); }); }
  near(p: V, r: number): Set<number> { const o = new Set<number>(); this.range(sub(p, [r, r, r]), add(p, [r, r, r]), (k) => { for (const i of this.m.get(k) ?? []) o.add(i); }); return o; }
}
const box = (pts: V[]): [V, V] => [[0, 1, 2].map((d) => Math.min(...pts.map((p) => p[d]))) as V, [0, 1, 2].map((d) => Math.max(...pts.map((p) => p[d]))) as V];
export const tri = (m: any, t: number): [V, V, V] => [at(m.positions, m.indices[3 * t]), at(m.positions, m.indices[3 * t + 1]), at(m.positions, m.indices[3 * t + 2])];

function closestOnTri(p: V, a: V, b: V, c: V): { q: V; w: V } {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return { q: a, w: [1, 0, 0] };
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return { q: b, w: [0, 1, 0] };
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return { q: add(a, mul(ab, v)), w: [1 - v, v, 0] }; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return { q: c, w: [0, 0, 1] };
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return { q: add(a, mul(ac, w)), w: [1 - w, 0, w] }; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return { q: add(b, mul(sub(c, b), w)), w: [0, 1 - w, w] }; }
  const s = 1 / (va + vb + vc), v = vb * s, w = vc * s;
  return { q: add(a, add(mul(ab, v), mul(ac, w))), w: [1 - v - w, v, w] };
}
const segDist = (p: V, a: V, b: V): number => { const ab = sub(b, a), l = dot(ab, ab), t = l ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l)) : 0; return dist(p, add(a, mul(ab, t))); };

/** Curve where two fine meshes of the exact shapes cross, as loose segments. */
export function crossingSegments(A: any, B: any, cell: number): [V, V][] {
  const g = new Grid(cell), nb = B.indices.length / 3, out: [V, V][] = [];
  for (let t = 0; t < nb; t++) g.put(t, tri(B, t));
  for (let t = 0; t < A.indices.length / 3; t++) {
    const T = tri(A, t), c = mul(add(add(T[0], T[1]), T[2]), 1 / 3), r = Math.max(...T.map((p) => dist(p, c)));
    for (const u of g.near(c, r)) {
      const U = tri(B, u), pts: V[] = [];
      for (let k = 0; k < 3; k++) { const x = segTri(T[k], T[(k + 1) % 3], ...U); if (x) pts.push(x); const y = segTri(U[k], U[(k + 1) % 3], ...T); if (y) pts.push(y); }
      if (pts.length >= 2) out.push([pts[0], pts[1]]);
    }
  }
  return out;
}

/** Generalised winding number: 1 inside, 0 outside. */
export function winding(p: V, tris: [V, V, V][]): number {
  let s = 0;
  for (const [x, y, z] of tris) {
    const a = sub(x, p), b = sub(y, p), c = sub(z, p), la = len(a), lb = len(b), lc = len(c);
    s += 2 * Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
  }
  return s / (4 * Math.PI);
}

export function measure(mesh: any, ca: any, cb: any, radius: number, fineEdge: number, inputs?: any[]) {
  const nt = mesh.indices.length / 3, id = (i: number): number => mesh.pointId[mesh.indices[i]];
  const T: [V, V, V][] = [], N: V[] = [], R: any = {};
  let thinnest = Infinity;
  for (let t = 0; t < nt; t++) { const q = tri(mesh, t); T.push(q); const n = cross(sub(q[1], q[0]), sub(q[2], q[0])); N.push(unit(n)); thinnest = Math.min(thinnest, len(n) / Math.max(dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[0]))); }
  R.triangles = nt; R.thinnestMm = thinnest;
  // ---- topology
  const E = new Map<string, number[]>(); let badWeld = 0;
  const place = new Map<number, V>();
  for (let v = 0; v < mesh.pointId.length; v++) { const p = at(mesh.positions, v), k = mesh.pointId[v], q = place.get(k); if (!q) place.set(k, p); else if (dist(p, q) > 1e-9) badWeld++; }
  for (let i = 0; i < 3 * nt; i++) { const x = id(i), y = id(i % 3 === 2 ? i - 2 : i + 1), k = x < y ? `${x},${y}` : `${y},${x}`; const l = E.get(k); if (l) l.push(i); else E.set(k, [i]); }
  let open = 0, crowded = 0, flipped = 0; const next = new Int32Array(3 * nt).fill(-1), g = Int32Array.from({ length: nt }, (_, i) => i);
  const root = (x: number): number => { while (g[x] !== x) x = g[x] = g[g[x]]; return x; };
  for (const l of E.values()) { if (l.length === 1) open++; else if (l.length > 2) crowded++; else { const [i, j] = l; if (id(i) === id(j)) flipped++; next[i] = Math.floor(j / 3); next[j] = Math.floor(i / 3); g[root(next[i])] = root(next[j]); } }
  const used = new Set<number>(); for (let i = 0; i < 3 * nt; i++) used.add(id(i));
  R.shells = new Set(Array.from({ length: nt }, (_, t) => root(t))).size; R.openEdges = open; R.crowdedEdges = crowded; R.flippedEdges = flipped; R.badWeld = badWeld;
  R.euler = used.size - E.size + nt;
  // each point's fan must be one ring
  const fan = new Map<number, number[]>(); for (let i = 0; i < 3 * nt; i++) { const l = fan.get(id(i)); if (l) l.push(i); else fan.set(id(i), [i]); }
  let pinched = 0;
  for (const [, l] of fan) { const start = Math.floor(l[0] / 3); let i = l[0], n = 0; do { n++; const u = next[i]; if (u < 0) break; const k = [0, 1, 2].find((q) => id(3 * u + q) === id(i))!; i = 3 * u + k; } while (Math.floor(i / 3) !== start && n < 1000); if (n !== l.length) pinched++; }
  R.pinchedPoints = pinched;
  const seen = new Map<string, number>(); let doubles = 0; for (const [k, p] of place) if (used.has(k)) { const s = p.join(); if (seen.has(s)) doubles++; seen.set(s, k); } R.unweldedSamePlace = doubles;
  let vol = 0; for (const q of T) vol += dot(q[0], cross(q[1], q[2])) / 6; R.volume = vol;
  // ---- crossings
  const cell = 1.0, G = new Grid(cell); T.forEach((q, t) => G.put(t, q));
  const pairs = new Set<number>(); let crossing = 0, folded = 0; const where: V[] = [];
  for (const l of G.m.values()) for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
    const t = Math.min(l[a], l[b]), u = Math.max(l[a], l[b]);
    const [A, B] = [T[t], T[u]]; let apart = false;
    for (let d = 0; d < 3 && !apart; d++) apart = Math.min(A[0][d], A[1][d], A[2][d]) > Math.max(B[0][d], B[1][d], B[2][d]) || Math.min(B[0][d], B[1][d], B[2][d]) > Math.max(A[0][d], A[1][d], A[2][d]);
    if (apart) continue;
    const key = t * nt + u; if (pairs.has(key)) continue; pairs.add(key);
    const ia = [0, 1, 2].map((k) => id(3 * t + k)), ib = [0, 1, 2].map((k) => id(3 * u + k)), same = ia.filter((x) => ib.includes(x));
    let hit: V | undefined;
    if (same.length === 0) for (let k = 0; k < 3 && !hit; k++) hit = segTri(A[k], A[(k + 1) % 3], ...B) ?? segTri(B[k], B[(k + 1) % 3], ...A);
    else if (same.length === 1) { const i = ia.indexOf(same[0]), j = ib.indexOf(same[0]); hit = segTri(A[(i + 1) % 3], A[(i + 2) % 3], ...B) ?? segTri(B[(j + 1) % 3], B[(j + 2) % 3], ...A); }
    else if (same.length === 2 && ang(N[t], N[u]) > 179) folded++;
    if (hit) { crossing++; where.push(hit); }
  }
  R.crossingPairs = crossing; R.foldedPairs = folded; R.pairsTested = pairs.size; if (where.length) R.crossingAt = where[0];
  // ---- exact shapes and the curve where they cross
  const FA = ca.tessellate(fineEdge), FB = cb.tessellate(fineEdge), segs = crossingSegments(FA, FB, 2 * fineEdge);
  const toCurve = (p: V): number => { let d = Infinity; for (const [a, b] of segs) d = Math.min(d, segDist(p, a, b)); return d; };
  let L = 0, mid: V = [0, 0, 0]; for (const [a, b] of segs) { const l = dist(a, b); L += l; mid = add(mid, mul(add(a, b), l / 2)); } mid = mul(mid, 1 / L);
  let mr = 0; for (const [a, b] of segs) mr += dist(a, b) * dist(mul(add(a, b), 0.5), mid); R.curveLength = L; R.curveMeanRadius = mr / L;
  // ---- vertices: address leads back?
  const carriers = [ca, cb], nv = mesh.pointId.length, ok = new Uint8Array(nv); let worst = 0, reachBlend = 0, movedOff = 0, wn = 0;
  for (let v = 0; v < nv; v++) {
    const p = at(mesh.positions, v), c = mesh.vertexChart[v];
    if (c === NO) { reachBlend = Math.max(reachBlend, toCurve(p)); continue; }
    const car = carriers[mesh.vertexPart[v]], s = car.evaluate(car.charts[c].id, mesh.uv[2 * v], mesh.uv[2 * v + 1]), d = dist(s.point, p);
    worst = Math.max(worst, d); ok[v] = d <= 0.05 ? 1 : 0; if (d > 1e-6) movedOff = Math.max(movedOff, toCurve(p)); wn = Math.max(wn, ang(s.normal, at(mesh.surfaceNormals, v)));
  }
  R.worstAddressMm = worst; R.bandBlendVertices = reachBlend / radius; R.bandMovedVertices = movedOff / radius; R.worstStoredNormalDeg = wn;
  let tr = 0; for (let t = 0; t < nt; t++) if ([0, 1, 2].some((k) => mesh.vertexChart[mesh.indices[3 * t + k]] === NO)) for (let k = 0; k < 3; k++) tr = Math.max(tr, toCurve(T[t][k])); R.bandBlendTriangles = tr / radius;
  // ---- addresses by area of the exact part
  const shares = (mesh: any, which: number[], G: Grid, T: [V, V, V][], ok: Uint8Array, miss: (c: V) => void): any => { const share: any = {};
  for (const side of [0, 1]) { if (which[side] < 0) continue;
    const F = side ? FB : FA, O = side ? FA : FB, me = carriers[side], ot: [V, V, V][] = Array.from({ length: O.indices.length / 3 }, (_, t) => tri(O, t)), [lo, hi] = box2(O);
    let all = 0, good = 0; const pi = which[side];
    for (let t = 0; t < F.indices.length / 3; t++) {
      const q = tri(F, t), a = len(cross(sub(q[1], q[0]), sub(q[2], q[0]))) / 2, c = mul(add(add(q[0], q[1]), q[2]), 1 / 3);
      if (toCurve(c) <= radius) continue;
      const inside = [0, 1, 2].every((d) => c[d] > lo[d] && c[d] < hi[d]) && winding(c, ot) > 0.5;
      if (inside) continue;
      all += a;
      let best = Infinity, bw: V = [0, 0, 0], bt = -1;
      for (const u of G.near(c, 0.3)) { if (mesh.trianglePart[u] !== pi) continue; const r = closestOnTri(c, ...T[u]), d = dist(r.q, c); if (d < best) [best, bw, bt] = [d, r.w, u]; }
      let fine = false;
      if (bt >= 0 && best <= 0.12 && [0, 1, 2].every((k) => ok[mesh.indices[3 * bt + k]] && mesh.vertexPart[mesh.indices[3 * bt + k]] === pi)) { fine = true; } else if (false) {
        const vs = [0, 1, 2].map((k) => mesh.indices[3 * bt + k]);
        if (vs.every((v) => ok[v] && mesh.vertexPart[v] === pi && mesh.vertexChart[v] === mesh.vertexChart[vs[0]])) {
          const u = vs.reduce((s, v, k) => s + bw[k] * mesh.uv[2 * v], 0), w = vs.reduce((s, v, k) => s + bw[k] * mesh.uv[2 * v + 1], 0);
          const s = me.evaluate(me.charts[mesh.vertexChart[vs[0]]].id, u, w); fine = dist(s.point, c) <= 0.05 + fineEdge * 0.02;
        }
      }
      if (fine) good += a; else miss(c);
    }
    share[me.part] = good / all;
  }
  return share; };
  const base: any = {}; let lost: V | undefined;
  const share: any = shares(mesh, [0, 1], G, T, ok, (c) => { lost ??= c; });
  if (inputs) for (const side of [0, 1]) { const im = inputs[side], IT: [V, V, V][] = [], IG = new Grid(cell); for (let t = 0; t < im.indices.length / 3; t++) { IT.push(tri(im, t)); IG.put(t, IT[t]); } base[carriers[side].part] = shares(im, side ? [-1, 0] : [0, -1], IG, IT, new Uint8Array(im.pointId.length).fill(1), () => {})[carriers[side].part]; }
  R.addressShareBeforeJoin = base;
  R.addressShare = share; if (lost) R.lostAt = lost;
  // ---- crease: every edge within 1.6 radii of the curve
  let plain = 0, seamPlain = 0, jump = 0, seamJump = 0, inBand = 0, jumpAt: any, seamEdges = 0, partsJumpOwn = 0; const over: number[] = []; let rawJump = 0, unread = 0;
  const VN = new Map<number, V>(); for (let t = 0; t < nt; t++) { const a = len(cross(sub(T[t][1], T[t][0]), sub(T[t][2], T[t][0]))); for (let k = 0; k < 3; k++) VN.set(id(3 * t + k), add(VN.get(id(3 * t + k)) ?? [0, 0, 0], mul(N[t], a))); }
  /** One curved patch per side of the edge, each fitted to that side's own points only; the slopes they give at the edge are compared. */
  const jumpAcross = (m: V, along: V, up: V, t: number, u: number) => {
    const out = cross(along, up);
    const side = (start: number, sign: number) => {
      const list = [start], had = new Set(list), pts = new Map<number, V>();
      for (let n = 0; n < list.length && n < 400; n++) {
        const x = list[n]; let any = false;
        for (let k = 0; k < 3; k++) { const v = id(3 * x + k), d = sub(T[x][k], m), o = sign * dot(d, out); if (o < -1e-9 || dot(unit(VN.get(v)!), up) < 0.5) continue; any = true; pts.set(v, [o, dot(d, along), dot(d, up)]); }
        if (!any || pts.size >= 14) { if (pts.size >= 14) break; continue; }
        for (let k = 0; k < 3; k++) { const y = next[3 * x + k]; if (y >= 0 && !had.has(y) && y !== t && y !== u && dot(N[y], up) > 0.5) { had.add(y); list.push(y); } }
      }
      const P = [...pts.values()]; if (P.length < 8) return undefined;
      const h = Math.max(...P.map((p) => Math.hypot(p[0], p[1]))), rows = P.map(([x, y]) => [1, x / h, y / h, (x / h) ** 2, (x * y) / h / h, (y / h) ** 2]), z = P.map((p) => p[2] / h);
      const c = solve(rows, z); if (!c) return undefined;
      const res = Math.sqrt(rows.reduce((q, r, i) => q + (r.reduce((a, b, k) => a + b * c[k], 0) - z[i]) ** 2, 0) / Math.max(1, P.length - 6)), wide = Math.max(...P.map((p) => p[0])) / h;
      return { slope: Math.atan(c[1]) * DEG, err: 2 * Math.atan(res / wide) * DEG };
    };
    const a = side(t, -1), b = side(u, 1); if (!a || !b) return { jump: 0, err: 0, few: true };
    return { jump: Math.abs(a.slope + b.slope), err: a.err + b.err, few: false };
  };
  for (const l of E.values()) {
    if (l.length !== 2) continue;
    const [i, j] = l, t = Math.floor(i / 3), u = Math.floor(j / 3), p = T[t][i % 3], q = T[t][(i % 3 + 1) % 3], m = mul(add(p, q), 0.5);
    const seam = mesh.trianglePart[t] !== mesh.trianglePart[u];
    const blendy = [t, u].some((x) => [0, 1, 2].some((k) => mesh.vertexChart[mesh.indices[3 * x + k]] === NO));
    if (!seam && !blendy && toCurve(m) > 1.0 * radius) continue;
    const th = ang(N[t], N[u]);
    if (seam) { seamEdges++; seamPlain = Math.max(seamPlain, th); }
    if (blendy) inBand = Math.max(inBand, th);
    plain = Math.max(plain, th);
    if (th < 1) continue;
    const fit = jumpAcross(m, unit(sub(q, p)), unit(add(N[t], N[u])), t, u); const J = fit.jump - fit.err; if (blendy || seam) rawJump = Math.max(rawJump, fit.jump); if (fit.few) unread++;
    if (J > 5) over.push(+J.toFixed(1));
    if (seam) seamJump = Math.max(seamJump, J);
    if (blendy || seam) { if (J > jump) { jump = J; jumpAt = { at: m.map((x) => +x.toFixed(3)), plain: +th.toFixed(2), off: +(toCurve(m) / radius).toFixed(3), seam }; } } else partsJumpOwn = Math.max(partsJumpOwn, J);
  }
  Object.assign(R, { seamEdges, seamPlainDeg: seamPlain, bandPlainDeg: inBand, nearPlainDeg: plain, seamJumpDeg: seamJump, bandJumpDeg: jump, jumpAt, besideJumpDeg: partsJumpOwn, edgesOver5: over.length, rawJumpDeg: rawJump, edgesUnread: unread });
  let bn = 0; for (let v = 0; v < nv; v++) if (mesh.vertexChart[v] === NO) bn = Math.max(bn, ang(VN.get(mesh.pointId[v])!, at(mesh.surfaceNormals, v))); R.blendNormalOffDeg = bn;
  return R;
}
const box2 = (m: any): [V, V] => { const lo: V = [Infinity, Infinity, Infinity], hi: V = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < m.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.positions[i]); hi[i % 3] = Math.max(hi[i % 3], m.positions[i]); } return [lo, hi]; };

function solve(A: number[][], z: number[]): number[] | undefined {
  // QR by Gram-Schmidt, twice
  const n = A[0].length, Q = Array.from({ length: n }, (_, k) => A.map((r) => r[k])), R = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let k = 0; k < n; k++) { const l0 = Math.hypot(...Q[k]); for (let r = 0; r < 2; r++) for (let j = 0; j < k; j++) { const d = Q[k].reduce((s, x, i) => s + x * Q[j][i], 0); R[j][k] += d; Q[k] = Q[k].map((x, i) => x - d * Q[j][i]); } const l = Math.hypot(...Q[k]); if (l < 1e-3 * l0) return undefined; R[k][k] = l; Q[k] = Q[k].map((x) => x / l); }
  const y = Q.map((q) => q.reduce((s, x, i) => s + x * z[i], 0)), c = new Array(n).fill(0);
  for (let k = n - 1; k >= 0; k--) c[k] = (y[k] - R[k].reduce((s, x, j) => (j > k ? s + x * c[j] : s), 0)) / R[k][k];
  return c;
}
