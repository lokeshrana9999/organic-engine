// Independent mesh reading, topology, triangle quality, self-intersection and address lookup.
import { sub, dot, cross, len, at } from './vec.mjs';

const TYPES = { Float64Array, Float32Array, Uint32Array, Uint16Array, Uint8Array, Int32Array };

/** Rebuild typed arrays from a parsed snapshot without using the core's loader. */
export function decode(value, path = '$') {
  if (Array.isArray(value)) return value.map((v, i) => decode(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    if (typeof value.type === 'string' && Array.isArray(value.data) && TYPES[value.type]) {
      if (value.itemSize && value.data.length % value.itemSize) throw new Error(`${path}: length ${value.data.length} is not a multiple of itemSize ${value.itemSize}`);
      const out = TYPES[value.type].from(value.data);
      for (let i = 0; i < out.length; i++) if (!Object.is(out[i], value.data[i]) && !(out[i] === 0 && value.data[i] === 0)) throw new Error(`${path}[${i}]: ${value.data[i]} does not fit ${value.type}`);
      return out;
    }
    const out = {};
    for (const k of Object.keys(value)) out[k] = decode(value[k], `${path}.${k}`);
    return out;
  }
  return value;
}

/** Edge, orientation, boundary and Euler facts of an indexed triangle list. */
export function topology(indices, vertexCount) {
  const N = vertexCount;
  const directed = new Map(), undirected = new Map();
  const outOfRange = [], repeated = [], inconsistent = [], nonManifoldEdges = [], duplicateTriangles = [];
  const seenTri = new Set(), used = new Uint8Array(N);
  const F = indices.length / 3;
  for (let t = 0; t < F; t++) {
    const v = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
    if (v.some((i) => !(i >= 0 && i < N))) { outOfRange.push(t); continue; }
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) { repeated.push(t); continue; }
    const key = [...v].sort((a, b) => a - b).join();
    if (seenTri.has(key)) duplicateTriangles.push(t);
    seenTri.add(key);
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      used[a] = 1;
      const dk = a * N + b;
      if (directed.has(dk)) inconsistent.push([a, b]);
      directed.set(dk, t);
      const uk = Math.min(a, b) * N + Math.max(a, b);
      const c = (undirected.get(uk) || 0) + 1;
      undirected.set(uk, c);
      if (c === 3) nonManifoldEdges.push([a, b]);
    }
  }
  // Boundary: directed edges without a partner, chained tail to head.
  const next = new Map();
  let boundaryEdges = 0;
  for (const dk of directed.keys()) {
    const a = Math.floor(dk / N), b = dk % N;
    if (!directed.has(b * N + a)) {
      boundaryEdges++;
      if (!next.has(a)) next.set(a, []);
      next.get(a).push(b);
    }
  }
  const loops = [];
  const branching = [...next].filter(([, l]) => l.length > 1).map(([a]) => a);
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [];
    let cur = start;
    while (next.has(cur)) {
      loop.push(cur);
      const l = next.get(cur), b = l.pop();
      if (!l.length) next.delete(cur);
      cur = b;
      if (cur === start) break;
    }
    loops.push({ vertices: loop, closed: cur === start });
  }
  // Vertex fans: triangles around a vertex must form one connected fan.
  const star = new Map();
  for (let t = 0; t < F; t++) for (let k = 0; k < 3; k++) {
    const a = indices[3 * t + k];
    if (!star.has(a)) star.set(a, []);
    star.get(a).push([indices[3 * t + ((k + 1) % 3)], indices[3 * t + ((k + 2) % 3)]]);
  }
  const nonManifoldVertices = [];
  for (const [a, links] of star) {
    const parent = new Map();
    const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
    for (const [p, q] of links) { if (!parent.has(p)) parent.set(p, p); if (!parent.has(q)) parent.set(q, q); parent.set(find(p), find(q)); }
    let roots = 0;
    for (const x of parent.keys()) if (parent.get(x) === x) roots++;
    if (roots > 1) nonManifoldVertices.push(a);
  }
  // Components over used vertices.
  const comp = Int32Array.from({ length: N }, (_, i) => i);
  const root = (x) => { while (comp[x] !== x) { comp[x] = comp[comp[x]]; x = comp[x]; } return x; };
  for (const uk of undirected.keys()) comp[root(Math.floor(uk / N))] = root(uk % N);
  let V = 0, components = 0;
  const unused = [];
  for (let i = 0; i < N; i++) if (used[i]) { V++; if (root(i) === i) components++; } else unused.push(i);
  const E = undirected.size, Fok = F - outOfRange.length - repeated.length;
  return {
    V, E, F: Fok, euler: V - E + Fok, components, boundaryEdges, loops, unused, outOfRange, repeated, duplicateTriangles, inconsistent,
    nonManifoldEdges, nonManifoldVertices, branching,
    ok: !(outOfRange.length + repeated.length + duplicateTriangles.length + inconsistent.length + nonManifoldEdges.length + nonManifoldVertices.length),
  };
}

