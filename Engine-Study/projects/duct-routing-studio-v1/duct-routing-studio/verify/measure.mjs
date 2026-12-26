// Independent measurements on exported triangles. This file imports nothing from the core and knows
// nothing about how a duct is built; it sees positions, indices, region ids, rest coordinates and loops.

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => scale(a, 1 / norm(a));
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const vertexAt = (X, i) => [X[3 * i], X[3 * i + 1], X[3 * i + 2]];

// ---------------------------------------------------------------- closed polygons

/** Newell plane, perimeter, enclosed area and area centroid of a closed 3D polygon. */
export function polygonMeasure(points) {
  const n = points.length, c = scale(points.reduce(add, [0, 0, 0]), 1 / n);
  let normal = [0, 0, 0], perimeter = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    normal = add(normal, cross(sub(a, c), sub(b, c)));
    perimeter += norm(sub(b, a));
  }
  const twice = norm(normal), N = scale(normal, 1 / twice);
  let centroid = [0, 0, 0], outOfPlane = 0;
  for (let i = 0; i < n; i++) {
    const a = sub(points[i], c), b = sub(points[(i + 1) % n], c), w = dot(cross(a, b), N) / twice;
    centroid = add(centroid, scale(add(a, b), w / 3));
    outOfPlane = Math.max(outOfPlane, Math.abs(dot(a, N)));
  }
  return { perimeter, area: twice / 2, normal: N, centroid: add(centroid, c), outOfPlane };
}

/** Extent across the polygon along `up` (height) and at right angles to it in the plane (width). */
export function extents(points, normal, up) {
  const p = unit(sub(up, scale(normal, dot(up, normal)))), q = cross(normal, p);
  const range = (d) => { const v = points.map((x) => dot(x, d)); return Math.max(...v) - Math.min(...v); };
  const height = range(p), width = range(q);
  return { height, width, aspect: width / height };
}

/** Does a planar polygon cross itself? Projects to its own plane and tests every edge pair. */
export function polygonCrossesItself(points) {
  const { normal, centroid } = polygonMeasure(points);
  const u = unit(sub(points[0], centroid)), v = cross(normal, u), P = points.map((x) => [dot(sub(x, centroid), u), dot(sub(x, centroid), v)]);
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), n = P.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = P[i], b = P[(i + 1) % n], c = P[j], d = P[(j + 1) % n];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return { edges: [i, j] };
  }
  return null;
}

// ---------------------------------------------------------------- wall rings from triangles

/** Follow directed edges a -> b into closed loops. Leftover open chains are counted. */
export function chainLoops(next) {
  const loops = [], left = new Map(next);
  let open = 0;
  while (left.size) {
    const start = left.keys().next().value, loop = [];
    let at = start;
    while (left.has(at)) { loop.push(at); const to = left.get(at); left.delete(at); at = to; }
    if (at === start) loops.push(loop); else open++;
  }
  return { loops, open };
}

/**
 * Rebuild the wall's rings: triangle edges whose two ends share a rest station form the ring, and the
 * chain is started at material coordinate 0. A broken or doubled ring throws, it is never repaired.
 */
export function ringsOf(mesh, wallRegion = 1) {
  const { positions: X, indices: I, triangleRegions: R, rest } = mesh, bySt = new Map();
  for (let t = 0; t < R.length; t++) {
    if (R[t] !== wallRegion) continue;
    for (let k = 0; k < 3; k++) {
      const a = I[3 * t + k], b = I[3 * t + ((k + 1) % 3)], s = rest[2 * a];
      if (rest[2 * b] !== s) continue;
      // Orient by increasing material coordinate, across the seam too.
      let d = rest[2 * b + 1] - rest[2 * a + 1]; d -= Math.round(d);
      if (!bySt.has(s)) bySt.set(s, new Map());
      bySt.get(s).set(d > 0 ? a : b, d > 0 ? b : a);
    }
  }
  return [...bySt.keys()].sort((a, b) => a - b).map((s) => {
    const { loops, open } = chainLoops(bySt.get(s));
    if (loops.length !== 1 || open) throw new Error(`station ${s}: triangles give ${loops.length} loops and ${open} open chains`);
    const loop = loops[0], z = loop.reduce((b, v, i) => (rest[2 * v + 1] < rest[2 * loop[b] + 1] ? i : b), 0);
    const vertices = [...loop.slice(z), ...loop.slice(0, z)], points = vertices.map((v) => vertexAt(X, v));
    return { s, vertices, points, ...polygonMeasure(points) };
  });
}

