// Plain textbook Loop subdivision on an indexed mesh, written apart from the core so the claimed limit surface can be checked.
// Old vertices keep their index, so a coarse vertex can be followed towards its limit.
export function loopStep({ positions: P, indices: I, corners }) {
  const V = P.length / 3, F = I.length / 3, E = new Map(), id = (a, b) => a < b ? a * V + b : b * V + a;
  for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) { const a = I[3 * f + k], b = I[3 * f + (k + 1) % 3], c = I[3 * f + (k + 2) % 3], q = id(a, b), e = E.get(q); if (e) e.opp.push(c); else E.set(q, { a, b, opp: [c], v: V + E.size }); }
  const ring = Array.from({ length: V }, () => []), rim = Array.from({ length: V }, () => []); for (const e of E.values()) { ring[e.a].push(e.b); ring[e.b].push(e.a); if (e.opp.length === 1) { rim[e.a].push(e.b); rim[e.b].push(e.a); } }
  const Q = new Float64Array(3 * (V + E.size));
  for (let v = 0; v < V; v++) for (let j = 0; j < 3; j++) {
    let x = P[3 * v + j];
    if (corners.has(v)) { /* interpolated */ } else if (rim[v].length) x = 0.75 * x + 0.125 * (P[3 * rim[v][0] + j] + P[3 * rim[v][1] + j]);
    else if (ring[v].length) { const n = ring[v].length, t = 0.375 + 0.25 * Math.cos(2 * Math.PI / n), b = (0.625 - t * t) / n; let s = 0; for (const u of ring[v]) s += P[3 * u + j]; x = (1 - n * b) * x + b * s; }
    Q[3 * v + j] = x;
  }
  for (const e of E.values()) for (let j = 0; j < 3; j++) Q[3 * e.v + j] = e.opp.length === 1 ? (P[3 * e.a + j] + P[3 * e.b + j]) / 2 : 0.375 * (P[3 * e.a + j] + P[3 * e.b + j]) + 0.125 * (P[3 * e.opp[0] + j] + P[3 * e.opp[1] + j]);
  const J = new Uint32Array(12 * F); for (let f = 0; f < F; f++) { const [a, b, c] = [I[3 * f], I[3 * f + 1], I[3 * f + 2]], ab = E.get(id(a, b)).v, bc = E.get(id(b, c)).v, ca = E.get(id(c, a)).v; J.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], 12 * f); }
  return { positions: Q, indices: J, corners };
}
// Fixture to welded triangles (declared pairs only), quads split along the first diagonal.
export function coarse(fx) {
  const m = fx.vertices.map((_, i) => i), find = i => { while (m[i] !== i) i = m[i]; return i; }; for (const [a, b] of fx.identifications ?? []) { const x = find(a), y = find(b); m[Math.max(x, y)] = Math.min(x, y); }
  const T = fx.faces.flatMap(f => f.length === 3 ? [f] : [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]); return { positions: Float64Array.from(fx.vertices.flat()), indices: Uint32Array.from(T.flat().map(find)), corners: new Set((fx.corners ?? []).map(find)), tris: T, find };
}
// Limit mask of the same rules. The self-test shows it is invariant under loopStep, which is what makes it the limit.
export function toLimit({ positions: P, indices: I, corners }) {
  const V = P.length / 3, half = new Set(), nb = Array.from({ length: V }, () => new Set()); for (let i = 0; i < I.length; i += 3) for (let k = 0; k < 3; k++) { const a = I[i + k], b = I[i + (k + 1) % 3]; half.add(a * V + b); nb[a].add(b); nb[b].add(a); }
  const Q = P.slice(); for (let v = 0; v < V; v++) { if (corners.has(v) || !nb[v].size) continue; const R = [...nb[v]], rim = R.filter(u => half.has(v * V + u) !== half.has(u * V + v)), n = R.length;
    const t = 0.375 + 0.25 * Math.cos(2 * Math.PI / n), beta = (0.625 - t * t) / n, chi = 1 / (n + 3 / (8 * beta)); for (let j = 0; j < 3; j++) Q[3 * v + j] = rim.length ? (4 * P[3 * v + j] + P[3 * rim[0] + j] + P[3 * rim[1] + j]) / 6 : (1 - n * chi) * P[3 * v + j] + chi * R.reduce((x, u) => x + P[3 * u + j], 0); }
  return Q;
}
export function limitOfLevel1Vertices(fx) { const c0 = coarse(fx), m = loopStep(c0); return { limit: toLimit(m), level1: m.indices, F: c0.indices.length / 3 }; }
