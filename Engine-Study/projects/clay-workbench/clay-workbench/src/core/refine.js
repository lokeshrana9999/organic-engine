import { D, anchorIdOf, canonicalAnchor, FACE_STRIDE, parentFaceId } from './anchors.js';
import { topologyOf } from './topology.js';
import { computeNormals, traceBorders, refinedCornerUV, rootAttributes } from './mesh.js';
import { DEFAULT_TOLERANCES, leafIndicators, combineIndicators } from './indicators.js';

const grow = (a, n) => { const b = new a.constructor(n); b.set(a); return b; };

// Newest-vertex bisection forest over the coarse triangles.
//
// A leaf stores (v0, v1, v2) counter-clockwise with v0->v1 its refinement edge and v2 its newest vertex.
// Edges are shared objects, so splitting one is seen by both sides and the mesh is conforming by construction.
// Edge midpoints are evaluated once, used first as error samples and later as vertices.
export class BisectionForest {
  constructor(topo, evaluator, capacity = 4096) {
    this.topo = topo; this.ev = evaluator;
    this.capV = capacity * 4 + topo.nV; this.capE = capacity * 4 + topo.nE; this.capF = capacity * 2 + topo.nF;
    const V = this.capV, E = this.capE, F = this.capF;
    this.store = { S: new Float64Array(3 * V), N: new Float64Array(3 * V), P: new Float64Array(3 * V), n: new Float64Array(3 * V), h: new Float64Array(V) };
    this.aFace = new Uint32Array(V); this.aBary = new Uint32Array(3 * V); this.active = new Uint8Array(V);
    this.eV = new Int32Array(2 * E); this.eMid = new Int32Array(E).fill(-1); this.eKid = new Int32Array(2 * E); this.eLeaf = new Int32Array(2 * E).fill(-1);
    this.eMark = new Uint8Array(E); this.eLen = new Float64Array(E);
    this.lV = new Int32Array(3 * F); this.lE = new Int32Array(3 * F); this.lB = new Uint16Array(9 * F); this.lRoot = new Uint32Array(F); this.lPath = new Uint32Array(F);
    this.lErr = new Float64Array(F).fill(-1);
    this.nV = 0; this.nE = 0; this.nF = 0; this.numericFailures = []; this.depthLimited = false;
    this.can = [0, 0, 0, 0];
    this.#roots();
  }

  #roots() {
    const t = this.topo;
    for (let v = 0; v < t.nV; v++) {
      const b = [0, 0, 0]; b[t.vertCorner[v]] = D;
      this.active[this.#vertex(t.vertFace[v], b[0], b[1], b[2])] = 1;
    }
    for (let e = 0; e < t.nE; e++) this.#edge(t.edgeV[2 * e], t.edgeV[2 * e + 1]);
    for (let f = 0; f < t.nF; f++) {
      // longest control edge, ties broken by the edge's vertex pair so both neighbours rank edges identically
      let best = 0, bl = -1, bk = -1;
      for (let e = 0; e < 3; e++) {
        const id = t.edgeOf[3 * f + e], a = Math.min(t.edgeV[2 * id], t.edgeV[2 * id + 1]), b = Math.max(t.edgeV[2 * id], t.edgeV[2 * id + 1]);
        const dx = t.pos[3 * a] - t.pos[3 * b], dy = t.pos[3 * a + 1] - t.pos[3 * b + 1], dz = t.pos[3 * a + 2] - t.pos[3 * b + 2];
        const l = dx * dx + dy * dy + dz * dz, key = a * t.nV + b;
        if (l > bl || (l === bl && key > bk)) { best = e; bl = l; bk = key; }
      }
      for (let c = 0; c < 3; c++) {
        const s = (best + c) % 3;
        this.lV[3 * f + c] = t.tri[3 * f + s];
        this.lE[3 * f + c] = t.edgeOf[3 * f + s];
        this.lB[9 * f + 3 * c + s] = D;
        this.#attach(t.edgeOf[3 * f + s], f);
      }
      this.lRoot[f] = f; this.lPath[f] = 1;
    }
    this.nF = t.nF;
  }

  #attach(e, f) { if (this.eLeaf[2 * e] < 0) this.eLeaf[2 * e] = f; else this.eLeaf[2 * e + 1] = f; }

