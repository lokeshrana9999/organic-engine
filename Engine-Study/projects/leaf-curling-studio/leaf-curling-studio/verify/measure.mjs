// Independent measuring library. It reads triangles, rest coordinates and ids from an
// exported snapshot and re-derives the branch from the fixture JSON. Nothing here comes
// from core/ except saveSnapshot/loadSnapshot, which are the export under test.
import { saveSnapshot, loadSnapshot } from '../core/index.js';

export const DEG = Math.PI / 180;
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const n = len(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mixp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---- reading an export -----------------------------------------------------

/** result -> snapshot -> JSON text -> loader -> plain mesh. Every measurement starts here. */
export function exported(result) { return readSnapshot(JSON.stringify(saveSnapshot(result))); }
export function readSnapshot(text) {
  const snap = loadSnapshot(text), m = snap.mesh;
  return { snap, fixture: snap.fixture, request: snap.request, pos: m.positions, idx: m.indices, rest: m.rest, ids: m.materialIds, reg: m.triangleRegions, names: m.regionNames, loops: m.boundaryLoops, anchors: m.anchorIds };
}
export const at = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];
export const trianglesOf = (mesh, name) => { const r = mesh.names.indexOf(name), o = []; for (let f = 0; f < mesh.reg.length; f++) if (mesh.reg[f] === r) o.push(mesh.idx[3 * f], mesh.idx[3 * f + 1], mesh.idx[3 * f + 2]); return o; };
/** One face as its own mesh (vertex numbering unchanged). */
export const sheet = (mesh, name) => ({ pos: mesh.pos, rest: mesh.rest, ids: mesh.ids, idx: trianglesOf(mesh, name) });
/** Mid-surface: front and back vertices paired by their rest (s, w), then averaged. */
export function midSheet(mesh) {
  const idx = trianglesOf(mesh, 'front'), key = (i) => `${mesh.rest[3 * i]}|${mesh.rest[3 * i + 1]}`, back = new Map(), pos = new Float64Array(mesh.pos.length);
  for (const i of new Set(trianglesOf(mesh, 'back'))) back.set(key(i), i);
  for (const i of new Set(idx)) { const b = back.get(key(i)); if (b === undefined) throw new Error(`vertex ${i} has no partner on the back`); for (let d = 0; d < 3; d++) pos[3 * i + d] = (mesh.pos[3 * i + d] + mesh.pos[3 * b + d]) / 2; }
  return { pos, rest: mesh.rest, ids: mesh.ids, idx };
}

// ---- sections --------------------------------------------------------------

/** Cuts triangles by dot(normal, x) = offset and stitches the pieces through shared mesh edges.
 *  A vertex exactly on the plane counts as above it, so every cut triangle gives one segment. */
