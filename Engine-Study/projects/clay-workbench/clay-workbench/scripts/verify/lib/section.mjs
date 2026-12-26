// Plane sections by direct triangle clipping, and bidirectional curve distance.
import { dot, unit, cross, quantile } from './mesh.mjs';

export function section(mesh, { point, normal }, faceFilter) {
  const { positions: P, indices: I } = mesh, n = unit(normal), off = dot(point, n), V = P.length / 3;
  const u = unit(Math.abs(n[0]) < 0.8 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), v = cross(n, u);
  const d = new Float64Array(V); for (let i = 0; i < V; i++) d[i] = P[3 * i] * n[0] + P[3 * i + 1] * n[1] + P[3 * i + 2] * n[2] - off;
  // d >= 0 counts as above everywhere, so a vertex exactly on the plane is never ambiguous between neighbours.
  const up = i => d[i] >= 0;
  const nodes = new Map(), segs = [];
  const node = (a, b) => {
    if (a > b) [a, b] = [b, a]; const k = a * V + b; let r = nodes.get(k);
    if (!r) { const t = d[a] / (d[a] - d[b]); r = { p: [0, 1, 2].map(j => P[3 * a + j] + t * (P[3 * b + j] - P[3 * a + j])), edge: [a, b], t, segs: [] }; nodes.set(k, r); }
    return r;
  };
  for (let f = 0; f < I.length / 3; f++) {
    const a = I[3 * f], b = I[3 * f + 1], c = I[3 * f + 2], A = up(a), B = up(b), C = up(c);
    if (A === B && B === C) continue; if (faceFilter && !faceFilter(f)) continue;
    const e = []; if (A !== B) e.push([a, b, A]); if (B !== C) e.push([b, c, B]); if (C !== A) e.push([c, a, C]);
    const [x, y] = e[0][2] ? e : [e[1], e[0]];
    const s = { a: node(x[0], x[1]), b: node(y[0], y[1]), face: f, used: false }; s.a.segs.push(s); s.b.segs.push(s); segs.push(s);
  }
  const chains = [];
  const walk = (s, from) => { const pts = [from], faces = []; let cur = s, nd = from; while (cur && !cur.used) { cur.used = true; faces.push(cur.face); nd = cur.a === nd ? cur.b : cur.a; pts.push(nd); cur = nd.segs.find(q => !q.used); } return { nodes: pts, faces, closed: pts.length > 2 && pts[0] === pts[pts.length - 1] }; };
  for (const nd of nodes.values()) if (nd.segs.length === 1 && !nd.segs[0].used) chains.push(walk(nd.segs[0], nd));
  for (const s of segs) if (!s.used) chains.push(walk(s, s.a));
  for (const c of chains) { c.points = c.nodes.map(q => q.p); c.uv = c.points.map(p => [dot(p, u), dot(p, v)]); }
  return { chains, frame: { u, v, n }, segments: segs.length };
}

const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };

function oneWay(A, B, spacing) {
  const segs = []; for (const c of B.chains) for (let i = 1; i < c.uv.length; i++) segs.push([c.uv[i - 1], c.uv[i], c.faces[i - 1]]);
  const samples = []; for (const c of A.chains) for (let i = 1; i < c.uv.length; i++) {
    const a = c.uv[i - 1], b = c.uv[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) samples.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, c.faces[i - 1]]);
  }
  if (!samples.length && !segs.length) return { d: [], w: null };
  if (!segs.length || !samples.length) return { d: [Infinity], w: null };
  const cell = Math.max(spacing * 4, 1e-6), g = new Map(), K = (i, j) => i * 2097152 + j;
  segs.forEach((s, id) => { const [a, b] = s; for (let i = Math.floor(Math.min(a[0], b[0]) / cell); i <= Math.floor(Math.max(a[0], b[0]) / cell); i++) for (let j = Math.floor(Math.min(a[1], b[1]) / cell); j <= Math.floor(Math.max(a[1], b[1]) / cell); j++) { const k = K(i, j); if (!g.has(k)) g.set(k, []); g.get(k).push(id); } });
  const d = []; let w = null, worst = -1;
  for (const s of samples) {
    const ci = Math.floor(s[0] / cell), cj = Math.floor(s[1] / cell); let best = Infinity, hit = -1;
    for (let r = 0; r < 200 && best > (r - 1) * cell; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      for (const id of g.get(K(ci + i, cj + j)) ?? []) { const x = segDist(s, segs[id][0], segs[id][1]); if (x < best) { best = x; hit = id; } }
    }
    if (best === Infinity) for (let id = 0; id < segs.length; id++) best = Math.min(best, segDist(s, segs[id][0], segs[id][1]));
    d.push(best); if (best > worst) { worst = best; w = { uv: [s[0], s[1]], faceA: s[2], faceB: hit >= 0 ? segs[hit][2] : null }; }
  }
  return { d, w };
}
export function compare(A, B, spacing = 0.002) {
  const ab = oneWay(A, B, spacing), ba = oneWay(B, A, spacing), pack = x => { const s = Float64Array.from(x.d).sort(); return { n: s.length, p50: quantile(s, 0.5), p95: quantile(s, 0.95), max: s.length ? s[s.length - 1] : null, witness: x.w }; };
  const p = pack(ab), q = pack(ba);
  return { testToRef: p, refToTest: q, p95: Math.max(p.p95 ?? 0, q.p95 ?? 0), max: Math.max(p.max ?? 0, q.max ?? 0), samples: p.n + q.n, empty: p.n + q.n === 0 };
}
