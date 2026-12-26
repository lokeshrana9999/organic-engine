// Depth-buffered raster at the stated camera, outline distance and per-pixel shading.
import { sub, dot, cross, unit, stats, quantile } from './mesh.mjs';

export function view(cam, ss = 1) {
  const w = cam.width * ss, h = cam.height * ss, f = unit(sub(cam.target, cam.position)), r = unit(cross(f, cam.up)), u = cross(r, f);
  const k = cam.type === 'orthographic' ? h / cam.orthoHeight : h / 2 / Math.tan(cam.fovY * Math.PI / 360);
  return { w, h, project(x, y, z) { const d = [x - cam.position[0], y - cam.position[1], z - cam.position[2]], a = dot(d, r), b = dot(d, u), c = dot(d, f), s = cam.type === 'orthographic' ? k : k / c; return [w / 2 + a * s, h / 2 - b * s, c]; } };
}
// label(f) >= 1. attr: optional per-vertex vec3 interpolated perspective-correct.
export function raster(mesh, cam, { label = () => 1, ss = 2, attr = null } = {}) {
  const vw = view(cam, ss), { w, h } = vw, { positions: P, indices: I } = mesh, V = P.length / 3, persp = cam.type !== 'orthographic';
  const X = new Float64Array(V), Y = new Float64Array(V), Z = new Float64Array(V); let clipped = 0;
  for (let i = 0; i < V; i++) { const q = vw.project(P[3 * i], P[3 * i + 1], P[3 * i + 2]); X[i] = q[0]; Y[i] = q[1]; Z[i] = q[2]; }
  const id = new Int32Array(w * h), tri = new Int32Array(w * h).fill(-1), depth = new Float32Array(w * h).fill(Infinity), out = attr ? new Float32Array(3 * w * h) : null;
  for (let f = 0; f < I.length / 3; f++) {
    const a = I[3 * f], b = I[3 * f + 1], c = I[3 * f + 2];
    if (persp && (Z[a] <= 1e-6 || Z[b] <= 1e-6 || Z[c] <= 1e-6)) { clipped++; continue; }
    const area = (X[b] - X[a]) * (Y[c] - Y[a]) - (X[c] - X[a]) * (Y[b] - Y[a]); if (area === 0) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5));
    const L = label(f);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const A = ((X[b] - px) * (Y[c] - py) - (X[c] - px) * (Y[b] - py)) / area, B = ((X[c] - px) * (Y[a] - py) - (X[a] - px) * (Y[c] - py)) / area, C = 1 - A - B;
      if (A < 0 || B < 0 || C < 0) continue;
      const z = persp ? 1 / (A / Z[a] + B / Z[b] + C / Z[c]) : A * Z[a] + B * Z[b] + C * Z[c], q = y * w + x;
      if (z < depth[q]) {
        depth[q] = z; id[q] = L; tri[q] = f;
        if (out) for (let j = 0; j < 3; j++) out[3 * q + j] = persp ? z * (A * attr[3 * a + j] / Z[a] + B * attr[3 * b + j] / Z[b] + C * attr[3 * c + j] / Z[c]) : A * attr[3 * a + j] + B * attr[3 * b + j] + C * attr[3 * c + j];
      }
    }
  }
  return { w, h, ss, id, tri, depth, attr: out, clipped };
}
function outline(R) {
  const p = [], { w, h, id } = R;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = y * w + x; if (x + 1 < w && id[q] !== id[q + 1]) p.push(x + 1, y + 0.5); if (y + 1 < h && id[q] !== id[q + w]) p.push(x + 0.5, y + 1); }
  return p;
}
function toward(A, B, ss) {
  const cell = 8 * ss, g = new Map(); for (let i = 0; i < B.length; i += 2) { const k = Math.floor(B[i] / cell) * 65536 + Math.floor(B[i + 1] / cell); if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
  const d = []; let worst = -1, w = null;
  for (let i = 0; i < A.length; i += 2) {
    const ci = Math.floor(A[i] / cell), cj = Math.floor(A[i + 1] / cell); let best = Infinity;
    for (let r = 0; r < 60 && best > (r - 1) * cell; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.max(Math.abs(a), Math.abs(b)) === r) for (const j of g.get((ci + a) * 65536 + cj + b) ?? []) best = Math.min(best, Math.hypot(A[i] - B[j], A[i + 1] - B[j + 1]));
    d.push(best / ss); if (best > worst) { worst = best; w = { xPx: A[i] / ss, yPx: A[i + 1] / ss }; }
  }
  return { d, w };
}
// Outlines between differing labels. Occluding contours inside one label are not seen; callers pass finer labels if needed.
export function silhouette(R0, R1) {
  const a = outline(R0), b = outline(R1), p = toward(b, a, R0.ss), q = toward(a, b, R0.ss); let changed = 0;
  for (let i = 0; i < R0.id.length; i++) if (R0.id[i] !== R1.id[i]) changed++;
  const sp = stats(p.d), sq = stats(q.d);
  return { maxPx: Math.max(sp.max ?? 0, sq.max ?? 0), p95Px: Math.max(sp.p95 ?? 0, sq.p95 ?? 0), testToRefMax: sp.max, refToTestMax: sq.max, witness: (sp.max ?? 0) >= (sq.max ?? 0) ? p.w : q.w, changedFraction: changed / R0.id.length, outlineSamples: sp.n + sq.n, resolutionPx: 1 / R0.ss };
}
// Lambert difference where both images see the same label; mask restricts to pixels of interest.
export function shadingDifference(R0, R1, light, mask) {
  const l = unit(light), d = []; let worst = -1, w = null, lo = Infinity, hi = -Infinity;
  const I = (R, q) => { const n = unit([R.attr[3 * q], R.attr[3 * q + 1], R.attr[3 * q + 2]]); return Math.max(0, dot(n, l)); };
  for (let q = 0; q < R0.id.length; q++) {
    if (!R0.id[q] || R0.id[q] !== R1.id[q] || (mask && !mask(q))) continue;
    const a = I(R0, q), b = I(R1, q), e = Math.abs(a - b); lo = Math.min(lo, a); hi = Math.max(hi, a); d.push(e);
    if (e > worst) { worst = e; w = { xPx: (q % R0.w) / R0.ss, yPx: Math.floor(q / R0.w) / R0.ss, ref: a, test: b }; }
  }
  return { ...stats(d), referenceRange: [lo, hi], witness: w };
}
