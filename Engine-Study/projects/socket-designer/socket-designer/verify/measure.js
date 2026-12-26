// Independent geometry library for checking exported meshes.
// It imports nothing from src/. Every number comes from positions + indexed triangles.
// A mesh here is { P: Float64Array xyz, T: Uint32Array abc, ids, mats }.

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = len(a); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
export const dist = (a, b) => len(sub(a, b));
export const DEG = 180 / Math.PI;
/** Angle between two vectors in degrees; atan2 form, accurate near 0 and 180. */
export const angleDeg = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b)) * DEG;

export function asMesh(m) {
  const T = Uint32Array.from(m.triangles ?? m.T), P = Float64Array.from(m.positions ?? m.P);
  const nV = P.length / 3;
  return {
    P, T, nV, nT: T.length / 3,
    ids: m.vertexIds ?? m.ids ?? Uint32Array.from({ length: nV }, (_, i) => i),
    mats: m.triangleMaterialIds ?? m.mats ?? new Uint32Array(T.length / 3),
  };
}
export const at = (mesh, i) => [mesh.P[3 * i], mesh.P[3 * i + 1], mesh.P[3 * i + 2]];
export const tri = (mesh, t) => [at(mesh, mesh.T[3 * t]), at(mesh, mesh.T[3 * t + 1]), at(mesh, mesh.T[3 * t + 2])];

class UnionFind {
  constructor(n) { this.p = new Int32Array(n).map((_, i) => i); }
  find(a) { const p = this.p; while (p[a] !== a) { p[a] = p[p[a]]; a = p[a]; } return a; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p[b] = a; }
}

// ---------------------------------------------------------------- topology

/** Pure index topology: exact, independent of coordinates. */
export function topology(mesh) {
  const { T, nV, nT } = mesh;
  const edgeOf = new Map(), eA = [], eB = [], eTris = [], eDir = [];
  const triEdges = new Int32Array(nT * 3);
  const degenerate = [];
  for (let t = 0; t < nT; t++) {
    const v = [T[3 * t], T[3 * t + 1], T[3 * t + 2]];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) degenerate.push(t);
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], lo = Math.min(a, b), hi = Math.max(a, b), key = lo * nV + hi;
      let e = edgeOf.get(key);
      if (e === undefined) { e = eA.length; edgeOf.set(key, e); eA.push(lo); eB.push(hi); eTris.push([]); eDir.push([]); }
      eTris[e].push(t); eDir[e].push(a === lo ? 1 : -1); triEdges[3 * t + k] = e;
    }
  }
  const nE = eA.length;
  const nonManifoldEdges = [], inconsistentEdges = [], boundaryEdges = [];
  const corners = new UnionFind(3 * nT), tris = new UnionFind(nT);
  const cornerAt = (t, v) => (T[3 * t] === v ? 3 * t : T[3 * t + 1] === v ? 3 * t + 1 : 3 * t + 2);
  let interior = 0, maxFacesPerEdge = 0;
  for (let e = 0; e < nE; e++) {
    const f = eTris[e];
    maxFacesPerEdge = Math.max(maxFacesPerEdge, f.length);
    if (f.length === 1) boundaryEdges.push(e);
    else if (f.length === 2) { interior++; if (eDir[e][0] === eDir[e][1]) inconsistentEdges.push(e); }
    else nonManifoldEdges.push(e);
    for (let i = 1; i < f.length; i++) {
      tris.union(f[0], f[i]);
      corners.union(cornerAt(f[0], eA[e]), cornerAt(f[i], eA[e]));
      corners.union(cornerAt(f[0], eB[e]), cornerAt(f[i], eB[e]));
    }
  }
  const fans = new Int32Array(nV);
  for (let c = 0; c < 3 * nT; c++) if (corners.find(c) === c) fans[T[c]]++;
  const multiFan = [], unused = [];
  for (let v = 0; v < nV; v++) { if (fans[v] > 1) multiFan.push(v); if (fans[v] === 0) unused.push(v); }
  // three-sheet edges merge fans, so a vertex on one is not a single disc even with fans===1
  const nonManifoldVertices = new Set(multiFan);
  for (const e of nonManifoldEdges) { nonManifoldVertices.add(eA[e]); nonManifoldVertices.add(eB[e]); }

  const seen = new Map(), duplicateFaces = [];
  for (let t = 0; t < nT; t++) {
    const s = [T[3 * t], T[3 * t + 1], T[3 * t + 2]].sort((a, b) => a - b), k = s.join(',');
    if (seen.has(k)) duplicateFaces.push([seen.get(k), t]); else seen.set(k, t);
  }
  const compOf = new Int32Array(nT), compMap = new Map(), components = [];
  for (let t = 0; t < nT; t++) {
    const r = tris.find(t);
    if (!compMap.has(r)) { compMap.set(r, components.length); components.push({ triangles: 0, firstTriangle: t, boundaryEdges: 0 }); }
    compOf[t] = compMap.get(r); components[compOf[t]].triangles++;
  }
  for (const e of boundaryEdges) components[compOf[eTris[e][0]]].boundaryEdges++;
  const { loops: boundaryLoops, broken: brokenBoundary } = chainLoops(boundaryEdges.map((e) => {
    const forward = eDir[e][0] === 1; return forward ? [eA[e], eB[e]] : [eB[e], eA[e]];
  }));
  return {
    nV, nT, nE, euler: (nV - unused.length) - nE + nT, eA, eB, eTris, eDir, triEdges, edgeOf, interior,
    boundaryEdges, boundaryLoops, brokenBoundary, nonManifoldEdges, inconsistentEdges, maxFacesPerEdge,
    degenerate, duplicateFaces, fans, multiFan, nonManifoldVertices: [...nonManifoldVertices], unused, components, compOf,
    findEdge: (a, b) => edgeOf.get(Math.min(a, b) * nV + Math.max(a, b)),
  };
}

