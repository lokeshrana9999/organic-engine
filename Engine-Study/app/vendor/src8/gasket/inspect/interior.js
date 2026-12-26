// Interpenetration that leaves no local trace: sealing faces that have moved
// past each other, and components lying wholly inside other material.
import { castRay } from './bvh.js';
import { closestOnTriangle } from './distance.js';
import { SIDE } from './pairs.js';

const ANY = 255;

/** Representative interior point of a triangle, off its symmetry lines so rays rarely run along edges. */
function probe(mesh, t) {
  const { P, idx } = mesh, a = P[idx[3 * t]], b = P[idx[3 * t + 1]], c = P[idx[3 * t + 2]];
  return [0, 1, 2].map((k) => 0.3371 * a[k] + 0.3287 * b[k] + 0.3342 * c[k]);
}

/**
 * Local gap for each sealing triangle that is not fully in contact: distance to
 * the opposing sealing surface along the closing direction (null when nothing
 * lies opposite). Also finds faces that lie beyond the opposing face: moving
 * into the material of A, the first surface met is the front of B, so the
 * stretch in between belongs to both materials.
 */
export function measureGaps({ mesh, bvh, side, frame, covered, D }) {
  const gap = new Float64Array(mesh.nt).fill(NaN);
  const passed = [];
  const all = new Uint8Array(mesh.nt).fill(ANY), hit = { tri: -1, distance: null };
  for (let t = 0; t < mesh.nt; t++) {
    const own = side[t] & (SIDE.A | SIDE.B);
    if (!own || mesh.axisSign[t] === 0) continue;
    if (covered[t]) { gap[t] = 0; continue; }
    const x = probe(mesh, t), n = frame.normalAt(x), other = own === SIDE.A ? SIDE.B : SIDE.A;
    const out = own === SIDE.A ? -1 : 1; // from this side towards the opposing one
    const front = [out * n[0], out * n[1], out * n[2]];
    const facing = mesh.normal[3 * t] * front[0] + mesh.normal[3 * t + 1] * front[1] + mesh.normal[3 * t + 2] * front[2];
    if (castRay(bvh, mesh, x, front, 0, Infinity, side, other, hit)) gap[t] = hit.distance;
    if (facing < 0.2) continue;
    const back = [-front[0], -front[1], -front[2]];
    if (!castRay(bvh, mesh, x, back, 0, D, all, ANY, hit)) continue;
    // The ray leaves its own triangle at distance 0 up to rounding; that hit is not a surface ahead.
    if (hit.tri === t) { const d0 = hit.distance; if (!castRay(bvh, mesh, x, back, d0, D, all, ANY, hit)) continue; }
    const u = hit.tri;
    if (!(side[u] & other)) continue;
    const exit = mesh.normal[3 * u] * back[0] + mesh.normal[3 * u + 1] * back[1] + mesh.normal[3 * u + 2] * back[2];
    if (exit > 0.2) passed.push({ t, u, distance: hit.distance, from: x, to: x.map((v, k) => v + hit.distance * back[k]) });
  }
  return { gap, passed };
}

/** Gap at an arbitrary point of a sealing surface, by the same measure. */
export function gapAt({ mesh, bvh, side, frame }, own, x) {
  const n = frame.normalAt(x), out = own === SIDE.A ? -1 : 1, hit = { tri: -1, distance: null };
  castRay(bvh, mesh, x, [out * n[0], out * n[1], out * n[2]], 0, Infinity, side, own === SIDE.A ? SIDE.B : SIDE.A, hit);
  return hit.distance;
}

/** Generalised winding number of a set of components around p, or null when p lies on one of them. */
function winding(mesh, p, include, reach) {
  const { P, idx, nt, component } = mesh;
  let sum = 0;
  for (let t = 0; t < nt; t++) {
    if (!include[component[t]]) continue;
    const A = P[idx[3 * t]], B = P[idx[3 * t + 1]], C = P[idx[3 * t + 2]];
    const ax = A[0] - p[0], ay = A[1] - p[1], az = A[2] - p[2], bx = B[0] - p[0], by = B[1] - p[1], bz = B[2] - p[2], cx = C[0] - p[0], cy = C[1] - p[1], cz = C[2] - p[2];
    const la = Math.sqrt(ax * ax + ay * ay + az * az), lb = Math.sqrt(bx * bx + by * by + bz * bz), lc = Math.sqrt(cx * cx + cy * cy + cz * cz);
    const det = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const den = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    const half = Math.atan2(det, den);
    // Only a triangle seen under a wide angle can contain p.
    if (Math.abs(half) > 1 || (half === 0 && den <= 0)) { const c = closestOnTriangle(p, A, B, C); if (Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) <= reach) return null; }
    sum += half;
  }
  return sum / (2 * Math.PI);
}