export const triNormal = (p, ix, t) => {
  const a = at(p, ix[3 * t]), b = at(p, ix[3 * t + 1]), c = at(p, ix[3 * t + 2]);
  return cross(sub(b, a), sub(c, a));
};

/** Triangles with no usable area: altitude over the longest edge below `rel` times that edge. */
export function degenerateTriangles(positions, indices, rel = 1e-6) {
  const bad = [];
  let worst = Infinity;
  for (let t = 0; t < indices.length / 3; t++) {
    const a = at(positions, indices[3 * t]), b = at(positions, indices[3 * t + 1]), c = at(positions, indices[3 * t + 2]);
    const L = Math.max(len(sub(b, a)), len(sub(c, b)), len(sub(a, c)));
    const ratio = L > 0 ? len(cross(sub(b, a), sub(c, a))) / (L * L) : 0;
    if (ratio < worst) worst = ratio;
    if (!(ratio > rel)) bad.push(t);
  }
  return { bad, worst };
}

/** Triangles whose normal turns against the same triangle in a reference shape (dot <= 0). */
export function flippedTriangles(positions, reference, indices) {
  const bad = [];
  let worst = 1;
  for (let t = 0; t < indices.length / 3; t++) {
    const a = triNormal(positions, indices, t), b = triNormal(reference, indices, t);
    const la = len(a), lb = len(b);
    const c = la > 0 && lb > 0 ? dot(a, b) / (la * lb) : 0;
    if (c < worst) worst = c;
    if (!(c > 0)) bad.push(t);
  }
  return { bad, worstCos: worst };
}

/** Signed area in a 2D layout; non-positive triangles are inverted there. */
export function invertedInPlane(uv, indices) {
  const bad = [];
  for (let t = 0; t < indices.length / 3; t++) {
    const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
    const A = (uv[2 * b] - uv[2 * a]) * (uv[2 * c + 1] - uv[2 * a + 1]) - (uv[2 * c] - uv[2 * a]) * (uv[2 * b + 1] - uv[2 * a + 1]);
    if (!(A > 0)) bad.push(t);
  }
  return bad;
}

export const nonFinite = (arr) => { for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return i; return -1; };

// ---- self-intersection ---------------------------------------------------------------------------------------