export const ringNear = (rings, s) => rings.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a));
export const polylineLength = (points) => points.reduce((L, p, i) => (i ? L + norm(sub(p, points[i - 1])) : 0), 0);
export const centreline = (rings) => rings.map((r) => r.centroid);

/**
 * How far each wall sample moves downstream from ring to ring, relative to its centreline step.
 * Zero or less means the exported quads fold back, judged without any frame or curvature.
 */
export function axialAdvance(rings) {
  let min = Infinity, at = null;
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i], b = rings[i + 1], T = unit(add(a.normal, b.normal)), step = norm(sub(b.centroid, a.centroid));
    for (let j = 0; j < a.points.length; j++) {
      const v = dot(sub(b.points[j], a.points[j]), T) / step;
      if (v < min) { min = v; at = { station: a.s, vertex: a.vertices[j] }; }
    }
  }
  return { min, at };
}

/** Largest change of ring normal and of the seam direction between neighbouring rings, in degrees. */
export function frameContinuity(rings) {
  const deg = (a, b) => (Math.atan2(norm(cross(a, b)), dot(a, b)) * 180) / Math.PI;
  const seam = rings.map((r) => { const d = sub(r.points[0], r.centroid); return unit(sub(d, scale(r.normal, dot(d, r.normal)))); });
  let turn = 0, roll = 0, at = 0;
  for (let i = 1; i < rings.length; i++) {
    turn = Math.max(turn, deg(rings[i - 1].normal, rings[i].normal));
    const r = deg(seam[i - 1], seam[i]);
    if (r > roll) { roll = r; at = rings[i].s; }
  }
  return { maxTurnDeg: turn, maxSeamStepDeg: roll, at };
}

// ---------------------------------------------------------------- plane cuts

/** Cut triangles with the plane through `point` with `normal`. A vertex exactly on it counts as above. */
export function cutMesh(mesh, point, normal, { region = null } = {}) {
  const { positions: X, indices: I, triangleRegions: R } = mesh, n = unit(normal), d = new Float64Array(X.length / 3);
  for (let i = 0; i < d.length; i++) d[i] = (X[3 * i] - point[0]) * n[0] + (X[3 * i + 1] - point[1]) * n[1] + (X[3 * i + 2] - point[2]) * n[2];
  const V = d.length, crossing = new Map(), next = new Map();
  const hit = (a, b) => {
    const key = a < b ? a * V + b : b * V + a;
    if (!crossing.has(key)) { const t = d[a] / (d[a] - d[b]); crossing.set(key, lerp(vertexAt(X, a), vertexAt(X, b), t)); }
    return key;
  };
  for (let t = 0; t < I.length; t += 3) {
    if (region !== null && R[t / 3] !== region) continue;
    let from = null, to = null;
    for (let k = 0; k < 3; k++) {
      const a = I[t + k], b = I[t + ((k + 1) % 3)];
      if (d[a] >= 0 && d[b] < 0) from = hit(a, b);
      else if (d[a] < 0 && d[b] >= 0) to = hit(a, b);
    }
    if (from !== null) next.set(from, to);
  }
  const { loops, open } = chainLoops(next);
  const out = loops.map((l) => { const points = l.map((k) => crossing.get(k)); return { points, ...polygonMeasure(points) }; });
  return { loops: out.sort((a, b) => b.perimeter - a.perimeter), loopCount: out.length, openChains: open };
}