export function section(mesh, normal, offset) {
  const n = unit(normal), { pos, rest, idx } = mesh, N = pos.length / 3, h = new Float64Array(N), nodes = new Map(), link = new Map();
  for (let i = 0; i < N; i++) h[i] = n[0] * pos[3 * i] + n[1] * pos[3 * i + 1] + n[2] * pos[3 * i + 2] - offset;
  const node = (a, b) => {
    if (a > b) [a, b] = [b, a]; const k = a * N + b;
    if (!nodes.has(k)) { const t = h[a] / (h[a] - h[b]); nodes.set(k, { p: mixp(at(pos, a), at(pos, b), t), r: mixp(at(rest, a), at(rest, b), t) }); link.set(k, []); }
    return k;
  };
  for (let f = 0; f < idx.length; f += 3) {
    const v = [idx[f], idx[f + 1], idx[f + 2]], cut = [];
    for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3]; if ((h[a] >= 0) !== (h[b] >= 0)) cut.push(node(a, b)); }
    if (cut.length === 2) { link.get(cut[0]).push(cut[1]); link.get(cut[1]).push(cut[0]); }
  }
  const lines = [], seen = new Set();
  const walk = (k) => { const o = []; while (k !== undefined && !seen.has(k)) { seen.add(k); o.push(nodes.get(k)); k = link.get(k).find((q) => !seen.has(q)); } return o; };
  for (const [k, l] of link) if (l.length === 1 && !seen.has(k)) lines.push(walk(k));
  for (const k of link.keys()) if (!seen.has(k)) { const o = walk(k); o.push(o[0]); lines.push(o); }
  return lines.sort((a, b) => b.length - a.length);
}
/** Lengthwise material line at constant w: 'spine' (w = 0), 'left' (+edge) or 'right' (-edge). */
export function materialLine(mesh, which) {
  const best = new Map();
  for (const i of new Set(mesh.idx)) {
    const s = mesh.rest[3 * i], w = mesh.rest[3 * i + 1], score = which === 'spine' ? -Math.abs(w) : which === 'left' ? w : -w, q = best.get(s);
    if (!q || score > q.score) best.set(s, { score, i, p: at(mesh.pos, i), r: at(mesh.rest, i), id: mesh.ids[i] });
  }
  return [...best.values()].sort((a, b) => a.r[0] - b.r[0]);
}
export const lengths = (line, f = 'p') => { const o = [0]; for (let i = 1; i < line.length; i++) o.push(o[i - 1] + dist(line[i][f], line[i - 1][f])); return o; };
export const lineLength = (line, f) => lengths(line, f).at(-1);
/** Point at arc length L along a line. */
export function along(line, cum, L) { let i = 1; while (i < line.length - 1 && cum[i] < L) i++; const t = (L - cum[i - 1]) / (cum[i] - cum[i - 1]); return mixp(line[i - 1].p, line[i].p, t); }
/** Arc length of the point on the line nearest to p. */
export function project(line, cum, p) {
  let best = Infinity, L = 0;
  for (let i = 1; i < line.length; i++) { const a = line[i - 1].p, d = sub(line[i].p, a), q = dot(d, d), t = q ? Math.max(0, Math.min(1, dot(sub(p, a), d) / q)) : 0, e = dist(p, add(a, d, t)); if (e < best) { best = e; L = cum[i - 1] + t * (cum[i] - cum[i - 1]); } }
  return L;
}
/** Least-squares straight line through points: { c, d }. Power iteration on the scatter matrix. */
function fitLine(pts) {
  const c = pts.reduce((a, p) => add(a, p, 1 / pts.length), [0, 0, 0]); let d = unit(sub(pts.at(-1), pts[0]));
  for (let k = 0; k < 50; k++) d = unit(pts.reduce((a, p) => { const q = sub(p, c); return add(a, q, dot(q, d)); }, [0, 0, 0]));
  return { c, d };
}
/** Contact arc on a circular cylinder { center, axis }, from a line that arrives and leaves straight.
 *  A gap threshold would overstate the arc (a tangent stays within 0.05 mm for over 1 mm), so the two
 *  straight runs are fitted and the tangent points are the feet of the perpendiculars from the axis. */
export function contactArc(line, { center, axis }) {
  const cum = lengths(line), turn = line.map((q, i) => { if (!i || i === line.length - 1) return 0; const a = unit(sub(q.p, line[i - 1].p)), b = unit(sub(line[i + 1].p, q.p)); return len(cross(a, b)); });
  const flat = (v) => add(v, axis, -dot(v, axis)), far = line.map((q) => len(flat(sub(q.p, center)))), near = 1.1 * Math.min(...far); // bends elsewhere on the blade do not count
  const top = Math.max(...turn.filter((_, i) => far[i] < near)), bent = turn.map((t, i) => (t > 0.2 * top && far[i] < near ? i : -1)).filter((i) => i >= 0), first = bent[0], last = bent.at(-1);
  const pick = (from, to) => line.filter((_, i) => i >= from && i <= to).map((q) => q.p);
  const inn = fitLine(pick(Math.max(0, first - 30), first - 2)), out = fitLine(pick(last + 2, last + 30));
  const foot = (l) => { const d = flat(l.d); return add(l.c, l.d, dot(flat(sub(center, l.c)), d) / dot(d, d)); };
  const p0 = foot(inn), p1 = foot(out), s0 = project(line, cum, p0), s1 = project(line, cum, p1);
  const radii = line.filter((_, i) => cum[i] > s0 + 1 && cum[i] < s1 - 1).map((q) => len(flat(sub(q.p, center))));
  let swept = 0, prev = null; // turning summed step by step, so more than 180 deg is measured correctly
  for (let i = Math.max(1, first - 2); i <= Math.min(line.length - 1, last + 3); i++) { const d = unit(sub(line[i].p, line[i - 1].p)); if (prev) swept += Math.atan2(dot(cross(prev, d), axis), dot(prev, d)); prev = d; }
  return { start: s0, end: s1, length: s1 - s0, total: cum.at(-1), approach: s0, exit: cum.at(-1) - s1, angle: Math.abs(swept) / DEG, radius: radii.reduce((a, b) => a + b, 0) / radii.length, startPoint: p0, endPoint: p1, inDir: inn.d, outDir: out.d };
}
/** Contact start and end on any branch: outside contact the gap grows as (s - s0)^2, so sqrt(gap)
 *  is straight and its zero is the tangent point. `rows` = [{ s, d }] along the touching face. */
