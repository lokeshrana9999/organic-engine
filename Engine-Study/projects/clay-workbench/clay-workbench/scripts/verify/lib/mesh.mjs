// Independent mesh measurements. Nothing here may import src/: the point is a second opinion.
import { createHash } from 'node:crypto';

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
export const at = (P, i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];

export function quantile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1 < 0 ? 0 : Math.ceil(q * sorted.length) - 1)];
}
export function stats(values) {
  const s = Float64Array.from(values).sort();
  return { n: s.length, min: s[0] ?? null, p50: quantile(s, 0.5), p95: quantile(s, 0.95), max: s[s.length - 1] ?? null };
}

// Byte hash of raw arrays, so equality claims do not lean on the core's own hashMesh.
export function rawHash(...arrays) {
  const h = createHash('sha256');
  for (const a of arrays) {
    if (a == null) { h.update('null'); continue; }
    h.update(a.constructor.name + a.length);
    h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  return h.digest('hex').slice(0, 24);
}
export const meshRawHash = m => rawHash(m.positions, m.normals, m.indices, m.faceId, m.anchorId, m.faceParent, m.faceMaterial, m.faceRegion);

// Half edges sorted by undirected key. Sorting a Float64Array keeps 4M-triangle references affordable.
export function edgeTable(indices, V) {
  const F = indices.length / 3, n = 3 * F;
  // key packs min*V+max; the half-edge index is recovered through an order array sorted by key.
  const key = new Float64Array(n);
  for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) {
    const a = indices[3 * f + k], b = indices[3 * f + (k + 1) % 3];
    key[3 * f + k] = a < b ? a * V + b : b * V + a;
  }
  // Counting sort on the smaller vertex, then insertion sort in each small bucket.
  const start = new Uint32Array(V + 1);
  for (let i = 0; i < n; i++) start[Math.floor(key[i] / V) + 1]++;
  for (let v = 0; v < V; v++) start[v + 1] += start[v];
  const fill = start.slice(), order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[fill[Math.floor(key[i] / V)]++] = i;
  for (let v = 0; v < V; v++) for (let i = start[v] + 1; i < start[v + 1]; i++) {
    const o = order[i], ko = key[o]; let j = i - 1;
    while (j >= start[v] && key[order[j]] > ko) { order[j + 1] = order[j]; j--; }
    order[j + 1] = o;
  }
  return { key, order, count: n };
}

