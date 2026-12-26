// Geodesic distance on exported triangles: Dijkstra over vertices plus Steiner points on edges.
// Always an over-estimate of the polyhedral geodesic; Euclidean distance is the matching lower bound.
import { at, len, sub, add, mul } from './mesh.mjs';

export function geodesic(mesh, { steiner = 4 } = {}) {
  const { positions: P, indices: I } = mesh, V = P.length / 3, F = I.length / 3, k = steiner;
  const edges = new Map(), faceEdge = new Uint32Array(3 * F), ends = [], ef = [];
  for (let f = 0; f < F; f++) for (let j = 0; j < 3; j++) { let a = I[3 * f + j], b = I[3 * f + (j + 1) % 3]; if (a > b) [a, b] = [b, a]; const key = a * V + b; let e = edges.get(key); if (e === undefined) { e = ends.length / 2; edges.set(key, e); ends.push(a, b); ef.push([]); } faceEdge[3 * f + j] = e; ef[e].push(f); }
  const vfStart = new Uint32Array(V + 1); for (const v of I) vfStart[v + 1]++; for (let i = 0; i < V; i++) vfStart[i + 1] += vfStart[i];
  const fill = vfStart.slice(), vf = new Uint32Array(3 * F); for (let i = 0; i < 3 * F; i++) vf[fill[I[i]]++] = Math.floor(i / 3);
  const pos = n => { if (n < V) return at(P, n); const e = Math.floor((n - V) / k), t = ((n - V) % k + 1) / (k + 1), a = at(P, ends[2 * e]), b = at(P, ends[2 * e + 1]); return add(mul(a, 1 - t), mul(b, t)); };
  const facesOf = n => n < V ? vf.subarray(vfStart[n], vfStart[n + 1]) : ef[Math.floor((n - V) / k)];
  const nodesOf = f => { const r = [I[3 * f], I[3 * f + 1], I[3 * f + 2]]; for (let j = 0; j < 3; j++) for (let s = 0; s < k; s++) r.push(V + faceEdge[3 * f + j] * k + s); return r; };
  return {
    // seeds: [{face, point}] ; returns distance and predecessor for nodes within limit.
    run(seeds, limit = Infinity, targetFace = -1) {
      const dist = new Map(), prev = new Map(), heap = [];
      const push = (n, d) => { let i = heap.length; heap.push([d, n]); while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return t; };
      seeds.forEach((s, si) => { for (const n of nodesOf(s.face)) { const d = len(sub(pos(n), s.point)); if (d <= limit && d < (dist.get(n) ?? Infinity)) { dist.set(n, d); prev.set(n, -1 - si); push(n, d); } } });
      const done = new Set();
      while (heap.length) {
        const [d, n] = pop(); if (done.has(n)) continue; done.add(n); const p = pos(n);
        for (const f of facesOf(n)) for (const m of nodesOf(f)) { if (done.has(m)) continue; const nd = d + len(sub(pos(m), p)); if (nd <= limit && nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, n); push(m, nd); } }
      }
      return { vertex: v => dist.get(v) ?? Infinity, dist, prev, pos, nodesOf, V };
    },
  };
}
// Shortest path between two surface points, tightened by midpoint smoothing with reprojection (Dijkstra paths wobble sideways).
export function straightPath(mesh, grid, a, b, { samples = 80, rounds = 4000 } = {}) {
  const G = geodesic(mesh, { steiner: 1 }), r = G.run([a]);
  let best = Infinity, end = -1; for (const n of r.nodesOf(b.face)) { const d = (r.dist.get(n) ?? Infinity) + len(sub(r.pos(n), b.point)); if (d < best) { best = d; end = n; } }
  if (end < 0) return null;
  const raw = [b.point]; for (let n = end; n >= 0; n = r.prev.get(n)) raw.push(r.pos(n)); raw.push(a.point); raw.reverse();
  return { ...tighten(raw, grid, samples, rounds), dijkstraUpper: best };
}
// Pull a path on the surface tight. The result is still a path, so its length stays an upper bound up to chord error.
export function tighten(raw, grid, samples, rounds) {
  // Coarse to fine: long-wave wobble only relaxes in reasonable time on few samples.
  let pts = raw;
  for (let n = 8; ; n = Math.min(samples, n * 2)) {
    pts = resample(pts, n).map((p, i, q) => i && i < q.length - 1 ? grid.closest(p).point : p);
    for (let it = 0; it < rounds; it++) { let move = 0; for (let i = 1 + (it & 1); i < pts.length - 1; i += 2) { const m = mul(add(pts[i - 1], pts[i + 1]), 0.5), q = grid.closest(m).point; move = Math.max(move, len(sub(q, pts[i]))); pts[i] = q; } if (it && move < 1e-8) break; }
    if (n >= samples) break;
  }
  let L = 0; for (let i = 1; i < pts.length; i++) L += len(sub(pts[i], pts[i - 1]));
  return { points: pts, length: L };
}
// One-sided version: stop as soon as the 64-chord path is no longer than `goal`. Chord error on the fold's bend is 0.03 %.
export function shortensTo(raw, grid, goal) {
  const L = p => p.reduce((s, q, i) => i ? s + len(sub(q, p[i - 1])) : 0, 0); let pts = raw, l = Infinity;
  for (const n of [8, 16, 32, 64]) { pts = resample(pts, n).map((p, i, q) => i && i < n ? grid.closest(p).point : p); for (let it = 0; it < 150; it++) { let move = 0; for (let i = 1 + (it & 1); i < n; i += 2) { const q = grid.closest(mul(add(pts[i - 1], pts[i + 1]), 0.5)).point; move = Math.max(move, len(sub(q, pts[i]))); pts[i] = q; } if (n === 64 && it % 4 === 0 && (l = L(pts)) <= goal) return l; if (it && move < 1e-7) break; } }
  return L(pts);
}
export function resample(p, n) {
  const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + len(sub(p[i], p[i - 1])));
  const L = s[s.length - 1], out = []; let j = 0;
  for (let i = 0; i <= n; i++) { const t = L * i / n; while (j < p.length - 2 && s[j + 1] < t) j++; const u = s[j + 1] > s[j] ? (t - s[j]) / (s[j + 1] - s[j]) : 0; out.push(add(mul(p[j], 1 - u), mul(p[j + 1], u))); }
  return out;
}