/** Components inside the material of others. Returns { enclosed: [{ t, host, point }], unchecked, uncheckedParts }, the last as first triangles. */
export function findEnclosed(mesh, reach, limit = 200) {
  const n = mesh.components, result = { enclosed: [], unchecked: 0, uncheckedParts: [] };
  if (n < 2) return result;
  const { component, nt, boxes, P, idx } = mesh;
  const box = new Float64Array(6 * n), closed = new Uint8Array(n).fill(1), volume = new Float64Array(n), first = new Int32Array(n).fill(-1);
  for (let c = 0; c < n; c++) for (let k = 0; k < 3; k++) { box[6 * c + k] = Infinity; box[6 * c + 3 + k] = -Infinity; }
  for (let t = 0; t < nt; t++) {
    const c = component[t];
    if (first[c] < 0) first[c] = t;
    for (let k = 0; k < 3; k++) { box[6 * c + k] = Math.min(box[6 * c + k], boxes[6 * t + k]); box[6 * c + 3 + k] = Math.max(box[6 * c + 3 + k], boxes[6 * t + 3 + k]); }
    for (let k = 0; k < 3; k++) if (mesh.edgeKind[mesh.triEdge[3 * t + k]] !== 0) closed[c] = 0;
    const o = P[idx[3 * first[c]]], A = P[idx[3 * t]], B = P[idx[3 * t + 1]], C = P[idx[3 * t + 2]];
    const ax = A[0] - o[0], ay = A[1] - o[1], az = A[2] - o[2], bx = B[0] - o[0], by = B[1] - o[1], bz = B[2] - o[2], cx = C[0] - o[0], cy = C[1] - o[1], cz = C[2] - o[2];
    volume[c] += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  let budget = limit, openBudget = 2 * limit;
  function surrounded(c) {
    const include = new Uint8Array(n), own = [];
    for (let d = 0; d < n; d++) include[d] = d !== c && !closed[d] ? 1 : 0;
    for (let t = first[c]; t < nt; t++) if (component[t] === c) own.push(t);
    // Spread over the component. When every sample lies on another surface, as with
    // two sheets in full contact, the contacts judge it and not this test.
    const samples = Math.min(own.length, 48);
    for (let k = 0; k < samples; k++) {
      if (openBudget-- <= 0) return true;
      const w = winding(mesh, probe(mesh, own[Math.floor((k * own.length) / samples)]), include, reach);
      if (w !== null) return w > 0.75;
    }
    return false;
  }
  for (let c = 0; c < n; c++) {
    let host = -1, open = -1; // possible hosts: a closed one, and one with holes in its mesh
    for (let d = 0; d < n; d++) {
      if (d === c || (closed[d] ? host : open) >= 0) continue;
      let within = true;
      for (let k = 0; k < 3; k++) if (box[6 * c + k] < box[6 * d + k] || box[6 * c + 3 + k] > box[6 * d + 3 + k]) within = false;
      if (within) { if (closed[d]) host = d; else open = d; }
    }
    // A mesh with holes has no certain inside, but a part it surrounds on most sides is not certainly outside.
    if (open >= 0 && surrounded(c)) { result.unchecked++; result.uncheckedParts.push(first[c]); }
    if (host < 0) continue;
    if (budget <= 0) { result.unchecked++; result.uncheckedParts.push(first[c]); continue; }
    const include = new Uint8Array(n);
    for (let d = 0; d < n; d++) include[d] = d !== c && closed[d] ? 1 : 0;
    // A point on another surface says nothing, so walk on to the next triangle.
    // A component lying on other surfaces altogether is judged by its contacts.
    let verdict = null, skipped = false;
    for (let t = first[c]; t < nt && verdict === null; t++) {
      if (component[t] !== c) continue;
      if (budget-- <= 0) { skipped = true; break; }
      const x = probe(mesh, t), w = winding(mesh, x, include, reach);
      if (w === null) continue;
      const r = Math.round(w);
      if (Math.abs(w - r) > 0.05) { skipped = true; continue; }
      // An inward-facing closed component is the wall of a cavity and belongs inside material.
      const cavity = closed[c] === 1 && volume[c] < 0;
      verdict = cavity ? r > 1 : r >= 1;
      if (verdict) result.enclosed.push({ t, host: first[host], point: x });
    }
    if (verdict === null && skipped) { result.unchecked++; result.uncheckedParts.push(first[c]); }
  }
  return result;
}