export function topology(mesh, { eps = 1e-9, areaEps = 1e-16 } = {}) {
  const { positions: P, indices: I } = mesh, V = P.length / 3, F = I.length / 3;
  const w = { nonManifoldEdges: [], nonManifoldVertices: [], inconsistentOrientation: [], degenerateTriangles: [], duplicateTriangles: [], tJunctions: [], nonFinite: [], outOfRange: [] };
  const push = (k, x) => { if (w[k].length < 5) w[k].push(x); };
  const c = Object.fromEntries(Object.keys(w).map(k => [k, 0]));
  const hit = (k, x) => { c[k]++; push(k, x); };
  for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) hit('nonFinite', { vertex: Math.floor(i / 3) });
  for (let i = 0; i < I.length; i++) if (I[i] >= V) hit('outOfRange', { corner: i, index: I[i] });
  if (c.outOfRange) return { V, F, ...c, witnesses: w, failures: c.outOfRange };
  for (let f = 0; f < F; f++) {
    const a = I[3 * f], b = I[3 * f + 1], d = I[3 * f + 2];
    if (a === b || b === d || a === d) { hit('degenerateTriangles', { face: f, vertices: [a, b, d] }); continue; }
    const A = at(P, a), ar = len(cross(sub(at(P, b), A), sub(at(P, d), A))) / 2;
    if (!(ar > areaEps)) hit('degenerateTriangles', { face: f, area: ar });
  }
  const { key, order, count } = edgeTable(I, V);
  // Union-find over faces via manifold edges, and over face corners for vertex fans.
  const uf = new Uint32Array(V); for (let i = 0; i < V; i++) uf[i] = i;
  const find = (p, x) => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
  const fan = new Uint32Array(3 * F); for (let i = 0; i < 3 * F; i++) fan[i] = i;
  const link = (p, a, b) => { a = find(p, a); b = find(p, b); if (a !== b) p[a > b ? a : b] = a > b ? b : a; };
  let E = 0; const boundary = [];
  const tail = h => I[h], head = h => { const f = Math.floor(h / 3); return I[3 * f + (h - 3 * f + 1) % 3]; };
  const next = h => { const f = Math.floor(h / 3); return 3 * f + (h - 3 * f + 1) % 3; };
  for (let i = 0; i < count;) {
    let j = i; while (j < count && key[order[j]] === key[order[i]]) j++;
    E++;
    const h0 = order[i]; link(uf, tail(h0), head(h0));
    if (j - i === 1) boundary.push(h0);
    else if (j - i > 2) hit('nonManifoldEdges', { edge: [tail(h0), head(h0)], faces: Array.from(order.subarray(i, j), h => Math.floor(h / 3)) });
    else {
      const h1 = order[i + 1];
      if (tail(h0) === tail(h1)) { hit('inconsistentOrientation', { edge: [tail(h0), head(h0)], faces: [Math.floor(h0 / 3), Math.floor(h1 / 3)] }); link(fan, h0, h1); link(fan, next(h0), next(h1)); }
      else { link(fan, h0, next(h1)); link(fan, next(h0), h1); }
    }
    i = j;
  }
  const rootOf = new Int32Array(V).fill(-1), flagged = new Uint8Array(V);
  for (let h = 0; h < 3 * F; h++) {
    const v = I[h], r = find(fan, h);
    if (rootOf[v] === -1) rootOf[v] = r;
    else if (rootOf[v] !== r && !flagged[v]) { flagged[v] = 1; hit('nonManifoldVertices', { vertex: v }); }
  }
  // Duplicate faces share all vertices: sort triples through one numeric key when it fits, else strings.
  const seen = new Map();
  const byMin = new Map();
  if (F < 3e5) for (let f = 0; f < F; f++) {
    const t = [I[3 * f], I[3 * f + 1], I[3 * f + 2]].sort((a, b) => a - b).join();
    if (seen.has(t)) hit('duplicateTriangles', { faces: [seen.get(t), f] }); else seen.set(t, f);
  }
  // Boundary loops, and T-junctions: a border vertex strictly inside another border edge.
  const nextB = new Map(); for (const h of boundary) { if (!nextB.has(tail(h))) nextB.set(tail(h), []); nextB.get(tail(h)).push(head(h)); }
  let loops = 0; const visited = new Set(), loopList = [];
  for (const h of boundary) {
    const s = tail(h); if (visited.has(s)) continue; const L = []; let v = s;
    while (v !== undefined && !visited.has(v)) { visited.add(v); L.push(v); v = nextB.get(v)?.[0]; }
    loops++; loopList.push(L);
  }
  tJunctions(P, boundary.map(h => [tail(h), head(h)]), eps, x => hit('tJunctions', x));
  const comp = new Uint32Array(V), ids = new Map(); let used = 0;
  const isUsed = new Uint8Array(V); for (const v of I) isUsed[v] = 1;
  for (let v = 0; v < V; v++) if (isUsed[v]) { used++; const r = find(uf, v); if (!ids.has(r)) ids.set(r, ids.size); comp[v] = ids.get(r); }
  const failures = Object.entries(c).reduce((s, [, n]) => s + n, 0);
  return { V, F, E, usedVertices: used, unusedVertices: V - used, components: ids.size, euler: used - E + F, boundaryEdges: boundary.length, boundaryLoops: loops, loopList, vertexComponent: comp, duplicateCheck: F < 3e5 ? 'run' : 'skipped (mesh over 300k)', ...c, witnesses: w, failures };
}