export function tangentByRoot(rows, touch = 0.03, lo = 0.05, hi = 0.8) {
  const near = rows.map((q, i) => (q.d < touch ? i : -1)).filter((i) => i >= 0); if (!near.length) return null;
  const solve = (step, from) => {
    const p = []; for (let i = from; i >= 0 && i < rows.length && rows[i].d < hi; i += step) if (rows[i].d > lo) p.push([rows[i].s, Math.sqrt(rows[i].d)]);
    if (p.length < 2) return null; const n = p.length, x = p.reduce((a, q) => a + q[0], 0) / n, y = p.reduce((a, q) => a + q[1], 0) / n;
    const m = p.reduce((a, q) => a + (q[0] - x) * (q[1] - y), 0) / p.reduce((a, q) => a + (q[0] - x) ** 2, 0); return x - y / m;
  };
  return { start: solve(-1, near[0]), end: solve(1, near.at(-1)) };
}
export function intervalsBelow(rows, gap) { const o = []; let a = null; rows.forEach((q, i) => { if (q.d <= gap && a === null) a = q.s; if (a !== null && (q.d > gap || i === rows.length - 1)) { o.push([a, q.d > gap ? rows[i - 1].s : q.s]); a = null; } }); return o; }

// ---- branch ----------------------------------------------------------------

/** Branch surface re-derived from fixture JSON: circular-arc centerline bending toward local +x,
 *  orientation Ry(yaw) Rx(tilt) Rz(roll), axis local z, semi-axes a = radius + taper u and a*oval. */
export function branchFrom(b) {
  const [cy, sy, cx, sx, cz, sz] = [b.yaw, b.tilt, b.roll].flatMap((d) => [Math.cos(d * DEG), Math.sin(d * DEG)]), k = b.bend, half = b.length / 2;
  // rows of R = Ry Rx Rz
  const R = [[cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx], [cx * sz, cx * cz, -sx], [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]];
  const co = Math.cos(b.ovalAngle * DEG), so = Math.sin(b.ovalAngle * DEG);
  const local = (p) => { const x = p[0] - b.center[0], y = p[1] - b.center[1], z = p[2] - b.center[2]; return [R[0][0] * x + R[1][0] * y + R[2][0] * z, R[0][1] * x + R[1][1] * y + R[2][1] * z, R[0][2] * x + R[1][2] * y + R[2][2] * z]; };
  const world = (q) => R.map((r, i) => dot(r, q) + b.center[i]);
  const surf = (u, f) => { // local surface point
    const a = b.radius + b.taper * u, e1 = a * Math.cos(f), e2 = a * b.oval * Math.sin(f), x = e1 * co - e2 * so, y = e1 * so + e2 * co, q = k * u;
    return Math.abs(k) < 1e-12 ? [x, y, u] : [(1 - Math.cos(q)) / k + x * Math.cos(q), y, Math.sin(q) / k - x * Math.sin(q)];
  };
  // Cross-section coordinates of a local point: u of its perpendicular plane, then position in the ellipse axes.
  const plane = (q) => {
    let u = q[2], x = q[0]; if (Math.abs(k) > 1e-12) { const rad = Math.hypot(1 / k - q[0], q[2]) * Math.sign(k); u = Math.atan2(q[2] * k, 1 - k * q[0]) / k; x = 1 / k - rad; }
    const e1 = x * co + q[1] * so, e2 = -x * so + q[1] * co, a = b.radius + b.taper * u; return { u, e1, e2, a, rho: Math.hypot(e1 / a, e2 / (a * b.oval)) };
  };
  /** Signed distance to the solid: global scan of (u, phi), then a shrinking pattern search. */
  const distance = (p) => {
    const q = local(p), c = plane(q), clampU = (u) => Math.max(-half, Math.min(half, u)), f = (u, a) => { const s = surf(clampU(u), a); return (s[0] - q[0]) ** 2 + (s[1] - q[1]) ** 2 + (s[2] - q[2]) ** 2; };
    let bu = c.u, bf = 0, best = Infinity; const span = Math.abs(b.taper) * (c.rho + 1) * c.a + Math.abs(c.rho - 1) * c.a * 0.2 + 0.5;
    for (let i = -3; i <= 3; i++) for (let j = 0; j < 48; j++) { const u = c.u + span * i / 3, a = j * Math.PI / 24, v = f(u, a); if (v < best) { best = v; bu = u; bf = a; } }
    for (let du = span / 3, da = Math.PI / 24; du > 1e-8 || da > 1e-9;) { let moved = false; for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const v = f(bu + i * du, bf + j * da); if (v < best) { best = v; bu += i * du; bf += j * da; moved = true; break; } } if (!moved) { du /= 2; da /= 2; } }
    const inside = c.rho < 1 && Math.abs(c.u) <= half, cap = Math.abs(Math.abs(c.u) - half); // inside its own perpendicular section = inside the solid
    if (inside) return -Math.min(Math.sqrt(best), cap);
    return Math.abs(c.u) > half && c.rho < 1 ? Math.min(Math.sqrt(best), cap) : Math.sqrt(best);
  };
  /** Cheap gap estimate; negative exactly when the point is inside the solid's side surface and length. */
  const rough = (p) => { const c = plane(local(p)), r = Math.hypot(c.e1, c.e2), g = c.rho > 1e-9 ? r * (1 - 1 / c.rho) : -c.a * b.oval, over = Math.abs(c.u) - half; return over <= 0 ? g : g > 0 ? Math.hypot(g, over) : over; };
  const axis = R.map((r) => r[2]);
  return { distance, rough, world, surf, axis, center: b.center, inside: (p) => rough(p) < 0 };
}