/** The cut loop whose centroid is nearest to the cut point: a long bent duct may meet a plane twice. */
export function sectionAt(mesh, point, normal) {
  const cut = cutMesh(mesh, point, normal, { region: 1 });
  const near = cut.loops.reduce((a, b) => (!a || norm(sub(b.centroid, point)) < norm(sub(a.centroid, point)) ? b : a), null);
  return near && { ...near, loopCount: cut.loopCount, openChains: cut.openChains };
}

/** Section between two rings, at an interpolated plane that belongs to no ring. */
export function sectionBetween(mesh, rings, i, f) {
  const a = rings[i], b = rings[i + 1];
  return { s: a.s + (b.s - a.s) * f, ...sectionAt(mesh, lerp(a.centroid, b.centroid, f), lerp(a.normal, b.normal, f)) };
}
export function sectionAtStation(mesh, rings, s) {
  const i = Math.min(rings.length - 2, Math.max(0, rings.findIndex((r) => r.s > s) - 1));
  return sectionBetween(mesh, rings, i, (s - rings[i].s) / (rings[i + 1].s - rings[i].s));
}

// ---------------------------------------------------------------- topology

/** Edge use, orientation, recovered boundary loops, components, Euler characteristic, declared loops. */
export function auditTopology(mesh) {
  const { indices: I, boundaryLoops = [], declared = {} } = mesh, V = mesh.positions.length / 3, directed = new Map(), problems = [];
  const parent = Int32Array.from({ length: V }, (_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const used = new Uint8Array(V);
  let repeated = 0;
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = I[t + k], b = I[t + ((k + 1) % 3)], key = a * V + b;
    if (a === b) problems.push(`triangle ${t / 3} repeats vertex ${a}`);
    if (directed.has(key)) repeated++;
    directed.set(key, t / 3); used[a] = 1; parent[find(a)] = find(b);
  }
  let undirected = 0, interior = 0;
  const border = new Map();
  let branching = 0;
  for (const key of directed.keys()) {
    const a = Math.floor(key / V), b = key % V, twin = directed.has(b * V + a);
    if (twin) { interior++; if (a < b) undirected++; } else { undirected++; if (border.has(a)) branching++; border.set(a, b); }
  }
  // Same directed edge twice means three triangles on one edge, or two neighbours that disagree.
  if (repeated) problems.push(`${repeated} directed edges are used twice (non-manifold or inconsistent orientation)`);
  if (branching) problems.push(`${branching} boundary vertices start more than one boundary edge`);
  const { loops, open } = chainLoops(border);
  if (open) problems.push(`${open} boundary chains do not close`);
  const vertices = used.reduce((a, b) => a + b, 0), roots = new Set();
  for (let i = 0; i < V; i++) if (used[i]) roots.add(find(i));
  if (vertices !== V) problems.push(`${V - vertices} vertices belong to no triangle`);
  // Rotation of the same cyclic sequence counts as equal; the reversed sequence does not.
  const canon = (l) => { const k = l.indexOf(Math.min(...l)); return [...l.slice(k), ...l.slice(0, k)].join(); };
  const recovered = new Set(loops.map(canon));
  for (const b of boundaryLoops) {
    const v = Array.from(b.vertices);
    if (recovered.has(canon(v))) continue;
    problems.push(`declared loop "${b.name}" ${recovered.has(canon(v.slice().reverse())) ? 'runs against the triangle orientation' : 'is not a boundary of the triangles'}`);
  }
  if (loops.length !== boundaryLoops.length) problems.push(`triangles bound ${loops.length} loops, ${boundaryLoops.length} are listed`);
  if (declared.boundaryLoops !== undefined && declared.boundaryLoops !== loops.length) problems.push(`declared boundary count ${declared.boundaryLoops}, found ${loops.length}`);
  if (declared.components !== undefined && declared.components !== roots.size) problems.push(`declared ${declared.components} components, found ${roots.size}`);
  const faces = I.length / 3, euler = vertices - undirected + faces;
  return { ok: problems.length === 0, problems, vertices, edges: undirected, faces, boundaryLoops: loops.map((l) => l.length), components: roots.size, euler, interiorEdges: interior / 2 };
}

/** Smallest triangles and the busiest vertex per region. A fan apex shows up as a huge valence. */
export function triangleQuality(mesh, { areaFloor = 1e-10 } = {}) {
  const { positions: X, indices: I, triangleRegions: R } = mesh, valence = new Uint32Array(X.length / 3), regions = {};
  let minArea = Infinity, minAreaAt = 0, degenerate = 0, minAngle = Infinity;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertexAt(X, I[t + k])), area = norm(cross(sub(b, a), sub(c, a))) / 2;
    if (area < minArea) { minArea = area; minAreaAt = t / 3; }
    if (!(area > areaFloor)) degenerate++;
    const longest = Math.max(norm(sub(b, a)), norm(sub(c, b)), norm(sub(a, c)));
    minAngle = Math.min(minAngle, (2 * area) / (longest * longest)); // height over longest side
    for (let k = 0; k < 3; k++) valence[I[t + k]]++;
  }
  for (let t = 0; t < I.length; t++) { const r = R[Math.floor(t / 3)]; regions[r] = Math.max(regions[r] ?? 0, valence[I[t]]); }
  return { minArea, minAreaAt, degenerate, slenderness: minAngle, maxValence: valence.reduce((a, b) => Math.max(a, b), 0), maxValenceByRegion: regions };
}

