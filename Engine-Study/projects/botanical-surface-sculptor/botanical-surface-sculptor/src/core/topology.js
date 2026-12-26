import { hashArrays } from './hash.js';
import { evaluateRest } from './restmap.js';
import { alignEdges, fitLines } from './align.js';
import { makeGrid, makeScratch, projectCurve } from './curves.js';

// Mesh connectivity over the address domain: zipped rows, then conforming edge splits.

export const NONE = 0xffffffff;
export const MATERIALS = [{ id: 0, name: 'stem' }, { id: 1, name: 'blade-left' }, { id: 2, name: 'blade-right' }];
export const REGIONS = [{ id: 0, name: 'stem' }, { id: 1, name: 'blade-left' }, { id: 2, name: 'blade-right' }, { id: 3, name: 'midrib' }];
/** Edges may be this much longer along a vein or stroke than across it. */
export const ALONG = 3;
const MASK_STEP = 0.35; // largest change of a mask weight along one edge
const MAX_PASSES = 40; // most meshes settle in under 12, a few need more
const BOW = 0.1; // largest offset of an address midpoint from its edge, over the row gap
const GRADING = 0.8; // how fast the target edge may grow with distance from a feature

/**
 * Persistent vertex ID: the address itself, packed into one exact integer (27 + 26 bits, about
 * 3e-6 mm). A vertex that survives a rebind therefore keeps its ID, and equal IDs mean equal addresses.
 */
export const anchorId = (u, v) => Math.round((u + 1) * 33554432) * 67108864 + Math.round((v + 1) * 33554431);

/** Addresses start on a grid of 2^-40, so that all later midpoints are exact in double precision. */
const snap = (q) => Math.round(q * 1099511627776) / 1099511627776;

/** Fitted addresses use a grid coarser than the vertex IDs, so that equal IDs still mean equal addresses. */
const snapFitted = (q) => Math.round(q * 4194304) / 4194304;

/** Row parameters u and local gaps, denser where the outline is steep or narrow. */
function placeRows(map, spacing, pinned) {
  const L = map.length, fixed = [...new Set([0, 1, ...pinned])].sort((a, b) => a - b);
  const heading = (h, u) => { h.eval(u); return Math.atan2(h.wu, L - h.swu); };
  const gapAt = (u) => {
    let gap = spacing, bent = spacing;
    for (const h of [map.left, map.right]) {
      // Between two rows the margin may turn by at most a part of its angle to the rows; otherwise
      // a margin midpoint could land outside its thin triangle.
      const e = 1e-3, turn = Math.abs(heading(h, Math.min(1, u + e)) - heading(h, Math.max(0, u - e))) / (Math.min(1, u + e) - Math.max(0, u - e));
      h.eval(u);
      const outline = Math.atan2(h.wu, L - h.swu), row = Math.atan2(h.w, -h.sw), angle = Math.min(Math.abs(row - outline), Math.PI - Math.abs(row - outline));
      if (map.pointedTip && u < 0.998) {
        bent = Math.min(bent, (0.4 * angle * L) / Math.max(turn, 1e-9));
        // A midpoint is taken in address space. Between rows whose widths differ by dw it lies
        // dw^2 / (4 w) off the straight edge; keep that below a part (BOW) of the row gap.
        const steep = Math.abs(h.wu) / L;
        bent = Math.min(bent, (0.3 * h.w) / Math.max(steep, 1e-9), (4 * BOW * h.w) / Math.max(steep * steep, 1e-9));
      }
      gap = Math.min(gap, 1.1 * Math.hypot(h.w, h.sw), (1.7 * spacing * L) / Math.hypot(L - h.swu, h.wu));
    }
    return Math.max(Math.min(Math.max(gap, 0.22 * spacing), bent), 0.05 * spacing);
  };
  const rows = [{ u: 0, gap: gapAt(0) }];
  for (let k = 0; k + 1 < fixed.length; k++) {
    const a = fixed[k], b = fixed[k + 1], N = 200, sum = [0];
    for (let i = 0; i < N; i++) sum.push(sum[i] + ((b - a) / N) * L / gapAt(a + ((b - a) * (i + 0.5)) / N));
    const count = Math.max(1, Math.round(sum[N]));
    for (let r = 1, i = 0; r <= count; r++) {
      const goal = (sum[N] * r) / count;
      while (i < N - 1 && sum[i + 1] < goal) i++;
      const u = r === count ? b : a + ((b - a) * (i + (goal - sum[i]) / (sum[i + 1] - sum[i]))) / N;
      rows.push({ u, gap: gapAt(u) });
    }
  }
  return rows;
}

