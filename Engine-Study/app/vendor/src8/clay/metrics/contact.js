import { checkMesh, checkLabels, vertexFaces } from './mesh.js';
import { TriangleTree, pointTriangle } from './bvh.js';

/**
 * Turn a face selection into face indices. Accepted forms:
 *   (face) => boolean
 *   {component: id | [ids]} and/or {region: id | [ids]}   needs options.faceComponent / faceRegion or the same field on
 *                                                         the mesh (a ClayMesh has both); given together they intersect
 *   {labels: perFaceArray, ids: id | [ids] | Set}
 *   id | [ids] | Set of ids                               looked up in options.labels (one label per face)
 */
export function selectFaces(mesh, selection, options = {}) {
  const F = mesh.indices.length / 3, tests = [];
  const asSet = (x) => (x instanceof Set ? x : new Set(typeof x === 'number' ? [x] : x));
  const byLabel = (labels, ids, what) => {
    if (!labels) throw new TypeError(`contactProbe: selection by ${what} needs a per-face ${what} array`);
    checkLabels(labels, F, 'contactProbe');
    const set = asSet(ids);
    if (set.size === 1) { const [only] = set; tests.push((f) => labels[f] === only); } else tests.push((f) => set.has(labels[f]));
  };
  if (typeof selection === 'function') tests.push(selection);
  else if (typeof selection === 'number' || Array.isArray(selection) || selection instanceof Set) byLabel(options.labels, selection, 'label');
  else if (selection && typeof selection === 'object') {
    if (selection.labels) byLabel(selection.labels, selection.ids, 'label');
    if (selection.component !== undefined) byLabel(options.faceComponent ?? mesh.faceComponent, selection.component, 'component');
    if (selection.region !== undefined) byLabel(options.faceRegion ?? mesh.faceRegion, selection.region, 'region');
  }
  if (!tests.length) throw new TypeError('contactProbe: unrecognised face selection');
  const out = new Uint32Array(F);
  let n = 0;
  const [first, second] = tests;
  for (let f = 0; f < F; f++) if (first(f) && (!second || second(f)) && (tests.length < 3 || tests[2](f))) out[n++] = f;
  return out.slice(0, n);
}

/**
 * Signed gap between pairs of (possibly open) sheets. pairs: [{name, a, b}] with a, b as in selectFaces.
 * options: touchTol (0.002 du), nearTol (0.1 du), probes (most vertices sampled per direction for the histogram, 4096),
 *   gapTol (0.01 * touchTol), labels / faceComponent / faceRegion for selections.
 *
 * Per pair: {
 *   name, status: 'ok' | 'empty' (a side selects no faces) | 'overlap' (a face is in both); class is null unless ok,
 *   class: 'penetrating' (minGap < -touchTol) | 'touching' (|minGap| <= touchTol) | 'near' (<= nearTol) | 'apart',
 *   minGap: du; negative only when the two triangle sets really cross, then minus the penetration depth,
 *   gapError: the true minimum is in [minGap - gapError, minGap] for sheets that do not cross,
 *   crossings: number of crossing triangle pairs, side: +1 | -1 | 0, the side of b that a mostly lies on, judged from the
 *     probes within nearTol (0 when there are none). Sheets that
 *     have passed completely through each other no longer cross; compare `side` with a reference to catch that,
 *   adjacent: the selections share vertices (neighbouring regions). Triangle pairs sharing a vertex are ignored, but the
 *     gap then only measures the next ring and says little,
 *   witness: {a: {point, face}, b: {point, face}}, probeCount,
 *   histogram: {min, max, counts (20 bins over [-nearTol, nearTol]), beyond, border (nearest point on an open border)} }.
 *
 * The minimum is a branch-and-bound over triangle pairs, not a sample. Crossing is a triangle-triangle test, so a
 * surface that merely passes beside the border of the other is never called penetrating. Depth is sampled: the
 * smaller of the greatest distances reached on either side of the other sheet, walking outward from the crossing over
 * vertices and their opposite points, then the smaller of the two directions (how far one sheet must retreat). It is
 * a lower estimate where a peak lies inside a face.
 */
