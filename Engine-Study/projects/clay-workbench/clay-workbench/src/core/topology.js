import { okStatus, failure } from './status.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Validates a fixture and builds the coarse half-edge style tables. Rejects unsupported input with witnesses;
// it never repairs, welds or reorients. The only vertex merging is what `identifications` declares.
export function importFixture(json) {
  const bad = (code, message, witnesses = []) => ({
    ...failure('invalid-input', code, message, 'import', witnesses), topology: null, warnings: [],
  });
  if (!isObj(json)) return bad('not-an-object', 'fixture must be an object');
  if (json.schema !== 'clay-fixture/1') return bad('schema-version', `expected schema clay-fixture/1, got ${JSON.stringify(json.schema)}`);
  if (json.units !== 'du') return bad('units', `units must be "du", got ${JSON.stringify(json.units)}`);
  if (!Array.isArray(json.vertices) || !json.vertices.length) return bad('no-vertices', 'vertices must be a non-empty array');
  if (!Array.isArray(json.faces) || !json.faces.length) return bad('no-faces', 'faces must be a non-empty array');
  const nIn = json.vertices.length, nPoly = json.faces.length;
  if (nPoly * 2 > 2 ** 20) return bad('too-many-faces', `at most ${2 ** 19} coarse faces are supported`);
  for (let i = 0; i < nIn; i++) {
    const p = json.vertices[i];
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return bad('bad-vertex', `vertex ${i} is not three finite numbers`, [{ vertex: i }]);
  }

  // Declared seam identifications, by union-find with the lowest index as representative.
  const rep = Int32Array.from({ length: nIn }, (_, i) => i);
  const find = (i) => { while (rep[i] !== i) i = rep[i]; return i; };
  const idents = json.identifications ?? [];
  if (!Array.isArray(idents)) return bad('bad-identification', 'identifications must be an array of pairs');
  for (let k = 0; k < idents.length; k++) {
    const pr = idents[k];
    if (!Array.isArray(pr) || pr.length !== 2 || !pr.every((v) => Number.isInteger(v) && v >= 0 && v < nIn)) return bad('bad-identification', `identification ${k} is not a pair of vertex indices`, [{ identification: k }]);
    const pa = json.vertices[pr[0]], pb = json.vertices[pr[1]];
    const dist = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
    if (dist > 1e-6) return bad('identification-gap', `identified vertices ${pr[0]} and ${pr[1]} are ${dist} du apart; a seam pair must coincide`, [{ identification: k, vertices: pr, distance: dist }]);
    const a = find(pr[0]), b = find(pr[1]);
    if (a !== b) rep[Math.max(a, b)] = Math.min(a, b);
  }
  const compact = new Int32Array(nIn).fill(-1);
  const src = [];
  for (let i = 0; i < nIn; i++) if (find(i) === i) { compact[i] = src.length; src.push(i); }
  const vmap = Int32Array.from({ length: nIn }, (_, i) => compact[find(i)]);
  const nV = src.length;
  const pos = new Float64Array(3 * nV);
  src.forEach((s, i) => pos.set(json.vertices[s], 3 * i));

  const perFace = (name, required) => {
    const a = json[name];
    if (a === undefined && !required) return null;
    if (!Array.isArray(a) || a.length !== nPoly || !a.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffffffff)) {
      throw bad(`bad-${name}`, `${name} must list one non-negative integer per face (${nPoly})`);
    }
    return a;
  };
  let material, region, polyId;
  try {
    material = perFace('material', false) ?? new Array(nPoly).fill(0);
    region = perFace('region', false) ?? new Array(nPoly).fill(0);
    polyId = perFace('faceId', false) ?? Array.from({ length: nPoly }, (_, i) => i);
  } catch (e) { if (e instanceof Error) throw e; return e; }
  {
    const seen = new Map();
    for (let i = 0; i < nPoly; i++) {
      if (seen.has(polyId[i])) return bad('duplicate-face-id', `faceId ${polyId[i]} is used by faces ${seen.get(polyId[i])} and ${i}`, [{ faces: [seen.get(polyId[i]), i] }]);
      seen.set(polyId[i], i);
    }
  }
  const uvIn = json.cornerUV;
  if (uvIn !== undefined && uvIn !== null && (!Array.isArray(uvIn) || uvIn.length !== nPoly)) return bad('bad-cornerUV', 'cornerUV must have one entry per face');

  const tri = [], quadId = [], triPoly = [], uv = uvIn ? [] : null;
  for (let i = 0; i < nPoly; i++) {
    const f = json.faces[i];
    if (!Array.isArray(f) || (f.length !== 3 && f.length !== 4)) return bad('unsupported-polygon', `face ${i} has ${Array.isArray(f) ? f.length : 'no'} corners; only triangles and quads are supported`, [{ face: i }]);
    if (!f.every((v) => Number.isInteger(v) && v >= 0 && v < nIn)) return bad('index-range', `face ${i} references a missing vertex`, [{ face: i, vertices: f }]);
    const g = f.map((v) => vmap[v]);
    if (new Set(g).size !== g.length) return bad('degenerate-face', `face ${i} repeats a vertex (after declared identifications)`, [{ face: i, vertices: f }]);
    if (uv && (!Array.isArray(uvIn[i]) || uvIn[i].length !== f.length || !uvIn[i].every((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)))) return bad('bad-cornerUV', `cornerUV of face ${i} does not match its corners`, [{ face: i }]);
    // Always the a-c diagonal: on a grid with consistent corner order this gives regular valence 6.
    const parts = f.length === 3 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]];
    for (const t of parts) {
      tri.push(g[t[0]], g[t[1]], g[t[2]]);
      quadId.push(f.length === 4 ? i : -1);
      triPoly.push(i);
      if (uv) for (const c of t) uv.push(uvIn[i][c][0], uvIn[i][c][1]);
    }
  }
  const nF = tri.length / 3;
  const T = Uint32Array.from(tri);
  let ext = 0;
  for (let c = 0; c < 3; c++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < nV; i++) { lo = Math.min(lo, pos[3 * i + c]); hi = Math.max(hi, pos[3 * i + c]); }
    ext = Math.max(ext, hi - lo);
  }
  for (let f = 0; f < nF; f++) {
    const [a, b, c] = [T[3 * f], T[3 * f + 1], T[3 * f + 2]].map((v) => [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const ar = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    if (!(ar > 1e-12 * ext * ext)) return bad('degenerate-face', `face ${triPoly[f]} has a zero-area triangle`, [{ face: triPoly[f], area: ar }]);
  }

  // Edge table. Directed edges must be unique (orientation) and undirected edges shared by at most two faces.
  const adj = new Int32Array(3 * nF).fill(-1), adjEdge = new Int8Array(3 * nF).fill(-1), edgeOf = new Int32Array(3 * nF);
  const edgeV = [], edgeFace = [], edgeSide = [];
  const emap = new Map();
  const bySet = new Map();
  const nonManifold = [], misoriented = [];
  for (let f = 0; f < nF; f++) {
    const k3 = [T[3 * f], T[3 * f + 1], T[3 * f + 2]].sort((x, y) => x - y).join();
    if (bySet.has(k3)) return bad('duplicate-face', `faces ${triPoly[bySet.get(k3)]} and ${triPoly[f]} cover the same three vertices`, [{ faces: [triPoly[bySet.get(k3)], triPoly[f]] }]);
    bySet.set(k3, f);
    for (let e = 0; e < 3; e++) {
      const a = T[3 * f + e], b = T[3 * f + ((e + 1) % 3)];
      const key = Math.min(a, b) * nV + Math.max(a, b);
      const hit = emap.get(key);
      if (hit === undefined) {
        const id = edgeV.length / 2;
        emap.set(key, { id, f, e, a, count: 1 });
        edgeV.push(a, b); edgeFace.push(f); edgeSide.push(e);
        edgeOf[3 * f + e] = id;
      } else {
        hit.count++;
        if (hit.count > 2) { nonManifold.push({ vertices: [src[a], src[b]], face: triPoly[f] }); continue; }
        if (hit.a === a) { misoriented.push({ vertices: [src[a], src[b]], faces: [triPoly[hit.f], triPoly[f]] }); continue; }
        edgeOf[3 * f + e] = hit.id;
        adj[3 * f + e] = hit.f; adjEdge[3 * f + e] = hit.e;
        adj[3 * hit.f + hit.e] = f; adjEdge[3 * hit.f + hit.e] = e;
      }
    }
  }
  if (nonManifold.length) return bad('non-manifold-edge', `${nonManifold.length} edge(s) are shared by more than two faces`, nonManifold.slice(0, 20));
  if (misoriented.length) return bad('inconsistent-orientation', `${misoriented.length} edge(s) are traversed in the same direction by both faces (flipped or non-orientable)`, misoriented.slice(0, 20));

  // Vertex rings, counter-clockwise. An open ring starts at the outgoing border edge.
  const vertFace = new Int32Array(nV).fill(-1), vertCorner = new Int8Array(nV), incident = new Int32Array(nV);
  for (let f = 0; f < nF; f++) for (let c = 0; c < 3; c++) {
    const v = T[3 * f + c];
    if (vertFace[v] < 0) { vertFace[v] = f; vertCorner[v] = c; }
    incident[v]++;
  }
  const isBorder = new Uint8Array(nV);
  const rings = new Array(nV);
  for (let v = 0; v < nV; v++) {
    if (vertFace[v] < 0) return bad('isolated-vertex', `vertex ${src[v]} is used by no face`, [{ vertex: src[v] }]);
    let f = vertFace[v], c = vertCorner[v], guard = 0;
    const f0 = f;
    // rotate clockwise to the border (if any): clockwise neighbour lies across the edge v -> next
    for (;;) {
      const g = adj[3 * f + c];
      if (g < 0) { isBorder[v] = 1; break; }
      c = (adjEdge[3 * f + c] + 1) % 3; f = g;
      if (f === f0 || ++guard > nF) break;
    }
    const ring = [], ringFaces = [];
    const s = f;
    for (;;) {
      ring.push(T[3 * f + ((c + 1) % 3)]); ringFaces.push(3 * f + c);
      const pe = (c + 2) % 3, g = adj[3 * f + pe];
      if (g < 0) { ring.push(T[3 * f + pe]); break; }
      c = adjEdge[3 * f + pe]; f = g;
      if (f === s) break;
    }
    if (ringFaces.length !== incident[v]) return bad('non-manifold-vertex', `vertex ${src[v]} joins ${incident[v]} faces that do not form one fan`, [{ vertex: src[v] }]);
    if (!isBorder[v] && ring.length < 3) return bad('unsupported-valence', `interior vertex ${src[v]} has valence ${ring.length}; at least 3 is needed`, [{ vertex: src[v] }]);
    rings[v] = { ring, faces: ringFaces };
  }

  // Components in order of their first face.
  const component = new Int32Array(nF).fill(-1);
  let nComp = 0;
  for (let f = 0; f < nF; f++) {
    if (component[f] >= 0) continue;
    const st = [f]; component[f] = nComp;
    while (st.length) {
      const g = st.pop();
      for (let e = 0; e < 3; e++) { const h = adj[3 * g + e]; if (h >= 0 && component[h] < 0) { component[h] = nComp; st.push(h); } }
    }
    nComp++;
  }
  const nE = edgeV.length / 2;
  const eulers = new Array(nComp).fill(0);
  for (let v = 0; v < nV; v++) eulers[component[vertFace[v]]]++;
  for (let e = 0; e < nE; e++) eulers[component[edgeFace[e]]]--;
  for (let f = 0; f < nF; f++) eulers[component[f]]++;

  const isCorner = new Uint8Array(nV);
  const corners = json.corners ?? [];
  if (!Array.isArray(corners)) return bad('bad-corner', 'corners must be an array of vertex indices');
  for (const v of corners) {
    if (!Number.isInteger(v) || v < 0 || v >= nIn) return bad('bad-corner', `corner ${v} is not a vertex`, [{ vertex: v }]);
    if (!isBorder[vmap[v]]) return bad('corner-not-on-border', `corner ${v} is interior; interior creases are not supported`, [{ vertex: v }]);
    isCorner[vmap[v]] = 1;
  }

  // Protected loops name coarse vertices and must follow coarse edges.
  const edgeProtected = new Uint8Array(nE);
  const loops = json.protectedLoops ?? [];
  if (!Array.isArray(loops)) return bad('bad-protected-loop', 'protectedLoops must be an array');
  const protectedLoops = [];
  for (let i = 0; i < loops.length; i++) {
    const L = loops[i];
    if (!isObj(L) || !Array.isArray(L.vertices) || L.vertices.length < 2) return bad('bad-protected-loop', `protected loop ${i} needs at least two vertices`, [{ loop: i }]);
    if (!L.vertices.every((v) => Number.isInteger(v) && v >= 0 && v < nIn)) return bad('bad-protected-loop', `protected loop ${L.id ?? i} references a missing vertex`, [{ loop: L.id ?? i }]);
    const vs = L.vertices.map((v) => vmap[v]);
    const closed = L.closed !== false;
    const edges = [];
    for (let k = 0; k + (closed ? 0 : 1) < vs.length; k++) {
      const a = vs[k], b = vs[(k + 1) % vs.length];
      if (a === b) { if (closed && k === vs.length - 1) continue; return bad('bad-protected-loop', `protected loop ${L.id ?? i} repeats vertex ${src[a]}`, [{ loop: L.id ?? i, vertex: src[a] }]); }
      const hit = emap.get(Math.min(a, b) * nV + Math.max(a, b));
      if (!hit) return bad('protected-loop-off-edges', `protected loop ${L.id ?? i} steps from ${src[a]} to ${src[b]}, which is not a coarse edge`, [{ loop: L.id ?? i, vertices: [src[a], src[b]] }]);
      edgeProtected[hit.id] = 1; edges.push(hit.id);
    }
    protectedLoops.push({ id: L.id ?? i, name: L.name ?? `loop ${i}`, vertices: vs, closed, edges });
  }

  // Border loops, oriented with the surface on the left.
  const boundaryLoops = [];
  const seenB = new Uint8Array(nV);
  for (let v0 = 0; v0 < nV; v0++) {
    if (!isBorder[v0] || seenB[v0]) continue;
    const vs = [], es = [];
    let v = v0;
    do {
      seenB[v] = 1; vs.push(v);
      const h = rings[v].faces[0];
      es.push(edgeOf[h]);
      v = rings[v].ring[0];
    } while (v !== v0);
    boundaryLoops.push({ id: boundaryLoops.length, component: component[vertFace[v0]], protected: es.every((e) => edgeProtected[e]), vertices: vs });
  }

  const valenceHistogram = { interior: {}, border: {} };
  let irregular = 0;
  const wideCorners = [];
  for (let v = 0; v < nV; v++) {
    const k = rings[v].ring.length, h = isBorder[v] ? valenceHistogram.border : valenceHistogram.interior;
    h[k] = (h[k] ?? 0) + 1;
    if (k !== (isBorder[v] ? 4 : 6)) irregular++;
    if (isCorner[v] && k > 3) wideCorners.push({ vertex: src[v], neighbours: k });
  }

  // Undeclared coincident vertices are legal (touching sheets) but worth a note, since they are never welded.
  const warnings = [];
  const grid = new Map(), coincident = [];
  for (let v = 0; v < nV; v++) {
    const k = `${pos[3 * v]},${pos[3 * v + 1]},${pos[3 * v + 2]}`;
    if (grid.has(k)) coincident.push([src[grid.get(k)], src[v]]); else grid.set(k, v);
  }
  if (coincident.length) warnings.push({ code: 'coincident-unmerged', message: `${coincident.length} coincident vertex pair(s) are kept separate; declare identifications to join them`, witnesses: coincident.slice(0, 20) });
  if (wideCorners.length) warnings.push({ code: 'wide-corner', message: 'tagged corners with three or more faces have no unique limit tangent plane; the normal there is built from the two border edges', witnesses: wideCorners.slice(0, 20) });

  const contactPairs = json.contactPairs ?? [];
  if (!Array.isArray(contactPairs)) return bad('bad-contact-pair', 'contactPairs must be an array');
  for (let i = 0; i < contactPairs.length; i++) {
    const okSide = (s) => isObj(s) && ((Number.isInteger(s.component) && s.component >= 0 && s.component < nComp) || (Number.isInteger(s.region) && region.includes(s.region)));
    if (!isObj(contactPairs[i]) || !okSide(contactPairs[i].a) || !okSide(contactPairs[i].b)) return bad('bad-contact-pair', `contact pair ${i} must name existing components or regions`, [{ pair: i }]);
  }

  const topology = {
    kind: 'clay-topology', nV, nF, nE, pos, tri: T, adj, adjEdge, edgeOf,
    edgeV: Uint32Array.from(edgeV), edgeFace: Uint32Array.from(edgeFace), edgeSide: Uint8Array.from(edgeSide),
    vertFace, vertCorner, rings, isBorder, isCorner, edgeProtected, protectedLoops,
    quadId: Int32Array.from(quadId), polyId: Float64Array.from(triPoly, (p) => polyId[p]), triPoly: Uint32Array.from(triPoly),
    material: Uint32Array.from(triPoly, (p) => material[p]), region: Uint32Array.from(triPoly, (p) => region[p]),
    component: Uint32Array.from(component), cornerUV: uv ? Float64Array.from(uv) : null,
    vertexMap: vmap, sourceVertex: Int32Array.from(src), contactPairs, extent: ext,
    // report fields
    components: nComp, eulers, boundaryLoops, valenceHistogram, irregularVertices: irregular,
    counts: { vertices: nV, edges: nE, triangles: nF, polygons: nPoly, mergedVertices: nIn - nV },
  };
  return { ...okStatus('fixture accepted', 'import'), fixture: json, topology, warnings };
}

// Accepts a fixture or an already imported topology. Not cached here: callers may mutate their fixture objects.
export function topologyOf(input) {
  if (input && input.kind === 'clay-topology') return input;
  const r = importFixture(input);
  if (r.status !== 'ok') { const e = new Error(r.message); e.info = r; throw e; }
  return r.topology;
}
