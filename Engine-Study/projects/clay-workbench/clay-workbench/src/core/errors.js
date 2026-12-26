import { D, canonicalAnchor } from './anchors.js';
import { topologyOf } from './topology.js';
import { evaluatorFrom } from './refine.js';
import { projector } from './view.js';

const DEG = 180 / Math.PI;
const newStore = () => ({ S: new Float64Array(3), N: new Float64Array(3), P: new Float64Array(3), n: new Float64Array(3), h: new Float64Array(1) });

// Measured error of a finished mesh against the true surface: distance from the facet plane of true-surface samples
// at the three edge midpoints and near the centroid, written to mesh.faceError. With the forest that made the mesh,
// midpoint samples are reused instead of evaluated again.
export function measureFaceError(mesh, evaluator, forest = null, camera = null) {
  const F = mesh.faceId.length, P = mesh.positions, I = mesh.indices, CB = mesh.cornerBary;
  if (!mesh.faceError || mesh.faceError.length !== F) mesh.faceError = new Float64Array(F);
  const s = newStore(), can = [0, 0, 0, 0], topo = evaluator.topology ?? forest?.topo;
  const pr = camera ? projector(camera) : null;
  let max = 0, at = -1, maxN = 0, atN = -1, maxPx = 0;
  for (let f = 0; f < F; f++) {
    const a = 3 * I[3 * f], b = 3 * I[3 * f + 1], c = 3 * I[3 * f + 2];
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    let dev = 0, cos = 1;
    for (let k = 0; k < 4; k++) {
      let Q = s.P, M = s.n, o = 0;
      const i = 9 * f + 3 * k, j = 9 * f + 3 * ((k + 1) % 3);
      if (k < 3 && forest) {
        const m = forest.eMid[forest.lE[3 * f + k]];
        if (m < 0) continue; // anchor grid exhausted here
        Q = forest.store.P; M = forest.store.n; o = 3 * m;
      } else {
        let b0, b1, b2;
        if (k < 3) {
          if (((CB[i] + CB[j]) | (CB[i + 1] + CB[j + 1]) | (CB[i + 2] + CB[j + 2])) & 1) continue;
          b0 = (CB[i] + CB[j]) / 2; b1 = (CB[i + 1] + CB[j + 1]) / 2; b2 = (CB[i + 2] + CB[j + 2]) / 2;
        } else {
          b0 = Math.round((CB[9 * f] + CB[9 * f + 3] + CB[9 * f + 6]) / 3); b1 = Math.round((CB[9 * f + 1] + CB[9 * f + 4] + CB[9 * f + 7]) / 3); b2 = D - b0 - b1;
        }
        canonicalAnchor(topo, mesh.faceRoot[f], b0, b1, b2, can);
        evaluator.evalPoint(can[0], can[1], can[2], can[3], s, 0);
      }
      const d = Math.abs((Q[o] - P[a]) * nx + (Q[o + 1] - P[a + 1]) * ny + (Q[o + 2] - P[a + 2]) * nz);
      if (d > dev) dev = d;
      const q = M[o] * nx + M[o + 1] * ny + M[o + 2] * nz;
      if (q < cos) cos = q;
    }
    mesh.faceError[f] = dev;
    if (dev > max) { max = dev; at = f; }
    if (pr) { const px = dev * Math.max(pr.pxPerUnit(P[a], P[a + 1], P[a + 2]), pr.pxPerUnit(P[b], P[b + 1], P[b + 2]), pr.pxPerUnit(P[c], P[c + 1], P[c + 2])); if (px > maxPx) maxPx = px; }
    const ang = Math.acos(Math.max(-1, Math.min(1, cos))) * DEG;
    if (ang > maxN) { maxN = ang; atN = f; }
  }
  const sorted = Float64Array.from(mesh.faceError).sort();
  return {
    max, p95: F ? sorted[Math.min(F - 1, Math.floor(0.95 * F))] : 0, maxNormalDeg: maxN, maxPx: pr ? maxPx : null, samples: 4 * F,
    witness: at < 0 ? null : { faceId: mesh.faceId[at], triangle: at }, normalWitness: atN < 0 ? null : { faceId: mesh.faceId[atN], triangle: atN },
  };
}

// Brush-independent: error of any mesh built on this topology against evaluate(anchor) -> { p, n }.
export function estimateError({ topology, mesh, evaluate }) {
  const copy = { ...mesh, faceError: new Float64Array(mesh.faceId.length) };
  const ev = evaluatorFrom(evaluate);
  ev.topology = topologyOf(topology);
  return { ...measureFaceError(copy, ev), faceError: copy.faceError };
}
