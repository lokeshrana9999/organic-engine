// Plane sections of a triangle mesh, stitched through shared edges. Used by the editor and by the connectivity probe.
import { cross, dist, dot, sub, unit } from './math.js';

let scratch = new Float64Array(0);
/**
 * Cut a mesh with a plane. Returns polylines; `closed` loops do not repeat their first point.
 * A vertex exactly on the plane counts as lying on its positive side, so every crossing stays paired without moving the plane.
 */
export function sectionMesh(mesh, plane, only = null) {
  const { positions: P, triangles: T } = mesh, n = unit(plane.normal), d0 = n[0] * plane.point[0] + n[1] * plane.point[1] + n[2] * plane.point[2], nV = P.length / 3, S = scratch.length >= nV ? scratch : (scratch = new Float64Array(nV));
  for (let i = 0; i < nV; i++) S[i] = P[3 * i] * n[0] + P[3 * i + 1] * n[1] + P[3 * i + 2] * n[2] - d0;
  const next = new Map(), prev = new Map(), pts = new Map(), extra = [], N = only ? only.length : T.length / 3;
  const cut = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * nV + hi; if (!pts.has(k)) { const t = S[lo] / (S[lo] - S[hi]); pts.set(k, [P[3 * lo] + t * (P[3 * hi] - P[3 * lo]), P[3 * lo + 1] + t * (P[3 * hi + 1] - P[3 * lo + 1]), P[3 * lo + 2] + t * (P[3 * hi + 2] - P[3 * lo + 2])]); } return k; };
  for (let q = 0; q < N; q++) {
    const t = only ? only[q] : q, a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2], x = S[a] >= 0, y = S[b] >= 0, z = S[c] >= 0; if (x === y && y === z) continue;
    // one corner stands alone on its side; the two edges at it are the crossings, ordered positive to negative
    let from, to; if (x === y) { from = z ? cut(c, a) : cut(b, c); to = z ? cut(b, c) : cut(c, a); } else if (y === z) { from = x ? cut(a, b) : cut(c, a); to = x ? cut(c, a) : cut(a, b); } else { from = y ? cut(b, c) : cut(a, b); to = y ? cut(a, b) : cut(b, c); }
    if (next.has(from) || prev.has(to)) extra.push([from, to]); else { next.set(from, to); prev.set(to, from); }
  }
  const out = [], walk = (start) => { const keys = [start]; let v = next.get(start); next.delete(start); while (v !== undefined && v !== start) { keys.push(v); const w = next.get(v); next.delete(v); v = w; } out.push({ points: keys.map((k) => pts.get(k)), closed: v === start }); };
  for (const k of [...next.keys()]) if (next.has(k) && !prev.has(k)) walk(k);
  while (next.size) walk(next.keys().next().value);
  for (const [a, b] of extra) out.push({ points: [pts.get(a), pts.get(b)], closed: false });
  return out;
}
export function planeBasis(n) { const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], e = unit(cross(n, a)); return [e, cross(n, e)]; }
export function windingNumber(points, c, n) { const [e, f] = planeBasis(n); let w = 0; for (let i = 0; i < points.length; i++) { const a = sub(points[i], c), b = sub(points[(i + 1) % points.length], c), ax = dot(a, e), ay = dot(a, f), bx = dot(b, e), by = dot(b, f); if (ay <= 0 ? by > 0 && ax * by - ay * bx > 0 : by <= 0 && ax * by - ay * bx < 0) w += ay <= 0 ? 1 : -1; } return w; }
export function areaCentroid(points, n) { const o = points[0]; let A = 0, C = [0, 0, 0]; for (let i = 1; i + 1 < points.length; i++) { const a = dot(cross(sub(points[i], o), sub(points[i + 1], o)), n) / 2; A += a; for (let k = 0; k < 3; k++) C[k] += (a * (o[k] + points[i][k] + points[i + 1][k])) / 3; } return { area: Math.abs(A), centroid: C.map((x) => x / A) }; }
export function polylineDistance(c, points, closed) { let best = Infinity; const n = points.length; for (let i = 0; i + (closed ? 0 : 1) < n; i++) { const a = points[i], b = points[(i + 1) % n], ab = sub(b, a), l = dot(ab, ab), t = l > 0 ? Math.max(0, Math.min(1, dot(sub(c, a), ab) / l)) : 0; best = Math.min(best, dist(c, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t])); } return best; }
/** Algebraic least-squares circle through points given in a plane basis. */
export function circleRadius(points) { let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0; const n = points.length; for (const [x, y] of points) { sx += x; sy += y; } const mx = sx / n, my = sy / n; for (const [x0, y0] of points) { const x = x0 - mx, y = y0 - my, z = x * x + y * y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z; } const D = 2 * (sxx * syy - sxy * sxy), a = (sxz * syy - syz * sxy) / D, b = (syz * sxx - sxz * sxy) / D; return Math.sqrt(a * a + b * b + sz / n); }
