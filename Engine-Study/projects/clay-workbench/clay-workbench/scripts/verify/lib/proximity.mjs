// Closest point, signed gap and crossing tests between triangle sets.
import { sub, dot, cross, unit, at, len, stats } from './mesh.mjs';

export function closestOnTriangle(p, a, b, c) {
  // Voronoi-region walk; returns point and barycentrics.
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  const mk = (u, v, w) => ({ q: [0, 1, 2].map(i => u * a[i] + v * b[i] + w * c[i]), bary: [u, v, w] });
  if (d1 <= 0 && d2 <= 0) return mk(1, 0, 0);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return mk(0, 1, 0);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return mk(1 - v, v, 0); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return mk(0, 0, 1);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return mk(1 - w, 0, w); }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return mk(0, 1 - w, w); }
  const s = va + vb + vc; return mk(va / s, vb / s, vc / s);
}
export function triGrid(mesh, cell) {
  const { positions: P, indices: I } = mesh, g = new Map(), key = (x, y, z) => (x + 4096) * 67108864 + (y + 4096) * 8192 + (z + 4096);
  if (!cell) { let s = 0; const F = I.length / 3, st = Math.max(1, Math.floor(F / 2000)); let n = 0; for (let f = 0; f < F; f += st) { s += len(sub(at(P, I[3 * f]), at(P, I[3 * f + 1]))); n++; } cell = Math.max(2 * s / n, 1e-3); }
  for (let f = 0; f < I.length / 3; f++) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { const x = P[3 * I[3 * f + k] + j]; if (x < lo[j]) lo[j] = x; if (x > hi[j]) hi[j] = x; }
    const a = lo.map(x => Math.floor(x / cell)), b = hi.map(x => Math.floor(x / cell));
    for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) { const k = key(x, y, z); const L = g.get(k); if (L) L.push(f); else g.set(k, [f]); }
  }
  const tri = f => [at(P, I[3 * f]), at(P, I[3 * f + 1]), at(P, I[3 * f + 2])];
  return {
    cell, tri,
    near(lo, hi) { const s = new Set(); for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++) for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++) for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) for (const f of g.get(key(x, y, z)) ?? []) s.add(f); return s; },
    closest(p, maxDist = Infinity) {
      const c = p.map(x => Math.floor(x / cell)); let best = null, bd = maxDist;
      for (let r = 0; r < 400 && bd > (r - 1) * cell; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = Math.max(Math.abs(x), Math.abs(y)) === r ? -r : -r; z <= r; z += Math.max(Math.abs(x), Math.abs(y)) === r ? 1 : 2 * r || 1) for (const f of g.get(key(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
        const t = tri(f), h = closestOnTriangle(p, ...t), d = len(sub(p, h.q)); if (d < bd || (best === null && d <= bd)) { bd = d; best = { distance: d, face: f, point: h.q, bary: h.bary, side: dot(sub(p, h.q), cross(sub(t[1], t[0]), sub(t[2], t[0]))) }; }
      }
      return best;
    },
  };
}
export function segmentHitsTriangle(p, q, [a, b, c]) {
  const n = cross(sub(b, a), sub(c, a)), d0 = dot(sub(p, a), n), d1 = dot(sub(q, a), n); if (d0 * d1 >= 0) return null;
  const t = d0 / (d0 - d1), x = [0, 1, 2].map(i => p[i] + t * (q[i] - p[i]));
  if (dot(cross(sub(b, a), sub(x, a)), n) < 0 || dot(cross(sub(c, b), sub(x, b)), n) < 0 || dot(cross(sub(a, c), sub(x, c)), n) < 0) return null;
  return x;
}
// Vertex-to-surface gap both ways plus an exact edge/face crossing search. A crossing is proof of interpenetration
// of these triangles; no crossing with positive gaps is only as strong as the vertex sampling for the gap value.
export function gap(A, B, { maxDist = 0.5, cell } = {}) {
  const gB = triGrid(B, cell), gA = triGrid(A, cell), used = m => [...new Set(m.indices)]; let min = Infinity, witness = null; const d = [];
  for (const [S, G, who] of [[A, gB, 'a->b'], [B, gA, 'b->a']]) for (const v of used(S)) { const h = G.closest(at(S.positions, v), maxDist); if (!h) continue; d.push(h.distance); if (h.distance < min) { min = h.distance; witness = { from: who, vertex: v, face: h.face, sourceFace: (who === 'a->b' ? B : A).sourceFace?.[h.face] ?? h.face }; } }
  let crossings = 0, cw = null;
  for (const [S, G] of [[A, gB], [B, gA]]) { const I = S.indices; for (let f = 0; f < I.length / 3; f++) for (let k = 0; k < 3; k++) { const i = I[3 * f + k], j = I[3 * f + (k + 1) % 3], p = at(S.positions, i), q = at(S.positions, j); for (const t of G.near([0, 1, 2].map(x => Math.min(p[x], q[x])), [0, 1, 2].map(x => Math.max(p[x], q[x])))) { const x = segmentHitsTriangle(p, q, G.tri(t)); if (x) { crossings++; cw ??= { edge: [i, j], face: t, at: x }; } } } }
  return { minGap: crossings ? 0 : min, vertexGap: min, crossings, witness: cw ?? witness, distribution: stats(d) };
}
export const classify = (g, { touchTol, nearTol }) => g.crossings ? 'penetrating' : g.minGap <= touchTol ? 'touching' : g.minGap <= nearTol ? 'near' : 'apart';