/** Pairs of triangles that cross. Pairs sharing an edge are left to flippedTriangles; pairs sharing one vertex are tested away from it. */
export function selfIntersections(positions, indices, { limit = 50 } = {}) {
  const F = indices.length / 3;
  const box = new Float64Array(6 * F), mid = new Float64Array(3 * F), order = Uint32Array.from({ length: F }, (_, i) => i);
  for (let t = 0; t < F; t++) for (let k = 0; k < 3; k++) {
    const a = positions[3 * indices[3 * t] + k], b = positions[3 * indices[3 * t + 1] + k], c = positions[3 * indices[3 * t + 2] + k];
    box[6 * t + k] = Math.min(a, b, c); box[6 * t + 3 + k] = Math.max(a, b, c); mid[3 * t + k] = (box[6 * t + k] + box[6 * t + 3 + k]) / 2;
  }
  const make = (lo, hi) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) for (let k = 0; k < 3; k++) { const t = order[i]; b[k] = Math.min(b[k], box[6 * t + k]); b[k + 3] = Math.max(b[k + 3], box[6 * t + 3 + k]); }
    if (hi - lo <= 6) return { b, lo, hi };
    const ext = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], ax = ext.indexOf(Math.max(...ext));
    order.subarray(lo, hi).sort((x, y) => mid[3 * x + ax] - mid[3 * y + ax]);
    const m = (lo + hi) >> 1;
    return { b, l: make(lo, m), r: make(m, hi) };
  };
  const apart = (p, q) => p[0] > q[3] || q[0] > p[3] || p[1] > q[4] || q[1] > p[4] || p[2] > q[5] || q[2] > p[5];
  const apartT = (s, t) => { for (let k = 0; k < 3; k++) if (box[6 * s + k] > box[6 * t + 3 + k] || box[6 * t + k] > box[6 * s + 3 + k]) return true; return false; };
  const pairs = [];
  let tested = 0;
  const test = (s, t) => {
    if (apartT(s, t)) return;
    tested++;
    if (trianglesCross(positions, indices, s, t)) pairs.push([s, t]);
  };
  const visit = (x, y) => {
    if (pairs.length >= limit) return;
    if (x === y) {
      if (x.l) { visit(x.l, x.l); visit(x.r, x.r); visit(x.l, x.r); } else for (let i = x.lo; i < x.hi; i++) for (let j = i + 1; j < x.hi; j++) test(order[i], order[j]);
      return;
    }
    if (apart(x.b, y.b)) return;
    if (!x.l && !y.l) { for (let i = x.lo; i < x.hi; i++) for (let j = y.lo; j < y.hi; j++) test(order[i], order[j]); return; }
    if (x.l) { visit(x.l, y); visit(x.r, y); } else { visit(x, y.l); visit(x, y.r); }
  };
  if (F) { const r = make(0, F); visit(r, r); }
  return { pairs, tested };
}

export function trianglesCross(P, ix, s, t) {
  const A = [ix[3 * s], ix[3 * s + 1], ix[3 * s + 2]], B = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]];
  const shared = A.filter((i) => B.includes(i));
  if (shared.length >= 2) return false;
  const a = A.map((i) => at(P, i)), b = B.map((i) => at(P, i));
  if (shared.length === 1) {
    const i = A.indexOf(shared[0]), j = B.indexOf(shared[0]);
    return segTri(a[(i + 1) % 3], a[(i + 2) % 3], b) || segTri(b[(j + 1) % 3], b[(j + 2) % 3], a);
  }
  for (let k = 0; k < 3; k++) if (segTri(a[k], a[(k + 1) % 3], b) || segTri(b[k], b[(k + 1) % 3], a)) return true;
  return coplanarOverlap(a, b);
}

const orient = (a, b, c, d) => dot(sub(d, a), cross(sub(b, a), sub(c, a)));

function segTri(p, q, tri) {
  const [a, b, c] = tri;
  const dp = orient(a, b, c, p), dq = orient(a, b, c, q);
  if (dp * dq >= 0) return false; // touching alone is not a crossing
  const x = orient(p, q, a, b), y = orient(p, q, b, c), z = orient(p, q, c, a);
  return (x >= 0 && y >= 0 && z >= 0) || (x <= 0 && y <= 0 && z <= 0);
}