export function contactProbe(mesh, pairs, options = {}) {
  checkMesh(mesh, 'contactProbe');
  const { touchTol = 0.002, nearTol = 0.1, probes = 4096 } = options, gapTol = options.gapTol ?? 0.01 * touchTol;
  if (!(touchTol >= 0 && nearTol >= touchTol)) throw new RangeError('contactProbe: need 0 <= touchTol <= nearTol');
  if (!(probes >= 0 && gapTol >= 0)) throw new RangeError('contactProbe: probes and gapTol must not be negative');
  const V = mesh.positions.length / 3, cache = new Map();
  const side = (sel) => {
    const key = sel && typeof sel === 'object' && !sel.labels && !(sel instanceof Set) ? JSON.stringify(sel) : sel;
    let s = cache.get(key);
    if (!s) {
      const faces = selectFaces(mesh, sel, options), has = new Uint8Array(V), mask = new Uint8Array(mesh.indices.length / 3);
      for (const f of faces) mask[f] = 1;
      for (const f of faces) for (let k = 0; k < 3; k++) has[mesh.indices[3 * f + k]] = 1;
      const verts = [];
      for (let v = 0; v < V; v++) if (has[v]) verts.push(v);
      s = { faces, mask, has, verts, tree: faces.length ? new TriangleTree(mesh.positions, mesh.indices, faces) : null, adj: null };
      cache.set(key, s);
    }
    return s;
  };
  return { pairs: pairs.map((p) => probePair(mesh, p.name, side(p.a), side(p.b), { touchTol, nearTol, probes, gapTol })) };
}

const BINS = 20;

