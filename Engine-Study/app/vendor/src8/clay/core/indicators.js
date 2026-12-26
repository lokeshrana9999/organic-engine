import { projector } from './view.js';
import { canonicalAnchor } from './anchors.js';
import { topologyOf } from './topology.js';

export const DEFAULT_TOLERANCES = { geomTol: 1e-5, normalDeg: 2, silhouettePx: 1, camera: null };

const DEG = 180 / Math.PI;

// Four separate indicators for one leaf, from true-surface samples at its corners and edge midpoints.
//   deviation   du   largest distance of a true midpoint from the facet plane (measured curvature / sagitta)
//   normalDeg   deg  largest angle between the facet and the true normals at its corners and midpoints
//   silhouette  px   deviation projected on screen, counted only where the facet can be near a contour
//   length      du   longest rest edge (compare with a size field for the feature-wavelength ratio)
const res = { deviation: 0, normalDeg: 0, silhouette: 0, length: 0 };
export function leafIndicators(forest, f, tol) {
  const V = forest.lV;
  const a = 3 * V[3 * f], b = 3 * V[3 * f + 1], c = 3 * V[3 * f + 2];
  const m0 = forest.midpoint(f, 0), m1 = forest.midpoint(f, 1), m2 = forest.midpoint(f, 2);
  const PP = forest.store.P, NN = forest.store.n; // read after midpoint(), which may reallocate the store
  const ux = PP[b] - PP[a], uy = PP[b + 1] - PP[a + 1], uz = PP[b + 2] - PP[a + 2], vx = PP[c] - PP[a], vy = PP[c + 1] - PP[a + 1], vz = PP[c + 2] - PP[a + 2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  nx /= l; ny /= l; nz /= l;
  let dev = 0, cos = 1;
  for (let k = 0; k < 6; k++) {
    const v = k < 3 ? V[3 * f + k] : k === 3 ? m0 : k === 4 ? m1 : m2;
    if (v < 0) continue;
    const o = 3 * v;
    if (k > 2) { const d = Math.abs((PP[o] - PP[a]) * nx + (PP[o + 1] - PP[a + 1]) * ny + (PP[o + 2] - PP[a + 2]) * nz); if (d > dev) dev = d; }
    const q = NN[o] * nx + NN[o + 1] * ny + NN[o + 2] * nz; if (q < cos) cos = q;
  }
  const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
  res.deviation = dev; res.normalDeg = ang * DEG; res.length = forest.longest(f); res.silhouette = 0;
  if (tol.camera) {
    const pr = tol._proj ?? (tol._proj = projector(tol.camera));
    const cx = (PP[a] + PP[b] + PP[c]) / 3, cy = (PP[a + 1] + PP[b + 1] + PP[c + 1]) / 3, cz = (PP[a + 2] + PP[b + 2] + PP[c + 2]) / 3;
    const s = pr.pxPerUnit(cx, cy, cz), w = Math.abs(pr.cosView(cx, cy, cz, nx, ny, nz));
    // the facet can carry a contour only if the view direction is within its normal spread of the tangent plane
    if (w < Math.sin(Math.min(ang + 0.05, Math.PI / 2))) res.silhouette = dev * s;
  }
  return res;
}

// Largest normalised ratio; <= 1 means every tolerance is met. Normal variation is first order in edge length and
// deviation second order, so it enters squared to rank the two consistently.
export function combineIndicators(r, tol) {
  const nrm = r.normalDeg / tol.normalDeg;
  return Math.max(r.deviation / tol.geomTol, nrm * nrm, r.silhouette / tol.silhouettePx);
}

/**
 * Brush-independent error indicators for every face of a mesh, kept separate so callers can weigh them themselves.
 *   evaluate(anchor) -> { p, n }   true surface;   sizeField(anchor, p) -> wanted edge length (optional)
 * Returns { deviation (du), normalDeg (deg), silhouettePx (px, 0 without a camera), length (du), featureRatio, combined }.
 */
export function errorIndicators({ topology, mesh, evaluate, sizeField = null, camera = null, tolerances = {} }) {
  const topo = topologyOf(topology), nV = mesh.anchorId.length, nF = mesh.faceId.length, tol = { ...DEFAULT_TOLERANCES, ...tolerances, camera };
  const S = { P: new Float64Array(3 * (nV + 3)), n: new Float64Array(3 * (nV + 3)) }, need = new Float64Array(nV + 3).fill(Infinity), can = [0, 0, 0, 0];
  const put = (i, face, b0, b1, b2) => {
    const c = canonicalAnchor(topo, face, b0, b1, b2, can), a = { face: c[0], bary: [c[1], c[2], c[3]] }, r = evaluate(a);
    for (let k = 0; k < 3; k++) { S.P[3 * i + k] = r.p[k]; S.n[3 * i + k] = r.n[k]; }
    if (sizeField) need[i] = sizeField(a, r.p);
  };
  for (let v = 0; v < nV; v++) put(v, mesh.anchorFace[v], mesh.anchorBary[3 * v], mesh.anchorBary[3 * v + 1], mesh.anchorBary[3 * v + 2]);
  const out = { deviation: new Float64Array(nF), normalDeg: new Float64Array(nF), silhouettePx: new Float64Array(nF), length: new Float64Array(nF), featureRatio: new Float64Array(nF), combined: new Float64Array(nF) };
  const R = mesh.rest ?? mesh.positions, I = mesh.indices, B = mesh.cornerBary;
  const view = {
    store: S, lV: I,
    midpoint(f, k) {
      const i = 9 * f + 3 * k, j = 9 * f + 3 * ((k + 1) % 3), b = [B[i] + B[j], B[i + 1] + B[j + 1], B[i + 2] + B[j + 2]];
      if ((b[0] | b[1] | b[2]) & 1) return -1;
      put(nV + k, mesh.faceRoot[f], b[0] / 2, b[1] / 2, b[2] / 2);
      return nV + k;
    },
    longest(f) { let m = 0; for (let k = 0; k < 3; k++) { const a = 3 * I[3 * f + k], b = 3 * I[3 * f + ((k + 1) % 3)]; m = Math.max(m, Math.hypot(R[a] - R[b], R[a + 1] - R[b + 1], R[a + 2] - R[b + 2])); } return m; },
  };
  for (let f = 0; f < nF; f++) {
    const r = leafIndicators(view, f, tol);
    out.deviation[f] = r.deviation; out.normalDeg[f] = r.normalDeg; out.silhouettePx[f] = r.silhouette; out.length[f] = r.length;
    out.featureRatio[f] = r.length / Math.min(need[I[3 * f]], need[I[3 * f + 1]], need[I[3 * f + 2]], need[nV], need[nV + 1], need[nV + 2]);
    out.combined[f] = Math.max(combineIndicators(r, tol), out.featureRatio[f]);
  }
  return out;
}
