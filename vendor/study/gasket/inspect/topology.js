// Adjacency, components and per-triangle geometry, recomputed from the raw
// triangle list. Nothing here trusts declared loops, names or provenance.
import { orient2d } from './predicates.js';
import { triangleBoxes } from './bvh.js';

/** Bitwise-equal positions get one shared id. Vertices stay separate: this is a lookup, not a weld. */
function positionIds(positions, nv) {
  const size = 1 << Math.ceil(Math.log2(nv * 2 + 2));
  const table = new Int32Array(size).fill(-1);
  const ids = new Int32Array(nv);
  const key = new Float64Array(3), bits = new Uint32Array(key.buffer);
  let count = 0;
  const firstVertex = [];
  for (let v = 0; v < nv; v++) {
    // Adding 0 turns -0 into 0.
    key[0] = positions[3 * v] + 0; key[1] = positions[3 * v + 1] + 0; key[2] = positions[3 * v + 2] + 0;
    let h = 2166136261;
    for (let i = 0; i < 6; i++) { h = Math.imul(h ^ bits[i], 16777619); h ^= h >>> 15; }
    let slot = (h >>> 0) & (size - 1);
    for (;;) {
      const id = table[slot];
      if (id < 0) { table[slot] = count; ids[v] = count++; firstVertex.push(v); break; }
      const w = firstVertex[id] * 3;
      if (positions[w] === key[0] && positions[w + 1] === key[1] && positions[w + 2] === key[2]) { ids[v] = id; break; }
      slot = (slot + 1) & (size - 1);
    }
  }
  return ids;
}

export function buildMesh(snapshot) {
  const positions = snapshot.arrays.positions.data;
  const idx = snapshot.arrays.indices.data;
  const mat = snapshot.arrays.materialIds.data;
  const nv = positions.length / 3, nt = idx.length / 3;

  const P = new Array(nv);
  let extent = 0;
  for (let v = 0; v < nv; v++) P[v] = [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
  for (let i = 0; i < positions.length; i++) { const x = Math.abs(positions[i]); if (x > extent) extent = x; }
  const posId = positionIds(positions, nv);

  // Per triangle: unit normal, area, and a projection axis on which the
  // triangle is exactly non-degenerate, with its orientation there.
  const normal = new Float64Array(3 * nt), area = new Float64Array(nt);
  const axis = new Uint8Array(nt), axisSign = new Int8Array(nt);
  const degenerate = [];
  for (let t = 0; t < nt; t++) {
    const a = P[idx[3 * t]], b = P[idx[3 * t + 1]], c = P[idx[3 * t + 2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z);
    area[t] = len / 2;
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    const main = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const s = orient2d(a, b, c, (main + k) % 3);
      if (s !== 0) { axis[t] = (main + k) % 3; axisSign[t] = s; break; }
    }
    // A non-zero exact sign with a zero float normal is just as unusable.
    if (axisSign[t] === 0 || !(len > 0) || !Number.isFinite(len)) { axisSign[t] = 0; degenerate.push(t); continue; }
    normal[3 * t] = x / len; normal[3 * t + 1] = y / len; normal[3 * t + 2] = z / len;
  }

  // Edges. triEdge[3t+k] joins corner k to corner k+1.
  const edgeOf = new Map();
  const triEdge = new Int32Array(3 * nt);
  const edgeVertices = [];
  let edges = 0;
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = idx[3 * t + k], b = idx[3 * t + ((k + 1) % 3)];
    const key = a < b ? a * nv + b : b * nv + a;
    let e = edgeOf.get(key);
    if (e === undefined) { e = edges++; edgeOf.set(key, e); edgeVertices.push(Math.min(a, b), Math.max(a, b)); }
    triEdge[3 * t + k] = e;
  }
  const edgeStart = new Int32Array(edges + 1);
  for (let i = 0; i < triEdge.length; i++) edgeStart[triEdge[i] + 1]++;
  for (let e = 0; e < edges; e++) edgeStart[e + 1] += edgeStart[e];
  const cursor = edgeStart.slice(0, edges);
  const edgeSlots = new Int32Array(3 * nt); // slot = 3 * triangle + local edge
  for (let i = 0; i < triEdge.length; i++) edgeSlots[cursor[triEdge[i]]++] = i;

  const vertStart = new Int32Array(nv + 1);
  for (let i = 0; i < idx.length; i++) vertStart[idx[i] + 1]++;
  for (let v = 0; v < nv; v++) vertStart[v + 1] += vertStart[v];
  const vcursor = vertStart.slice(0, nv);
  const vertTris = new Int32Array(3 * nt);
  for (let i = 0; i < idx.length; i++) vertTris[vcursor[idx[i]]++] = (i / 3) | 0;

  // Edge census. edgeKind: 0 clean interior, 1 boundary, 2 non-manifold, 3 inconsistent winding.
  const edgeKind = new Uint8Array(edges);
  let boundaryEdges = 0, nonManifoldEdges = 0, inconsistentEdges = 0;
  for (let e = 0; e < edges; e++) {
    const n = edgeStart[e + 1] - edgeStart[e];
    if (n === 1) { boundaryEdges++; edgeKind[e] = 1; }
    else if (n > 2) { nonManifoldEdges++; edgeKind[e] = 2; }
    else if (idx[edgeSlots[edgeStart[e]]] === idx[edgeSlots[edgeStart[e] + 1]]) { inconsistentEdges++; edgeKind[e] = 3; }
  }

  const seen = new Map();
  let duplicateTriangles = 0;
  for (let t = 0; t < nt; t++) {
    let k = 0;
    for (let j = 1; j < 3; j++) if (idx[3 * t + j] < idx[3 * t + k]) k = j;
    // Smallest corner opposite its edge: unique per vertex set.
    const key = triEdge[3 * t + ((k + 1) % 3)] * nv + idx[3 * t + k];
    if (seen.has(key)) duplicateTriangles++; else seen.set(key, t);
  }

  // Components through shared vertices.
  const parent = new Int32Array(nv);
  for (let v = 0; v < nv; v++) parent[v] = v;
  const find = (v) => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  for (let t = 0; t < nt; t++) {
    const a = find(idx[3 * t]);
    parent[find(idx[3 * t + 1])] = a;
    parent[find(idx[3 * t + 2])] = a;
  }
  const label = new Map(), component = new Int32Array(nt);
  for (let t = 0; t < nt; t++) {
    const r = find(idx[3 * t]);
    if (!label.has(r)) label.set(r, label.size);
    component[t] = label.get(r);
  }

  return {
    nv, nt, P, positions, idx, mat, posId, extent, normal, area, axis, axisSign, degenerate,
    boxes: triangleBoxes(positions, idx),
    edges, edgeOf, triEdge, edgeVertices: Int32Array.from(edgeVertices), edgeStart, edgeSlots, edgeKind, vertStart, vertTris,
    component, components: label.size, boundaryEdges, nonManifoldEdges, inconsistentEdges, duplicateTriangles,
    edgeId(a, b) { return edgeOf.get(a < b ? a * nv + b : b * nv + a) ?? -1; },
  };
}