function probePair(mesh, name, A, B, { touchTol, nearTol, probes, gapTol }) {
  const histogram = { min: -nearTol, max: nearTol, counts: new Array(BINS).fill(0), beyond: 0, border: 0 };
  const out = { name, status: 'ok', class: null, minGap: NaN, gapError: NaN, crossings: 0, side: 0, adjacent: false, witness: null, probeCount: 0, histogram };
  if (!A.tree || !B.tree) { out.status = 'empty'; return out; }
  if (A.faces.some((f) => B.mask[f])) { out.status = 'overlap'; return out; }
  const shared = A.verts.some((v) => B.has[v]);
  out.adjacent = shared;
  const P = mesh.positions, best = { d2: Infinity, pa: null, pb: null, fa: -1, fb: -1 };

  // Vertex probes: histogram, dominant side, and a tight starting bound for the exact search.
  const signedGaps = [];
  let sideSum = 0;
  const sample = (from, to, flip) => {
    const n = from.verts.length, m = Math.min(n, probes), near2 = nearTol * nearTol * (1 + 1e-12), T = to.tree;
    for (let i = 0; i < m; i++) {
      const v = from.verts[Math.floor(i * n / m)];
      if (to.has[v]) continue;
      out.probeCount++;
      const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
      if (!T.nearest(x, y, z, Math.max(near2, best.d2))) { histogram.beyond++; continue; }
      const d = Math.sqrt(T.d2), s = T.side(x, y, z);
      if (T.border) histogram.border++;
      else if (!flip) sideSum += s;
      if (d > nearTol) histogram.beyond++;
      else signedGaps.push(d, T.border ? 0 : s, flip ? 1 : 0);
      if (T.d2 < best.d2) {
        const own = [x, y, z], hit = [T.x, T.y, T.z], f = T.tri[T.slot];
        best.d2 = T.d2; best.pa = flip ? hit : own; best.pb = flip ? own : hit;
        best.fa = flip ? f : -1; best.fb = flip ? -1 : f; best.vertex = v;
      }
    }
  };
  sample(A, B, false); sample(B, A, true);
  out.side = Math.sign(sideSum);

  const cross = crossings(A.tree, B.tree, mesh.indices, shared);
  out.crossings = cross.pairs;
  let depth = 0;
  if (cross.pairs) {
    const ab = reach(mesh, A, B, cross.facesA), ba = reach(mesh, B, A, cross.facesB);
    // A coarse sheet may have no vertex where a fine one dents it, so each side is also sampled at the points nearest
    // to the other's vertices before either depth is trusted.
    // Sampling can only increase a depth, so once the smaller one stays the smaller the other needs no more work.
    const lowFirst = (ab.result()?.depth ?? 0) <= (ba.result()?.depth ?? 0), low = lowFirst ? ab : ba, high = lowFirst ? ba : ab;
    low.add(high.hits);
    if (!low.result() || !high.result() || low.result().depth > high.result().depth) high.add(low.hits);
    const da = ab.result(), db = ba.result();
    // A wall standing in a floor reaches far on both sides from the floor's point of view, but only its own tip has to
    // retreat to separate them: the smaller depth is the penetration.
    const deeper = da && db ? (da.depth <= db.depth ? da : db) : da ?? db;
    depth = deeper?.depth ?? 0;
    const w = cross.witness;
    out.witness = { a: { point: w.point, face: w.fa }, b: { point: w.point, face: w.fb } };
    if (depth > 0) {
      const own = { point: deeper.point, face: deeper.face }, hit = { point: deeper.hit, face: deeper.hitFace };
      out.witness = deeper === da ? { a: own, b: hit } : { a: hit, b: own };
    } else if (!deeper && cross.strictDepth > 0) {
      // Large triangles piercing each other near their borders leave no vertex above the other sheet's interior, so
      // the only evidence of depth is how far the crossing edges extend past the pierced planes.
      depth = cross.strictDepth;
    }
    out.minGap = depth > 0 ? -depth : 0;
    out.gapError = 0;
  } else {
    const err = closestPair(A.tree, B.tree, mesh.indices, shared, best, nearTol, gapTol);
    out.minGap = Math.sqrt(best.d2);
    out.gapError = Math.min(err, out.minGap);
    if (best.pa) out.witness = { a: { point: best.pa, face: best.fa >= 0 ? best.fa : faceOf(A, mesh.indices, best.vertex) }, b: { point: best.pb, face: best.fb >= 0 ? best.fb : faceOf(B, mesh.indices, best.vertex) } };
  }
  for (let i = 0; i < signedGaps.length; i += 3) {
    // Orientation of an open sheet is arbitrary, so "wrong side" means opposite to the dominant one, and only counts
    // when the sheets cross at all.
    const wrong = depth > 0 && signedGaps[i + 2] === 0 && signedGaps[i + 1] !== 0 && signedGaps[i + 1] !== out.side;
    const g = wrong ? -signedGaps[i] : signedGaps[i];
    const k = nearTol > 0 ? Math.floor((g + nearTol) / (2 * nearTol) * BINS) : BINS - 1;
    histogram.counts[Math.min(BINS - 1, Math.max(0, k))]++;
  }
  const g = out.minGap;
  out.class = g < -touchTol ? 'penetrating' : g <= touchTol ? 'touching' : g <= nearTol ? 'near' : g > nearTol ? 'apart' : null;
  if (out.class === null) out.status = 'empty';
  return out;
}

function faceOf(S, I, v) {
  for (const f of S.faces) if (I[3 * f] === v || I[3 * f + 1] === v || I[3 * f + 2] === v) return f;
  return -1;
}

const sharesVertex = (I, f, g) => {
  const a = I[3 * f], b = I[3 * f + 1], c = I[3 * f + 2];
  for (let k = 3 * g; k < 3 * g + 3; k++) if (I[k] === a || I[k] === b || I[k] === c) return true;
  return false;
};

