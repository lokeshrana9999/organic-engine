import { checkMesh, checkLabels } from './mesh.js';
import { cameraBasis } from './camera.js';

/** Id stored where nothing is drawn. Labels must therefore be >= 0. */
export const BACKGROUND = -1;

/**
 * Z-buffered software raster of a per-face label image; both facings are drawn, the nearest surface wins.
 * options: labels (per-face array; default mesh.faceComponent, else all 0), supersample (default 1).
 * Returns {width, height, scale, id: Int32Array, depth: Float32Array, clippedTriangles, drawnTriangles}. width and
 * height count samples (camera size x scale); sample (i,j) sits at pixel ((i+0.5)/scale, (j+0.5)/scale). depth is
 * distance along the view direction in du, Infinity on background.
 *
 * Coverage is by sample point: anything thinner than 1/scale px can fall between samples. Triangles sharing an edge
 * cover each sample exactly once. Exactly equal depths resolve to the lower label.
 */
export function renderIds(mesh, camera, { labels = null, supersample = 1 } = {}) {
  checkMesh(mesh, 'renderIds');
  const lab = checkLabels(labels ?? mesh.faceComponent, mesh.indices.length / 3, 'renderIds');
  if (!(Number.isInteger(supersample) && supersample >= 1)) throw new RangeError('renderIds: supersample must be a positive integer');
  const basis = cameraBasis(camera), W = Math.round(basis.width * supersample), H = Math.round(basis.height * supersample);
  const id = new Int32Array(W * H), depth = new Float32Array(W * H);
  const stats = rasterize(mesh, basis, lab, supersample, W, H, id, depth);
  const n = W * H;
  if (basis.ortho) for (let i = 0; i < n; i++) depth[i] = -depth[i];
  else for (let i = 0; i < n; i++) depth[i] = depth[i] === -Infinity ? Infinity : 1 / depth[i];
  return { width: W, height: H, scale: supersample, id, depth, ...stats };
}

/**
 * Core raster into caller buffers. `near` holds "nearness": 1/depth in perspective (linear in screen space) and
 * -depth in orthographic; larger is closer and -Infinity is empty.
 */
