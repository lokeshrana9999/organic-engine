// Triangle tree used by the solver itself for clearances against moved neighbours. The checker in
// src/check has its own code path; this one is only allowed to help find shapes, never to certify them.
const shapes = new WeakMap();
/** The tree shape is built once per triangle list and only its boxes follow the pose. Ties go to the lowest
 *  triangle id, so an answer never depends on which pose the shape was first built from. */
export function buildBvh(X, I, tris) {
  const n = tris.length; let S = shapes.get(tris);
  if (!S) {
    const order = Uint32Array.from(tris), cen = new Float64Array(3 * n), kids = [], span = []; order.forEach((t, i) => { for (let d = 0; d < 3; d++) cen[3 * i + d] = (X[3 * I[3 * t] + d] + X[3 * I[3 * t + 1] + d] + X[3 * I[3 * t + 2] + d]) / 3; });
    const ids = Uint32Array.from({ length: n }, (_, i) => i), make = (lo, hi) => {
      const me = kids.length; kids.push(null); span.push([lo, hi]); if (hi - lo <= 6) return me; const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = lo; i < hi; i++) for (let d = 0; d < 3; d++) { const x = cen[3 * ids[i] + d]; if (x < b[d]) b[d] = x; if (x > b[d + 3]) b[d + 3] = x; }
      let ax = 0; for (let d = 1; d < 3; d++) if (b[d + 3] - b[d] > b[ax + 3] - b[ax]) ax = d; const part = Array.from(ids.subarray(lo, hi)).sort((p, q) => cen[3 * p + ax] - cen[3 * q + ax] || p - q); ids.set(part, lo); const m = (lo + hi) >> 1; kids[me] = [make(lo, m), make(m, hi)]; return me;
    };
    if (n) make(0, n); shapes.set(tris, (S = { kids, span, tri: ids.map((i) => order[i]) }));
  }
  const { kids, span, tri } = S, box = new Float64Array(6 * kids.length);
  for (let k = kids.length - 1; k >= 0; k--) { // children always follow their parent
    const o = 6 * k; if (kids[k]) { const p = 6 * kids[k][0], q = 6 * kids[k][1]; for (let d = 0; d < 3; d++) { box[o + d] = Math.min(box[p + d], box[q + d]); box[o + 3 + d] = Math.max(box[p + 3 + d], box[q + 3 + d]); } continue; }
    let a0 = Infinity, a1 = Infinity, a2 = Infinity, b0 = -Infinity, b1 = -Infinity, b2 = -Infinity; for (let i = span[k][0]; i < span[k][1]; i++) for (let c = 0; c < 3; c++) { const v = 3 * I[3 * tri[i] + c], x = X[v], y = X[v + 1], z = X[v + 2]; if (x < a0) a0 = x; if (x > b0) b0 = x; if (y < a1) a1 = y; if (y > b1) b1 = y; if (z < a2) a2 = z; if (z > b2) b2 = z; } box[o] = a0; box[o + 1] = a1; box[o + 2] = a2; box[o + 3] = b0; box[o + 4] = b1; box[o + 5] = b2;
  }
  const d2box = (k, p) => { const o = 6 * k; let s = 0; for (let d = 0; d < 3; d++) { const e = p[d] < box[o + d] ? box[o + d] - p[d] : p[d] > box[o + 3 + d] ? p[d] - box[o + 3 + d] : 0; s += e * e; } return s; };
  /** Closest point within `max`; returns {d, q, t, side} with side = sign against the triangle normal. */
  const nearest = (p, max = Infinity) => {
    let best = max * max, hit = null; if (!n) return null; const stack = [0];
    while (stack.length) { const k = stack.pop(); if (d2box(k, p) > best * (1 + 1e-12)) continue; if (kids[k]) { const [a, b] = kids[k], da = d2box(a, p), db = d2box(b, p); if (da < db) stack.push(b, a); else stack.push(a, b); continue; } for (let i = span[k][0]; i < span[k][1]; i++) { const t = tri[i], q = closest(p, X, 3 * I[3 * t], 3 * I[3 * t + 1], 3 * I[3 * t + 2]), e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (e < best || (e === best && hit && t < hit.t)) { best = e; hit = { q, t }; } } }
    if (!hit) return null; const a = 3 * I[3 * hit.t], b = 3 * I[3 * hit.t + 1], c = 3 * I[3 * hit.t + 2], u = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]], v = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]], N = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    return { d: Math.sqrt(best), q: hit.q, t: hit.t, side: Math.sign((p[0] - hit.q[0]) * N[0] + (p[1] - hit.q[1]) * N[1] + (p[2] - hit.q[2]) * N[2]) || 1 };
  };
  return { nearest, count: n };
}
export function closest(p, X, a, b, c) {
  const ab = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]], ac = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]], ap = [p[0] - X[a], p[1] - X[a + 1], p[2] - X[a + 2]], D = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], at = (s, t) => [X[a] + s * ab[0] + t * ac[0], X[a + 1] + s * ab[1] + t * ac[1], X[a + 2] + s * ab[2] + t * ac[2]];
  const d1 = D(ab, ap), d2 = D(ac, ap); if (d1 <= 0 && d2 <= 0) return at(0, 0); const bp = [p[0] - X[b], p[1] - X[b + 1], p[2] - X[b + 2]], d3 = D(ab, bp), d4 = D(ac, bp); if (d3 >= 0 && d4 <= d3) return at(1, 0); const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0);
  const cp = [p[0] - X[c], p[1] - X[c + 1], p[2] - X[c + 2]], d5 = D(ab, cp), d6 = D(ac, cp); if (d6 >= 0 && d5 <= d6) return at(0, 1); const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6)); const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return at(1 - w, w); } const den = 1 / (va + vb + vc); return at(vb * den, vc * den);
}