/** Chain directed edges [a,b] to closed vertex loops. Edges left over or ambiguous are returned as `broken`. */
export function chainLoops(directed) {
  const next = new Map(), broken = [], loops = [];
  for (const [a, b] of directed) { if (next.has(a)) broken.push([a, b]); else next.set(a, b); }
  while (next.size) {
    const start = next.keys().next().value, loop = []; let cur = start;
    while (next.has(cur)) { loop.push(cur); const n = next.get(cur); next.delete(cur); cur = n; }
    if (cur === start) loops.push(loop); else broken.push([loop[0], cur]);
  }
  return { loops, broken };
}

/** Closed loops of edges that separate two groups of materials, directed as walked by the `inA` side. */
export function materialJoint(mesh, topo, inA, inB) {
  const directed = [], edges = [];
  for (let e = 0; e < topo.nE; e++) {
    const f = topo.eTris[e]; if (f.length < 2) continue;
    const a = f.findIndex((t) => inA(mesh.mats[t])), b = f.findIndex((t) => inB(mesh.mats[t]));
    if (a < 0 || b < 0) continue;
    edges.push(e);
    directed.push(topo.eDir[e][a] === 1 ? [topo.eA[e], topo.eB[e]] : [topo.eB[e], topo.eA[e]]);
  }
  return { ...chainLoops(directed), edges };
}

// ---------------------------------------------------------------- loops and frames

/** Metrics of a closed polygon of 3D points. */
export function loopMetrics(points) {
  const n = points.length; let N = [0, 0, 0], per = 0, C = [0, 0, 0];
  const o = points[0];
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n], l = dist(a, b);
    N = add(N, cross(sub(a, o), sub(b, o)));
    C = add(C, mul(add(a, b), l / 2)); per += l;
  }
  const normal = unit(N);
  const arcCentroid = per > 0 ? mul(C, 1 / per) : o;
  let A = 0, G = [0, 0, 0], nonPlanarity = 0;
  for (let i = 0; i < n; i++) {
    const a = sub(points[i], arcCentroid), b = sub(points[(i + 1) % n], arcCentroid), w = dot(cross(a, b), normal) / 2;
    A += w; G = add(G, mul(add(a, b), w / 3)); nonPlanarity = Math.max(nonPlanarity, Math.abs(dot(a, normal)));
  }
  return { count: n, perimeter: per, area: len(N) / 2, normal, arcCentroid, areaCentroid: A ? add(arcCentroid, mul(G, 1 / A)) : arcCentroid, nonPlanarity };
}
export const signedArea = (points, n) => { const m = loopMetrics(points); return m.area * dot(m.normal, n); };
export function extent(points, axis) {
  let lo = Infinity, hi = -Infinity;
  for (const p of points) { const d = dot(p, axis); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  return { min: lo, max: hi, size: hi - lo };
}

/** Width, length, bias and tilt of a ring, measured in an aperture frame {origin,u,v,n}. */
export function ringInFrame(points, frame) {
  const m0 = loopMetrics(points), m = dot(m0.normal, frame.n) >= 0 ? m0.normal : mul(m0.normal, -1);
  const tilt = Math.atan2(dot(m, frame.u), dot(m, frame.n));
  const lateral = sub(mul(frame.u, Math.cos(tilt)), mul(frame.n, Math.sin(tilt)));
  const r = sub(m0.arcCentroid, frame.origin);
  return {
    width: extent(points, lateral).size, depthExtent: extent(points, frame.v).size,
    length: dot(r, frame.n), sideBias: dot(r, frame.u), offsetV: dot(r, frame.v),
    tiltDeg: tilt * DEG, normal: m, centroid: m0.arcCentroid, signedArea: m0.area * Math.sign(dot(m0.normal, frame.n)),
  };
}

/** Least-squares rigid motion taking points A to B (Horn quaternion, Jacobi eigen). */
export function fitRigid(A, B) {
  const n = A.length, ca = mul(A.reduce(add, [0, 0, 0]), 1 / n), cb = mul(B.reduce(add, [0, 0, 0]), 1 / n);
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) { const a = sub(A[i], ca), b = sub(B[i], cb); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += a[r] * b[c]; }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const q = topEigen([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ]);
  const [w, x, y, z] = q;
  const R = [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];
  const rotate = (p) => [dot(R[0], p), dot(R[1], p), dot(R[2], p)];
  const apply = (p) => add(rotate(sub(p, ca)), cb);
  let residual = 0; for (let i = 0; i < n; i++) residual = Math.max(residual, dist(apply(A[i]), B[i]));
  return { R, rotate, apply, residual };
}
function topEigen(M) {
  const n = 4, A = M.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
    }
  }
  let best = 0; for (let i = 1; i < n; i++) if (A[i][i] > A[best][best]) best = i;
  const q = V.map((r) => r[best]), l = Math.hypot(...q); return q.map((x) => x / l);
}
/** Signed rotation (deg) about unit `axis` contained in R, using a reference direction perpendicular to it. */
export function rotationAbout(rotate, axis, ref) {
  const r = rotate(ref); return Math.atan2(dot(cross(ref, r), axis), dot(ref, r)) * DEG;
}

// ---------------------------------------------------------------- triangles

