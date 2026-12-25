import { checkMesh } from './mesh.js';
import { BoxTree } from './bvh.js';

const WITNESS_CAP = 20;

/**
 * Index-based topology report. Positions are used only for degenerate triangles, T-junctions and coincident borders.
 *
 * Counts (numbers): boundaryEdges, boundaryLoops, nonManifoldEdges, nonManifoldVertices, inconsistentOrientation,
 *   degenerateTriangles, duplicateTriangles, tJunctions, components (faces joined through shared vertices), euler
 *   (used vertices - edges + faces), unusedVertices, invalidTriangles, nonFiniteVertices, missingProtectedEdges.
 * coincidentBorders: {edges, declared, undeclared, declaredHanging}: `edges` counts border edges lying exactly on
 *   another border edge of the same component with different vertex indices (an unwelded seam); declaredHanging counts
 *   border vertices inside a declared border's edge. Informational: touching borders are legal, so never a failure.
 * loops: [{closed, vertices}] oriented with the surface on the left.
 * witnesses: {<name>: [...]} with at most 20 entries each. failures: [{name, count, witnesses}]; ok = no failures.
 *   An open border by itself is not a failure.
 *
 * T-junction: a border vertex in the interior of a border edge of the same component, either
 *   (a) within `tolerance` (default 1e-9 of the bounding diagonal) of it, or
 *   (b) within 10% of the edge length and a quarter of the height of the edge's triangle, when the border path through
 *       that vertex rejoins both ends of the edge by index. (b) catches a hanging vertex that was moved off the chord
 *       onto a curved surface; a larger lift than that is seen only as an open loop.
 * Borders that are meant to coincide are declared with `declaredBorders` (Uint32 vertex pairs, both sides), or by
 * being protected on both sides without sharing indices along the overlap.
 */