/** |v| values of one half row, from the midrib (0) to the margin (1). */
function placeColumns(half, row, spacing, pins, least) {
  half.eval(row.u);
  const width = Math.hypot(half.w, half.sw), size = Math.min(spacing, 1.2 * row.gap);
  const stops = [0, ...pins.filter((v) => v > 0 && v < 1).sort((a, b) => a - b), 1], out = [0];
  for (let k = 0; k + 1 < stops.length; k++) {
    const n = Math.max(least, Math.round(((stops[k + 1] - stops[k]) * width) / size));
    for (let i = 1; i <= n; i++) out.push(i === n ? stops[k + 1] : stops[k] + ((stops[k + 1] - stops[k]) * i) / n);
  }
  return out;
}

/** Zipped rows for the blade (or patch) and a structured strip for the stem. */
function buildBase(map, spacing, pins) {
  const u = [], v = [], tri = [], mat = [];
  const add = (a, b) => { u.push(snap(a)); v.push(snap(b)); return u.length - 1; };
  const rows = placeRows(map, spacing, pins.map((p) => p[0]));
  const makeRow = (r, left, right) => {
    const mid = add(r, 0);
    return { L: left.map((a, i) => (i ? add(r, a) : mid)), R: right.map((a, i) => (i ? add(r, -a) : mid)), vL: left, vR: right };
  };
  const built = rows.map((row, k) => {
    if (map.pointedTip && k === rows.length - 1) { const t = add(1, 0); return { L: [t], R: [t], vL: [0], vR: [0], u: 1 }; }
    const at = pins.filter((p) => p[0] === row.u).map((p) => p[1]), least = row.u < 0.05 && map.stemHalf > 0 ? 3 : 1;
    const left = placeColumns(map.left, row, spacing, at.filter((q) => q > 0), least);
    const right = placeColumns(map.right, row, spacing, at.filter((q) => q < 0).map((q) => -q), least);
    return { ...makeRow(row.u, left, right), u: row.u };
  });
  // Zip two rows from the midrib outwards, always taking the shorter diagonal (rest plane).
  const xy = (r, a, s) => { map.eval(r, s * a, s); return [map.x, map.y]; };
  const zip = (a, b, side, material) => {
    const s = side === 'L' ? 1 : -1, A = a[side], B = b[side];
    const pa = a[side === 'L' ? 'vL' : 'vR'].map((q) => xy(a.u, q, s)), pb = b[side === 'L' ? 'vL' : 'vR'].map((q) => xy(b.u, q, s));
    let i = 0, j = 0;
    while (i < A.length - 1 || j < B.length - 1) {
      const canA = i < A.length - 1, canB = j < B.length - 1;
      const dA = canA ? Math.hypot(pa[i + 1][0] - pb[j][0], pa[i + 1][1] - pb[j][1]) : Infinity;
      const dB = canB ? Math.hypot(pb[j + 1][0] - pa[i][0], pb[j + 1][1] - pa[i][1]) : Infinity;
      const next = dA <= dB ? A[i + 1] : B[j + 1];
      if (s > 0) tri.push(A[i], B[j], next); else tri.push(A[i], next, B[j]);
      mat.push(material);
      if (dA <= dB) i++; else j++;
    }
  };
  if (map.stemHalf > 0 && map.stemLength > 0) {
    const n = Math.max(2, Math.round(map.stemLength / Math.min(spacing, 1.2 * map.stemHalf)));
    let next = built[0];
    for (let k = 1; k <= n; k++) {
      const row = { ...makeRow(-k / n, built[0].vL, built[0].vR), u: -k / n };
      zip(row, next, 'L', 0); zip(row, next, 'R', 0);
      next = row;
    }
  }
  for (let k = 0; k + 1 < built.length; k++) { zip(built[k], built[k + 1], 'L', 1); zip(built[k], built[k + 1], 'R', 2); }
  return { u, v, tri: Uint32Array.from(tri), mat: Uint32Array.from(mat) };
}