export function triangleStats(mesh) {
  const { P, T, nT } = mesh, N = new Float64Array(3 * nT), area = new Float64Array(nT), q = new Float64Array(nT);
  let minQuality = Infinity, minQualityTriangle = -1, totalArea = 0, minArea = Infinity, minAreaTriangle = -1, finite = true;
  for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) { finite = false; break; }
  for (let t = 0; t < nT; t++) {
    const a = 3 * T[3 * t], b = 3 * T[3 * t + 1], c = 3 * T[3 * t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const wx = vx - ux, wy = vy - uy, wz = vz - uz;
    const ss = ux * ux + uy * uy + uz * uz + vx * vx + vy * vy + vz * vz + wx * wx + wy * wy + wz * wz;
    area[t] = l / 2; totalArea += l / 2; q[t] = ss > 0 ? (2 * Math.sqrt(3) * l) / ss : 0;
    if (l > 0) { N[3 * t] = nx / l; N[3 * t + 1] = ny / l; N[3 * t + 2] = nz / l; }
    if (!(q[t] >= minQuality)) { minQuality = q[t]; minQualityTriangle = t; }
    if (area[t] < minArea) { minArea = area[t]; minAreaTriangle = t; }
  }
  return { normals: N, area, quality: q, minQuality, minQualityTriangle, minArea, minAreaTriangle, totalArea, finite };
}

/** Turn angle between the two faces of every interior edge (0 = flat). NaN on other edges. */
export function dihedrals(mesh, topo, stats = triangleStats(mesh)) {
  const N = stats.normals, out = new Float64Array(topo.nE).fill(NaN);
  for (let e = 0; e < topo.nE; e++) {
    const f = topo.eTris[e]; if (f.length !== 2) continue;
    const a = 3 * f[0], b = 3 * f[1], s = topo.eDir[e][0] === topo.eDir[e][1] ? -1 : 1;
    const n1 = [N[a], N[a + 1], N[a + 2]], n2 = [s * N[b], s * N[b + 1], s * N[b + 2]];
    out[e] = angleDeg(n1, n2);
  }
  return out;
}
export function maxOver(values, indices) {
  let max = -Infinity, index = -1;
  for (const i of indices) if (values[i] > max) { max = values[i]; index = i; }
  return { max, index };
}

/** Signed volume by divergence; meaningful only for a closed, consistently oriented mesh. */
export function signedVolume(mesh) {
  const o = at(mesh, 0); let v = 0;
  for (let t = 0; t < mesh.nT; t++) { const [a, b, c] = tri(mesh, t); v += dot(sub(a, o), cross(sub(b, o), sub(c, o))) / 6; }
  return v;
}

// ---------------------------------------------------------------- spatial grid

export class TriGrid {
  constructor(mesh, cellScale = 1) {
    const { P, T, nT } = mesh; this.mesh = mesh;
    const lo = (this.lo = new Float64Array(3 * nT)), hi = (this.hi = new Float64Array(3 * nT));
    const gl = [Infinity, Infinity, Infinity], gh = [-Infinity, -Infinity, -Infinity]; let sum = 0;
    for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
      const a = P[3 * T[3 * t] + k], b = P[3 * T[3 * t + 1] + k], c = P[3 * T[3 * t + 2] + k];
      const l = Math.min(a, b, c), h = Math.max(a, b, c); lo[3 * t + k] = l; hi[3 * t + k] = h; sum += h - l;
      if (l < gl[k]) gl[k] = l; if (h > gh[k]) gh[k] = h;
    }
    const pad = 1e-6 * (1 + Math.max(gh[0] - gl[0], gh[1] - gl[1], gh[2] - gl[2]));
    this.cell = Math.max((cellScale * 1.5 * sum) / (3 * nT), 1e-9);
    this.o = gl.map((x) => x - pad);
    this.dim = [0, 1, 2].map((k) => Math.max(1, Math.min(160, Math.ceil((gh[k] - gl[k] + 2 * pad) / this.cell))));
    this.size = [0, 1, 2].map((k) => (gh[k] - gl[k] + 2 * pad) / this.dim[k]);
    const nC = this.dim[0] * this.dim[1] * this.dim[2], start = (this.start = new Int32Array(nC + 1));
    this.each((c) => start[c + 1]++); for (let c = 0; c < nC; c++) start[c + 1] += start[c];
    const fill = start.slice(), items = (this.items = new Int32Array(start[nC])); this.each((c, t) => { items[fill[c]++] = t; });
  }
  ix(x, k) { const i = Math.floor((x - this.o[k]) / this.size[k]); return i < 0 ? 0 : i >= this.dim[k] ? this.dim[k] - 1 : i; }
  range(lo, hi, off, fn) {
    const [dx, dy] = this.dim, x0 = this.ix(lo[off], 0), x1 = this.ix(hi[off], 0), y0 = this.ix(lo[off + 1], 1), y1 = this.ix(hi[off + 1], 1), z0 = this.ix(lo[off + 2], 2), z1 = this.ix(hi[off + 2], 2);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(x + dx * (y + dy * z));
  }
  each(fn) { for (let t = 0; t < this.mesh.nT; t++) this.range(this.lo, this.hi, 3 * t, (c) => fn(c, t)); }
  /** Triangles whose box meets the box [a,b] (no duplicates). */
  query(a, b) {
    const s = new Set(), l = [0, 1, 2].map((k) => Math.min(a[k], b[k])), h = [0, 1, 2].map((k) => Math.max(a[k], b[k]));
    this.range(l, h, 0, (c) => { for (let i = this.start[c]; i < this.start[c + 1]; i++) {
      const t = this.items[i]; let ok = true;
      for (let k = 0; k < 3; k++) if (this.lo[3 * t + k] > h[k] + 1e-12 || this.hi[3 * t + k] < l[k] - 1e-12) { ok = false; break; }
      if (ok) s.add(t);
    } });
    return s;
  }
}

