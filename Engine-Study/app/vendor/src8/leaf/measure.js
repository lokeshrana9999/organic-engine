// Measurements and conflict checks on a built surface.
import { sub, cross, dot } from './vec.js';
import { widthAt, halfSection, sectionBuffer, sectionTerms, SECTION_STEPS } from './blade.js';

// How each margin answers the bend and the branch. Two responses, both reported:
//   open  share of cup and curl kept where the spine bends hard (1 = all of it)
//   lift  smallest extra outward curvature that clears the branch
// Both are spread along the blade with a bounded slope so the sheet stays smooth.
function spread(a, rate, ds) { // smallest function >= a whose slope never exceeds rate
  for (let i = 1; i < a.length; i++) a[i] = Math.max(a[i], a[i - 1] - rate * ds);
  for (let i = a.length - 2; i >= 0; i--) a[i] = Math.max(a[i], a[i + 1] - rate * ds);
}
export function solveLifts(blade, request, frames, segments, branch, topo, sign, carried) {
  const S = topo.S, ds = blade.length / S, left = new Float64Array(S + 1), right = new Float64Array(S + 1), openLeft = new Float64Array(S + 1).fill(1), openRight = new Float64Array(S + 1).fill(1), blocked = [];
  const out = { left, right, openLeft, openRight, blocked };
  if (carried) {
    const n = carried.liftLeft.length - 1;
    for (let i = 0; i <= S; i++) for (const [o, q] of [[left, carried.liftLeft], [right, carried.liftRight], [openLeft, carried.openLeft], [openRight, carried.openRight]]) { const t = i / S * n, k = Math.min(n - 1, Math.floor(t)); o[i] = q[k] + (q[k + 1] - q[k]) * (t - k); }
    return out;
  }
  if (request.response.strain === 'relax') relaxSections(blade, request, segments, topo, out);
  if (!sign || request.response.margins === 'rigid') return out;
  const buf = sectionBuffer(), h = blade.thickness / 2, need = h - 5e-4, maxTurn = request.response.maxLift * Math.PI / 180;
  for (let i = 0; i <= S; i++) {
    const s = blade.length * i / S, half = widthAt(blade, s) / 2, { P, B, N } = frames[i];
    const base = branch.clearance(P);
    if (base > half + h || base < need - 0.05) continue;   // out of reach, or the spine itself is the problem
    const q = sectionTerms(request, blade, s, half, [openLeft[i], openRight[i]]);
    for (const side of [1, -1]) {
      const worst = (lift) => {
        halfSection(half, side > 0 ? q.cupLeft : q.cupRight, side > 0 ? q.left : q.right, lift, buf);
        let m = Infinity;
        for (let k = 3; k <= SECTION_STEPS; k += 3) {
          const x = side * buf.x[k], z = buf.z[k];
          m = Math.min(m, branch.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]));
          if (m < need) return m;
        }
        return m;
      };
      if (worst(0) >= need) continue;
      const max = maxTurn / half; let lo = 0, hi = Math.min(max, 0.02), ok = false;
      for (;;) { if (worst(sign * hi) >= need) { ok = true; break; } lo = hi; if (hi >= max) break; hi = Math.min(max, hi * 2); }
      if (!ok) { blocked.push({ s, side: side > 0 ? 'left' : 'right' }); continue; }
      for (let k = 0; k < 16; k++) { const m = (lo + hi) / 2; if (worst(sign * m) >= need) hi = m; else lo = m; }
      (side > 0 ? left : right)[i] = hi * half;   // edge angle for now, radians
    }
  }
  for (const a of [left, right]) {
    spread(a, 0.6 / blade.maxWidth, ds);
    for (let i = 0; i <= S; i++) a[i] *= sign / (widthAt(blade, blade.length * i / S) / 2);
  }
  return out;
}