export function rasterize(mesh, basis, labels, ss, W, H, id, near) {
  const { positions: P, indices: I } = mesh, V = P.length / 3, F = I.length / 3;
  id.fill(BACKGROUND, 0, W * H); near.fill(-Infinity, 0, W * H);
  const { eye, right: r, up: u, forward: f, ortho, near: zn } = basis, s = basis.pxPerUnit * ss, cx = W / 2, cy = H / 2;
  const vx = new Float64Array(V), vy = new Float64Array(V), vz = new Float64Array(V);
  const sx = new Float64Array(V), sy = new Float64Array(V), sq = new Float64Array(V);
  for (let v = 0, o = 0; v < V; v++, o += 3) {
    const x = P[o] - eye[0], y = P[o + 1] - eye[1], z = P[o + 2] - eye[2];
    const a = x * r[0] + y * r[1] + z * r[2], b = x * u[0] + y * u[1] + z * u[2], c = x * f[0] + y * f[1] + z * f[2];
    vx[v] = a; vy[v] = b; vz[v] = c;
    const k = ortho ? s : s / c;
    sx[v] = cx + a * k; sy[v] = cy - b * k; sq[v] = ortho ? -c : 1 / c;
  }

  // Scanlines rather than per-pixel edge tests: each edge's crossing is computed from endpoints in a fixed (y, x)
  // order, so two triangles sharing an edge get the identical crossing and meet without a gap or an overlap.
  const tri = (x0, y0, q0, x1, y1, q1, x2, y2, q2, label) => {
    let t;
    if (y1 < y0 || (y1 === y0 && x1 < x0)) { t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; t = q0; q0 = q1; q1 = t; }
    if (y2 < y1 || (y2 === y1 && x2 < x1)) {
      t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; t = q1; q1 = q2; q2 = t;
      if (y1 < y0 || (y1 === y0 && x1 < x0)) { t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t; t = q0; q0 = q1; q1 = t; }
    }
    let j0 = Math.ceil(y0 - 0.5), j1 = Math.ceil(y2 - 0.5);
    if (j0 < 0) j0 = 0;
    if (j1 > H) j1 = H;
    if (!(j0 < j1)) return;
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (det === 0) return;
    const gx = ((q1 - q0) * (y2 - y0) - (q2 - q0) * (y1 - y0)) / det, gy = ((q2 - q0) * (x1 - x0) - (q1 - q0) * (x2 - x0)) / det;
    // Slivers have huge depth gradients; the clamp keeps them within their own corners' depth range.
    const qlo = Math.min(q0, q1, q2), qhi = Math.max(q0, q1, q2);
    const k02 = (x2 - x0) / (y2 - y0), k01 = y1 > y0 ? (x1 - x0) / (y1 - y0) : 0, k12 = y2 > y1 ? (x2 - x1) / (y2 - y1) : 0;
    for (let j = j0; j < j1; j++) {
      const yc = j + 0.5, xa = x0 + (yc - y0) * k02, xb = yc < y1 ? x0 + (yc - y0) * k01 : x1 + (yc - y1) * k12;
      let i0 = Math.ceil((xa < xb ? xa : xb) - 0.5), i1 = Math.ceil((xa < xb ? xb : xa) - 0.5);
      if (i0 < 0) i0 = 0;
      if (i1 > W) i1 = W;
      const qr = q0 + (yc - y0) * gy + (0.5 - x0) * gx;
      for (let i = i0, o = j * W + i0; i < i1; i++, o++) {
        let q = qr + i * gx;
        if (q < qlo) q = qlo; else if (q > qhi) q = qhi;
        q = Math.fround(q);
        const w = near[o];
        if (q > w || (q === w && label < id[o])) { near[o] = q; id[o] = label; }
      }
    }
  };

  let clippedTriangles = 0, drawnTriangles = 0;
  const cX = new Float64Array(4), cY = new Float64Array(4), cQ = new Float64Array(4);
  for (let t = 0, o = 0; t < F; t++, o += 3) {
    const a = I[o], b = I[o + 1], c = I[o + 2], label = labels ? labels[t] : 0;
    if (label < 0) throw new RangeError(`renderIds: negative label ${label} on face ${t}`);
    const ia = vz[a] >= zn, ib = vz[b] >= zn, ic = vz[c] >= zn;
    if (ia && ib && ic) {
      drawnTriangles++;
      tri(sx[a], sy[a], sq[a], sx[b], sy[b], sq[b], sx[c], sy[c], sq[c], label);
      continue;
    }
    if (!ia && !ib && !ic) { clippedTriangles++; continue; }
    // Clip against the near plane in view space, always cutting from the far end so shared edges cut identically.
    clippedTriangles++; drawnTriangles++;
    let n = 0;
    const V3 = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const p = V3[k], q = V3[(k + 1) % 3], pin = vz[p] >= zn, qin = vz[q] >= zn;
      if (pin) { cX[n] = sx[p]; cY[n] = sy[p]; cQ[n++] = sq[p]; }
      if (pin !== qin) {
        const i = pin ? p : q, e = pin ? q : p, w = (vz[i] - zn) / (vz[i] - vz[e]), g = ortho ? s : s / zn;
        cX[n] = cx + (vx[i] + (vx[e] - vx[i]) * w) * g;
        cY[n] = cy - (vy[i] + (vy[e] - vy[i]) * w) * g;
        cQ[n++] = ortho ? -zn : 1 / zn;
      }
    }
    for (let k = 2; k < n; k++) tri(cX[0], cY[0], cQ[0], cX[k - 1], cY[k - 1], cQ[k - 1], cX[k], cY[k], cQ[k], label);
  }
  return { clippedTriangles, drawnTriangles };
}