/** Closed segment vs closed triangle. Coplanar contact is not reported here (see `coplanarOverlap`). */
export function segmentHitsTriangle(p, q, a, b, c, eps = 1e-12) {
  const d = sub(q, p), e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-14 * len(d) * len(e1) * len(e2)) return false;
  const s = sub(p, a), u = dot(s, h) / det; if (u < -eps || u > 1 + eps) return false;
  const k = cross(s, e1), v = dot(d, k) / det; if (v < -eps || u + v > 1 + eps) return false;
  const t = dot(e2, k) / det; return t >= -eps && t <= 1 + eps;
}
/** Every triangle hit by the segment p-q. */
export function castSegment(mesh, grid, p, q) {
  const hits = []; for (const t of grid.query(p, q)) if (segmentHitsTriangle(p, q, ...tri(mesh, t))) hits.push(t);
  return hits;
}

function coplanarOverlap(A, B, n, shrink = 1e-9) {
  const k = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const pr = (p) => (k === 0 ? [p[1], p[2]] : k === 1 ? [p[2], p[0]] : [p[0], p[1]]), a = A.map(pr), b = B.map(pr);
  // separating axis test in the plane; touching along an edge or corner is not an overlap
  for (const [X, Y] of [[a, b], [b, a]]) for (let i = 0; i < 3; i++) {
    const p = X[i], q = X[(i + 1) % 3], ax = [-(q[1] - p[1]), q[0] - p[0]], s = Math.hypot(...ax) || 1;
    const px = X.map((r) => (r[0] * ax[0] + r[1] * ax[1]) / s), py = Y.map((r) => (r[0] * ax[0] + r[1] * ax[1]) / s);
    if (Math.max(...px) <= Math.min(...py) + shrink || Math.max(...py) <= Math.min(...px) + shrink) return false;
  }
  return true;
}

/** Triangle pairs that intersect away from shared vertices/edges, plus pairs folded flat on a shared edge. */
export function selfIntersections(mesh, { grid = new TriGrid(mesh), limit = 50, coplanarTol = 1e-9 } = {}) {
  const { P, T } = mesh, { lo, hi, start, items } = grid, pairs = []; let tested = 0;
  const nC = start.length - 1, dx = grid.dim[0], dy = grid.dim[1];
  for (let c = 0; c < nC; c++) {
    const s = start[c], f = start[c + 1]; if (f - s < 2) continue;
    const cx = c % dx, cy = ((c / dx) | 0) % dy, cz = (c / (dx * dy)) | 0;
    for (let i = s; i < f; i++) for (let j = i + 1; j < f; j++) {
      const a = 3 * items[i], b = 3 * items[j];
      const mx = Math.max(lo[a], lo[b]), my = Math.max(lo[a + 1], lo[b + 1]), mz = Math.max(lo[a + 2], lo[b + 2]);
      if (mx > Math.min(hi[a], hi[b]) || my > Math.min(hi[a + 1], hi[b + 1]) || mz > Math.min(hi[a + 2], hi[b + 2])) continue;
      if (grid.ix(mx, 0) !== cx || grid.ix(my, 1) !== cy || grid.ix(mz, 2) !== cz) continue; // each pair once
      tested++;
      if (pairIntersects(P, T, a, b, coplanarTol)) { pairs.push([a / 3, b / 3]); if (pairs.length >= limit) return { pairs, tested, truncated: true }; }
    }
  }
  return { pairs, tested, truncated: false };
}
function pairIntersects(P, T, ta, tb, tol) {
  const va = [T[ta], T[ta + 1], T[ta + 2]], vb = [T[tb], T[tb + 1], T[tb + 2]];
  const shared = va.filter((v) => vb.includes(v));
  if (shared.length === 3) return true;
  // cheap plane-side reject of B against plane of A
  const g = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], A = va.map(g), B = vb.map(g);
  const nA = unit(cross(sub(A[1], A[0]), sub(A[2], A[0]))), nB = unit(cross(sub(B[1], B[0]), sub(B[2], B[0])));
  const dB = B.map((p, i) => (shared.includes(vb[i]) ? 0 : dot(nA, sub(p, A[0])))), dA = A.map((p, i) => (shared.includes(va[i]) ? 0 : dot(nB, sub(p, B[0]))));
  const flat = dB.every((d) => Math.abs(d) <= tol) && dA.every((d) => Math.abs(d) <= tol);
  if (shared.length === 2) { // folded back onto each other?
    if (!flat) return false;
    const e = shared.map(g), oa = g(va.find((v) => !shared.includes(v))), ob = g(vb.find((v) => !shared.includes(v)));
    const dir = unit(sub(e[1], e[0])), side = (p) => { const r = sub(p, e[0]); return sub(r, mul(dir, dot(r, dir))); };
    return dot(side(oa), side(ob)) > 0;
  }
  if (flat) return coplanarOverlap(A, B, nA, 1e-9);
  if (dB.every((d) => d > tol) || dB.every((d) => d < -tol) || dA.every((d) => d > tol) || dA.every((d) => d < -tol)) return false;
  if (shared.length === 1) {
    const s = shared[0], oa = va.filter((v) => v !== s).map(g), ob = vb.filter((v) => v !== s).map(g);
    return segmentHitsTriangle(oa[0], oa[1], ...B, 0) || segmentHitsTriangle(ob[0], ob[1], ...A, 0);
  }
  for (let i = 0; i < 3; i++) if (segmentHitsTriangle(A[i], A[(i + 1) % 3], ...B) || segmentHitsTriangle(B[i], B[(i + 1) % 3], ...A)) return true;
  return false;
}