// Opens cup and curl where the spine bend would overstretch the margins. A fibre
// at height z and width w changes length by about
// |bend * z| + (|twist * w| + slope)^2 / 2, with slope the rate at which the
// section is allowed to open along the blade. The target is 80% of the limit.
// The finished surface is measured afterwards; this estimate decides nothing.
function relaxSections(blade, request, segments, topo, out) {
  const S = topo.S, ds = blade.length / S, bend = new Float64Array(S + 1), twist = new Float64Array(S + 1), buf = sectionBuffer(), target = 0.8 * request.limits.maxStretch, slope = 0.06;
  for (const [a, b, k, q] of segments) for (let i = Math.max(0, Math.ceil(a / ds - 1 - 1e-9)); i <= Math.min(S, Math.floor(b / ds + 1 + 1e-9)); i++) { bend[i] = Math.max(bend[i], Math.abs(k)); twist[i] = Math.max(twist[i], Math.abs(q)); }
  for (const [side, open] of [[1, out.openLeft], [-1, out.openRight]]) {
    let tallest = 0; const cut = new Float64Array(S + 1);
    for (let i = 0; i <= S; i++) {
      const s = blade.length * i / S, half = widthAt(blade, s) / 2;
      const height = (k) => { const q = sectionTerms(request, blade, s, half, [k, k]); halfSection(half, side > 0 ? q.cupLeft : q.cupRight, side > 0 ? q.left : q.right, 0, buf); let m = 0; for (const z of buf.z) m = Math.max(m, Math.abs(z)); return m; };
      const full = height(1); tallest = Math.max(tallest, full);
      const max = Math.max(0, target - (twist[i] * half + slope) ** 2 / 2) / Math.max(bend[i], 1e-9);
      if (full <= max) continue;
      let lo = 0, hi = 1; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (height(m) <= max) lo = m; else hi = m; }
      cut[i] = 1 - lo;
    }
    spread(cut, slope / Math.max(tallest, 0.5), ds);
    for (let i = 0; i <= S; i++) open[i] = 1 - cut[i];
  }
}

// Principal stretch of the mid-surface, evaluated on the continuous strip
// rather than on triangles, so the verdict does not depend on where stations
// fall. With section coordinates x(w), z(w) at station s:
//   X_w = cos(a) B + sin(a) N
//   X_s = (1 - bend z) T + (x_s - twist z) B + (z_s + twist x) N
// Each spine segment is evaluated with the sections at both of its stations, so
// jumps in bend or twist at the contact ends are seen from both sides.
export function measureStretch(blade, request, segments, topo, lifts) {
  const { S, A } = topo, H = A / 2, ds = blade.length / S, stride = SECTION_STEPS / H, row = A + 1, buf = sectionBuffer();
  const x = new Float64Array((S + 1) * row), z = new Float64Array((S + 1) * row), ang = new Float64Array((S + 1) * row), hw = new Float64Array(S + 1);
  for (let i = 0; i <= S; i++) {
    const s = ds * i, half = hw[i] = widthAt(blade, s) / 2, q = sectionTerms(request, blade, s, half, [lifts.openLeft[i], lifts.openRight[i]]);
    for (const side of [1, -1]) {
      halfSection(half, side > 0 ? q.cupLeft : q.cupRight, side > 0 ? q.left : q.right, side > 0 ? lifts.left[i] : lifts.right[i], buf);
      for (let m = 0; m <= H; m++) { const k = i * row + H + side * m; x[k] = side * buf.x[m * stride]; z[k] = buf.z[m * stride]; ang[k] = side * buf.a[m * stride]; }
    }
  }
  let max = -Infinity, min = Infinity, atMax = null, atMin = null; const field = new Float64Array(S * A);
  for (const [a, b, bend, twist] of segments) {
    const i = Math.min(S - 1, Math.max(0, Math.floor((a + b) / 2 / ds)));
    for (let j = 0; j <= A; j++) {
      const v = (j - H) / H, k0 = i * row + j, k1 = k0 + row;
      for (const k of [k0, k1]) {
        const c = Math.cos(ang[k]), n = Math.sin(ang[k]), slide = v * (hw[i + 1] - hw[i]) / ds;    // fixed w, not fixed fraction
        const xs = (x[k1] - x[k0]) / ds - c * slide, zs = (z[k1] - z[k0]) / ds - n * slide;
        const t = 1 - bend * z[k], u = xs - twist * z[k], y = zs + twist * x[k];
        const E = t * t + u * u + y * y, F = u * c + y * n, m = (E + 1) / 2, d = Math.hypot((E - 1) / 2, F);
        const hi = Math.sqrt(m + d) - 1, lo = Math.sqrt(Math.max(0, m - d)) - 1, i1 = k === k0 ? i : i + 1;
        if (hi > max) { max = hi; atMax = { s: ds * i1, w: v * hw[i1], materialId: topo.materialIds[k] }; }
        if (lo < min) { min = lo; atMin = { s: ds * i1, w: v * hw[i1], materialId: topo.materialIds[k] }; }
        const f = hi > -lo ? hi : lo, q = i * A + Math.min(A - 1, j); if (Math.abs(f) > Math.abs(field[q])) field[q] = f;
      }
    }
  }
  return { max, min, atMax, atMin, field, method: 'continuous strip, sampled at every spine segment and width mark' };
}