function tJunctions(P, edges, eps, hit) {
  if (!edges.length) return;
  let L = 0; for (const [a, b] of edges) L += len(sub(at(P, a), at(P, b)));
  const cell = Math.max(L / edges.length, 1e-6), grid = new Map(), K = (x, y, z) => `${x},${y},${z}`;
  for (const v of new Set(edges.map(e => e[0]).concat(edges.map(e => e[1])))) {
    const k = K(...at(P, v).map(x => Math.floor(x / cell))); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v);
  }
  for (const [a, b] of edges) {
    const A = at(P, a), B = at(P, b), d = sub(B, A), L2 = dot(d, d); if (!(L2 > 0)) continue;
    const n = Math.ceil(Math.sqrt(L2) / cell) + 1, done = new Set();
    for (let s = 0; s <= n; s++) {
      const q = add(A, mul(d, s / n)).map(x => Math.floor(x / cell));
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const v of grid.get(K(q[0] + i, q[1] + j, q[2] + k)) ?? []) {
        if (v === a || v === b || done.has(v)) continue; done.add(v);
        const p = sub(at(P, v), A), t = dot(p, d) / L2;
        // Endpoint coincidence is an open seam, not a T-junction.
        if (t * Math.sqrt(L2) > eps * 10 && (1 - t) * Math.sqrt(L2) > eps * 10 && len(sub(p, mul(d, t))) <= eps) hit({ vertex: v, edge: [a, b], t });
      }
    }
  }
}

export function vertexNormals(mesh) {
  const { positions: P, indices: I } = mesh, N = new Float64Array(P.length);
  for (let f = 0; f < I.length; f += 3) {
    const v = [I[f], I[f + 1], I[f + 2]], p = v.map(i => at(P, i)), n0 = cross(sub(p[1], p[0]), sub(p[2], p[0])), l = len(n0);
    if (!(l > 0)) continue; const n = mul(n0, 1 / l);
    for (let k = 0; k < 3; k++) {
      const a = sub(p[(k + 1) % 3], p[k]), b = sub(p[(k + 2) % 3], p[k]), ang = Math.atan2(len(cross(a, b)), dot(a, b));
      for (let j = 0; j < 3; j++) N[3 * v[k] + j] += n[j] * ang;
    }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]); if (l > 0) { N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } }
  return N;
}
export function maxAngleDeg(A, B, filter) {
  let worst = 0, at = -1;
  for (let i = 0; i < A.length; i += 3) {
    if (filter && !filter(i / 3)) continue;
    const a = [A[i], A[i + 1], A[i + 2]], b = [B[i], B[i + 1], B[i + 2]], ang = Math.atan2(len(cross(a, b)), dot(a, b)) * 180 / Math.PI;
    if (ang > worst) { worst = ang; at = i / 3; }
  }
  return { deg: worst, vertex: at };
}
export function maxEdgeWhere(mesh, facePredicate) {
  const { positions: P, indices: I } = mesh; let m = 0, face = -1, n = 0;
  for (let f = 0; f < I.length / 3; f++) {
    if (!facePredicate(f)) continue; n++;
    for (let k = 0; k < 3; k++) { const l = len(sub(at(P, I[3 * f + k]), at(P, I[3 * f + (k + 1) % 3]))); if (l > m) { m = l; face = f; } }
  }
  return { max: m, face, faces: n };
}
// Faces of the given component / region, keeping original vertex numbering.
export function subset(mesh, keep) {
  const out = [], faces = []; const I = mesh.indices;
  for (let f = 0; f < I.length / 3; f++) if (keep(f)) { out.push(I[3 * f], I[3 * f + 1], I[3 * f + 2]); faces.push(f); }
  return { positions: mesh.positions, indices: Uint32Array.from(out), sourceFace: Uint32Array.from(faces) };
}