/** Vertices lying on the interior of an edge they do not belong to (hanging nodes / hidden cracks). */
export function tJunctions(mesh, topo, { tol = 1e-6, grid = new TriGrid(mesh), limit = 50 } = {}) {
  const out = [], { P, T, nV } = mesh;
  for (let v = 0; v < nV && out.length < limit; v++) {
    const p = at(mesh, v), done = new Set();
    for (const t of grid.query([p[0] - tol, p[1] - tol, p[2] - tol], [p[0] + tol, p[1] + tol, p[2] + tol])) for (let k = 0; k < 3; k++) {
      const a = T[3 * t + k], b = T[3 * t + ((k + 1) % 3)]; if (a === v || b === v) continue;
      const e = topo.triEdges[3 * t + k]; if (done.has(e)) continue; done.add(e);
      const dx = P[3 * b] - P[3 * a], dy = P[3 * b + 1] - P[3 * a + 1], dz = P[3 * b + 2] - P[3 * a + 2], L2 = dx * dx + dy * dy + dz * dz;
      const s = ((p[0] - P[3 * a]) * dx + (p[1] - P[3 * a + 1]) * dy + (p[2] - P[3 * a + 2]) * dz) / L2, L = Math.sqrt(L2);
      if (!(s * L > tol && (1 - s) * L > tol)) continue; // ends are coincident vertices, counted elsewhere
      if (Math.hypot(P[3 * a] + s * dx - p[0], P[3 * a + 1] + s * dy - p[1], P[3 * a + 2] + s * dz - p[2]) <= tol) out.push({ vertex: v, edge: [a, b] });
    }
  }
  return out;
}

/** Distinct vertices at the same place, and closed rings made of them. */
export function coincident(mesh, topo, tol = 1e-6) {
  const { P, nV } = mesh, cells = new Map(), pairs = [], key = (x, y, z) => `${x},${y},${z}`, h = Math.max(tol * 4, 1e-9);
  for (let v = 0; v < nV; v++) {
    const c = [0, 1, 2].map((k) => Math.floor(P[3 * v + k] / h)), near = [0, 1, 2].map((k) => { const f = P[3 * v + k] - c[k] * h; return f < tol ? [c[k] - 1, c[k]] : h - f < tol ? [c[k], c[k] + 1] : [c[k]]; });
    for (const x of near[0]) for (const y of near[1]) for (const z of near[2]) for (const w of cells.get(key(x, y, z)) ?? [])
      if (Math.hypot(P[3 * v] - P[3 * w], P[3 * v + 1] - P[3 * w + 1], P[3 * v + 2] - P[3 * w + 2]) <= tol) pairs.push([w, v]);
    const k = key(...c); if (cells.has(k)) cells.get(k).push(v); else cells.set(k, [v]);
  }
  // a coincident ring: both copies carry an edge between the same two places, all the way round
  const twin = new Map(pairs), links = new Map(); let ringEdges = 0;
  for (const [a, b] of pairs) for (const [c, d] of pairs) if (a < c && topo.findEdge(a, c) !== undefined && topo.findEdge(b, d) !== undefined) {
    ringEdges++; for (const [x, y] of [[a, c], [c, a]]) links.set(x, [...(links.get(x) ?? []), y]);
  }
  let rings = 0; const seen = new Set();
  for (const s of links.keys()) { if (seen.has(s)) continue; const st = [s]; let closed = true, n = 0; seen.add(s);
    while (st.length) { const x = st.pop(); n++; if (links.get(x).length < 2) closed = false; for (const y of links.get(x)) if (!seen.has(y)) { seen.add(y); st.push(y); } }
    if (closed && n >= 3) rings++; }
  return { pairs, ringEdges, rings, twin };
}

// ---------------------------------------------------------------- plane sections

/**
 * Cut the mesh with a plane and stitch the crossing points to polylines through shared mesh edges.
 * A vertex exactly on the plane counts as being on the positive side. That rule is applied to every
 * triangle alike, so a closed surface always gives closed loops and no offset or jitter is needed:
 * the result is the limit of cuts approaching from the negative side. `offset` is therefore always 0.
 * Triangles lying in the plane give no segment; they are listed in `coplanar` so a lid cannot hide there.
 */