// Signed clearance of every face vertex that can be near the branch. Vertices
// proven out of reach by the 1-Lipschitz property are left as NaN.
export function measureClearance(positions, frames, blade, branch, topo, reach = 6) {
  const { S, A, row, sheet } = topo, d = new Float64Array(2 * sheet).fill(NaN);
  let min = Infinity, at = -1, evaluated = 0, unconverged = 0, skippedBound = Infinity;
  for (let i = 0; i <= S; i++) {
    const lim = widthAt(blade, blade.length * i / S) / 2 + blade.thickness, c = branch.clearance(frames[i].P);
    if (c - lim > reach) { skippedBound = Math.min(skippedBound, c - lim); continue; }
    for (let g = 0; g < 2; g++) for (let j = 0; j <= A; j++) {
      const v = g * sheet + i * row + j, p = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
      const f = branch.foot(p), q = f.over <= 0 ? f.d : f.d > 0 ? Math.hypot(f.d, f.over) : f.over;
      if (!f.converged && q > -1) unconverged++;
      d[v] = q; evaluated++; if (q < min) { min = q; at = v; }
    }
  }
  // Flat triangles sag between vertices. Where vertices touch, sample edge
  // midpoints and centroids too.
  let faceMin = Infinity, faceAt = null; const near = 0.06;
  const probe = (...v) => {
    const p = [0, 0, 0]; for (const k of v) { if (!(d[k] < near)) return; for (let q = 0; q < 3; q++) p[q] += positions[3 * k + q] / v.length; }
    const c = branch.clearance(p); evaluated++; if (c < faceMin) { faceMin = c; faceAt = { materialIds: v.map((k) => topo.materialIds[k]), point: p }; }
  };
  for (let g = 0; g < 2; g++) for (let i = 0; i < S; i++) for (let j = 0; j <= A; j++) {
    const a = g * sheet + i * row + j, b = a + row; probe(a, b);
    if (j < A) { probe(a, a + 1); probe(a, b + 1); probe(a, b, b + 1); probe(a, b + 1, a + 1); }
  }
  return { perVertex: d, min: Math.min(min, skippedBound), minVertex: at, faceMin, faceAt, evaluated, unconverged };
}

function runs(L, S, f, tol) { // intervals of s where f(i) <= tol, linear crossings
  const out = []; let open = null;
  for (let i = 0; i <= S; i++) {
    const v = f(i), on = v <= tol, s = L * i / S;
    if (on && open === null) { const p = i ? f(i - 1) : NaN; open = Number.isFinite(p) ? s - (L / S) * (tol - v) / (p - v) : s; }
    if (!on && open !== null) { const p = f(i - 1); out.push([open, Number.isFinite(v) ? s - (L / S) * (v - tol) / (v - p) : L * (i - 1) / S]); open = null; }
  }
  if (open !== null) out.push([open, L]);
  return out;
}
export function contactIntervals(clear, blade, topo, tol) {
  const { S, A, row, sheet } = topo, o = {};
  for (const [name, j] of [['spine', A / 2], ['left', A], ['right', 0]]) {
    const f = (i) => { const a = clear.perVertex[i * row + j], b = clear.perVertex[sheet + i * row + j]; return Number.isNaN(a) ? NaN : Math.min(a, b); };
    o[name] = runs(blade.length, S, f, tol).map(([a, b]) => ({ start: a, end: b, length: b - a }));
  }
  return o;
}

// Vertices deeper than the tolerance, grouped by part of the blade.
export function findClips(clear, rest, topo, blade, tol, positions) {
  const g = {};
  for (let v = 0; v < clear.perVertex.length; v++) {
    const d = clear.perVertex[v]; if (!(d < -tol)) continue;
    const s = rest[3 * v], w = rest[3 * v + 1], half = widthAt(blade, s) / 2, part = Math.abs(w) < 0.34 * half ? 'spine' : w > 0 ? 'left margin' : 'right margin';
    const q = g[part] ||= { part, depth: 0, count: 0, start: Infinity, end: -Infinity };
    q.count++; q.start = Math.min(q.start, s); q.end = Math.max(q.end, s);
    if (-d > q.depth) Object.assign(q, { depth: -d, materialId: topo.materialIds[v], s, w, face: v >= topo.sheet ? 'back' : 'front', point: Array.from(positions.slice(3 * v, 3 * v + 3)) });
  }
  return Object.values(g);
}