export function topologyReport({ positions, indices, protectedEdges = null, declaredBorders = null, tolerance = null }) {
  checkMesh({ positions, indices }, 'topologyReport');
  const P = positions, I = indices, V = P.length / 3, F = I.length / 3;
  const witnesses = {}, counts = {};
  const note = (name, w, by = 1) => {
    counts[name] = (counts[name] ?? 0) + by;
    const l = (witnesses[name] ??= []);
    if (l.length < WITNESS_CAP) l.push(w);
  };

  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], badVertex = new Uint8Array(V);
  for (let v = 0; v < V; v++) {
    const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { badVertex[v] = 1; note('nonFiniteVertices', { vertex: v }); continue; }
    if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x;
    if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y;
    if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
  }
  const diag = V ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 0;
  const tol = tolerance ?? 1e-9 * (diag > 0 ? diag : 1);

  // Faces with bad or repeated indices have no usable edges; they are reported and left out of connectivity.
  const live = new Uint8Array(F), usedV = new Uint8Array(V), root = new Int32Array(V).map((_, i) => i);
  const find = (a) => { while (root[a] !== a) { root[a] = root[root[a]]; a = root[a]; } return a; };
  let liveCount = 0;
  for (let f = 0; f < F; f++) {
    const a = I[3 * f], b = I[3 * f + 1], c = I[3 * f + 2];
    if (!(a < V && b < V && c < V)) { note('invalidTriangles', { face: f, vertices: [a, b, c] }); continue; }
    if (a === b || b === c || c === a) { note('degenerateTriangles', { face: f, vertices: [a, b, c], reason: 'repeated-index' }); continue; }
    live[f] = 1; liveCount++;
    usedV[a] = usedV[b] = usedV[c] = 1;
    const ra = find(a), rb = find(b); if (ra !== rb) root[ra] = rb;
    const rc = find(c), rd = find(a); if (rc !== rd) root[rc] = rd;
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
    const wx = P[3 * c] - P[3 * a], wy = P[3 * c + 1] - P[3 * a + 1], wz = P[3 * c + 2] - P[3 * a + 2];
    const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
    const l2 = Math.max(ux * ux + uy * uy + uz * uz, wx * wx + wy * wy + wz * wz, (ux - wx) ** 2 + (uy - wy) ** 2 + (uz - wz) ** 2);
    if (cx * cx + cy * cy + cz * cz <= 1e-20 * l2 * l2) note('degenerateTriangles', { face: f, vertices: [a, b, c], reason: 'zero-area' });
  }

  // Half-edges bucketed by lower vertex and sorted by upper vertex: each run is one undirected edge.
  const start = new Uint32Array(V + 1), other = (h) => I[h % 3 === 2 ? h - 2 : h + 1];
  for (let h = 0; h < 3 * F; h++) if (live[(h / 3) | 0]) start[Math.min(I[h], other(h)) + 1]++;
  for (let v = 0; v < V; v++) start[v + 1] += start[v];
  const fill = start.slice(0, V), he = new Uint32Array(3 * liveCount), up = new Uint32Array(3 * liveCount);
  for (let h = 0; h < 3 * F; h++) {
    if (!live[(h / 3) | 0]) continue;
    const a = I[h], b = other(h), i = fill[a < b ? a : b]++;
    he[i] = h; up[i] = a < b ? b : a;
  }
  const twin = new Int32Array(3 * F).fill(-1), boundary = [];
  const third = (h) => I[h % 3 === 0 ? h + 2 : h - 1];
  let edges = 0;
  for (let v = 0; v < V; v++) {
    const s = start[v], e = start[v + 1];
    if (e - s > 32) {
      const keys = new Float64Array(e - s);
      for (let i = s; i < e; i++) keys[i - s] = up[i] * 3 * F + he[i];
      keys.sort();
      for (let i = s; i < e; i++) { up[i] = Math.floor(keys[i - s] / (3 * F)); he[i] = keys[i - s] - up[i] * 3 * F; }
    } else for (let i = s + 1; i < e; i++) {
      const u = up[i], h = he[i];
      let j = i - 1;
      while (j >= s && up[j] > u) { up[j + 1] = up[j]; he[j + 1] = he[j]; j--; }
      up[j + 1] = u; he[j + 1] = h;
    }
    for (let i = s; i < e;) {
      let j = i + 1;
      while (j < e && up[j] === up[i]) j++;
      const n = j - i, w = up[i];
      edges++;
      if (n === 1) boundary.push(he[i]);
      else {
        if (n === 2) {
          if (I[he[i]] === I[he[i + 1]]) note('inconsistentOrientation', { edge: [v, w], faces: [(he[i] / 3) | 0, (he[i + 1] / 3) | 0] });
          else { twin[he[i]] = he[i + 1]; twin[he[i + 1]] = he[i]; }
        } else {
          const faces = [];
          for (let k = i; k < j && faces.length < 8; k++) faces.push((he[k] / 3) | 0);
          note('nonManifoldEdges', { edge: [v, w], faces });
        }
        const seen = new Map();
        for (let k = i; k < j; k++) {
          const t = third(he[k]), f = (he[k] / 3) | 0;
          // Count each repeated triangle once, at the edge of its two lowest vertices.
          if (t < w) continue;
          if (seen.has(t)) note('duplicateTriangles', { face: f, duplicateOf: seen.get(t), vertices: [v, w, t] });
          else seen.set(t, f);
        }
      }
      i = j;
    }
  }

  // A vertex is manifold when its faces form one fan joined through shared edges.
  const vf = new Uint32Array(V + 1);
  for (let f = 0; f < F; f++) if (live[f]) for (let k = 0; k < 3; k++) vf[I[3 * f + k] + 1]++;
  for (let v = 0; v < V; v++) vf[v + 1] += vf[v];
  const vfill = vf.slice(0, V), vlist = new Uint32Array(3 * liveCount);
  for (let f = 0; f < F; f++) if (live[f]) for (let k = 0; k < 3; k++) vlist[vfill[I[3 * f + k]]++] = f;
  const stamp = new Int32Array(V).fill(-1), owner = new Uint32Array(V);
  let par = new Uint32Array(64);
  const lfind = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let v = 0; v < V; v++) {
    const s = vf[v], n = vf[v + 1] - s;
    if (n < 2) continue;
    if (n > par.length) par = new Uint32Array(2 * n);
    let fans = n;
    for (let i = 0; i < n; i++) par[i] = i;
    for (let i = 0; i < n; i++) {
      const o = 3 * vlist[s + i];
      for (let k = 0; k < 3; k++) {
        const u = I[o + k];
        if (u === v) continue;
        if (stamp[u] !== v) { stamp[u] = v; owner[u] = i; continue; }
        const a = lfind(owner[u]), b = lfind(i);
        if (a !== b) { par[a] = b; fans--; }
      }
    }
    if (fans > 1) note('nonManifoldVertices', { vertex: v, fans });
  }

  let components = 0, usedVertices = 0;
  for (let v = 0; v < V; v++) if (usedV[v]) { usedVertices++; if (find(v) === v) components++; }

  const loops = traceLoops(I, boundary, twin);
  const pe = protectedEdges ?? [];
  const hasEdge = (a, b) => {
    const l = Math.min(a, b), h = Math.max(a, b);
    if (!(h < V)) return false;
    for (let i = start[l]; i < start[l + 1]; i++) if (up[i] === h) return true;
    return false;
  };
  for (let i = 0; i + 1 < pe.length; i += 2) if (!hasEdge(pe[i], pe[i + 1])) note('missingProtectedEdges', { edge: [pe[i], pe[i + 1]] });

  const coincidentBorders = borders({ P, I, V, boundary, find, badVertex, tol, note, protectedEdges: pe, declaredBorders: declaredBorders ?? [] });

  const n = (k) => counts[k] ?? 0;
  const report = {
    boundaryEdges: boundary.length, boundaryLoops: loops.length,
    nonManifoldEdges: n('nonManifoldEdges'), nonManifoldVertices: n('nonManifoldVertices'),
    inconsistentOrientation: n('inconsistentOrientation'), degenerateTriangles: n('degenerateTriangles'),
    duplicateTriangles: n('duplicateTriangles'), tJunctions: n('tJunctions'),
    components, euler: usedVertices - edges + liveCount,
    edges, faces: F, usedVertices, unusedVertices: V - usedVertices,
    invalidTriangles: n('invalidTriangles'), nonFiniteVertices: n('nonFiniteVertices'), missingProtectedEdges: n('missingProtectedEdges'),
    coincidentBorders, loops, tolerance: tol, witnesses, failures: [], ok: true,
  };
  for (const name of ['nonFiniteVertices', 'invalidTriangles', 'degenerateTriangles', 'duplicateTriangles', 'nonManifoldEdges',
    'nonManifoldVertices', 'inconsistentOrientation', 'tJunctions', 'missingProtectedEdges']) {
    if (n(name)) report.failures.push({ name, count: n(name), witnesses: witnesses[name] });
  }
  report.ok = report.failures.length === 0;
  return report;
}

