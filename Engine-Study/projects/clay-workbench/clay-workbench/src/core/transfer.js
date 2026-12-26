import { FACE_STRIDE, D, decodeFaceId } from './anchors.js';

// Parent map between two meshes on the same topology, by persistent identity only (no geometry).
// faces.relation: 0 same, 1 refined (new face inside an old one), 2 coarsened (new face covers old ones), 3 related by root only.
export const RELATION = ['same', 'refined', 'coarsened', 'root-only'];

export function relateMeshes(oldMesh, newMesh) {
  const nNew = newMesh.faceId.length, nOld = oldMesh.faceId.length;
  const index = new Map(), internal = new Map();
  for (let f = 0; f < nOld; f++) index.set(oldMesh.faceId[f], f);
  const up = (id, root) => { const s = root * FACE_STRIDE, p = id - s; return p === 1 ? -1 : ancestorStep(id, s, p); };
  for (let f = 0; f < nOld; f++) {
    for (let id = up(oldMesh.faceId[f], oldMesh.faceRoot[f]); id >= 0; id = up(id, oldMesh.faceRoot[f])) { if (internal.has(id)) break; internal.set(id, f); }
  }
  const relation = new Uint8Array(nNew), ancestor = new Float64Array(nNew), counts = { same: 0, refined: 0, coarsened: 0, rootOnly: 0 };
  for (let f = 0; f < nNew; f++) {
    const id = newMesh.faceId[f];
    if (index.has(id)) { ancestor[f] = id; counts.same++; continue; }
    if (internal.has(id)) { relation[f] = 2; ancestor[f] = id; counts.coarsened++; continue; } // its descendants were leaves
    let a = up(id, newMesh.faceRoot[f]);
    while (a >= 0 && !index.has(a)) a = up(a, newMesh.faceRoot[f]);
    if (a >= 0) { relation[f] = 1; ancestor[f] = a; counts.refined++; } else { relation[f] = 3; ancestor[f] = newMesh.faceRoot[f] * FACE_STRIDE + 1; counts.rootOnly++; }
  }
  const oldV = new Map();
  for (let v = 0; v < oldMesh.anchorId.length; v++) oldV.set(oldMesh.anchorId[v], v);
  const vertexFrom = new Int32Array(newMesh.anchorId.length).fill(-1);
  let kept = 0;
  for (let v = 0; v < vertexFrom.length; v++) { const o = oldV.get(newMesh.anchorId[v]); if (o !== undefined) { vertexFrom[v] = o; kept++; } }
  return {
    faces: { relation, ancestor, legend: RELATION, counts },
    vertices: { from: vertexFrom, counts: { kept, new: vertexFrom.length - kept, removed: oldMesh.anchorId.length - kept } },
  };
}

function ancestorStep(id, s, p) {
  const TAG = 2 ** 28;
  if (p >= TAG) { const q = (p - TAG) >>> 2; return q === 1 ? s + 1 : s + TAG + q; }
  return s + (p >>> 1);
}

// Finds, inside one mesh, the leaf containing an anchor of the same topology. Binned per root in barycentric space.
function leafLocator(mesh) {
  const N = 16, bins = new Map(), B = mesh.cornerBary;
  const q = (x) => Math.min(N - 1, Math.floor((x * N) / D));
  for (let f = 0; f < mesh.faceId.length; f++) {
    const i = 9 * f, lo1 = q(Math.min(B[i + 1], B[i + 4], B[i + 7])), hi1 = q(Math.max(B[i + 1], B[i + 4], B[i + 7])), lo2 = q(Math.min(B[i + 2], B[i + 5], B[i + 8])), hi2 = q(Math.max(B[i + 2], B[i + 5], B[i + 8]));
    for (let a = lo1; a <= hi1; a++) for (let b = lo2; b <= hi2; b++) { const k = (mesh.faceRoot[f] * N + a) * N + b, l = bins.get(k); if (l) l.push(f); else bins.set(k, [f]); }
  }
  const w = [0, 0, 0];
  return (root, b1, b2) => {
    for (const f of bins.get((root * N + q(b1)) * N + q(b2)) ?? []) {
      const i = 9 * f, x0 = B[i + 1], y0 = B[i + 2], ax = B[i + 4] - x0, ay = B[i + 5] - y0, bx = B[i + 7] - x0, by = B[i + 8] - y0, det = ax * by - ay * bx;
      w[1] = ((b1 - x0) * by - (b2 - y0) * bx) / det; w[2] = (ax * (b2 - y0) - ay * (b1 - x0)) / det; w[0] = 1 - w[1] - w[2];
      if (w[0] >= -1e-12 && w[1] >= -1e-12 && w[2] >= -1e-12) return { face: f, w };
    }
    return null;
  };
}