/** Undirected edges of a triangle list, in order of first use. Edge k of a triangle joins corners k and k+1. */
export function buildEdges(tri) {
  const n = tri.length, a = new Uint32Array(n), b = new Uint32Array(n), of = new Uint32Array(n), uses = new Uint8Array(n);
  let top = 0, count = 0;
  for (let i = 0; i < n; i++) if (tri[i] > top) top = tri[i];
  // Edges are chained by their lower vertex: about three per vertex, and near each other in memory.
  const first = new Int32Array(top + 1).fill(-1), after = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const p = tri[i], q = tri[i % 3 === 2 ? i - 2 : i + 1], lo = p < q ? p : q, hi = p < q ? q : p;
    let e = first[lo];
    while (e >= 0 && b[e] !== hi) e = after[e];
    if (e < 0) { e = count++; a[e] = lo; b[e] = hi; after[e] = first[lo]; first[lo] = e; }
    of[i] = e; uses[e]++;
  }
  return { count, a: a.subarray(0, count), b: b.subarray(0, count), of, uses: uses.subarray(0, count) };
}

/**
 * Largest allowed edge at every point, from the features there and its distance to them.
 * (dx, dy) is the direction of the feature: edges may be ALONG times longer in that direction.
 * It is zero (no preference) outside features and where several of them meet. `near` counts the
 * features whose footprint, or its surroundings, a point lies in.
 */
function targetEdges(points, features, spacing) {
  const n = points.n, edge = new Float64Array(n).fill(Infinity), dx = new Float64Array(n), dy = new Float64Array(n), inside = new Uint8Array(n);
  const grid = makeGrid(points), scratch = makeScratch(n);
  for (const { curves, samples } of features) for (const c of curves) {
    projectCurve(c, points, grid, scratch, (p, d, s, W, nx, ny, tx, ty) => {
      const goal = W / samples + GRADING * Math.max(0, d - W / 2), near = d < 0.75 * W;
      if (near) inside[p]++;
      if (goal < edge[p]) { edge[p] = goal; dx[p] = near ? tx : 0; dy[p] = near ? ty : 0; }
      if (inside[p] > 1) { dx[p] = 0; dy[p] = 0; }
    }, (1.6 * spacing) / GRADING);
  }
  return { edge, dx, dy, near: inside };
}

/** Length of an edge as seen by a feature running along the unit vector (dx, dy). */
export const edgeAcross = (ex, ey, dx, dy) => {
  const along = ex * dx + ey * dy;
  return Math.sqrt(Math.max(0, ex * ex + ey * ey - (1 - 1 / (ALONG * ALONG)) * along * along));
};

/** Which edge (0 to 2) of the triangle starting at corner i is longest; ties go to the lower edge number. */
function longestOf(size, of, i) {
  let k = 0;
  for (let j = 1; j < 3; j++) {
    const d = size[of[i + j]] - size[of[i + k]];
    if (d > 1e-12 || (d > -1e-12 && of[i + j] < of[i + k])) k = j;
  }
  return k;
}

/**
 * Splits edges longer than their target. Marking an edge also marks the longest edge of each
 * triangle it touches (Rivara), which keeps the mesh conforming and the angles bounded.
 * A new vertex is the midpoint address of its two parents. Edges are also split where a mask weight
 * changes by more than MASK_STEP, down to `shortest` mm. `state` holds the points, targets and edges
 * of the finished mesh (null when the vertex budget stopped it). A mesh with a few edges still to split
 * after the last pass is used as it is: the checks measure the resolution that was reached.
 */
