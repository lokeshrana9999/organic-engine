import { D, anchorIdOf, canonicalAnchor, FACE_STRIDE, UNIFORM_TAG, rootFaceId } from './anchors.js';
import { topologyOf } from './topology.js';
import { createSurface } from './surface.js';
import { computeNormals, traceBorders, refinedCornerUV, rootAttributes } from './mesh.js';

export const MAX_UNIFORM_LEVEL = 7;
const templates = new Map();

// Leaf cells of one root at a level, in depth-first child order (corner 0, 1, 2, middle).
export function uniformTemplate(level) {
  let t = templates.get(level);
  if (t) return t;
  const n = 4 ** level, bary = new Uint32Array(9 * n), path = new Uint32Array(n), parent = new Uint32Array(n);
  let k = 0;
  const rec = (a, b, c, p, l) => {
    if (l === 0) {
      for (let i = 0; i < 3; i++) { bary[9 * k + i] = a[i]; bary[9 * k + 3 + i] = b[i]; bary[9 * k + 6 + i] = c[i]; }
      path[k] = p; parent[k] = p >>> 2; k++;
      return;
    }
    const mid = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    rec(a, ab, ca, p * 4, l - 1); rec(b, bc, ab, p * 4 + 1, l - 1); rec(c, ca, bc, p * 4 + 2, l - 1); rec(bc, ca, ab, p * 4 + 3, l - 1);
  };
  rec([D, 0, 0], [0, D, 0], [0, 0, D], 1, level);
  t = { bary, path, parent, count: n };
  templates.set(level, t);
  return t;
}

// Connectivity, anchors and attributes of the level-l 1->4 reference; no positions.
export function uniformConnectivity(topo, level) {
  const tpl = uniformTemplate(level), n = 1 << level, step = D / n, cells = tpl.count;
  const nF = topo.nF * cells, eBase = topo.nV, iBase = eBase + topo.nE * (n - 1), perFace = ((n - 1) * (n - 2)) / 2;
  const nV = iBase + topo.nF * perFace;
  const anchorFace = new Uint32Array(nV), anchorBary = new Uint32Array(3 * nV), anchorId = new Float64Array(nV);
  const can = [0, 0, 0, 0];
  const put = (v, f, b0, b1, b2) => {
    canonicalAnchor(topo, f, b0, b1, b2, can);
    anchorFace[v] = can[0]; anchorBary[3 * v] = can[1]; anchorBary[3 * v + 1] = can[2]; anchorBary[3 * v + 2] = can[3];
    anchorId[v] = anchorIdOf(can[0], can[1], can[2]);
  };
  for (let v = 0; v < topo.nV; v++) { const c = topo.vertCorner[v]; put(v, topo.vertFace[v], c === 0 ? D : 0, c === 1 ? D : 0, c === 2 ? D : 0); }
  for (let e = 0; e < topo.nE; e++) {
    const f = topo.edgeFace[e], s = topo.edgeSide[e], b = [0, 0, 0];
    for (let i = 1; i < n; i++) { b[s] = (n - i) * step; b[(s + 1) % 3] = i * step; put(eBase + e * (n - 1) + i - 1, f, b[0], b[1], b[2]); }
  }
  // interior grid point (i,j) = weights of corners 1 and 2, both >= 1 and i + j <= n - 1
  const row = new Int32Array(n + 1);
  for (let i = 1, acc = 0; i < n; i++) { row[i] = acc; acc += n - 1 - i; }
  for (let f = 0; f < topo.nF; f++) for (let i = 1; i < n; i++) for (let j = 1; i + j < n; j++) put(iBase + f * perFace + row[i] + j - 1, f, D - (i + j) * step, i * step, j * step);

  const indices = new Uint32Array(3 * nF), cornerBary = new Uint32Array(9 * nF);
  const faceId = new Float64Array(nF), faceParent = new Float64Array(nF), faceRoot = new Uint32Array(nF), faceDepth = new Uint16Array(nF).fill(level);
  for (let f = 0; f < topo.nF; f++) {
    const base = f * cells;
    const edgeVert = (e, t) => { // t steps from corner e towards e+1
      const id = topo.edgeOf[3 * f + e], fwd = topo.edgeFace[id] === f && topo.edgeSide[id] === e;
      return eBase + id * (n - 1) + (fwd ? t : n - t) - 1;
    };
    for (let k = 0; k < cells; k++) {
      for (let c = 0; c < 3; c++) {
        const q = 9 * k + 3 * c, b0 = tpl.bary[q] / step, i = tpl.bary[q + 1] / step, j = tpl.bary[q + 2] / step;
        let v;
        if (b0 === n) v = topo.tri[3 * f]; else if (i === n) v = topo.tri[3 * f + 1]; else if (j === n) v = topo.tri[3 * f + 2];
        else if (j === 0) v = edgeVert(0, i); else if (b0 === 0) v = edgeVert(1, j); else if (i === 0) v = edgeVert(2, b0);
        else v = iBase + f * perFace + row[i] + j - 1;
        indices[3 * (base + k) + c] = v;
      }
      const id = level === 0 ? rootFaceId(f) : f * FACE_STRIDE + UNIFORM_TAG + tpl.path[k];
      faceId[base + k] = id;
      faceParent[base + k] = level === 0 ? -1 : level === 1 ? rootFaceId(f) : f * FACE_STRIDE + UNIFORM_TAG + tpl.parent[k];
      faceRoot[base + k] = f;
    }
    cornerBary.set(tpl.bary, 9 * base);
  }
  const borders = traceBorders(topo, indices, cornerBary, faceRoot, nV);
  return {
    kind: 'uniform', level, anchorFace, anchorBary, anchorId, indices, cornerBary, faceId, faceParent, faceRoot, faceDepth,
    ...rootAttributes(topo, faceRoot), ...borders, cornerUV: refinedCornerUV(topo, cornerBary, faceRoot),
  };
}

export function evaluateRest(surface, mesh) {
  const nV = mesh.anchorFace.length, rest = new Float64Array(3 * nV), restNormals = new Float64Array(3 * nV);
  const bad = [];
  for (let v = 0; v < nV; v++) {
    const b = 3 * v;
    if (!surface.evalInto(mesh.anchorFace[v], mesh.anchorBary[b], mesh.anchorBary[b + 1], mesh.anchorBary[b + 2], rest, restNormals, b)) bad.push(v);
  }
  return { rest, restNormals, degenerate: bad };
}

// Uniform reference: undisplaced limit surface sampled at level `level`. Accepts a fixture or a topology.
export function subdivideUniform(input, level, surface = null) {
  if (!Number.isInteger(level) || level < 0 || level > MAX_UNIFORM_LEVEL) throw new RangeError(`uniform level must be an integer in 0..${MAX_UNIFORM_LEVEL}`);
  const topo = topologyOf(input);
  const con = uniformConnectivity(topo, level);
  const { rest, restNormals } = evaluateRest(surface ?? createSurface(topo), con);
  const nV = con.anchorFace.length;
  return { ...con, rest, restNormals, positions: rest.slice(), normals: computeNormals(rest, con.indices), height: new Float64Array(nV), faceError: new Float64Array(con.faceId.length) };
}
