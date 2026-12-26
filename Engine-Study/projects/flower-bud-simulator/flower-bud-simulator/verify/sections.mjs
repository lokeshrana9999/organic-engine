// Planar cuts rebuilt from triangles: closed loops, overlap between petals, thickness in the cut.
import { basis, dot, triNormal } from './geom.mjs';
import { TOL } from './tolerances.mjs';

/** Closed loops of petal p cut by plane (origin, normal). A vertex exactly on the plane counts as above it, so loops always close. */
export function cutPetal(snap, p, origin, normal, uw = basis(normal)) {
  const { P, I, mat, nv } = snap, [u, w] = uw, o = dot(origin, normal);
  const h = new Float64Array(p.vertexCount); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.vertexCount; i++) { const v = 3 * (p.vertexStart + i); h[i] = P[v] * normal[0] + P[v + 1] * normal[1] + P[v + 2] * normal[2] - o; if (h[i] < lo) lo = h[i]; if (h[i] > hi) hi = h[i]; }
  if (lo >= 0 || hi < 0) return { loops: [], open: 0 };
  const node = new Map(), next = new Map(); let open = 0;
  const cutAt = (a, b) => {
    const k = a < b ? a * nv + b : b * nv + a;
    if (!node.has(k)) {
      if (a > b) [a, b] = [b, a];
      const ha = h[a - p.vertexStart], hb = h[b - p.vertexStart], t = ha / (ha - hb);
      const q = [0, 1, 2].map((c) => P[3 * a + c] + t * (P[3 * b + c] - P[3 * a + c]) - origin[c]);
      node.set(k, [dot(q, u), dot(q, w)]);
    }
    return k;
  };
  for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) {
    const v = [I[i], I[i + 1], I[i + 2]], s = v.map((x) => h[x - p.vertexStart] >= 0);
    if (s[0] === s[1] && s[1] === s[2]) continue;
    let from, to; // leave through the edge going down, enter through the edge going up: keeps the solid on one side
    for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if (s[k] && !s[j]) from = cutAt(v[k], v[j]); else if (!s[k] && s[j]) to = cutAt(v[k], v[j]); }
    if (next.has(from)) open++; next.set(from, { to, tri: i / 3 });
  }
  const loops = [];
  while (next.size) {
    const s = next.keys().next().value, pts = [], tris = []; let k = s;
    while (next.has(k)) { const e = next.get(k); next.delete(k); pts.push(node.get(k)); tris.push(e.tri); k = e.to; }
    if (k !== s) open++;
    let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
    loops.push({ pts, tris, area: area / 2, material: tris.map((t) => mat[t]) });
  }
  return { loops, open };
}

const segs = (c) => c.loops.flatMap((l) => l.pts.map((a, i) => ({ a, b: l.pts[(i + 1) % l.pts.length], tri: l.tris[i], mat: l.material[i] })));
function insideLoops(S, x, y) { let c = false; for (const { a, b } of S) if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) c = !c; return c; }
function segCross(p, q) {
  const side = (s, r) => { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy); return l > 0 ? (dx * (r[1] - s.a[1]) - dy * (r[0] - s.a[0])) / l : 0; };
  const T = TOL.cross, a = side(p, q.a), b = side(p, q.b), c = side(q, p.a), d = side(q, p.b);
  return ((a > T && b < -T) || (a < -T && b > T)) && ((c > T && d < -T) || (c < -T && d > T));
}
/** Overlap area by scanlines: exact along each line, sampled across lines. */
function overlapArea(A, B, box, lines = 400) {
  const spans = (S, y) => { const x = []; for (const { a, b } of S) if ((a[1] > y) !== (b[1] > y)) x.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); return x.sort((p, q) => p - q); };
  const dy = (box[3] - box[1]) / lines; let s = 0;
  for (let i = 0; i < lines; i++) { const y = box[1] + (i + 0.5) * dy, a = spans(A, y), b = spans(B, y); for (let j = 0; j + 1 < a.length; j += 2) for (let k = 0; k + 1 < b.length; k += 2) s += Math.max(0, Math.min(a[j + 1], b[k + 1]) - Math.max(a[j], b[k])); }
  return s * dy;
}