function refine(mesh, map, targetOf, maxVertices, weightsOf, shortest) {
  let { u, v, tri, mat, parents } = mesh, stopped = false, state = null;
  for (let pass = 0; ; pass++) {
    const addresses = new Float64Array(2 * u.length);
    for (let i = 0; i < u.length; i++) { addresses[2 * i] = u[i]; addresses[2 * i + 1] = v[i]; }
    const points = evaluateRest(map, addresses), target = targetOf(points), edges = buildEdges(tri), weights = weightsOf(points, target);
    const { count, a, b, of } = edges, length = new Float64Array(count), plain = new Float64Array(count), marked = new Uint8Array(count);
    let any = 0;
    for (let e = 0; e < count; e++) {
      const p = a[e], q = b[e], ex = points.x[p] - points.x[q], ey = points.y[p] - points.y[q];
      const lp = edgeAcross(ex, ey, target.dx[p], target.dy[p]), lq = edgeAcross(ex, ey, target.dx[q], target.dy[q]);
      length[e] = (lp + lq) / 2; plain[e] = Math.hypot(ex, ey);
      let split = lp > target.edge[p] || lq > target.edge[q];
      for (let w = 0; w < weights.length && !split; w++) split = Math.abs(weights[w][p] - weights[w][q]) > MASK_STEP && plain[e] > shortest;
      if (split) { marked[e] = 1; any++; }
    }
    if (!any || pass === MAX_PASSES) { state = { points, target, edges }; break; }
    const T = tri.length / 3, longest = new Uint8Array(T), sideA = new Int32Array(count).fill(-1), sideB = new Int32Array(count).fill(-1);
    for (let t = 0, i = 0; t < T; t++, i += 3) {
      // Longest as the feature sees it, unless that edge is short in plain mm: splitting a short
      // edge of a thin triangle would only make a sliver.
      const seen = longestOf(length, of, i), real = longestOf(plain, of, i);
      longest[t] = plain[of[i + seen]] < 0.7 * plain[of[i + real]] ? real : seen;
      for (let k = i; k < i + 3; k++) if (sideA[of[k]] < 0) sideA[of[k]] = t; else sideB[of[k]] = t;
    }
    // A marked edge also marks the longest edge of both its triangles, and so on.
    const open = [];
    for (let e = 0; e < count; e++) if (marked[e]) open.push(e);
    const spread = (t) => {
      const e = t < 0 ? -1 : of[3 * t + longest[t]];
      if (e >= 0 && !marked[e]) { marked[e] = 1; any++; open.push(e); }
    };
    while (open.length) { const e = open.pop(); spread(sideA[e]); spread(sideB[e]); }
    if (u.length + any > maxVertices) { stopped = true; break; }
    const mid = new Int32Array(count).fill(-1);
    for (let e = 0; e < count; e++) if (marked[e]) {
      const p = a[e], q = b[e];
      // The pointed tip has no v of its own: use the v of the other parent.
      const vp = map.pointedTip && u[p] === 1 ? v[q] : v[p], vq = map.pointedTip && u[q] === 1 ? v[p] : v[q];
      mid[e] = u.length;
      u.push((u[p] + u[q]) / 2); v.push((vp + vq) / 2); parents.push(p, q);
    }
    // One marked edge adds a triangle on each side that uses it.
    let size = T;
    for (let e = 0; e < count; e++) if (marked[e]) size += edges.uses[e];
    const next = new Uint32Array(3 * size), nextMat = new Uint32Array(size);
    let at = 0;
    const add = (a, b, c, m) => { next[3 * at] = a; next[3 * at + 1] = b; next[3 * at + 2] = c; nextMat[at++] = m; };
    for (let t = 0; t < T; t++) {
      const k = longest[t], A = tri[3 * t + k], B = tri[3 * t + ((k + 1) % 3)], C = tri[3 * t + ((k + 2) % 3)], M = mid[of[3 * t + k]], m = mat[t];
      if (M < 0) { add(A, B, C, m); continue; }
      const mb = mid[of[3 * t + ((k + 1) % 3)]], mc = mid[of[3 * t + ((k + 2) % 3)]];
      if (mc >= 0) { add(A, M, mc, m); add(mc, M, C, m); } else add(A, M, C, m);
      if (mb >= 0) { add(M, B, mb, m); add(M, mb, C, m); } else add(M, B, C, m);
    }
    tri = next; mat = nextMat;
  }
  return { u, v, tri, mat, parents, stopped, state };
}