export function section(mesh, { point, normal }, { onlyMaterials = null, tol = 1e-12 } = {}) {
  const { P, T, nV, nT, mats } = mesh, n = unit(normal), d = new Float64Array(nV); let onPlane = 0;
  const d0 = dot(point, n);
  for (let v = 0; v < nV; v++) { let x = P[3 * v] * n[0] + P[3 * v + 1] * n[1] + P[3 * v + 2] * n[2] - d0; if (Math.abs(x) <= tol) { x = 0; onPlane++; } d[v] = x; }
  const pts = [], ptOf = new Map(), next = [], prev = [], segTri = [], coplanar = [];
  const cut = (a, b) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), k = lo * nV + hi; let i = ptOf.get(k);
    if (i === undefined) { const s = d[lo] / (d[lo] - d[hi]); i = pts.length; ptOf.set(k, i);
      pts.push([P[3 * lo] + s * (P[3 * hi] - P[3 * lo]), P[3 * lo + 1] + s * (P[3 * hi + 1] - P[3 * lo + 1]), P[3 * lo + 2] + s * (P[3 * hi + 2] - P[3 * lo + 2])]); next.push([]); prev.push([]); }
    return i;
  };
  for (let t = 0; t < nT; t++) {
    const a = T[3 * t], b = T[3 * t + 1], c = T[3 * t + 2], A = d[a] >= 0, B = d[b] >= 0, C = d[c] >= 0;
    if (A === B && B === C) { if (d[a] === 0 && d[b] === 0 && d[c] === 0 && (!onlyMaterials || onlyMaterials.includes(mats[t]))) coplanar.push(t); continue; }
    if (onlyMaterials && !onlyMaterials.includes(mats[t])) continue;
    let from, to; // segment from the + to - crossing towards the - to + crossing, in triangle order
    if (A !== B) { if (A) from = cut(a, b); else to = cut(a, b); }
    if (B !== C) { if (B) from = cut(b, c); else to = cut(b, c); }
    if (C !== A) { if (C) from = cut(c, a); else to = cut(c, a); }
    const s = segTri.length; segTri.push(t); next[from].push([to, s]); prev[to].push([from, s]);
  }
  const used = new Uint8Array(segTri.length), loops = [];
  const walk = (start) => {
    const ids = [start], tris = []; let cur = start;
    for (;;) {
      let step = next[cur].find(([, s]) => !used[s]); if (!step) step = prev[cur].find(([, s]) => !used[s]); // second form only fires on inconsistent orientation
      if (!step) break; used[step[1]] = 1; tris.push(segTri[step[1]]); cur = step[0]; if (cur === start) return { ids, tris, closed: true }; ids.push(cur);
    }
    return { ids, tris, closed: false };
  };
  const degree = (i) => next[i].length + prev[i].length;
  const finish = (w) => { if (!w.tris.length) return;
    const points = []; for (const i of w.ids) if (!points.length || dist(points[points.length - 1], pts[i]) > 1e-12) points.push(pts[i]);
    if (w.closed && points.length > 1 && dist(points[0], points[points.length - 1]) <= 1e-12) points.pop();
    loops.push({ points, triangles: w.tris, closed: w.closed }); };
  for (let i = 0; i < pts.length; i++) if (degree(i) === 1 && next[i].length === 1) finish(walk(i));
  for (let i = 0; i < pts.length; i++) while (next[i].some(([, s]) => !used[s])) finish(walk(i));
  const branching = pts.reduce((c, _, i) => c + (degree(i) > 2 ? 1 : 0), 0);
  return { loops, coplanar, onPlaneVertices: onPlane, offset: 0, branchingPoints: branching, normal: n, point };
}

export function planeBasis(n) {
  const a = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], e = unit(sub(a, mul(n, dot(a, n))));
  return [e, cross(n, e)];
}
/** Winding number of a closed polyline about a point, both in the plane with normal n. */
export function windingNumber(points, p, n) {
  const [e, f] = planeBasis(n); let w = 0;
  const Q = points.map((q) => { const r = sub(q, p); return [dot(r, e), dot(r, f)]; });
  for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length];
    if (a[1] <= 0) { if (b[1] > 0 && a[0] * b[1] - a[1] * b[0] > 0) w++; } else if (b[1] <= 0 && a[0] * b[1] - a[1] * b[0] < 0) w--; }
  return w;
}
function pointSegment(p, a, b) { const d = sub(b, a), L = dot(d, d), s = L ? Math.max(0, Math.min(1, dot(sub(p, a), d) / L)) : 0; return dist(p, add(a, mul(d, s))); }
export function distanceToPolyline(p, points, closed) {
  let m = Infinity; const n = points.length; if (n === 1) return dist(p, points[0]);
  for (let i = 0; i < (closed ? n : n - 1); i++) m = Math.min(m, pointSegment(p, points[i], points[(i + 1) % n])); return m;
}
export function sectionMetrics(loop, axisU = null, axisV = null) {
  const m = loopMetrics(loop.points);
  return { ...m, closed: loop.closed, extentU: axisU ? extent(loop.points, axisU).size : null, extentV: axisV ? extent(loop.points, axisV).size : null };
}

// ---------------------------------------------------------------- open lumen

/**
 * Walk a route found only from the sections: start on one ring, cut ahead, recentre on the enclosing
 * loop, repeat until the end ring. Reports what closes or obstructs the opening.
 * Sampled check: exact on each section plane; between planes only the cast tracks are tested.
 */