  #vertex(face, b0, b1, b2) {
    if (this.nV === this.capV) {
      this.capV *= 2;
      const s = this.store;
      for (const k of ['S', 'N', 'P', 'n']) s[k] = grow(s[k], 3 * this.capV);
      s.h = grow(s.h, this.capV);
      this.aFace = grow(this.aFace, this.capV); this.aBary = grow(this.aBary, 3 * this.capV); this.active = grow(this.active, this.capV);
    }
    const v = this.nV++, c = canonicalAnchor(this.topo, face, b0, b1, b2, this.can);
    this.aFace[v] = c[0]; this.aBary[3 * v] = c[1]; this.aBary[3 * v + 1] = c[2]; this.aBary[3 * v + 2] = c[3];
    if (!this.ev.evalPoint(c[0], c[1], c[2], c[3], this.store, v)) this.numericFailures.push({ face: c[0], bary: [c[1], c[2], c[3]] });
    return v;
  }

  #edge(a, b) {
    if (this.nE === this.capE) {
      const n = this.capE, m = (this.capE *= 2);
      this.eV = grow(this.eV, 2 * m); this.eMid = grow(this.eMid, m).fill(-1, n); this.eKid = grow(this.eKid, 2 * m); this.eLeaf = grow(this.eLeaf, 2 * m).fill(-1, 2 * n);
      this.eMark = grow(this.eMark, m); this.eLen = grow(this.eLen, m);
    }
    const e = this.nE++, S = this.store.S;
    this.eV[2 * e] = a; this.eV[2 * e + 1] = b;
    this.eLen[e] = Math.hypot(S[3 * a] - S[3 * b], S[3 * a + 1] - S[3 * b + 1], S[3 * a + 2] - S[3 * b + 2]); // rest length: features are defined in rest distance
    return e;
  }

  // Midpoint vertex of leaf f's local edge k, evaluated on first use. -1 when the anchor grid is exhausted.
  midpoint(f, k) {
    const e = this.lE[3 * f + k];
    if (this.eMid[e] >= 0) return this.eMid[e];
    const i = 9 * f + 3 * k, j = 9 * f + 3 * ((k + 1) % 3), B = this.lB;
    const s0 = B[i] + B[j], s1 = B[i + 1] + B[j + 1], s2 = B[i + 2] + B[j + 2];
    if ((s0 | s1 | s2) & 1) { this.depthLimited = true; return -1; }
    return (this.eMid[e] = this.#vertex(this.lRoot[f], s0 / 2, s1 / 2, s2 / 2));
  }

  longest(f) { const e = this.lE, l = this.eLen; return Math.max(l[e[3 * f]], l[e[3 * f + 1]], l[e[3 * f + 2]]); }

  // Marks f's refinement edge and everything conformity then requires; returns triangles added. `log` collects marks.
  mark(f, log) {
    let added = 0;
    const stack = this._stack ?? (this._stack = []);
    stack.push(this.lE[3 * f]);
    while (stack.length) {
      const e = stack.pop();
      if (this.eMark[e]) continue;
      this.eMark[e] = 1; log.push(e);
      for (let s = 0; s < 2; s++) {
        const g = this.eLeaf[2 * e + s];
        if (g < 0) continue;
        added++;
        const r = this.lE[3 * g];
        if (!this.eMark[r]) stack.push(r);
      }
    }
    return added;
  }

  // Whether every edge marked since `from` has a midpoint on the anchor grid.
  marksExist(log, from = 0) {
    for (let i = from; i < log.length; i++) {
      const e = log[i], f = this.eLeaf[2 * e], k = this.lE[3 * f] === e ? 0 : this.lE[3 * f + 1] === e ? 1 : 2;
      if (this.midpoint(f, k) < 0) return false;
    }
    return true;
  }

  unmark(log, from = 0) { for (let i = from; i < log.length; i++) this.eMark[log[i]] = 0; log.length = from; }

  // Splits every marked edge. Returns false if some midpoint does not exist on the anchor grid.
  bisectMarked(log) {
    for (const e of log) {
      const f = this.eLeaf[2 * e];
      const k = this.lE[3 * f] === e ? 0 : this.lE[3 * f + 1] === e ? 1 : 2;
      if (this.midpoint(f, k) < 0) { this.unmark(log); return false; }
    }
    for (let f = 0; f < this.nF; f++) while (this.eMark[this.lE[3 * f]]) this.#bisect(f);
    this.unmark(log);
    return true;
  }

  #bisect(f) {
    if (this.nF === this.capF) {
      const n = this.capF, m = (this.capF *= 2);
      this.lV = grow(this.lV, 3 * m); this.lE = grow(this.lE, 3 * m); this.lB = grow(this.lB, 9 * m);
      this.lRoot = grow(this.lRoot, m); this.lPath = grow(this.lPath, m); this.lErr = grow(this.lErr, m).fill(-1, n);
    }
    const g = this.nF++, V = this.lV, E = this.lE;
    const v0 = V[3 * f], v1 = V[3 * f + 1], v2 = V[3 * f + 2], e = E[3 * f], e1 = E[3 * f + 1], e2 = E[3 * f + 2];
    const m = this.eMid[e];
    if (!this.active[m]) {
      this.active[m] = 1;
      const a = this.#edge(this.eV[2 * e], m), b = this.#edge(m, this.eV[2 * e + 1]);
      this.eKid[2 * e] = a; this.eKid[2 * e + 1] = b;
    }
    const same = this.eV[2 * e] === v0, ea = this.eKid[2 * e + (same ? 0 : 1)], eb = this.eKid[2 * e + (same ? 1 : 0)];
    const en = this.#edge(m, v2);
    // re-read: #edge may have reallocated the edge tables, but leaf tables V, E are stable here
    const L = this.eLeaf;
    this.#attach(ea, f); this.#attach(eb, g);
    if (L[2 * e1] === f) L[2 * e1] = g; else L[2 * e1 + 1] = g;
    this.#attach(en, f); this.#attach(en, g);
    const B = this.lB, i = 9 * f, j = 9 * g;
    for (let c = 0; c < 3; c++) {
      const b0 = B[i + c], b1 = B[i + 3 + c], b2 = B[i + 6 + c], bm = (b0 + b1) >> 1;
      B[i + c] = b2; B[i + 3 + c] = b0; B[i + 6 + c] = bm;
      B[j + c] = b1; B[j + 3 + c] = b2; B[j + 6 + c] = bm;
    }
    V[3 * f] = v2; V[3 * f + 1] = v0; V[3 * f + 2] = m; E[3 * f] = e2; E[3 * f + 1] = ea; E[3 * f + 2] = en;
    V[3 * g] = v1; V[3 * g + 1] = v2; V[3 * g + 2] = m; E[3 * g] = e1; E[3 * g + 1] = en; E[3 * g + 2] = eb;
    this.lRoot[g] = this.lRoot[f];
    const p = this.lPath[f];
    this.lPath[f] = p * 2; this.lPath[g] = p * 2 + 1;
    this.lErr[f] = this.lErr[g] = -1;
  }

  // Compact mesh. Coarse vertices keep their indices; the rest follow in creation order.
  toMesh() {
    const { topo, store: s, nF } = this;
    const remap = new Int32Array(this.nV).fill(-1);
    let n = 0;
    for (let v = 0; v < this.nV; v++) if (this.active[v]) remap[v] = n++;
    const pick = (src, w, Ctor) => {
      const out = new Ctor(w * n);
      for (let v = 0; v < this.nV; v++) { const t = remap[v]; if (t >= 0) for (let c = 0; c < w; c++) out[w * t + c] = src[w * v + c]; }
      return out;
    };
    const anchorFace = pick(this.aFace, 1, Uint32Array), anchorBary = pick(this.aBary, 3, Uint32Array), anchorId = new Float64Array(n);
    for (let v = 0; v < n; v++) anchorId[v] = anchorIdOf(anchorFace[v], anchorBary[3 * v], anchorBary[3 * v + 1]);
    const indices = new Uint32Array(3 * nF), faceId = new Float64Array(nF), faceParent = new Float64Array(nF), faceDepth = new Uint16Array(nF);
    for (let i = 0; i < 3 * nF; i++) indices[i] = remap[this.lV[i]];
    for (let f = 0; f < nF; f++) {
      const id = this.lRoot[f] * FACE_STRIDE + this.lPath[f];
      faceId[f] = id; faceParent[f] = parentFaceId(id); faceDepth[f] = 31 - Math.clz32(this.lPath[f]);
    }
    const cornerBary = Uint32Array.from(this.lB.subarray(0, 9 * nF)), faceRoot = this.lRoot.slice(0, nF);
    const positions = pick(s.P, 3, Float64Array);
    return {
      kind: 'adaptive', positions, rest: pick(s.S, 3, Float64Array), restNormals: pick(s.N, 3, Float64Array), normals: computeNormals(positions, indices),
      height: pick(s.h, 1, Float64Array), anchorFace, anchorBary, anchorId, indices, cornerBary, faceId, faceParent, faceRoot, faceDepth,
      ...rootAttributes(topo, faceRoot), ...traceBorders(topo, indices, cornerBary, faceRoot, n), cornerUV: refinedCornerUV(topo, cornerBary, faceRoot),
      faceError: new Float64Array(nF),
    };
  }
}