/** Greatest distances reached on each side of `other`, walking `self` outward from its crossing faces. */
function reach(mesh, self, other, faces) {
  const { positions: P, indices: I } = mesh, T = other.tree, V = P.length / 3;
  self.adj ??= vertexFaces(I, V, self.faces);
  const UNSEEN = 2, STOP = 3, sign = new Int8Array(V).fill(UNSEEN), taken = new Uint8Array(V), stack = [], far = [null, null], hits = [];
  const measure = (x, y, z) => {
    if (!T.nearest(x, y, z)) return STOP;
    const s = T.side(x, y, z);
    // Past an open border the sign says nothing about penetration, so the walk stops there.
    return T.border ? STOP : s;
  };
  const record = (s, x, y, z, face) => {
    if (s === 0) return;
    const i = s > 0 ? 0 : 1, d = Math.sqrt(T.d2);
    if (!far[i] || d > far[i].depth) far[i] = { depth: d, point: [x, y, z], face, hit: [T.x, T.y, T.z], hitFace: T.tri[T.slot] };
  };
  const visit = (v, from) => {
    if (taken[v]) return;
    const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
    const fresh = sign[v] === UNSEEN;
    if (fresh) sign[v] = other.has[v] ? STOP : measure(x, y, z);
    const s = sign[v];
    // A sign flip away from any crossing face means the edge jumped around a border, not through the sheet.
    if (s === STOP || (from !== 0 && s === -from)) return;
    taken[v] = 1; stack.push(v);
    if (!fresh) T.nearest(x, y, z);
    record(s, x, y, z, self.adj.list[self.adj.start[v]]);
    hits.push([T.x, T.y, T.z, T.tri[T.slot]]);
  };
  for (const f of faces) for (let k = 0; k < 3; k++) visit(I[3 * f + k], 0);
  while (stack.length) {
    const v = stack.pop();
    for (let i = self.adj.start[v]; i < self.adj.start[v + 1]; i++) for (let k = 0; k < 3; k++) visit(I[3 * self.adj.list[i] + k], sign[v]);
  }
  return {
    hits,
    /** Extra points on self, given as [x, y, z, face]. */
    add(points) { for (const [x, y, z, f] of points) { const s = measure(x, y, z); if (s !== STOP) record(s, x, y, z, f); } },
    result: () => (far[0] && far[1] ? (far[0].depth < far[1].depth ? far[0] : far[1]) : null),
  };
}

const boxGap2 = (p, i, q, j) => {
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const a = p[6 * i + k] - q[6 * j + 3 + k], b = q[6 * j + k] - p[6 * i + 3 + k], g = a > b ? a : b;
    if (g > 0) s += g * g;
  }
  return s;
};

/** All triangle pairs that cross or touch along their planes' common line. */
function crossings(TA, TB, I, shared) {
  const res = { pairs: 0, facesA: new Set(), facesB: new Set(), strictDepth: 0, witness: null }, hit = { strict: 0, point: null };
  const stack = [0, 0];
  while (stack.length) {
    const j = stack.pop(), i = stack.pop();
    if (boxGap2(TA.bounds, i, TB.bounds, j) > 0) continue;
    const la = i >= TA.firstLeaf, lb = j >= TB.firstLeaf;
    if (la && lb) {
      const a = i - TA.firstLeaf, b = j - TB.firstLeaf;
      for (let s = TA.start[a]; s < TA.start[a + 1]; s++) for (let t = TB.start[b]; t < TB.start[b + 1]; t++) {
        if (!triCross(TA.v, 9 * s, TB.v, 9 * t, hit)) continue;
        const fa = TA.tri[s], fb = TB.tri[t];
        if (shared && sharesVertex(I, fa, fb)) continue;
        res.pairs++; res.facesA.add(fa); res.facesB.add(fb);
        if (!res.witness || hit.strict > res.strictDepth) res.witness = { fa, fb, point: hit.point };
        if (hit.strict > res.strictDepth) res.strictDepth = hit.strict;
      }
    } else if (lb || (!la && i < j)) stack.push(2 * i + 1, j, 2 * i + 2, j);
    else stack.push(i, 2 * j + 1, i, 2 * j + 2);
  }
  return res;
}