/** Smallest signed clearance over all vertices, edge midpoints and centroids of the triangles. This is a
 *  dense sample, not a bound. The cheap in-section gap picks the candidates; `distance` decides. */
export function minClearance(mesh, branch, { only = null, refine = 24 } = {}) {
  const { pos, idx, rest } = mesh, best = [], N = pos.length / 3; let worst = Infinity;
  const use = (x, y, z, f) => { const g = branch.rough([x, y, z]); if (g >= worst) return; best.push({ g, p: [x, y, z], f }); if (best.length >= 4 * refine) { best.sort((a, b) => a.g - b.g); best.length = refine; worst = best.at(-1).g; } };
  const seen = new Uint8Array(N), mean = (v, k) => v.reduce((a, i) => a + rest[3 * i + k], 0) / 3;
  for (let f = 0; f < idx.length; f += 3) {
    const v = [idx[f], idx[f + 1], idx[f + 2]]; if (only && !only(mean(v, 0), mean(v, 1))) continue; let x = 0, y = 0, z = 0;
    for (let e = 0; e < 3; e++) {
      const i = v[e], j = v[(e + 1) % 3], a = 3 * i, b = 3 * j; x += pos[a]; y += pos[a + 1]; z += pos[a + 2];
      if (!seen[i]) { seen[i] = 1; use(pos[a], pos[a + 1], pos[a + 2], f); }
      if (i < j || only) use((pos[a] + pos[b]) / 2, (pos[a + 1] + pos[b + 1]) / 2, (pos[a + 2] + pos[b + 2]) / 2, f);
    }
    use(x / 3, y / 3, z / 3, f);
  }
  best.sort((a, b) => a.g - b.g); best.length = Math.min(best.length, refine);
  let o = { d: Infinity };
  for (const q of best) { const d = branch.distance(q.p); if (d < o.d) o = { d, p: q.p, s: rest[3 * idx[q.f]], w: rest[3 * idx[q.f] + 1], ids: mesh.ids && [0, 1, 2].map((e) => mesh.ids[idx[q.f + e]]) }; }
  return o;
}

// ---- mesh checks -----------------------------------------------------------