// ---------------------------------------------------------------- triangle to oriented box

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pointTriangle2 = (p, a, b, c) => {
  // Closest point by projecting to the plane, then to the edges if the projection falls outside.
  const n = cross(sub(b, a), sub(c, a)), nn = dot(n, n);
  if (nn > 0) {
    const inside = [[a, b], [b, c], [c, a]].every(([u, v]) => dot(cross(sub(v, u), sub(p, u)), n) >= 0);
    if (inside) { const h = dot(sub(p, a), n); return (h * h) / nn; }
  }
  return Math.min(...[[a, b], [b, c], [c, a]].map(([u, v]) => { const e = sub(v, u), t = clamp(dot(sub(p, u), e) / (dot(e, e) || 1), 0, 1), r = sub(p, lerp(u, v, t)); return dot(r, r); }));
};
const segmentSegment2 = (p1, q1, p2, q2) => {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-14 * a * e ? clamp((b * f - c * e) / den, 0, 1) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
  const v = sub(lerp(p1, q1, s), lerp(p2, q2, t));
  return dot(v, v);
};

/** Separating axis test between a triangle and the box [-h, h]. */
function overlapsBox(tri, h) {
  const edges = [sub(tri[1], tri[0]), sub(tri[2], tri[1]), sub(tri[0], tri[2])], unitAxes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const axes = [...unitAxes, cross(edges[0], edges[1]), ...edges.flatMap((e) => unitAxes.map((u) => cross(u, e)))];
  return axes.every((x) => {
    const r = Math.abs(x[0]) * h[0] + Math.abs(x[1]) * h[1] + Math.abs(x[2]) * h[2], p = tri.map((v) => dot(v, x));
    return Math.min(...p) <= r && Math.max(...p) >= -r;
  });
}

/**
 * Greatest depth of any triangle point below the box surface: maximise t with t <= each of the six face
 * depths, over the triangle. A linear program in (u, v, t), solved by listing every vertex.
 */
function depthInBox(tri, h) {
  const e1 = sub(tri[1], tri[0]), e2 = sub(tri[2], tri[0]), rows = [[-1, 0, 0, 0], [0, -1, 0, 0], [1, 1, 0, 1]];
  for (let k = 0; k < 3; k++) { rows.push([e1[k], e2[k], 1, h[k] - tri[0][k]]); rows.push([-e1[k], -e2[k], 1, h[k] + tri[0][k]]); }
  let best = -Infinity;
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) for (let k = Math.max(3, j + 1); k < 9; k++) {
    const A = rows[i], B = rows[j], C = rows[k], bc = cross(B, C), det = dot(A, bc);
    if (Math.abs(det) < 1e-14) continue;
    const x = scale(add(add(scale(bc, A[3]), scale(cross(C, A), B[3])), scale(cross(A, B), C[3])), 1 / det);
    if (x[2] > best && rows.every((r) => r[0] * x[0] + r[1] * x[1] + r[2] * x[2] <= r[3] + 1e-11)) best = x[2];
  }
  return best;
}

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]);
const BOX_EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((a) => [1, 2, 4].filter((b) => !(a & b)).map((b) => [a, a | b]));