function coplanarOverlap(a, b) {
  const n = cross(sub(a[1], a[0]), sub(a[2], a[0])), l = len(n);
  if (!l) return false;
  const scale = Math.max(len(sub(a[1], a[0])), len(sub(a[2], a[0])));
  if (b.some((p) => Math.abs(dot(n, sub(p, a[0])) / l) > 1e-12 * scale)) return false;
  const ax = [0, 1, 2].sort((i, j) => Math.abs(n[j]) - Math.abs(n[i]))[0], u = (ax + 1) % 3, v = (ax + 2) % 3;
  const A = a.map((p) => [p[u], p[v]]), B = b.map((p) => [p[u], p[v]]);
  // Separating axis test in 2D; shared borders count as separate.
  for (const poly of [A, B]) for (let k = 0; k < 3; k++) {
    const p = poly[k], q = poly[(k + 1) % 3], nx = q[1] - p[1], ny = p[0] - q[0];
    const pr = (T) => { const d = T.map((r) => r[0] * nx + r[1] * ny); return [Math.min(...d), Math.max(...d)]; };
    const [a0, a1] = pr(A), [b0, b1] = pr(B), e = 1e-12 * scale * Math.hypot(nx, ny);
    if (a1 <= b0 + e || b1 <= a0 + e) return false;
  }
  return true;
}

// ---- lookup by address ---------------------------------------------------------------------------------------

/** Finds the triangle and barycentric weights holding an address (u, v), searching the exported (u, v) pairs. */
export function makeLocator(addresses, indices) {
  const F = indices.length / 3, cells = 128, grid = new Map();
  const cu = (u) => Math.max(0, Math.min(cells - 1, Math.floor(((u + 1) / 2) * cells)));
  const cv = (v) => Math.max(0, Math.min(31, Math.floor(((v + 1) / 2) * 32)));
  for (let t = 0; t < F; t++) {
    const i = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
    const us = i.map((k) => addresses[2 * k]), vs = i.map((k) => addresses[2 * k + 1]);
    for (let a = cu(Math.min(...us)); a <= cu(Math.max(...us)); a++) for (let b = cv(Math.min(...vs)); b <= cv(Math.max(...vs)); b++) {
      const key = a * 32 + b;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(t);
    }
  }
  return (u, v, eps = 1e-9) => {
    let best = null;
    for (const t of grid.get(cu(u) * 32 + cv(v)) || []) {
      const [a, b, c] = [indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]];
      const x0 = addresses[2 * a], y0 = addresses[2 * a + 1], x1 = addresses[2 * b] - x0, y1 = addresses[2 * b + 1] - y0, x2 = addresses[2 * c] - x0, y2 = addresses[2 * c + 1] - y0;
      const D = x1 * y2 - x2 * y1;
      if (Math.abs(D) < 1e-18) continue;
      const px = u - x0, py = v - y0, s = (px * y2 - x2 * py) / D, r = (x1 * py - px * y1) / D;
      const w = [1 - s - r, s, r], m = Math.min(...w);
      if (!best || m > best.margin) best = { triangle: t, vertices: [a, b, c], weights: w, margin: m };
    }
    return best && best.margin >= -eps ? best : null;
  };
}

/** Closest point of the mesh to a point in space: triangle, barycentric weights and distance. Looks at positions only, never at addresses. */
export function nearestOnMesh(positions, indices, p) {
  let best = { distance: Infinity };
  for (let t = 0; t < indices.length / 3; t++) {
    const i = 3 * indices[3 * t], j = 3 * indices[3 * t + 1], k = 3 * indices[3 * t + 2];
    let far = 0; // distance to the bounding box, to skip most triangles
    for (let c = 0; c < 3; c++) { const lo = Math.min(positions[i + c], positions[j + c], positions[k + c]) - p[c], hi = p[c] - Math.max(positions[i + c], positions[j + c], positions[k + c]), d = Math.max(lo, hi, 0); far += d * d; }
    if (far >= best.distance ** 2) continue;
    const a = at(positions, i / 3), b = at(positions, j / 3), c = at(positions, k / 3), w = closestWeights(p, a, b, c);
    const d = Math.hypot(...[0, 1, 2].map((q) => w[0] * a[q] + w[1] * b[q] + w[2] * c[q] - p[q]));
    if (d < best.distance) best = { triangle: t, vertices: [i / 3, j / 3, k / 3], weights: w, distance: d };
  }
  return best;
}