export function cutAll(snap, plane) {
  const uw = basis(plane.normal), cuts = [], overlaps = []; let open = 0, tMin = Infinity, tSum = 0, tN = 0, tWhere = null;
  const faces = ['inner-face', 'outer-face'].map((n) => snap.materials.find((m) => m.name === n)?.id);
  const slantOf = (t) => Math.sqrt(Math.max(0, 1 - dot(triNormal(snap.P, snap.I, t), plane.normal) ** 2)); // 1 = cut square to the sheet
  for (const p of snap.petals) {
    const c = cutPetal(snap, p, plane.origin, plane.normal, uw); open += c.open;
    if (!c.loops.length) continue;
    const S = segs(c), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { a } of S) { box[0] = Math.min(box[0], a[0]); box[1] = Math.min(box[1], a[1]); box[2] = Math.max(box[2], a[0]); box[3] = Math.max(box[3], a[1]); }
    // Thickness: from the middle of each face segment, straight across the cut to the opposite face, corrected for a slanted cut.
    let min = Infinity;
    for (const s of S) {
      const f = faces.indexOf(s.mat); if (f < 0) continue;
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy); if (l < 1e-6) continue;
      const slant = slantOf(s.tri); if (slant < 0.7) continue;
      const mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2; let best = Infinity, hit = null;
      const nx = -dy / l, ny = dx / l;
      for (const sign of [1, -1]) {
        let t0 = Infinity, h0 = null;
        for (const q of S) { if (q === s) continue; const ex = q.b[0] - q.a[0], ey = q.b[1] - q.a[1], den = sign * (nx * ey - ny * ex); if (Math.abs(den) < 1e-12) continue; const rx = q.a[0] - mx, ry = q.a[1] - my, t = (rx * ey - ry * ex) / den, v = sign * (rx * ny - ry * nx) / den; if (t > 1e-9 && v >= 0 && v <= 1 && t < t0) { t0 = t; h0 = q; } }
        if (t0 < Infinity && insideLoops(S, mx + sign * nx * t0 / 2, my + sign * ny * t0 / 2) && t0 < best) { best = t0; hit = h0; }
      }
      if (hit && hit.mat === faces[1 - f]) { const t = best * (slant + slantOf(hit.tri)) / 2; tSum += t; tN++; if (t < min) min = t; if (t < tMin) { tMin = t; tWhere = p.id; } }
    }
    cuts.push({ id: p.id, S, box, loops: c.loops.length, area: Math.abs(c.loops.reduce((s, l) => s + l.area, 0)), thicknessMin: min });
  }
  for (let i = 0; i < cuts.length; i++) for (let j = i + 1; j < cuts.length; j++) {
    const A = cuts[i], B = cuts[j], box = [Math.max(A.box[0], B.box[0]), Math.max(A.box[1], B.box[1]), Math.min(A.box[2], B.box[2]), Math.min(A.box[3], B.box[3])];
    if (box[0] >= box[2] || box[1] >= box[3]) continue;
    const near = (S) => S.filter(({ a, b }) => Math.max(a[0], b[0]) >= box[0] && Math.min(a[0], b[0]) <= box[2] && Math.max(a[1], b[1]) >= box[1] && Math.min(a[1], b[1]) <= box[3]);
    const na = near(A.S), nb = near(B.S); let hit = false;
    for (const p of na) { for (const q of nb) if (segCross(p, q)) { hit = true; break; } if (hit) break; }
    const nested = !hit && (insideLoops(B.S, ...A.S[0].a) || insideLoops(A.S, ...B.S[0].a));
    if (hit || nested) { const area = overlapArea(A.S, B.S, box); if (hit || area > 1e-6) overlaps.push({ a: A.id, b: B.id, area }); }
  }
  return { name: plane.name, petals: cuts.map(({ id, loops, area, thicknessMin }) => ({ id, loops, area, thicknessMin })), openLoops: open, overlaps, thicknessMin: tMin, thicknessMean: tSum / tN, thicknessAt: tWhere };
}

/** Axis planes, horizontal planes, and the same planes moved by half a mesh cell. */
export function sectionPlanes(snap, count) {
  const { P, base } = snap; let cx = 0, cy = 0, lo = Infinity, hi = -Infinity;
  if (base) { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let v = base.vertexStart; v < base.vertexStart + base.vertexCount; v++) { b[0] = Math.min(b[0], P[3 * v]); b[1] = Math.min(b[1], P[3 * v + 1]); b[2] = Math.max(b[2], P[3 * v]); b[3] = Math.max(b[3], P[3 * v + 1]); } cx = (b[0] + b[2]) / 2; cy = (b[1] + b[3]) / 2; }
  const steps = [];
  for (const p of snap.petals) {
    for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) { lo = Math.min(lo, P[3 * v + 2]); hi = Math.max(hi, P[3 * v + 2]); }
    const s = p.spineVertices.outer; for (let i = 1; i < s.length; i++) steps.push(Math.hypot(...[0, 1, 2].map((k) => P[3 * s[i] + k] - P[3 * s[i - 1] + k])));
  }
  steps.sort((a, b) => a - b); const half = (steps[steps.length >> 1] ?? 1) / 2, out = [];
  for (let i = 0; i < count; i++) {
    const a = Math.PI * i / count, n = [-Math.sin(a), Math.cos(a), 0], deg = (180 * i / count).toFixed(1);
    out.push({ name: `axis@${deg}deg`, kind: 'axis', origin: [cx, cy, 0], normal: n }, { name: `axis@${deg}deg+half`, kind: 'axis-offset', origin: [cx + half * n[0], cy + half * n[1], 0], normal: n });
    const z = lo + (hi - lo) * (i + 0.5) / count;
    out.push({ name: `z=${z.toFixed(2)}`, kind: 'height', origin: [cx, cy, z], normal: [0, 0, 1] }, { name: `z=${(z + half).toFixed(2)}+half`, kind: 'height-offset', origin: [cx, cy, z + half], normal: [0, 0, 1] });
  }
  return { planes: out, halfCell: half };
}

export function sections(snap, count) {
  const { planes, halfCell } = sectionPlanes(snap, count), cuts = planes.map((p) => ({ kind: p.kind, ...cutAll(snap, p) }));
  const finite = cuts.filter((c) => Number.isFinite(c.thicknessMin)), w = finite.reduce((m, c) => (!m || c.thicknessMin < m.thicknessMin ? c : m), null);
  return { planes: cuts.length, halfCell, openLoops: cuts.reduce((s, c) => s + c.openLoops, 0), overlaps: cuts.flatMap((c) => c.overlaps.map((o) => ({ plane: c.name, ...o }))), thicknessMin: w?.thicknessMin ?? null, thicknessAt: w ? `${w.thicknessAt} ${w.name}` : null, thicknessMean: finite.length ? finite.reduce((s, c) => s + c.thicknessMean, 0) / finite.length : null, cuts };
}