/** Signed distance in the box's own frame: exact separation, or minus the greatest depth. */
export function triangleBoxDistance(tri, h) {
  if (overlapsBox(tri, h)) return -Math.max(0, depthInBox(tri, h));
  let best = Infinity;
  for (const v of tri) { const o = v.map((x, k) => Math.max(0, Math.abs(x) - h[k])); best = Math.min(best, dot(o, o)); }
  const C = CORNERS.map((c) => c.map((s, k) => s * h[k]));
  for (const c of C) best = Math.min(best, pointTriangle2(c, ...tri));
  for (const [a, b] of BOX_EDGES) for (let k = 0; k < 3; k++) best = Math.min(best, segmentSegment2(tri[k], tri[(k + 1) % 3], C[a], C[b]));
  return Math.sqrt(best);
}

export function toBoxFrame(box) {
  const a = ((box.yawDeg ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), o = box.center;
  return (x) => { const d = sub(x, o); return [c * d[0] + s * d[1], c * d[1] - s * d[0], d[2]]; };
}

/** Smallest signed distance from any triangle to the box, plus the triangle that attains it. */
export function meshBoxDistance(mesh, box, { regions = null } = {}) {
  const { positions: X, indices: I, triangleRegions: R } = mesh, h = box.size.map((v) => v / 2), into = toBoxFrame(box);
  const P = Array.from({ length: X.length / 3 }, (_, i) => into(vertexAt(X, i))), list = [];
  for (let t = 0; t < I.length / 3; t++) {
    if (regions && !regions.includes(R[t])) continue;
    const tri = [P[I[3 * t]], P[I[3 * t + 1]], P[I[3 * t + 2]]];
    let gap = 0;
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(tri[0][k], tri[1][k], tri[2][k]), hi = Math.max(tri[0][k], tri[1][k], tri[2][k]), g = Math.max(0, lo - h[k], -h[k] - hi);
      gap += g * g;
    }
    list.push([Math.sqrt(gap), t, tri]);
  }
  // Bounding-box gaps never exceed the true distance, so sorting by them allows an exact early stop.
  list.sort((a, b) => a[0] - b[0]);
  let value = Infinity, triangle = -1, tested = 0;
  for (const [gap, t, tri] of list) {
    if (gap > 0 && gap >= value) break;
    const d = triangleBoxDistance(tri, h); tested++;
    if (d < value) { value = d; triangle = t; }
  }
  return { value, triangle, tested };
}

/**
 * Does the box reach into the space the duct encloses although no wall triangle touches it? Either it
 * passes through an open end (tested against a cap over each flange loop) or it sits wholly inside.
 */
export function boxInsideDuct(mesh, box) {
  const loops = mesh.boundaryLoops.filter((b) => b.component === 'duct'), into = toBoxFrame(box), h = box.size.map((v) => v / 2);
  const caps = loops.flatMap((b) => { const p = Array.from(b.vertices, (v) => vertexAt(mesh.positions, v)), c = polygonMeasure(p).centroid; return p.map((v, i) => [v, c, p[(i + 1) % p.length]]); });
  if (caps.some((t) => overlapsBox(t.map(into), h))) return 'through an open end';
  const { positions: X, indices: I, triangleRegions: R } = mesh, walls = [];
  for (let t = 0; t < R.length; t++) if (R[t] === 1) walls.push([0, 1, 2].map((k) => vertexAt(X, I[3 * t + k])));
  return Math.abs(windingNumber([...walls, ...caps], box.center)) > 0.5 ? 'enclosed' : null;
}
export function windingNumber(triangles, x) {
  let sum = 0;
  for (const tri of triangles) {
    const [a, b, c] = tri.map((v) => sub(v, x)), A = norm(a), B = norm(b), C = norm(c);
    sum += 2 * Math.atan2(dot(a, cross(b, c)), A * B * C + dot(a, b) * C + dot(b, c) * A + dot(c, a) * B);
  }
  return sum / (4 * Math.PI);
}

