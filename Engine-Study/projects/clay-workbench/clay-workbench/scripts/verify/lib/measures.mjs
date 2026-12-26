// Trial-level measurements built only from exported arrays (positions, rest, indices, ids).
import { at, sub, add, mul, dot, cross, unit, len, vertexNormals } from './mesh.mjs';
import { section, compare } from './section.mjs';
import { triGrid } from './proximity.mjs';
import { straightPath } from './geodesic.mjs';

export const D = 8192;
export const restOf = m => ({ positions: m.rest, indices: m.indices });
export const s5 = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10);
const solve = y => { let a = 0, b = 1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (s5(m) < y) a = m; else b = m; } return a; };
export const S5_10_90 = solve(0.9) - solve(0.1);

// Where a world point sits on the exported rest surface, as a root-face anchor usable in a stroke.
export function locate(mesh, grid, p) {
  const h = grid.closest(p), f = h.face, b = [0, 0, 0]; for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) b[j] += h.bary[k] * mesh.cornerBary[9 * f + 3 * k + j] / D;
  const s = b[0] + b[1] + b[2]; return { anchor: { face: mesh.faceRoot[f], bary: b.map(x => x / s) }, face: f, point: h.point, off: h.distance };
}
// Inverse: evaluate a root anchor on the exported rest triangles.
export function placeAnchor(mesh, { face, bary }) {
  for (let f = 0; f < mesh.faceRoot.length; f++) {
    if (mesh.faceRoot[f] !== face) continue; const c = mesh.cornerBary.subarray(9 * f, 9 * f + 9), q = bary.map(x => x * D);
    const det = (a, b, d) => a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0]);
    const A = c.subarray(0, 3), B = c.subarray(3, 6), C = c.subarray(6, 9), T = det(A, B, C), w = [det(q, B, C) / T, det(A, q, C) / T, det(A, B, q) / T];
    if (w.every(x => x >= -1e-9)) { const I = mesh.indices; return { face: f, point: add(add(mul(at(mesh.rest, I[3 * f]), w[0]), mul(at(mesh.rest, I[3 * f + 1]), w[1])), mul(at(mesh.rest, I[3 * f + 2]), w[2])) }; }
  }
  return null;
}
// Displacement heights recomputed from positions and rest, not read from mesh.height.
export function heights(mesh) {
  const N = vertexNormals(restOf(mesh)), h = new Float64Array(mesh.positions.length / 3);
  for (let i = 0; i < h.length; i++) { const d = sub(at(mesh.positions, i), at(mesh.rest, i)); h[i] = len(d) * Math.sign(dot(d, at(N, i))); }
  return h;
}
// Height profile where a plane cuts the REST surface, so spacing is measured in the coordinates strokes live in.
export function restProfile(mesh, plane, h, faceFilter, seed) {
  const s = section(restOf(mesh), plane, faceFilter); let best = null, bd = Infinity;
  for (const c of s.chains) for (const p of c.points) { const d = len(sub(p, seed)); if (d < bd) { bd = d; best = c; } }
  if (!best) return null;
  const pts = best.nodes.map(n => ({ h: h[n.edge[0]] * (1 - n.t) + h[n.edge[1]] * n.t, p: n.p, d: [0, 1, 2].map(j => { const a = mesh.positions[3 * n.edge[0] + j], b = mesh.positions[3 * n.edge[1] + j]; return a + n.t * (b - a); }) }));
  let L = 0; pts[0].s = 0; for (let i = 1; i < pts.length; i++) { L += len(sub(pts[i].p, pts[i - 1].p)); pts[i].s = L; }
  return { pts, faces: best.faces };
}
// Keep only the bump next to the seed point: a section can cross a bent stroke more than once.
export function localBump(profile, seed, half) { const c = profile.pts.reduce((a, q) => len(sub(q.p, seed)) < len(sub(a.p, seed)) ? q : a); return { center: c.s, pts: profile.pts.filter(q => Math.abs(q.s - c.s) <= half) }; }
// Shoulder width from the 10-90 % rise of a reference profile, scaled by the quintic's own 10-90 fraction.
export function wavelength(bump) {
  const p = bump.pts, peak = p.reduce((m, q) => Math.max(m, Math.abs(q.h)), 0), i0 = p.findIndex(q => Math.abs(q.h) >= 0.999 * peak); if (!(peak > 0)) return null;
  const crossAt = (from, step, y) => { for (let i = from; i + step >= 0 && i + step < p.length; i += step) { const a = Math.abs(p[i].h), b = Math.abs(p[i + step].h); if (a >= y && b < y) return p[i].s + (p[i + step].s - p[i].s) * (a - y) / (a - b); } return NaN; };
  const left = Math.abs(crossAt(i0, -1, 0.9 * peak) - crossAt(i0, -1, 0.1 * peak)), right = Math.abs(crossAt(i0, 1, 0.9 * peak) - crossAt(i0, 1, 0.1 * peak));
  return { peak, left: 2 * left / S5_10_90, right: 2 * right / S5_10_90, lambda: 2 * Math.min(left, right) / S5_10_90 };
}
// Intervals per wavelength on a test profile. The worst gap decides; the mean count is context only.
export function intervals(bump, lambda, floor = 1e-12) {
  const p = bump.pts; let gap = 0, wit = null, n = 0, a = Infinity, b = -Infinity;
  for (let i = 1; i < p.length; i++) if (Math.abs(p[i].h) > floor || Math.abs(p[i - 1].h) > floor) { const g = p[i].s - p[i - 1].s; if (g > 1e-3 * lambda) n++; a = Math.min(a, p[i - 1].s); b = Math.max(b, p[i].s); if (g > gap) { gap = g; wit = p[i].p; } }
  return { worst: lambda / gap, mean: n * lambda / (b - a), count: n, support: b - a, maxGap: gap, witness: wit };
}
// Rounded centreline rebuilt from anchors alone: geodesic legs plus circular fillets in the local tangent plane.
export function centreline(mesh, anchors, rho, { samples = 160 } = {}) {
  const R = restOf(mesh), grid = triGrid(R), N = vertexNormals(R), P = anchors.map(a => placeAnchor(mesh, a)); if (P.some(p => !p)) return null;
  const legs = []; for (let i = 1; i < P.length; i++) { const l = straightPath(R, grid, P[i - 1], P[i], { samples }); if (!l) return null; legs.push(l.points); }
  const turns = [];
  const cut = (pts, L, fromEnd) => { const q = fromEnd ? pts.slice().reverse() : pts; let s = 0, i = 1; for (; i < q.length; i++) { const d = len(sub(q[i], q[i - 1])); if (s + d >= L) break; s += d; } const t = unit(sub(q[Math.min(i, q.length - 1)], q[i - 1])), r = [add(q[i - 1], mul(t, L - s)), ...q.slice(i)]; return fromEnd ? r.reverse() : r; };
  for (let i = 1; i < legs.length; i++) {
    const C = P[i].point, h = grid.closest(C), I = mesh.indices, n = unit([0, 1, 2].map(j => h.bary.reduce((s, w, k) => s + w * N[3 * I[3 * h.face + k] + j], 0)));
    const probe = Math.min(rho, 0.1), flat = v => unit(sub(v, mul(n, dot(v, n)))), A = cut(legs[i - 1], probe, true).at(-1), B = cut(legs[i], probe, false)[0], t1 = flat(sub(C, A)), t2 = flat(sub(B, C));
    const ang = Math.atan2(dot(cross(t1, t2), n), dot(t1, t2)); if (Math.abs(ang) < 1e-3) continue;
    const T = rho * Math.tan(Math.abs(ang) / 2), side = mul(cross(n, t1), Math.sign(ang)), S = add(C, mul(t1, -T)), O = add(S, mul(side, rho)), arc = [], m = 240;
    for (let k = 0; k <= m; k++) { const a = Math.abs(ang) * k / m; arc.push(grid.closest(add(O, add(mul(side, -rho * Math.cos(a)), mul(t1, rho * Math.sin(a))))).point); }
    legs[i - 1] = cut(legs[i - 1], T, true); legs[i] = cut(legs[i], T, false); turns.push({ after: i - 1, angleDeg: ang * 180 / Math.PI, rho, arcLength: Math.abs(ang) * rho, points: arc, tangentLength: T });
  }
  const all = []; legs.forEach((l, i) => { all.push(...l); const t = turns.find(q => q.after === i); if (t) all.push(...t.points); });
  return { points: all, turns, legs, grid };
}
// Walk a curve over a mesh and record where the containing triangle changes: those are the sampling nodes the curve really has.
export function walkCurve(mesh, curve, h, step) {
  const G = triGrid(restOf(mesh)), I = mesh.indices; let s = 0, prev = -1, last = 0, worst = 0, n = 0, dev = 0, hs = [], wit = null, S = 0; for (let i = 1; i < curve.length; i++) S += len(sub(curve[i], curve[i - 1]));
  for (let i = 1; i < curve.length; i++) { const a = curve[i - 1], b = curve[i], L = len(sub(b, a)), m = Math.max(1, Math.ceil(L / step)); for (let k = i === 1 ? 0 : 1; k <= m; k++) { const p = add(mul(a, 1 - k / m), mul(b, k / m)), c = G.closest(p), at_ = s + L * k / m; dev = Math.max(dev, c.distance); hs.push(c.bary.reduce((x, w, q) => x + w * h[I[3 * c.face + q]], 0)); if (c.face !== prev) { if (prev >= 0) { n++; if (at_ - last > worst) { worst = at_ - last; wit = { face: prev, at: p }; } last = at_; } prev = c.face; } } s += L; }
  if (S - last > worst) worst = S - last;
  return { crossings: n, intervals: n + 1, worst: S / worst, maxGap: worst, length: S, heights: hs, witness: wit, offSurface: dev };
}
// Parentage as geometry: every root must be tiled exactly (integer areas) by leaves that lie inside it.
const area2 = (c, o = 0) => { const [a, b] = [[c[o + 3] - c[o], c[o + 4] - c[o + 1]], [c[o + 6] - c[o], c[o + 7] - c[o + 1]]]; return a[0] * b[1] - a[1] * b[0]; };
export function rootCoverage(mesh, roots) {
  const cover = new Float64Array(roots), bad = [];
  for (let f = 0; f < mesh.faceRoot.length; f++) { const c = mesh.cornerBary.subarray(9 * f, 9 * f + 9), a = area2(c); if (!(a > 0)) bad.push({ face: f, id: mesh.faceId[f], reason: 'flipped or empty in root frame' }); for (let k = 0; k < 9; k += 3) if (c[k] + c[k + 1] + c[k + 2] !== D || c[k] > D || c[k + 1] > D || c[k + 2] > D) { bad.push({ face: f, id: mesh.faceId[f], reason: 'corner outside root' }); break; } cover[mesh.faceRoot[f]] += a; }
  for (let r = 0; r < roots; r++) if (cover[r] !== D * D) bad.push({ root: r, covered: cover[r] / (D * D) });
  return bad;
}
// A rebind's parent map read as a geometric claim: relation 0 same corners, 1 inside the named old face, 2 exactly tiled by old faces.
export function parentMapErrors(oldM, newM, map) {
  const bad = [], count = [0, 0, 0, 0], idx = new Map(), byRoot = new Map(), c = (m, f) => m.cornerBary.subarray(9 * f, 9 * f + 9); for (let f = 0; f < oldM.faceId.length; f++) { idx.set(oldM.faceId[f], f); const r = oldM.faceRoot[f]; if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push(f); }
  const side = (T, i, j, x, y) => (T[3 * j] - T[3 * i]) * (y - T[3 * i + 1]) - (T[3 * j + 1] - T[3 * i + 1]) * (x - T[3 * i]), inside = (T, x, y) => side(T, 0, 1, x, y) >= 0 && side(T, 1, 2, x, y) >= 0 && side(T, 2, 0, x, y) >= 0;
  for (let f = 0; f < newM.faceId.length; f++) {
    const rel = map.faces.relation[f], T = c(newM, f), o = idx.get(map.faces.ancestor[f]); count[rel]++;
    if (rel === 0 || rel === 1) { if (o === undefined || oldM.faceRoot[o] !== newM.faceRoot[f]) { bad.push({ face: newM.faceId[f], reason: 'ancestor missing or on another root' }); continue; } const Q = c(oldM, o), all = [0, 1, 2].every(k => inside(Q, T[3 * k], T[3 * k + 1])), same = area2(T) === area2(Q); if (!all || same !== (rel === 0)) bad.push({ face: newM.faceId[f], ancestor: map.faces.ancestor[f], rel, reason: 'not inside the named ancestor' }); }
    else if (rel === 2) { let a = 0; for (const g of byRoot.get(newM.faceRoot[f]) ?? []) { const Q = c(oldM, g); if (inside(T, (Q[0] + Q[3] + Q[6]) / 3, (Q[1] + Q[4] + Q[7]) / 3)) a += area2(Q); } if (a !== area2(T)) bad.push({ face: newM.faceId[f], rel, reason: 'old faces do not tile it', covered: a / area2(T) }); }
    else bad.push({ face: newM.faceId[f], rel, reason: 'no parent relation' });
  }
  let v = 0; map.vertices.from.forEach((o, i) => { if (o >= 0) { if ([0, 1, 2].some(j => oldM.rest[3 * o + j] !== newM.rest[3 * i + j])) v++; } }); if (v) bad.push({ reason: 'kept vertices moved in rest space', count: v }); return { bad, count };
}
export function attributeErrors(mesh, fx) {
  const w = { material: [], region: [], uv: [] };
  // Quads become two roots along the first diagonal, in file order; triangles map one to one.
  const roots = fx.faces.flatMap((f, i) => f.length === 3 ? [[i, 0, 1, 2]] : [[i, 0, 1, 2], [i, 0, 2, 3]]);
  for (let f = 0; f < mesh.faceRoot.length; f++) {
    const [r, ...cs] = roots[mesh.faceRoot[f]];
    if (mesh.faceMaterial[f] !== fx.material[r]) w.material.push(f); if (mesh.faceRegion[f] !== fx.region[r]) w.region.push(f);
    if (fx.cornerUV) for (let k = 0; k < 3; k++) for (let j = 0; j < 2; j++) { let u = 0; for (let q = 0; q < 3; q++) u += fx.cornerUV[r][cs[q]][j] * mesh.cornerBary[9 * f + 3 * k + q] / D; if (!mesh.cornerUV || !(Math.abs(mesh.cornerUV[6 * f + 2 * k + j] - u) <= 1e-9)) { w.uv.push({ face: f, corner: k, expected: u, observed: mesh.cornerUV?.[6 * f + 2 * k + j] ?? null }); } }
  }
  return w;
}
// Sections compared component by component, so a sheet 0.05 du away can never stand in for a missing curve.
export function sectionFidelity(test, ref, planes, spacing = 0.002) {
  const comps = [...new Set(ref.faceComponent)].sort((a, b) => a - b), rows = [];
  for (const pl of planes) for (const c of comps) { const a = section(test, pl, f => test.faceComponent[f] === c), b = section(ref, pl, f => ref.faceComponent[f] === c), r = compare(a, b, spacing); if (!r.empty) rows.push({ plane: pl.name, component: c, p95TestToRef: r.testToRef.p95, p95RefToTest: r.refToTest.p95, p95: r.p95, max: r.max, samples: r.samples, chains: [a.chains.length, b.chains.length], witness: r.testToRef.max >= r.refToTest.max ? { dir: 'test->ref', ...r.testToRef.witness } : { dir: 'ref->test', ...r.refToTest.witness } }); }
  return { rows, p95: Math.max(0, ...rows.map(r => r.p95)), max: Math.max(0, ...rows.map(r => r.max)), samples: rows.reduce((s, r) => s + r.samples, 0), worst: rows.reduce((a, r) => r.max > (a?.max ?? -1) ? r : a, null) };
}