export function lumenWalk(mesh, topo, { start, startDir, end, endDir, step = 2, grid = new TriGrid(mesh), upstream = 10, tracks = 8, fractions = [0.5, 0.9], strips = true, maxStations = 400, wallMaterial = null }) {
  const stations = [], obstructing = new Set(), problems = []; let casts = 0;
  let t = unit(startDir), p = start, frame = planeBasis(t);
  const eD = unit(endDir), cast = (a, b) => { casts++; for (const h of castSegment(mesh, grid, a, b)) obstructing.add(h); };
  cast(sub(start, mul(t, upstream)), start);
  const cutAt = (q, dir) => {
    const s = section(mesh, { point: q, normal: dir }), enc = s.loops.filter((l) => l.closed && l.points.length >= 3 && windingNumber(l.points, q, dir) !== 0);
    if (!enc.length) return { s, loop: null };
    enc.sort((a, b) => loopMetrics(b.points).area - loopMetrics(a.points).area); // outermost = wall; anything within obstructs
    // a domed panel can also be cut in a ring round the aperture; that ring is not the lumen wall
    return { s, loop: (wallMaterial && enc.find((l) => l.triangles.some((x) => wallMaterial(mesh.mats[x])))) ?? enc[0] };
  };
  let previous = null, reached = false, advance = step, firstDepth = null;
  for (let k = 0; k < maxStations; k++) {
    const remaining = dot(sub(end, p), eD);
    // stop before a cut that is not square to the end ring would run out through it
    const overhang = previous ? previous.clear * Math.tan(Math.min(1, Math.acos(Math.min(1, Math.max(-1, dot(t, eD)))))) : 0;
    if (remaining <= 1.25 * advance + 1.2 * overhang && stations.length) { reached = true; break; }
    let q = add(p, mul(t, advance)), got = cutAt(q, t);
    if (!got.loop) {
      if (!stations.length && advance < 10 * step) { advance += step / 2; continue; } // the aperture ring need not be planar
      problems.push({ code: 'NO_CLOSED_SECTION', station: stations.length, point: q }); break;
    }
    // one correction: aim at the centroid that was found, then recut square to the new direction
    let m = loopMetrics(got.loop.points); const aim = unit(sub(m.areaCentroid, p));
    // turn no faster than keeps two consecutive cuts from crossing inside the wall; crossing cuts bound no slab
    const reach = Math.max(...got.loop.points.map((x) => dist(x, m.areaCentroid))), want = Math.acos(Math.min(1, Math.max(-1, dot(t, aim)))) / 2, most = Math.atan(0.6 * advance / reach), f = want > most ? most / (2 * want) : 0.5, blend = unit(add(mul(t, 1 - f), mul(aim, f)));
    const again = cutAt(m.areaCentroid, blend); if (again.loop) { got = again; m = loopMetrics(again.loop.points); t = blend; }
    const c = m.areaCentroid;
    let clear = Infinity; const inside = new Set();
    for (const l of got.s.loops) {
      clear = Math.min(clear, distanceToPolyline(c, l.points, l.closed));
      if (l !== got.loop) for (let i = 0; i < l.points.length; i += 1) if (windingNumber(got.loop.points, l.points[i], t) !== 0) { for (const x of l.triangles) inside.add(x); break; }
    }
    for (const x of got.s.coplanar) { const [a, b, d] = tri(mesh, x), g = mul(add(add(a, b), d), 1 / 3); if (windingNumber(got.loop.points, g, t) !== 0) inside.add(x); }
    for (const x of inside) obstructing.add(x);
    // carry the track frame along without spinning it
    const e = unit(sub(frame[0], mul(t, dot(frame[0], t)))); frame = [e, cross(t, e)];
    const wallClear = distanceToPolyline(c, got.loop.points, true);
    const ring = [c]; for (const f of fractions) for (let i = 0; i < tracks; i++) { const a = (2 * Math.PI * i) / tracks; ring.push(add(c, mul(add(mul(frame[0], Math.cos(a)), mul(frame[1], Math.sin(a))), f * wallClear))); }
    if (previous) for (let i = 0; i < ring.length; i++) cast(previous.ring[i], ring[i]); else cast(start, c);
    if (strips && previous) if (!stripConnected(mesh, topo, previous, { normal: got.s.normal, point: got.s.point, loop: got.loop })) problems.push({ code: 'SECTIONS_NOT_CONNECTED', station: stations.length });
    stations.push({ point: c, normal: t, area: m.area, perimeter: m.perimeter, clearance: clear, obstructed: inside.size > 0, onPlaneVertices: got.s.onPlaneVertices });
    if (firstDepth === null) firstDepth = dist(start, c);
    previous = { ring, loop: got.loop, normal: got.s.normal, point: got.s.point, clear: wallClear }; p = c; advance = step;
  }
  if (reached && previous) { cast(p, end); // and out through the end ring
    const r = previous.ring; for (let i = 1; i < r.length; i++) cast(r[i], add(r[i], mul(eD, dot(sub(end, p), eD)))); }
  else if (!problems.length) problems.push({ code: 'ROUTE_NOT_COMPLETED', station: stations.length });
  // clearance is read square to the finished route: the walking cuts lag behind the route in a bend
  stations.forEach((s, i) => { const a = stations[Math.max(0, i - 1)].point, b = stations[Math.min(stations.length - 1, i + 1)].point; if (stations.length < 2) return; const q = section(mesh, { point: s.point, normal: unit(sub(b, a)) }), near = q.loops.filter((l) => !wallMaterial || l.triangles.some((x) => wallMaterial(mesh.mats[x]))); if (near.length) s.clearance = Math.min(...near.map((l) => distanceToPolyline(s.point, l.points, l.closed))); });
  let min = Infinity, minAt = -1; stations.forEach((s, i) => { if (s.clearance < min) { min = s.clearance; minAt = i; } });
  return { open: reached && !obstructing.size && !problems.length, reached, stations, obstructing: [...obstructing], problems, casts, minClearance: min, minClearanceStation: minAt, firstDepth };
}
/** Do two consecutive section loops lie on one connected piece of the wall between the two planes? */
function stripConnected(mesh, topo, A, B) {
  const side = (S, v) => (mesh.P[3 * v] - S.point[0]) * S.normal[0] + (mesh.P[3 * v + 1] - S.point[1]) * S.normal[1] + (mesh.P[3 * v + 2] - S.point[2]) * S.normal[2];
  const goal = new Set(B.loop.triangles), stack = [A.loop.triangles[0]], seen = new Set(stack);
  while (stack.length) { const t = stack.pop(); if (goal.has(t)) return true;
    for (let k = 0; k < 3; k++) { const e = topo.triEdges[3 * t + k], a = topo.eA[e], b = topo.eB[e];
      if (Math.max(side(A, a), side(A, b)) < -1e-9 || Math.min(side(B, a), side(B, b)) > 1e-9) continue; // leaves the slab
      for (const x of topo.eTris[e]) if (!seen.has(x)) { seen.add(x); stack.push(x); } } }
  return false;
}