// ---------------------------------------------------------------- self-intersection

/**
 * Proper crossings between triangles of one mesh. Pairs that share an edge are skipped; pairs that share
 * one vertex are tested only with the edges away from it. Boundary vertices of different loops that
 * coincide (a declared, unwelded contact) count as shared. Broad phase is a uniform grid.
 */
export function selfIntersections(mesh, { limit = 50 } = {}) {
  const { positions: X, indices: I } = mesh, n = I.length / 3, id = Int32Array.from({ length: X.length / 3 }, (_, i) => i);
  const loops = mesh.boundaryLoops ?? [];
  let contacts = 0;
  for (let a = 0; a < loops.length; a++) for (let b = a + 1; b < loops.length; b++) for (const i of loops[a].vertices) for (const j of loops[b].vertices) {
    if (Math.abs(X[3 * i] - X[3 * j]) + Math.abs(X[3 * i + 1] - X[3 * j + 1]) + Math.abs(X[3 * i + 2] - X[3 * j + 2]) < 1e-9) { id[j] = id[i]; contacts++; }
  }
  const lo = new Float64Array(3 * n), hi = new Float64Array(3 * n), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let extent = 0;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const a = X[3 * I[3 * t] + k], b = X[3 * I[3 * t + 1] + k], c = X[3 * I[3 * t + 2] + k], l = Math.min(a, b, c), h = Math.max(a, b, c);
    lo[3 * t + k] = l; hi[3 * t + k] = h; extent += h - l;
    if (l < min[k]) min[k] = l; if (h > max[k]) max[k] = h;
  }
  const cell = Math.max((1.5 * extent) / (3 * n), Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 400);
  const dim = min.map((v, k) => Math.floor((max[k] - v) / cell) + 1), at = (v, k) => Math.floor((v - min[k]) / cell);
  const cells = new Map();
  for (let t = 0; t < n; t++) {
    const x1 = at(hi[3 * t], 0), y1 = at(hi[3 * t + 1], 1), z1 = at(hi[3 * t + 2], 2);
    for (let x = at(lo[3 * t], 0); x <= x1; x++) for (let y = at(lo[3 * t + 1], 1); y <= y1; y++) for (let z = at(lo[3 * t + 2], 2); z <= z1; z++) {
      const key = (x * dim[1] + y) * dim[2] + z, list = cells.get(key);
      if (list) list.push(t); else cells.set(key, [t]);
    }
  }
  const pairs = [];
  let count = 0, longest = 0, worst = null, tested = 0, coplanar = 0;
  for (const [key, list] of cells) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const s = list[a], t = list[b], sx = 3 * s, tx = 3 * t;
    if (lo[sx] > hi[tx] || lo[tx] > hi[sx] || lo[sx + 1] > hi[tx + 1] || lo[tx + 1] > hi[sx + 1] || lo[sx + 2] > hi[tx + 2] || lo[tx + 2] > hi[sx + 2]) continue;
    // Report each pair once: only in the cell holding the lower corner of the overlap of both boxes.
    const home = (at(Math.max(lo[sx], lo[tx]), 0) * dim[1] + at(Math.max(lo[sx + 1], lo[tx + 1]), 1)) * dim[2] + at(Math.max(lo[sx + 2], lo[tx + 2]), 2);
    if (home !== key) continue;
    let shared = 0, ps = -1, pt = -1;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (id[I[sx + i]] === id[I[tx + j]]) { shared++; ps = i; pt = j; }
    if (shared > 1) continue;
    tested++;
    const S = [vertexAt(X, I[sx]), vertexAt(X, I[sx + 1]), vertexAt(X, I[sx + 2])], T = [vertexAt(X, I[tx]), vertexAt(X, I[tx + 1]), vertexAt(X, I[tx + 2])];
    const hit = triangleTriangle(S, T, ps, pt);
    if (hit === null) continue;
    if (hit.coplanar) { coplanar++; continue; }
    count++;
    if (hit.length > longest || !worst) { longest = Math.max(longest, hit.length); worst = { triangles: [s, t], position: hit.position, length: hit.length }; }
    if (pairs.length < limit) pairs.push([s, t]);
  }
  return { count, pairs, worst, longest, coplanar, tested, contacts };
}