// Triangle crossings between stretches of blade that are not neighbours.
export function findSelfCrossings(positions, blade, topo, separation = 8, limit = 400) {
  const { S, A, row, sheet } = topo, box = new Float64Array(6 * S), hits = [];
  for (let i = 0; i < S; i++) {
    const o = 6 * i; box.fill(Infinity, o, o + 3); box.fill(-Infinity, o + 3, o + 6);
    for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) for (let j = 0; j <= A; j++) { const v = 3 * (g * sheet + (i + r) * row + j); for (let d = 0; d < 3; d++) { const x = positions[v + d]; if (x < box[o + d]) box[o + d] = x; if (x > box[o + 3 + d]) box[o + 3 + d] = x; } }
  }
  const at = (v) => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
  const rowTris = (i) => {
    const t = [], F = (a, j) => a * row + j, K = (a, j) => sheet + a * row + j;
    for (let j = 0; j < A; j++) t.push([F(i, j), F(i + 1, j), F(i + 1, j + 1)], [F(i, j), F(i + 1, j + 1), F(i, j + 1)], [K(i, j), K(i + 1, j + 1), K(i + 1, j)], [K(i, j), K(i, j + 1), K(i + 1, j + 1)]);
    for (const j of [0, A]) t.push([F(i, j), F(i + 1, j), K(i + 1, j)], [F(i, j), K(i + 1, j), K(i, j)]);
    if (i === S - 1) for (let j = 0; j < A; j++) t.push([F(S, j), K(S, j), K(S, j + 1)], [F(S, j), K(S, j + 1), F(S, j + 1)]);
    return t.map((q) => { const p = q.map(at); return { v: q, p, lo: [0, 1, 2].map((d) => Math.min(p[0][d], p[1][d], p[2][d])), hi: [0, 1, 2].map((d) => Math.max(p[0][d], p[1][d], p[2][d])) }; });
  };
  const memo = new Map(), tris = (i) => { let t = memo.get(i); if (!t) memo.set(i, t = rowTris(i)); return t; };
  const gap = Math.max(2, Math.ceil(separation / (blade.length / S)));
  let pairs = 0;
  outer: for (let i = 0; i < S; i++) for (let k = i + gap; k < S; k++) {
    const a = 6 * i, b = 6 * k;
    if (box[a] > box[b + 3] || box[b] > box[a + 3] || box[a + 1] > box[b + 4] || box[b + 1] > box[a + 4] || box[a + 2] > box[b + 5] || box[b + 2] > box[a + 5]) continue;
    for (const t of tris(i)) for (const u of tris(k)) {
      if (t.lo[0] > u.hi[0] || u.lo[0] > t.hi[0] || t.lo[1] > u.hi[1] || u.lo[1] > t.hi[1] || t.lo[2] > u.hi[2] || u.lo[2] > t.hi[2]) continue;
      pairs++;
      const p = triTri(t.p, u.p);
      if (p) { hits.push({ s1: blade.length * (i + 0.5) / S, s2: blade.length * (k + 0.5) / S, point: p, ids: [topo.materialIds[t.v[0]], topo.materialIds[u.v[0]]] }); if (hits.length >= limit) break outer; }
    }
  }
  return { hits, pairsTested: pairs, separation, truncated: hits.length >= limit };
}
function segTri(a, b, t) {
  const e1 = sub(t[1], t[0]), e2 = sub(t[2], t[0]), d = sub(b, a), p = cross(d, e2), det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return null;
  const s = sub(a, t[0]), u = dot(s, p) / det; if (u < 0 || u > 1) return null;
  const q = cross(s, e1), v = dot(d, q) / det; if (v < 0 || u + v > 1) return null;
  const r = dot(e2, q) / det; return r < 0 || r > 1 ? null : [a[0] + r * d[0], a[1] + r * d[1], a[2] + r * d[2]];
}
export function triTri(a, b) {
  for (let i = 0; i < 3; i++) { const p = segTri(a[i], a[(i + 1) % 3], b) || segTri(b[i], b[(i + 1) % 3], a); if (p) return p; }
  return null;
}

// Cuts an indexed triangle mesh with a plane {normal, offset}: dot(x, normal) = offset.
export function sectionMesh(positions, indices, plane) {
  const n = plane.normal, o = plane.offset, segs = [], tri = [], side = (v) => positions[3 * v] * n[0] + positions[3 * v + 1] * n[1] + positions[3 * v + 2] * n[2] - o;
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]], d = v.map(side), p = [];
    for (let k = 0; k < 3; k++) {
      const a = d[k], b = d[(k + 1) % 3];
      if ((a >= 0) !== (b >= 0)) { const r = a / (a - b), i = 3 * v[k], j = 3 * v[(k + 1) % 3]; p.push([0, 1, 2].map((q) => positions[i + q] + r * (positions[j + q] - positions[i + q]))); }
    }
    if (p.length === 2) { segs.push(p); tri.push(t / 3); }
  }
  return { segments: segs, triangles: tri };
}