// ---------------------------------------------------------------- fillet

/** Geometric least-squares circle through 2D points. */
export function fitCircle(pts) {
  const n = pts.length; if (n < 3) return null;
  let mx = 0, my = 0; for (const [x, y] of pts) { mx += x / n; my += y / n; }
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of pts) { const u = x - mx, v = y - my; suu += u * u; svv += v * v; suv += u * v; suuu += u ** 3; svvv += v ** 3; suvv += u * v * v; svuu += v * u * u; }
  const D = suu * svv - suv * suv; if (Math.abs(D) < 1e-14 * (suu + svv) ** 2) return null;
  let a = ((suuu + suvv) * svv - (svvv + svuu) * suv) / (2 * D) + mx, b = ((svvv + svuu) * suu - (suuu + suvv) * suv) / (2 * D) + my;
  let r = pts.reduce((s, [x, y]) => s + Math.hypot(x - a, y - b), 0) / n;
  for (let it = 0; it < 30; it++) { // Gauss-Newton on orthogonal distance
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], g = [0, 0, 0];
    for (const [x, y] of pts) { const h = Math.hypot(x - a, y - b) || 1e-300, j = [(a - x) / h, (b - y) / h, -1], e = h - r; for (let i = 0; i < 3; i++) { g[i] += j[i] * e; for (let k = 0; k < 3; k++) J[i][k] += j[i] * j[k]; } }
    const det = dot(J[0], cross(J[1], J[2])); if (Math.abs(det) < 1e-18) break;
    const dx = [dot(g, cross(J[1], J[2])) / det, dot(J[0], cross(g, J[2])) / det, dot(J[0], cross(J[1], g)) / det];
    a -= dx[0]; b -= dx[1]; r -= dx[2]; if (Math.hypot(...dx) < 1e-13 * (1 + Math.abs(r))) break;
  }
  const rms = Math.sqrt(pts.reduce((s, [x, y]) => s + (Math.hypot(x - a, y - b) - r) ** 2, 0) / n);
  let spread = 0; for (const p of pts) for (const q of pts) spread = Math.max(spread, angleDeg([p[0] - a, p[1] - b, 0], [q[0] - a, q[1] - b, 0]));
  return { cx: a, cy: b, r, rms, arcDeg: spread, count: n };
}
/**
 * Fillet radius from meridional half-plane cuts through `axis` at `origin`, one per given point on the ring.
 * Crossings with near-meridional mesh edges are kept, which are the ones on the facets' own columns.
 */
export function filletRadii(mesh, { origin, axis, through, materials }) {
  const n = unit(axis), out = [];
  for (const p of through) {
    const r = sub(p, origin), radial = unit(sub(r, mul(n, dot(r, n)))), s = section(mesh, { point: origin, normal: cross(n, radial) }, { onlyMaterials: materials, tol: 1e-9 });
    const pts = []; for (const l of s.loops) for (const q of l.points) { const d = sub(q, origin); if (dot(d, radial) > 0) pts.push([dot(d, radial), dot(d, n)]); }
    const c = fitCircle(pts); if (c) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------- dimple

/** A blind dimple is a disc of its own material whose whole rim is sewn to the panel. */
export function dimpleState(mesh, topo, material, rimMaterial) {
  const directed = [], rimTris = [], open = [], verts = new Set(); let F = 0; const edges = new Set();
  for (let t = 0; t < mesh.nT; t++) if (mesh.mats[t] === material) { F++; for (let k = 0; k < 3; k++) { verts.add(mesh.T[3 * t + k]); edges.add(topo.triEdges[3 * t + k]); } }
  for (const e of edges) { const f = topo.eTris[e], mine = f.filter((t) => mesh.mats[t] === material); if (f.length === 1) open.push(e); if (mine.length === 1) { const i = f.indexOf(mine[0]); directed.push(topo.eDir[e][i] === 1 ? [topo.eA[e], topo.eB[e]] : [topo.eB[e], topo.eA[e]]); for (const t of f) if (t !== mine[0]) rimTris.push(mesh.mats[t]); } }
  const { loops, broken } = chainLoops(directed), euler = verts.size - edges.size + F;
  const blind = F > 0 && loops.length === 1 && !broken.length && euler === 1 && !open.length && rimTris.every((m) => m === rimMaterial);
  let depth = 0, deepest = -1;
  if (loops.length) { const m = loopMetrics(loops[0].map((i) => at(mesh, i))); for (const v of verts) { const h = Math.abs(dot(sub(at(mesh, v), m.arcCentroid), m.normal)); if (h > depth) { depth = h; deepest = v; } } }
  return { triangles: F, blind, depth, deepest, rimLoops: loops.length, openEdges: open.length, euler };
}

/** Largest movement of the listed vertices between two coordinate arrays. */
export function drift(P, Q, indices) {
  let max = 0, index = -1; for (const i of indices) { const d = Math.hypot(P[3 * i] - Q[3 * i], P[3 * i + 1] - Q[3 * i + 1], P[3 * i + 2] - Q[3 * i + 2]); if (!(d <= max)) { max = d; index = i; } }
  return { max, index };
}