/** Signed distance of vertex position p to the plane of triangle t (float). */
export function planeDistance(mesh, t, p) {
  const a = mesh.P[mesh.idx[3 * t]], n = mesh.normal;
  return (p[0] - a[0]) * n[3 * t] + (p[1] - a[1]) * n[3 * t + 1] + (p[2] - a[2]) * n[3 * t + 2];
}

/** 1 closed fan, 2 open fan, 0 anything else (pinched, non-manifold or inconsistent star). */
export function starKind(mesh, v, cache) {
  if (cache[v]) return cache[v] - 1;
  const { vertStart, vertTris, idx, triEdge, edgeKind, edgeStart, edgeSlots } = mesh;
  const lo = vertStart[v], n = vertStart[v + 1] - lo;
  let kind = 1, open = 0;
  for (let i = 0; i < n && kind; i++) {
    const t = vertTris[lo + i];
    for (let k = 0; k < 3; k++) {
      if (idx[3 * t + k] !== v && idx[3 * t + ((k + 1) % 3)] !== v) continue;
      const e = edgeKind[triEdge[3 * t + k]];
      if (e >= 2 || mesh.axisSign[t] === 0) kind = 0;
      if (e === 1) open++;
    }
  }
  if (kind && open !== 0 && open !== 2) kind = 0;
  if (kind) {
    // Walk across edges from one triangle; every incident triangle must be reached.
    const reached = new Set([vertTris[lo]]), stack = [vertTris[lo]];
    while (stack.length) {
      const t = stack.pop();
      for (let k = 0; k < 3; k++) {
        if (idx[3 * t + k] !== v && idx[3 * t + ((k + 1) % 3)] !== v) continue;
        const e = triEdge[3 * t + k];
        for (let q = edgeStart[e]; q < edgeStart[e + 1]; q++) {
          const u = (edgeSlots[q] / 3) | 0;
          if (!reached.has(u)) { reached.add(u); stack.push(u); }
        }
      }
    }
    if (reached.size !== n) kind = 0;
    else if (open) kind = 2;
  }
  cache[v] = kind + 1;
  return kind;
}