function closestWeights(p, a, b, c) {
  const n = cross(sub(b, a), sub(c, a)), nn = dot(n, n);
  if (nn > 0) {
    const w = [dot(cross(sub(c, b), sub(p, b)), n) / nn, dot(cross(sub(a, c), sub(p, c)), n) / nn, 0];
    w[2] = 1 - w[0] - w[1];
    if (w.every((x) => x >= 0)) return w;
  }
  let best = null, d2 = Infinity;
  for (const [u, v, x, y] of [[a, b, 0, 1], [b, c, 1, 2], [c, a, 2, 0]]) {
    const e = sub(v, u), l = dot(e, e), t = l ? Math.max(0, Math.min(1, dot(sub(p, u), e) / l)) : 0, q = sub(p, [u[0] + t * e[0], u[1] + t * e[1], u[2] + t * e[2]]), d = dot(q, q);
    if (d < d2) { d2 = d; best = [0, 0, 0]; best[x] = 1 - t; best[y] = t; }
  }
  return best;
}

/** Finds every landmark on the exported triangles from its position alone. */
export const locateLandmarks = (mesh, landmarks) => landmarks.map((l) => ({ id: l.id, ...nearestOnMesh(mesh.positions, mesh.indices, [...l.position]) }));

/**
 * How far landmarks have moved over the leaf between two results on the same connectivity, in mm of the rest layout.
 * `off` is the distance of the landmark from the surface. The addresses that the core reports are not used.
 */
export function landmarkDrift(before, mesh, landmarks) {
  const rest = (l) => [0, 1].map((c) => l.vertices.reduce((s, v, j) => s + l.weights[j] * mesh.rest[2 * v + c], 0));
  return locateLandmarks(mesh, landmarks).map((now) => {
    const was = before.find((b) => b.id === now.id);
    if (!was) return { id: now.id, drift: Infinity, off: now.distance };
    const a = rest(was), b = rest(now);
    return { id: now.id, drift: Math.hypot(a[0] - b[0], a[1] - b[1]), off: now.distance };
  });
}

export const atLocation = (positions, loc) => [0, 1, 2].map((k) => loc.vertices.reduce((s, v, j) => s + loc.weights[j] * positions[3 * v + k], 0));
export const scalarAt = (values, loc) => loc.vertices.reduce((s, v, j) => s + loc.weights[j] * values[v], 0);

/** Signed displacement of each vertex from its base point, along area-weighted normals computed here from the base triangles. */
export function measuredHeights(positions, base, indices) {
  const N = new Float64Array(base.length);
  for (let t = 0; t < indices.length / 3; t++) {
    const n = triNormal(base, indices, t);
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) N[3 * indices[3 * t + k] + c] += n[c];
  }
  const h = new Float64Array(base.length / 3);
  for (let i = 0; i < h.length; i++) {
    const d = sub(at(positions, i), at(base, i));
    h[i] = len(d) * (dot(d, at(N, i)) < 0 ? -1 : 1);
  }
  return h;
}

/** Largest vertex distance between two position arrays, and whether they are bit-identical. */
export function compare(a, b) {
  if (a.length !== b.length) return { same: false, max: Infinity, index: -1, reason: `lengths ${a.length} and ${b.length}` };
  let max = 0, index = -1, same = true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) { same = false; const d = Math.abs(a[i] - b[i]); if (!(d <= max)) { max = d; index = i; } }
  }
  return { same, max, index };
}

/** FNV-1a over the raw bytes, to compare many builds without storing them. */
export function hash(arr) {
  const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let x = 0x811c9dc5, y = 0x1234567;
  for (let i = 0; i < b.length; i++) { x = Math.imul(x ^ b[i], 0x01000193); y = Math.imul(y ^ b[i], 0x01000193) + i | 0; }
  return `${(x >>> 0).toString(16)}${(y >>> 0).toString(16)}`;
}
