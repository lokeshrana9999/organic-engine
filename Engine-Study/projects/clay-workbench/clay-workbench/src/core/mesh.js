import { D } from './anchors.js';

// Angle-weighted vertex normals from the mesh's own triangles. Accumulation is by index only: vertices that
// merely touch in space never share a normal.
export function computeNormals(positions, indices, out = new Float64Array(positions.length)) {
  out.fill(0);
  accumulateNormals(positions, indices, out, null);
  normalizeRows(out, null);
  return out;
}

export function accumulateNormals(P, I, out, faces) {
  const nF = faces ? faces.length : I.length / 3;
  for (let q = 0; q < nF; q++) {
    const t = 3 * (faces ? faces[q] : q), a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(len > 0)) continue;
    const uv = ux * vx + uy * vy + uz * vz, uu = ux * ux + uy * uy + uz * uz;
    const A = Math.atan2(len, uv), Bn = Math.atan2(len, uu - uv), C = Math.PI - A - Bn; // |cross| is the same at every corner
    const wa = A / len, wb = Bn / len, wc = C / len;
    out[a] += wa * nx; out[a + 1] += wa * ny; out[a + 2] += wa * nz;
    out[b] += wb * nx; out[b + 1] += wb * ny; out[b + 2] += wb * nz;
    out[c] += wc * nx; out[c + 1] += wc * ny; out[c + 2] += wc * nz;
  }
}

export function normalizeRows(out, rows) {
  const n = rows ? rows.length : out.length / 3;
  for (let q = 0; q < n; q++) {
    const i = 3 * (rows ? rows[q] : q);
    const l = Math.sqrt(out[i] * out[i] + out[i + 1] * out[i + 1] + out[i + 2] * out[i + 2]);
    if (l > 0) { out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  }
}

// Normals of a partly moved mesh: starts from `base` (normals of the same connectivity before the move) and redoes only
// the triangles around moved vertices, in the same order as computeNormals, so the result has identical bits.
export function updateNormals(positions, indices, base, moved) {
  const out = base.slice();
  if (!moved.length) return out;
  const nF = indices.length / 3, near = new Uint8Array(positions.length / 3), mark = new Uint8Array(near.length);
  for (const v of moved) mark[v] = 1;
  for (let f = 0; f < nF; f++) { const a = indices[3 * f], b = indices[3 * f + 1], c = indices[3 * f + 2]; if (mark[a] | mark[b] | mark[c]) near[a] = near[b] = near[c] = 1; }
  const faces = [], rows = [];
  for (let f = 0; f < nF; f++) if (near[indices[3 * f]] | near[indices[3 * f + 1]] | near[indices[3 * f + 2]]) faces.push(f);
  const acc = new Float64Array(out.length);
  accumulateNormals(positions, indices, acc, faces);
  for (let v = 0; v < near.length; v++) if (near[v]) rows.push(v);
  normalizeRows(acc, rows);
  for (const v of rows) { out[3 * v] = acc[3 * v]; out[3 * v + 1] = acc[3 * v + 1]; out[3 * v + 2] = acc[3 * v + 2]; }
  return out;
}

// Border loops and protected edges, recovered from which leaf edges lie on coarse border/protected edges.
// Coarse vertex v must be mesh vertex v (both mesh builders guarantee it).
export function traceBorders(topo, indices, cornerBary, faceRoot, nVerts) {
  const next = new Int32Array(nVerts).fill(-1);
  const prot = [];
  for (let f = 0; f < faceRoot.length; f++) {
    const root = faceRoot[f];
    for (let e = 0; e < 3; e++) {
      const i = 9 * f + 3 * e, j = 9 * f + 3 * ((e + 1) % 3);
      for (let k = 0; k < 3; k++) {
        if (cornerBary[i + k] !== 0 || cornerBary[j + k] !== 0) continue;
        // third coordinate k vanishes on root edge k+1
        const re = 3 * root + ((k + 1) % 3);
        const a = indices[3 * f + e], b = indices[3 * f + ((e + 1) % 3)];
        if (topo.adj[re] < 0) next[a] = b;
        const id = topo.edgeOf[re];
        if (topo.edgeProtected[id] && topo.edgeFace[id] === root) prot.push(a, b);
      }
    }
  }
  const boundaryLoops = topo.boundaryLoops.map((L) => {
    const vs = [], v0 = L.vertices[0];
    let v = v0;
    do { vs.push(v); v = next[v]; } while (v !== v0 && v >= 0 && vs.length <= nVerts);
    return { id: L.id, component: L.component, protected: L.protected, vertices: vs };
  });
  return { boundaryLoops, protectedEdges: Uint32Array.from(prot) };
}

export function refinedCornerUV(topo, cornerBary, faceRoot) {
  if (!topo.cornerUV) return null;
  const out = new Float64Array(6 * faceRoot.length), U = topo.cornerUV;
  for (let f = 0; f < faceRoot.length; f++) {
    const r = 6 * faceRoot[f];
    for (let c = 0; c < 3; c++) {
      const b = 9 * f + 3 * c;
      for (let k = 0; k < 2; k++) out[6 * f + 2 * c + k] = (cornerBary[b] * U[r + k] + cornerBary[b + 1] * U[r + 2 + k] + cornerBary[b + 2] * U[r + 4 + k]) / D;
    }
  }
  return out;
}

export function rootAttributes(topo, faceRoot) {
  const n = faceRoot.length;
  const faceMaterial = new Uint32Array(n), faceRegion = new Uint32Array(n), faceComponent = new Uint32Array(n);
  for (let f = 0; f < n; f++) { const r = faceRoot[f]; faceMaterial[f] = topo.material[r]; faceRegion[f] = topo.region[r]; faceComponent[f] = topo.component[r]; }
  return { faceMaterial, faceRegion, faceComponent };
}

// A picked triangle and hit weights -> coarse face and float barycentrics, by linear interpolation of corner anchors.
export function anchorFromHit(mesh, triangleIndex, weights) {
  if (!Number.isInteger(triangleIndex) || triangleIndex < 0 || triangleIndex >= mesh.faceRoot.length) throw new RangeError(`triangle ${triangleIndex} is not in the mesh`);
  if (!Array.isArray(weights) && !ArrayBuffer.isView(weights)) throw new TypeError('hit weights must be [b0,b1,b2]');
  const sum = weights[0] + weights[1] + weights[2];
  if (!(Math.abs(sum - 1) < 1e-3) || Math.min(...weights) < -1e-3) throw new RangeError('hit weights must be barycentric');
  const w = [0, 1, 2].map((c) => Math.max(0, weights[c])), s = w[0] + w[1] + w[2];
  const bary = [0, 0, 0];
  for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) bary[k] += (w[c] / s) * mesh.cornerBary[9 * triangleIndex + 3 * c + k] / D;
  const t = bary[0] + bary[1] + bary[2];
  return { face: mesh.faceRoot[triangleIndex], bary: bary.map((b) => b / t) };
}