const dA = new Float64Array(3), dB = new Float64Array(3), nrm = new Float64Array(3), nrm2 = new Float64Array(3);
function planeDistances(v, o, w, p, n, d) {
  const ax = v[o + 3] - v[o], ay = v[o + 4] - v[o + 1], az = v[o + 5] - v[o + 2];
  const bx = v[o + 6] - v[o], by = v[o + 7] - v[o + 1], bz = v[o + 8] - v[o + 2];
  let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  const l = Math.sqrt(x * x + y * y + z * z);
  if (l > 0) { x /= l; y /= l; z /= l; }
  n[0] = x; n[1] = y; n[2] = z;
  for (let k = 0; k < 3; k++) d[k] = (w[p + 3 * k] - v[o]) * x + (w[p + 3 * k + 1] - v[o + 1]) * y + (w[p + 3 * k + 2] - v[o + 2]) * z;
}

/**
 * Triangle crossing with the same sign rule as sectionMesh (0 counts as positive), so a sheet that crosses exactly
 * along a mesh edge or vertex is still found. The rule also admits some pure touches; the depth measurement sorts
 * those out. hit.strict is the crossing extent when both triangles pass clearly through, otherwise 0.
 */
function triCross(va, a, vb, b, hit) {
  planeDistances(vb, b, va, a, nrm2, dA);
  const s = (dA[0] >= 0 ? 1 : 0) + (dA[1] >= 0 ? 1 : 0) + (dA[2] >= 0 ? 1 : 0);
  if (s === 0 || s === 3) return false;
  planeDistances(va, a, vb, b, nrm, dB);
  const t = (dB[0] >= 0 ? 1 : 0) + (dB[1] >= 0 ? 1 : 0) + (dB[2] >= 0 ? 1 : 0);
  if (t === 0 || t === 3) return false;
  let x = nrm[1] * nrm2[2] - nrm[2] * nrm2[1], y = nrm[2] * nrm2[0] - nrm[0] * nrm2[2], z = nrm[0] * nrm2[1] - nrm[1] * nrm2[0];
  const l = Math.sqrt(x * x + y * y + z * z);
  if (!(l > 1e-12)) return false; // coplanar within rounding: the gap search handles it as contact
  x /= l; y /= l; z /= l;
  const span = (v, o, d) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 3; k++) {
      const m = (k + 1) % 3;
      if (d[k] >= 0 === d[m] >= 0) continue;
      const u = d[k] / (d[k] - d[m]), p = o + 3 * k, q = o + 3 * m;
      const c = (v[p] + (v[q] - v[p]) * u - va[a]) * x + (v[p + 1] + (v[q + 1] - v[p + 1]) * u - va[a + 1]) * y + (v[p + 2] + (v[q + 2] - v[p + 2]) * u - va[a + 2]) * z;
      if (c < lo) { lo = c; span.p = [v[p] + (v[q] - v[p]) * u, v[p + 1] + (v[q + 1] - v[p + 1]) * u, v[p + 2] + (v[q + 2] - v[p + 2]) * u]; }
      if (c > hi) hi = c;
    }
    return [lo, hi, span.p];
  };
  const [a0, a1, pa] = span(va, a, dA), [b0, b1] = span(vb, b, dB);
  const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
  if (lo > hi) return false;
  const mid = (lo + hi) / 2 - a0;
  hit.point = [pa[0] + x * mid, pa[1] + y * mid, pa[2] + z * mid];
  hit.strict = hi > lo ? Math.min(extent(dA), extent(dB)) : 0;
  return true;
}
const extent = (d) => Math.min(Math.max(d[0], d[1], d[2]), -Math.min(d[0], d[1], d[2]));