/**
 * Builds connectivity for the current form.
 * @param options.curveFeatures [{curves, samples}] raised footprints to resolve
 * @param options.fields [{edge}] pattern layers needing a uniform target edge in mm
 * @param options.weightsOf (points, target) => [Float64Array] mask weights to resolve
 * @param options.sharpOf the same for the weights that must be watched while fitting
 */
export function buildTopology(map, { spacing, refine: doRefine, maxVertices, pins, curveFeatures, fields, weightsOf, sharpOf }) {
  let mesh = buildBase(map, spacing, pins);
  mesh.parents = new Array(mesh.u.length * 2).fill(NONE);
  const notes = [];
  if (doRefine) {
    mesh = refine(mesh, map, (points) => targetEdges(points, curveFeatures, spacing), maxVertices, weightsOf, spacing / 14);
    if (mesh.stopped) notes.push('curves');
    const edge = Math.min(Infinity, ...fields.map((f) => f.edge));
    if (edge < 1.6 * spacing) {
      mesh = refine(mesh, map, ({ n }) => ({ edge: new Float64Array(n).fill(edge), dx: new Float64Array(n), dy: new Float64Array(n) }), maxVertices, () => [], 0);
      if (mesh.stopped) notes.push('fields');
    }
  }
  if (doRefine && curveFeatures.length && !notes.length) {
    const targetOf = (points) => targetEdges(points, curveFeatures, spacing);
    if (fields.some((f) => f.edge < 1.6 * spacing)) mesh.state.target = targetOf(mesh.state.points); // the last pass was for the patterns
    const { on, state } = fitLines(mesh, map, curveFeatures, { buildEdges, edgeAcross, targetOf, sharpOf, snap: snapFitted, NONE, fixed: (u, v) => pins.some((p) => p[0] === u && p[1] === v) });
    alignEdges(mesh.tri, mesh.mat, state, on, ALONG, edgeAcross);
  }
  const n = mesh.u.length, addresses = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) { addresses[2 * i] = mesh.u[i]; addresses[2 * i + 1] = mesh.v[i]; }
  return finishTopology(map.kind, addresses, mesh.tri, mesh.mat, Uint32Array.from(mesh.parents), notes);
}

/** Derived data that depends on connectivity and addresses only. */
export function finishTopology(kind, addresses, indices, materialIds, parentage, budgetNotes = []) {
  const n = addresses.length / 2, regionIds = new Uint32Array(n), anchorIds = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const u = addresses[2 * i], v = addresses[2 * i + 1];
    regionIds[i] = u < 0 ? 0 : v > 0 ? 1 : v < 0 ? 2 : 3;
    anchorIds[i] = anchorId(u, v);
  }
  const edges = buildEdges(indices);
  return {
    kind, topologyId: `t-${hashArrays(addresses, indices)}`, addresses, indices, materialIds, parentage, regionIds, anchorIds,
    edges, boundaryLoops: findLoops(indices, edges), budgetNotes,
  };
}

/** Oriented boundary loops: the surface lies on the left of the direction of travel, seen from +Z. */
function findLoops(tri, edges) {
  const next = new Map();
  for (let i = 0; i < tri.length; i++) if (edges.uses[edges.of[i]] === 1) next.set(tri[i], tri[i % 3 === 2 ? i - 2 : i + 1]);
  const loops = [];
  while (next.size) {
    const first = next.keys().next().value, vertices = [];
    let p = first;
    while (next.has(p)) { vertices.push(p); const q = next.get(p); next.delete(p); p = q; }
    loops.push({ id: loops.length ? `hole-${loops.length}` : 'outline', closed: p === first, vertices: Uint32Array.from(vertices), orientation: 'ccw' });
  }
  return loops;
}