/** Crossing of two triangles as edge piercings. ps/pt name a shared corner whose edges are ignored. */
export function triangleTriangle(S, T, ps = -1, pt = -1) {
  const e1 = sub(S[1], S[0]), e2 = sub(S[2], S[0]), f1 = sub(T[1], T[0]), f2 = sub(T[2], T[0]);
  const n = cross(e1, e2), m = cross(f1, f2), ln = norm(n), lm = norm(m);
  if (!(ln > 0) || !(lm > 0)) return null;
  const eps = 1e-12 * Math.sqrt(Math.max(ln, lm)), dT = T.map((v) => dot(sub(v, S[0]), n) / ln), dS = S.map((v) => dot(sub(v, T[0]), m) / lm);
  if (dT.every((v) => Math.abs(v) < eps)) return overlap2D(S, T, n) && ps < 0 ? { coplanar: true } : null;
  if (dT.every((v) => v > -eps) || dT.every((v) => v < eps) || dS.every((v) => v > -eps) || dS.every((v) => v < eps)) return null;
  const points = [];
  const pierce = (A, d, skip, B, nb, lb) => {
    for (let k = 0; k < 3; k++) {
      const a = k, b = (k + 1) % 3;
      if (a === skip || b === skip || d[a] * d[b] >= 0) continue;
      const x = lerp(A[a], A[b], d[a] / (d[a] - d[b]));
      let inside = true;
      for (let i = 0; i < 3 && inside; i++) { const u = B[i], w = sub(B[(i + 1) % 3], u); if (dot(cross(w, sub(x, u)), nb) / lb < -eps * norm(w)) inside = false; }
      if (inside) points.push(x);
    }
  };
  pierce(S, dS, ps, T, m, lm); pierce(T, dT, pt, S, n, ln);
  if (!points.length) return null;
  if (ps >= 0) points.push(S[ps]);
  let length = 0;
  for (const a of points) for (const b of points) length = Math.max(length, norm(sub(a, b)));
  return length > 1e-10 ? { coplanar: false, length, position: points[0] } : null;
}
function overlap2D(S, T, n) {
  const k = [0, 1, 2].reduce((a, b) => (Math.abs(n[b]) > Math.abs(n[a]) ? b : a), 0), i = (k + 1) % 3, j = (k + 2) % 3;
  const separated = (A, B) => A.some((a, q) => {
    const b = A[(q + 1) % 3], nx = b[j] - a[j], ny = a[i] - b[i], pa = A.map((v) => nx * v[i] + ny * v[j]), pb = B.map((v) => nx * v[i] + ny * v[j]);
    const tol = 1e-12 * (Math.abs(nx) + Math.abs(ny));
    return Math.max(...pa) <= Math.min(...pb) + tol || Math.max(...pb) <= Math.min(...pa) + tol;
  });
  return !separated(S, T) && !separated(T, S);
}

// ---------------------------------------------------------------- combined audit

/** Everything a snapshot can be judged on without its request. */
export function auditSnapshot(snapshot, { intersections = true, box = null } = {}) {
  const { mesh } = snapshot, topology = auditTopology(mesh), rings = ringsOf(mesh);
  return {
    topology, rings, quality: triangleQuality(mesh), advance: axialAdvance(rings), frames: frameContinuity(rings),
    length: polylineLength(centreline(rings)), planarity: Math.max(...rings.map((r) => r.outOfPlane)),
    crossings: intersections ? selfIntersections(mesh) : null, clearance: box ? meshBoxDistance(mesh, box) : null,
  };
}