/** Exact minimum distance between two triangle sets, to within the returned slack; updates `best`. */
function closestPair(TA, TB, I, shared, best, nearTol, gapTol) {
  const slackOf = (d) => (d * 0.999 > nearTol ? d * 1e-3 : gapTol);
  let slack = 0, cut = Infinity, cut2 = Infinity;
  const setCut = () => {
    const d = Math.sqrt(best.d2);
    slack = d < Infinity ? slackOf(d) : 0;
    cut = Math.max(0, d - slack); cut2 = cut * cut;
  };
  setCut();
  const stack = [0, 0], out = new Float64Array(6), SA = leafSlabs(TA), SB = leafSlabs(TB);
  while (stack.length) {
    const j = stack.pop(), i = stack.pop();
    if (boxGap2(TA.bounds, i, TB.bounds, j) >= cut2) continue;
    const la = i >= TA.firstLeaf, lb = j >= TB.firstLeaf;
    if (la && lb) {
      const a = i - TA.firstLeaf, b = j - TB.firstLeaf;
      if (leafApart(SA, a, TB, b, cut) || leafApart(SB, b, TA, a, cut)) continue;
      for (let s = TA.start[a]; s < TA.start[a + 1]; s++) {
        if (triBoxGap2(TA.v, 9 * s, TB.bounds, 6 * j) >= cut2) continue;
        for (let t = TB.start[b]; t < TB.start[b + 1]; t++) {
          if (separated(TA.v, 9 * s, TB.v, 9 * t, cut)) continue;
          if (shared && sharesVertex(I, TA.tri[s], TB.tri[t])) continue;
          const d2 = triangleDistance2(TA.v, 9 * s, TB.v, 9 * t, out);
          if (d2 < best.d2) {
            best.d2 = d2; best.pa = [out[0], out[1], out[2]]; best.pb = [out[3], out[4], out[5]];
            best.fa = TA.tri[s]; best.fb = TB.tri[t];
            setCut();
          }
        }
      }
      continue;
    }
    // Nearer child on top of the stack, so the bound tightens early.
    let i0 = i, j0 = j, i1 = i, j1 = j;
    if (lb || (!la && i <= j)) { i0 = 2 * i + 1; i1 = i0 + 1; } else { j0 = 2 * j + 1; j1 = j0 + 1; }
    const g0 = boxGap2(TA.bounds, i0, TB.bounds, j0), g1 = boxGap2(TA.bounds, i1, TB.bounds, j1);
    if (g0 <= g1) { if (g1 < cut2) stack.push(i1, j1); if (g0 < cut2) stack.push(i0, j0); }
    else { if (g0 < cut2) stack.push(i0, j0); if (g1 < cut2) stack.push(i1, j1); }
  }
  return slack;
}

/**
 * Per leaf: mean normal and the leaf's extent along it (5 numbers). Axis-aligned boxes of tilted sheets are thick, so
 * near-parallel sheets at a constant gap would otherwise pass almost every leaf pair down to the triangle tests.
 */
function leafSlabs(T) {
  if (T.slabs) return T.slabs;
  const L = T.tree.leafCount, S = new Float64Array(5 * L), v = T.v;
  for (let l = 0; l < L; l++) {
    let x = 0, y = 0, z = 0;
    for (let o = 9 * T.start[l]; o < 9 * T.start[l + 1]; o += 9) {
      const ax = v[o + 3] - v[o], ay = v[o + 4] - v[o + 1], az = v[o + 5] - v[o + 2];
      const bx = v[o + 6] - v[o], by = v[o + 7] - v[o + 1], bz = v[o + 8] - v[o + 2];
      x += ay * bz - az * by; y += az * bx - ax * bz; z += ax * by - ay * bx;
    }
    const n = Math.sqrt(x * x + y * y + z * z);
    let lo = Infinity, hi = -Infinity;
    if (n > 0) {
      x /= n; y /= n; z /= n;
      for (let o = 9 * T.start[l]; o < 9 * T.start[l + 1]; o += 3) {
        const d = v[o] * x + v[o + 1] * y + v[o + 2] * z;
        if (d < lo) lo = d;
        if (d > hi) hi = d;
      }
    } else { lo = -Infinity; hi = Infinity; }
    S[5 * l] = x; S[5 * l + 1] = y; S[5 * l + 2] = z; S[5 * l + 3] = lo; S[5 * l + 4] = hi;
  }
  return (T.slabs = S);
}