/**
 * Carries per-vertex and per-face data from one mesh to another over the same topology, by identity and containment in
 * the coarse parameterisation; nothing is looked up by distance, so data cannot leak between touching sheets.
 *   vertex: { name: { itemSize, data } }              shared anchors copy exactly, others interpolate in the containing face
 *   face:   { name: { itemSize, data, mode } }        mode 'label' (default) or 'average'
 * Faces: same or refined copy from the ancestor; coarsened take the area-weighted average, or the label covering most
 * area (ties: smallest label). Unrelated trees (uniform against bisected) use the face at the new centroid.
 */
export function transferAttributes(from, to, { vertex = {}, face = {} } = {}) {
  const map = relateMeshes(from, to), find = leafLocator(from), nV = to.anchorId.length, nF = to.faceId.length;
  const out = { vertex: {}, face: {}, map, counts: { exact: 0, interpolated: 0 } };
  const check = (a, n, name) => { if (!a || !(a.itemSize >= 1) || a.data?.length !== a.itemSize * n) throw new RangeError(`transferAttributes: ${name} does not match the source mesh`); };
  for (const [k, a] of Object.entries(vertex)) { check(a, from.anchorId.length, k); out.vertex[k] = { itemSize: a.itemSize, data: new Float64Array(a.itemSize * nV) }; }
  for (let v = 0; v < nV; v++) {
    const o = map.vertices.from[v], hit = o >= 0 ? null : find(to.anchorFace[v], to.anchorBary[3 * v + 1], to.anchorBary[3 * v + 2]);
    if (o >= 0) out.counts.exact++; else out.counts.interpolated++;
    if (o < 0 && !hit) throw new Error(`transferAttributes: vertex ${v} lies in no source face`);
    for (const [k, a] of Object.entries(vertex)) for (let c = 0; c < a.itemSize; c++) {
      out.vertex[k].data[a.itemSize * v + c] = o >= 0 ? a.data[a.itemSize * o + c]
        : [0, 1, 2].reduce((s, q) => s + hit.w[q] * a.data[a.itemSize * from.indices[3 * hit.face + q] + c], 0);
    }
  }
  if (Object.keys(face).length) {
    const index = new Map(), covered = new Map();
    for (let f = 0; f < from.faceId.length; f++) index.set(from.faceId[f], f);
    const wanted = new Set();
    for (let f = 0; f < nF; f++) if (map.faces.relation[f] === 2) wanted.add(to.faceId[f]);
    if (wanted.size) for (let f = 0; f < from.faceId.length; f++) {
      let { root, path, uniform } = decodeFaceId(from.faceId[f]);
      for (; path >= 1; path = uniform ? path >>> 2 : path >>> 1) { const id = root * FACE_STRIDE + path + (uniform && path > 1 ? 2 ** 28 : 0); if (wanted.has(id)) { const l = covered.get(id); if (l) l.push(f); else covered.set(id, [f]); break; } }
    }
    const share = (f) => { const d = decodeFaceId(from.faceId[f]); return 2 ** -(d.depth * (d.uniform ? 2 : 1)); };
    for (const [k, a] of Object.entries(face)) {
      check(a, from.faceId.length, k);
      const data = a.mode === 'average' ? new Float64Array(a.itemSize * nF) : new a.data.constructor(a.itemSize * nF);
      for (let f = 0; f < nF; f++) {
        const rel = map.faces.relation[f], B = to.cornerBary, i = 9 * f;
        const src = rel === 2 ? covered.get(to.faceId[f]) : [rel === 3 ? find(to.faceRoot[f], (B[i + 1] + B[i + 4] + B[i + 7]) / 3, (B[i + 2] + B[i + 5] + B[i + 8]) / 3).face : index.get(map.faces.ancestor[f])];
        for (let c = 0; c < a.itemSize; c++) {
          const at = (g) => a.data[a.itemSize * g + c];
          let val = at(src[0]);
          if (src.length > 1 && a.mode === 'average') { let s = 0, w = 0; for (const g of src) { s += share(g) * at(g); w += share(g); } val = s / w; }
          else if (src.length > 1) { const tally = new Map(); for (const g of src) tally.set(at(g), (tally.get(at(g)) ?? 0) + share(g)); val = [...tally].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0]; }
          data[a.itemSize * f + c] = val;
        }
      }
      out.face[k] = { itemSize: a.itemSize, data };
    }
  }
  return out;
}