// Adapts a user callback evaluate(anchor) -> {p, n} to the internal in-place evaluator.
export function evaluatorFrom(evaluate) {
  return {
    evalPoint(face, b0, b1, b2, s, i) {
      const r = evaluate({ face, bary: [b0, b1, b2] }), o = 3 * i;
      let ok = r.ok !== false;
      for (let c = 0; c < 3; c++) {
        s.P[o + c] = r.p[c]; s.S[o + c] = (r.rest ?? r.p)[c];
        s.n[o + c] = r.n[c]; s.N[o + c] = (r.restNormal ?? r.n)[c];
        ok &&= Number.isFinite(r.p[c]) && Number.isFinite(r.n[c]);
      }
      s.h[i] = r.height ?? 0;
      return ok;
    },
  };
}

function pointSizeField(sizeField, forest) {
  // samples the caller's size field at corners and midpoints of a leaf
  return (f) => {
    let h = Infinity;
    const at = (v) => {
      if (v < 0) return;
      const s = forest.store.P;
      const q = sizeField({ face: forest.aFace[v], bary: [forest.aBary[3 * v], forest.aBary[3 * v + 1], forest.aBary[3 * v + 2]] }, [s[3 * v], s[3 * v + 1], s[3 * v + 2]]);
      if (!(q > 0)) throw new RangeError('sizeField must return a positive length (Infinity for no requirement)');
      if (q < h) h = q;
    };
    for (let c = 0; c < 3; c++) { at(forest.lV[3 * f + c]); at(forest.midpoint(f, c)); }
    return h;
  };
}