/** Closed, consistently oriented, no degenerate triangles, outward facing (positive volume). */
export function meshChecks(mesh) {
  const { pos, idx } = mesh, N = pos.length / 3, edges = new Map(); let minArea = Infinity, volume = 0, duplicate = 0;
  for (let f = 0; f < idx.length; f += 3) {
    const [a, b, c] = [idx[f], idx[f + 1], idx[f + 2]], [A, B, C] = [a, b, c].map((i) => at(pos, i)); minArea = Math.min(minArea, len(cross(sub(B, A), sub(C, A))) / 2); volume += dot(A, cross(B, C)) / 6;
    for (const [i, j] of [[a, b], [b, c], [c, a]]) { const k = i * N + j; if (edges.has(k)) duplicate++; edges.set(k, f); }
  }
  let open = 0; for (const k of edges.keys()) if (!edges.has((k % N) * N + Math.floor(k / N))) open++;
  return { vertices: N, triangles: idx.length / 3, openEdges: open, duplicateEdges: duplicate, minArea, volume, euler: N - edges.size / 2 + idx.length / 3, finite: pos.every(Number.isFinite) };
}
/** Oriented boundary of one face, traced from its triangles. */
export function boundaryOf(idx, N) {
  const e = new Set(), next = new Map(); for (let f = 0; f < idx.length; f += 3) for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) e.add(idx[f + i] * N + idx[f + j]);
  for (const k of e) { const a = Math.floor(k / N), b = k % N; if (!e.has(b * N + a)) next.set(a, b); }
  const start = next.keys().next().value, loop = []; let v = start; do { loop.push(v); v = next.get(v); } while (v !== start && loop.length <= next.size);
  return { loop, closed: v === start && loop.length === next.size };
}
/** Same cyclic sequence? */
export const sameLoop = (a, b) => { const o = b.indexOf(a[0]); return a.length === b.length && o >= 0 && a.every((v, i) => v === b[(i + o) % b.length]); };

/** Principal stretch of every triangle against its rest (s, w). Values are ratio - 1. */
export function stretch(mesh) {
  const { pos, rest, idx } = mesh; let max = { v: -Infinity }, min = { v: Infinity };
  for (let f = 0; f < idx.length; f += 3) {
    const [a, b, c] = [idx[f], idx[f + 1], idx[f + 2]], x1 = rest[3 * b] - rest[3 * a], y1 = rest[3 * b + 1] - rest[3 * a + 1], x2 = rest[3 * c] - rest[3 * a], y2 = rest[3 * c + 1] - rest[3 * a + 1], det = x1 * y2 - x2 * y1;
    let ss = 0, sw = 0, ww = 0; for (let d = 0; d < 3; d++) { const p = pos[3 * b + d] - pos[3 * a + d], q = pos[3 * c + d] - pos[3 * a + d], gs = (p * y2 - q * y1) / det, gw = (q * x1 - p * x2) / det; ss += gs * gs; sw += gs * gw; ww += gw * gw; }
    const m = (ss + ww) / 2, r = Math.hypot((ss - ww) / 2, sw), hi = Math.sqrt(m + r) - 1, lo = Math.sqrt(Math.max(0, m - r)) - 1;
    if (hi > max.v) max = { v: hi, f }; if (lo < min.v) min = { v: lo, f };
  }
  const where = (q) => ({ value: q.v, s: (rest[3 * idx[q.f]] + rest[3 * idx[q.f + 1]] + rest[3 * idx[q.f + 2]]) / 3, w: (rest[3 * idx[q.f] + 1] + rest[3 * idx[q.f + 1] + 1] + rest[3 * idx[q.f + 2] + 1]) / 3, ids: mesh.ids ? [0, 1, 2].map((e) => mesh.ids[idx[q.f + e]]) : null });
  const M = where(max), m = where(min); return { max: M, min: m, worst: Math.max(M.value, -m.value), at: M.value >= -m.value ? M : m };
}

/** Where does segment pq cross triangle abc? */
function pierce(p, q, a, b, c) {
  const d = sub(q, p), e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) return null;
  const s = sub(p, a), u = dot(s, h) / det; if (u < 0 || u > 1) return null; const k = cross(s, e1), v = dot(d, k) / det; if (v < 0 || u + v > 1) return null; const t = dot(e2, k) / det; return t >= 0 && t <= 1 ? add(p, d, t) : null;
}
/** Triangle-triangle crossings of the whole closed mesh, broad phase on a hashed grid.
 *  Pairs that share a vertex are skipped; nothing else is. */