function traceLoops(I, boundary, twin) {
  const next = (h) => (h % 3 === 2 ? h - 2 : h + 1);
  const isB = new Set(boundary), used = new Set(), from = new Map(), loops = [];
  for (const h of boundary) { const a = I[h]; if (from.has(a)) from.get(a).push(h); else from.set(a, [h]); }
  for (const h0 of boundary) {
    if (used.has(h0)) continue;
    const vertices = [];
    let h = h0, closed = false;
    for (;;) {
      used.add(h); vertices.push(I[h]);
      // Rotate through the fan so that a bow-tie vertex is left along the same sheet it was entered on.
      let g = next(h), guard = 0;
      while (!isB.has(g) && twin[g] >= 0 && guard++ < 1e6) g = next(twin[g]);
      if (!isB.has(g)) g = (from.get(I[next(h)]) ?? []).find((x) => x === h0 || !used.has(x));
      if (g === h0) { closed = true; break; }
      if (g === undefined || used.has(g)) { vertices.push(I[next(h)]); break; }
      h = g;
    }
    loops.push({ closed, vertices });
  }
  return loops;
}

function borders({ P, I, V, boundary, find, badVertex, tol, note, protectedEdges, declaredBorders }) {
  const E = boundary.length, key = (a, b) => (a < b ? a * V + b : b * V + a);
  const out = { edges: 0, declared: 0, undeclared: 0, declaredHanging: 0 };
  if (!E) return out;
  const prot = new Set(), decl = new Set(), declV = new Set(), protV = new Set();
  for (let i = 0; i + 1 < protectedEdges.length; i += 2) { prot.add(key(protectedEdges[i], protectedEdges[i + 1])); protV.add(protectedEdges[i]).add(protectedEdges[i + 1]); }
  for (let i = 0; i + 1 < declaredBorders.length; i += 2) { decl.add(key(declaredBorders[i], declaredBorders[i + 1])); declV.add(declaredBorders[i]).add(declaredBorders[i + 1]); }

  const A = new Uint32Array(E), B = new Uint32Array(E), T = new Uint32Array(E), len = new Float64Array(E), loose = new Float64Array(E);
  const boxes = new Float64Array(6 * E), incident = new Map();
  boundary.forEach((h, e) => {
    const a = I[h], b = I[h % 3 === 2 ? h - 2 : h + 1], c = I[h % 3 === 0 ? h + 2 : h - 1];
    A[e] = a; B[e] = b; T[e] = c;
    const u = [0, 1, 2].map((k) => P[3 * b + k] - P[3 * a + k]), w = [0, 1, 2].map((k) => P[3 * c + k] - P[3 * a + k]);
    len[e] = Math.hypot(u[0], u[1], u[2]);
    const area2 = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    loose[e] = len[e] > 0 ? Math.min(0.1 * len[e], 0.25 * area2 / len[e]) : 0;
    const r = Math.max(tol, loose[e]) || 0;
    for (let k = 0; k < 3; k++) {
      boxes[6 * e + k] = Math.min(P[3 * a + k], P[3 * b + k]) - r;
      boxes[6 * e + 3 + k] = Math.max(P[3 * a + k], P[3 * b + k]) + r;
    }
    for (const v of [a, b]) if (incident.has(v)) incident.get(v).push(e); else incident.set(v, [e]);
  });
  const tree = new BoxTree(boxes, E);

  // Position of vertex v along edge e, or null when it is not strictly inside within r.
  const inside = (v, e, r) => {
    const a = 3 * A[e], b = 3 * B[e], p = 3 * v, l = len[e];
    if (!(l > 0)) return null;
    const ux = (P[b] - P[a]) / l, uy = (P[b + 1] - P[a + 1]) / l, uz = (P[b + 2] - P[a + 2]) / l;
    const dx = P[p] - P[a], dy = P[p + 1] - P[a + 1], dz = P[p + 2] - P[a + 2];
    const s = dx * ux + dy * uy + dz * uz;
    if (!(s > tol && s < l - tol)) return null;
    const off = Math.hypot(dx - ux * s, dy - uy * s, dz - uz * s);
    return off <= r ? { t: s / l, distance: off } : null;
  };
  // Does the border path through v, staying alongside edge e, reach both of its ends by index?
  const rejoins = (v, e, r) => {
    const seen = new Set([v]), stack = [v];
    let ends = 0;
    while (stack.length && seen.size < 4096) for (const g of incident.get(stack.pop())) {
      if (g === e) continue;
      for (const w of [A[g], B[g]]) {
        if (seen.has(w)) continue;
        if (w === A[e] || w === B[e]) { seen.add(w); ends++; } else if (inside(w, e, r)) { seen.add(w); stack.push(w); }
      }
    }
    return ends;
  };
  const same = (a, b) => Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]) <= tol;

  const matched = new Uint8Array(E);
  for (const v of [...incident.keys()].sort((a, b) => a - b)) {
    if (badVertex[v]) continue;
    const comp = find(v);
    tree.stab(P[3 * v], P[3 * v + 1], P[3 * v + 2], (e) => {
      if (v === A[e] || v === B[e] || find(A[e]) !== comp) return;
      const tight = inside(v, e, tol);
      const hit = tight ?? (v !== T[e] && inside(v, e, loose[e]));
      if (hit) {
        const k = key(A[e], B[e]);
        if (decl.has(k) && declV.has(v)) { out.declaredHanging++; return; }
        const ends = rejoins(v, e, Math.max(tol, loose[e]));
        if (!tight && ends < 2) return;
        if (tight && ends === 0 && prot.has(k) && protV.has(v)) { out.declaredHanging++; return; }
        note('tJunctions', { vertex: v, edge: [A[e], B[e]], face: (boundary[e] / 3) | 0, t: hit.t, distance: hit.distance });
        return;
      }
      // Coincident border edges: v sits on one end of e, and one of v's own border edges sits on the other end.
      const end = same(v, A[e]) ? B[e] : same(v, B[e]) ? A[e] : -1;
      if (end < 0) return;
      for (const g of incident.get(v)) {
        if (g === e || matched[g]) continue;
        if (!same(A[g] === v ? B[g] : A[g], end)) continue;
        matched[g] = 1; out.edges++;
        const kg = key(A[g], B[g]), ke = key(A[e], B[e]);
        if ((decl.has(kg) && decl.has(ke)) || (prot.has(kg) && prot.has(ke))) out.declared++; else out.undeclared++;
      }
    });
  }
  return out;
}