/** True when every vertex of leaf b lies at least `cut` beyond the same face of leaf a's slab. */
function leafApart(S, a, T, b, cut) {
  const x = S[5 * a], y = S[5 * a + 1], z = S[5 * a + 2], up = S[5 * a + 4] + cut, down = S[5 * a + 3] - cut, v = T.v;
  let above = true, below = true;
  for (let o = 9 * T.start[b], e = 9 * T.start[b + 1]; o < e; o += 3) {
    const d = v[o] * x + v[o + 1] * y + v[o + 2] * z;
    if (d < up) above = false;
    if (d > down) below = false;
    if (!above && !below) return false;
  }
  return true;
}

function triBoxGap2(v, o, B, q) {
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const a = v[o + k], b = v[o + 3 + k], c = v[o + 6 + k];
    const lo = a < b ? (a < c ? a : c) : b < c ? b : c, hi = a > b ? (a > c ? a : c) : b > c ? b : c;
    const g = Math.max(lo - B[q + 3 + k], B[q + k] - hi);
    if (g > 0) s += g * g;
  }
  return s;
}

/** True when either triangle's plane keeps the other at least `cut` away: cheap, and decisive for parallel sheets. */
function separated(va, a, vb, b, cut) {
  planeDistances(va, a, vb, b, nrm, dB);
  if ((dB[0] >= cut && dB[1] >= cut && dB[2] >= cut) || (dB[0] <= -cut && dB[1] <= -cut && dB[2] <= -cut)) return true;
  planeDistances(vb, b, va, a, nrm, dA);
  return (dA[0] >= cut && dA[1] >= cut && dA[2] >= cut) || (dA[0] <= -cut && dA[1] <= -cut && dA[2] <= -cut);
}

const tmp = new Float64Array(4);
/** Squared distance of two non-crossing triangles: 6 vertex-face and 9 edge-edge candidates. out = [pa, pb]. */
export function triangleDistance2(va, a, vb, b, out) {
  let best = Infinity;
  for (let k = 0; k < 9; k += 3) {
    const d = pointTriangle(va[a + k], va[a + k + 1], va[a + k + 2], vb, b, tmp);
    if (d < best) { best = d; out[0] = va[a + k]; out[1] = va[a + k + 1]; out[2] = va[a + k + 2]; out[3] = tmp[0]; out[4] = tmp[1]; out[5] = tmp[2]; }
    const e = pointTriangle(vb[b + k], vb[b + k + 1], vb[b + k + 2], va, a, tmp);
    if (e < best) { best = e; out[3] = vb[b + k]; out[4] = vb[b + k + 1]; out[5] = vb[b + k + 2]; out[0] = tmp[0]; out[1] = tmp[1]; out[2] = tmp[2]; }
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const p = a + 3 * i, q = a + 3 * ((i + 1) % 3), r = b + 3 * j, s = b + 3 * ((j + 1) % 3);
    const ux = va[q] - va[p], uy = va[q + 1] - va[p + 1], uz = va[q + 2] - va[p + 2];
    const wx = vb[s] - vb[r], wy = vb[s + 1] - vb[r + 1], wz = vb[s + 2] - vb[r + 2];
    const cx = va[p] - vb[r], cy = va[p + 1] - vb[r + 1], cz = va[p + 2] - vb[r + 2];
    const A = ux * ux + uy * uy + uz * uz, E = wx * wx + wy * wy + wz * wz, F = wx * cx + wy * cy + wz * cz;
    const C = ux * cx + uy * cy + uz * cz, D = ux * wx + uy * wy + uz * wz, den = A * E - D * D;
    // Interior-interior only: every other edge-edge minimum involves a vertex and was covered above.
    if (!(den > 1e-14 * A * E)) continue;
    const x = (D * F - C * E) / den, y = (A * F - D * C) / den;
    if (!(x > 0 && x < 1 && y > 0 && y < 1)) continue;
    const ax = va[p] + ux * x, ay = va[p + 1] + uy * x, az = va[p + 2] + uz * x;
    const bx = vb[r] + wx * y, by = vb[r + 1] + wy * y, bz = vb[r + 2] + wz * y;
    const d = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
    if (d < best) { best = d; out[0] = ax; out[1] = ay; out[2] = az; out[3] = bx; out[4] = by; out[5] = bz; }
  }
  return best;
}