export function selfCrossings(mesh, { cell = 2.5, limit = 50 } = {}) {
  const { pos, idx, rest, ids } = mesh, F = idx.length / 3, lo = new Float64Array(3 * F), hi = new Float64Array(3 * F), grid = new Map(), hits = [];
  for (let f = 0; f < F; f++) for (let d = 0; d < 3; d++) { const x = pos[3 * idx[3 * f] + d], y = pos[3 * idx[3 * f + 1] + d], z = pos[3 * idx[3 * f + 2] + d]; lo[3 * f + d] = Math.min(x, y, z); hi[3 * f + d] = Math.max(x, y, z); }
  const tri = (f) => [0, 1, 2].map((e) => at(pos, idx[3 * f + e]));
  for (let f = 0; f < F && hits.length < limit; f++) {
    const c = [0, 1, 2].map((d) => [Math.floor(lo[3 * f + d] / cell), Math.floor(hi[3 * f + d] / cell)]), tested = new Set(); let A = null;
    for (let x = c[0][0]; x <= c[0][1]; x++) for (let y = c[1][0]; y <= c[1][1]; y++) for (let z = c[2][0]; z <= c[2][1]; z++) {
      const k = ((x + 4096) * 8192 + y + 4096) * 8192 + z + 4096, list = grid.get(k); if (!list) { grid.set(k, [f]); continue; }
      for (const g of list) {
        if (lo[3 * f] > hi[3 * g] || lo[3 * g] > hi[3 * f] || lo[3 * f + 1] > hi[3 * g + 1] || lo[3 * g + 1] > hi[3 * f + 1] || lo[3 * f + 2] > hi[3 * g + 2] || lo[3 * g + 2] > hi[3 * f + 2] || tested.has(g)) continue;
        tested.add(g); let shared = false; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (idx[3 * f + i] === idx[3 * g + j]) shared = true; if (shared) continue;
        A ||= tri(f); const B = tri(g); let p = null; for (let e = 0; e < 3 && !p; e++) p = pierce(A[e], A[(e + 1) % 3], ...B) || pierce(B[e], B[(e + 1) % 3], ...A);
        if (p) hits.push({ p, s: [rest[3 * idx[3 * f]], rest[3 * idx[3 * g]]], w: [rest[3 * idx[3 * f] + 1], rest[3 * idx[3 * g] + 1]], ids: [ids[idx[3 * f]], ids[idx[3 * g]]] });
      }
      list.push(f);
    }
  }
  return hits;
}

/** Arc length of a smooth line from its samples: each chord is lengthened to the arc that turns with its neighbours. */
export function arcLength(line) {
  const d = [], turn = []; for (let i = 1; i < line.length; i++) d.push(sub(line[i].p, line[i - 1].p));
  for (let i = 1; i < d.length; i++) turn.push(Math.atan2(len(cross(d[i - 1], d[i])), dot(d[i - 1], d[i])));
  let total = 0, tightest = Infinity; d.forEach((q, i) => { const t = ((turn[i - 1] ?? 0) + (turn[i] ?? 0)) / ((i > 0) + (i < d.length - 1) || 1) / 2, c = len(q); total += t > 1e-9 ? c * t / Math.sin(t) : c; if (t > 1e-9) tightest = Math.min(tightest, c / (2 * t)); });
  return { length: total, tightest };
}
/** Positional error of the pinned root section against where the request puts it: centre at base.position. */
export function rootError(mesh, request) {
  const mid = midSheet(mesh), root = materialLine(mid, 'spine')[0]; return dist(root.p, request.base.position);
}
/** Turning (deg, + toward the front) of the mid-surface section from its first to its last piece on each
 *  side of the spine, at the station nearest s. `share` is the part of the half width between those pieces. */
export function marginTurn(mid, s) {
  const rows = new Map(); for (const i of new Set(mid.idx)) { const q = mid.rest[3 * i]; if (!rows.has(q)) rows.set(q, []); rows.get(q).push(i); }
  const keys = [...rows.keys()].sort((a, b) => a - b), k = keys.reduce((a, b, i) => (Math.abs(b - s) < Math.abs(keys[a] - s) ? i : a), 0), row = (i) => rows.get(keys[i]).sort((a, b) => mid.rest[3 * a + 1] - mid.rest[3 * b + 1]);
  const ids = row(k), v = ids.map((i) => at(mid.pos, i)), h = (v.length - 1) / 2, lo = Math.max(0, k - 1), hi = Math.min(keys.length - 1, k + 1), T = unit(sub(at(mid.pos, row(hi)[h]), at(mid.pos, row(lo)[h])));
  const turn = (step) => { let t = 0; for (let i = 1; i < h; i++) { const a = sub(v[h + step * i], v[h + step * (i - 1)]), b = sub(v[h + step * (i + 1)], v[h + step * i]), c = cross(a, b); t += Math.atan2(len(c), dot(a, b)) * Math.sign(dot(c, T)) * step; } return t / DEG; };
  return { s: keys[k], left: turn(1), right: turn(-1), half: mid.rest[3 * ids.at(-1) + 1], share: (h - 1) / h };
}
/** Small deterministic generator (mulberry32). */
export const prng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