/**
 * Brush-independent adaptive refinement.
 *   topology    imported topology or fixture
 *   evaluate    (anchor) -> { p, n, rest?, restNormal?, height? }   the true surface
 *   sizeField   (anchor, p) -> max edge length there (Infinity = none); mandatory, takes precedence over error
 *   indicators  { geomTol, normalDeg, silhouettePx, camera } tolerances for error-driven refinement
 *   budget      triangle limit, never exceeded
 *   minEdge     error alone never splits a leaf whose longest edge is already below this. Creases (two dabs meeting, a
 *               mark fading at a protected loop) have unbounded normal variation, so without a floor they eat the budget.
 *   within      optional Set of splittable face ids: the result is then a coarsening of that forest
 * Leaves that stay above tolerance because of minEdge or the end of the anchor grid are counted in `unresolvedLeaves`.
 * Returns { mesh, code, featureTriangles, featureComplete, triangles, toleranceMet, unresolvedLeaves, rounds, forest }. code is 'ok' or the
 * reason refinement stopped short: budget-below-roots, feature-budget, feature-cap, anchor-resolution, non-finite.
 */
export function refineAdaptive({
  topology, evaluate, evaluator, sizeField = null, leafSize = null, indicators = {}, budget = 40000,
  mandatory = true, within = null, maxTriangles = budget, sizeOnly = false, minEdge = 0, start = null,
}) {
  const topo = topologyOf(topology);
  if (!Number.isInteger(budget) || budget < 1) throw new RangeError('budget must be a positive integer');
  const tol = { ...DEFAULT_TOLERANCES, ...indicators };
  const forest = start ? start.forest : new BisectionForest(topo, evaluator ?? evaluatorFrom(evaluate), Math.min(budget, 200000) >> 1);
  const need = leafSize ? (f) => leafSize(forest, f) : sizeField ? pointSizeField(sizeField, forest) : null;
  let mesh = null;
  const result = { forest, get mesh() { return (mesh ??= forest.toMesh()); }, featureTriangles: null, featureComplete: need === null, triangles: 0, toleranceMet: false, unresolvedLeaves: 0, rounds: 0, code: 'ok' };
  const finish = (code) => { result.code = code; result.triangles = forest.nF; return result; };
  if (forest.nF > budget) return finish('budget-below-roots');
  const log = [];

  // `start` is the result of a `sizeOnly` run with the same leaf sizes: its forest is where the mandatory phase ends.
  if (start) {
    result.rounds = start.rounds; result.featureTriangles = start.featureTriangles; result.featureComplete = true;
    if (forest.nF > budget) return finish('feature-budget');
  } else if (need && mandatory) {
    const satisfied = [];
    for (;;) {
      let added = 0;
      for (let f = 0; f < forest.nF; f++) {
        if (satisfied[f] === forest.lPath[f]) continue;
        if (forest.eMark[forest.lE[3 * f]]) continue;
        if (forest.longest(f) > need(f)) added += forest.mark(f, log);
        else satisfied[f] = forest.lPath[f];
      }
      if (!added) break;
      if (forest.nF + added > maxTriangles) { forest.unmark(log); result.featureTriangles = forest.nF + added; return finish(maxTriangles === budget ? 'feature-budget' : 'feature-cap'); }
      if (!forest.bisectMarked(log)) return finish('anchor-resolution');
      result.rounds++;
      if (forest.numericFailures.length) return finish('non-finite');
    }
    result.featureTriangles = forest.nF; result.featureComplete = true;
    if (sizeOnly) return finish('ok');
    if (forest.nF > budget) return finish('feature-budget');
  }

  // Error-driven phase. Each round splits everything above half of the current worst error, so the sequence of
  // meshes does not depend on the budget: a smaller budget yields a coarsening of what a larger one yields.
  const priority = (f) => {
    let e = forest.lErr[f];
    if (e >= 0) return e;
    e = combineIndicators(leafIndicators(forest, f, tol), tol);
    if (need && !mandatory) { const q = forest.longest(f) / need(f); if (q > 1) e = Math.max(e, 50 * q * q); }
    return (forest.lErr[f] = e);
  };
  const stuck = new Set(); // leaves the anchor grid cannot split further
  const idOf = (f) => forest.lRoot[f] * FACE_STRIDE + forest.lPath[f];
  const splittable = (f) => forest.longest(f) >= minEdge && !(stuck.size && stuck.has(idOf(f)));
  const allowed = (f) => within === null || within.has(idOf(f));
  for (;;) {
    let worst = 0;
    result.unresolvedLeaves = 0;
    for (let f = 0; f < forest.nF; f++) {
      const e = priority(f);
      if (e <= 1 || !allowed(f)) continue;
      if (!splittable(f)) result.unresolvedLeaves++;
      else if (e > worst) worst = e;
    }
    if (forest.numericFailures.length) return finish('non-finite');
    if (worst <= 1) { result.toleranceMet = result.unresolvedLeaves === 0; break; }
    const theta = Math.max(1, worst / 2), cand = [];
    let added = 0;
    for (let f = 0; f < forest.nF; f++) {
      if (!(forest.lErr[f] > theta) || !allowed(f) || !splittable(f)) continue;
      const from = log.length, k = forest.mark(f, log);
      if (!forest.marksExist(log, from)) { forest.unmark(log, from); stuck.add(idOf(f)); continue; }
      cand.push(f); added += k;
    }
    let last = false;
    if (forest.nF + added > budget) {
      forest.unmark(log);
      cand.sort((a, b) => forest.lErr[b] - forest.lErr[a] || idOf(a) - idOf(b));
      added = 0;
      for (const f of cand) {
        const from = log.length, k = forest.mark(f, log);
        if (forest.nF + added + k > budget) { forest.unmark(log, from); break; }
        added += k;
      }
      last = true;
    }
    if (log.length && !forest.bisectMarked(log)) return finish('anchor-resolution');
    result.rounds++;
    if (last) break;
  }
  return finish('ok');
}
