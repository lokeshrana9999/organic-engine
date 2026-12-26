/**
 * How well is a closed bud closed? Reads only the triangles of a snapshot; imports nothing from src/.
 *   node scripts/tip-metrics.mjs <snapshot.json> [--label name] [--out metrics.json]
 * --out stores the result under the label in that file and keeps the other entries.
 *
 * hole  vertical rays from above that miss every petal of the outer ring, inside the bud outline
 * pit   vertical rays whose first hit on any petal lies more than 3 mm below the apex, enclosed by higher surfaces
 * fold  sharpest turn between neighbouring triangles of the same face
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const STEP = 0.02; const PIT = 3;
const args = process.argv.slice(2); const file = args[0];
if (!file) { console.error('usage: node scripts/tip-metrics.mjs <snapshot.json> [--label name] [--out file]'); process.exit(2); }
const opt = (k) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : null; };
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export function tipMetrics(snap) {
  const P = snap.mesh.positions.data; const I = snap.mesh.indices.data;
  const at = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => { const l = Math.sqrt(dot(a, a)) || 1; return a.map((x) => x / l); };
  const outer = snap.petals[0].ring;

  // ---- vertical rays over a square around the apex ----
  let apex = [0, 0, -Infinity];
  for (const p of snap.petals) if (p.ring === outer) for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) if (P[3 * v + 2] > apex[2]) apex = at(v);
  let box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of snap.petals) if (p.ring === outer) for (let v = p.vertexStart; v < p.vertexStart + p.vertexCount; v++) { box[0] = Math.min(box[0], P[3 * v]); box[1] = Math.min(box[1], P[3 * v + 1]); box[2] = Math.max(box[2], P[3 * v]); box[3] = Math.max(box[3], P[3 * v + 1]); }
  box = [box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1];
  const nx = Math.ceil((box[2] - box[0]) / STEP); const ny = Math.ceil((box[3] - box[1]) / STEP);
  const top = new Float32Array(nx * ny).fill(-1e9); const ring = new Uint8Array(nx * ny);       // first hit height; outer ring hit at all
  for (const p of snap.petals) for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) {
    const [a, b, c] = [at(I[i]), at(I[i + 1]), at(I[i + 2])];
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(det) < 1e-12) continue;
    const x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - box[0]) / STEP - 0.5)); const x1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - box[0]) / STEP - 0.5));
    const y0 = Math.max(0, Math.ceil((Math.min(a[1], b[1], c[1]) - box[1]) / STEP - 0.5)); const y1 = Math.min(ny - 1, Math.floor((Math.max(a[1], b[1], c[1]) - box[1]) / STEP - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = box[0] + (x + 0.5) * STEP - a[0]; const py = box[1] + (y + 0.5) * STEP - a[1];
      const u = (px * (c[1] - a[1]) - py * (c[0] - a[0])) / det; const v = (py * (b[0] - a[0]) - px * (b[1] - a[1])) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]); const k = y * nx + x;
      if (z > top[k]) top[k] = z;
      if (p.ring === outer) ring[k] = 1;
    }
  }
  /** Largest enclosed connected region of open cells. */
  const enclosed = (open) => {
    const seen = new Uint8Array(nx * ny); let best = { cells: [] };
    for (let k = 0; k < nx * ny; k++) if (open(k) && !seen[k]) {
      const cells = [k]; seen[k] = 1; let outside = false;
      for (let q = 0; q < cells.length; q++) { const x = cells[q] % nx; const y = (cells[q] - x) / nx; if (x === 0 || y === 0 || x === nx - 1 || y === ny - 1) outside = true; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx; const Y = y + dy; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue; const n = Y * nx + X; if (!seen[n] && open(n)) { seen[n] = 1; cells.push(n); } } }
      if (!outside && cells.length > best.cells.length) best = { cells };
    }
    const { cells } = best; if (!cells.length) return { areaMm2: 0, equivalentDiameterMm: 0, widestMm: 0, largestCircleMm: 0 };
    let widest = 0; for (let a = 0; a < 36; a++) { const c = Math.cos((a * Math.PI) / 36); const s = Math.sin((a * Math.PI) / 36); let lo = Infinity; let hi = -Infinity; for (const k of cells) { const x = k % nx; const w = x * c + ((k - x) / nx) * s; if (w < lo) lo = w; if (w > hi) hi = w; } widest = Math.max(widest, hi - lo + 1); }
    // largest inscribed circle: two-pass chamfer distance to the edge of the region
    const d = new Float32Array(nx * ny); for (const k of cells) d[k] = 1e6;
    const D = Math.SQRT2; const sorted = Int32Array.from(cells).sort();
    for (const k of sorted) d[k] = Math.min(d[k], d[k - 1] + 1, d[k - nx] + 1, d[k - nx - 1] + D, d[k - nx + 1] + D);
    let inner = 0; for (let q = sorted.length - 1; q >= 0; q--) { const k = sorted[q]; d[k] = Math.min(d[k], d[k + 1] + 1, d[k + nx] + 1, d[k + nx + 1] + D, d[k + nx - 1] + D); if (d[k] > inner) inner = d[k]; }
    const area = cells.length * STEP * STEP; const cx = cells.reduce((s, k) => s + (k % nx), 0) / cells.length; const cy = cells.reduce((s, k) => s + Math.floor(k / nx), 0) / cells.length;
    return { areaMm2: round(area), equivalentDiameterMm: round(2 * Math.sqrt(area / Math.PI)), widestMm: round(widest * STEP), largestCircleMm: round(2 * inner * STEP), centre: [round(box[0] + (cx + 0.5) * STEP), round(box[1] + (cy + 0.5) * STEP)] };
  };
  const hole = enclosed((k) => !ring[k]);
  const pit = enclosed((k) => top[k] < apex[2] - PIT);

  // ---- folds and thickness, per petal ----
  const pointTri = (q, [a, b, c]) => {
    const ab = sub(b, a); const ac = sub(c, a); const n = cross(ab, ac); const ap = sub(q, a); const nn = dot(n, n);
    const w = dot(cross(ab, ap), n) / nn; const v = dot(cross(ap, ac), n) / nn;
    if (v >= 0 && w >= 0 && v + w <= 1) return Math.abs(dot(ap, n)) / Math.sqrt(nn);
    let m = Infinity; for (const [s, e] of [[a, b], [b, c], [c, a]]) { const d = sub(e, s); const t = Math.max(0, Math.min(1, dot(sub(q, s), d) / dot(d, d))); const r = [q[0] - s[0] - t * d[0], q[1] - s[1] - t * d[1], q[2] - s[2] - t * d[2]]; m = Math.min(m, Math.sqrt(dot(r, r))); }
    return m;
  };
  let fold = { degrees: 0 }; let thin = { mm: Infinity }; const folds = [];
  for (const p of snap.petals) {
    const G = p.regions.innerFace.vertexCount; const faces = [[], []];
    for (let i = p.indexStart; i < p.indexStart + p.indexCount; i += 3) { const t = [I[i], I[i + 1], I[i + 2]]; const side = t.every((v) => v < p.vertexStart + G) ? 0 : t.every((v) => v >= p.vertexStart + G && v < p.vertexStart + 2 * G) ? 1 : -1; if (side >= 0) { const q = t.map(at); faces[side].push({ t, q, n: unit(cross(sub(q[1], q[0]), sub(q[2], q[0]))), c: [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k]) / 3), r: 0 }); } }
    for (const f of faces.flat()) f.r = Math.max(...f.q.map((q) => { const d = sub(q, f.c); return Math.sqrt(dot(d, d)); }));
    let worst = 0;
    for (const side of faces) {
      const edges = new Map();
      for (const f of side) for (let e = 0; e < 3; e++) { const a = f.t[e]; const b = f.t[(e + 1) % 3]; const k = `${Math.min(a, b)},${Math.max(a, b)}`; const g = edges.get(k); if (!g) { edges.set(k, f); continue; } const deg = (Math.acos(Math.max(-1, Math.min(1, dot(f.n, g.n)))) * 180) / Math.PI; if (deg > worst) worst = deg; if (deg > fold.degrees) fold = { degrees: deg, petal: p.id, at: at(a).map((x) => round(x)) }; }
    }
    folds.push(worst);
    for (let s = 0; s < 2; s++) for (const f of faces[s]) { let m = Infinity; for (const g of faces[1 - s]) { const d = sub(f.c, g.c); if (Math.sqrt(dot(d, d)) - g.r < m) m = Math.min(m, pointTri(f.c, g.q)); } if (m < thin.mm) thin = { mm: m, petal: p.id, at: f.c.map((x) => round(x)) }; }
  }
  return {
    opening: snap.opening, petals: snap.petals.length, triangles: I.length / 3, apexHeightMm: round(apex[2]), raySpacingMm: STEP,
    outerRingHole: hole, pitBelowApex: { depthMm: PIT, ...pit },
    sharpestFold: { ...fold, degrees: round(fold.degrees, 1) }, thinnest: { ...thin, mm: round(thin.mm, 4) },
  };
}

const result = tipMetrics(JSON.parse(readFileSync(file, 'utf8')));
const label = opt('--label') || path.basename(file, '.snapshot.json');
console.log(JSON.stringify({ [label]: result }, null, 2));
if (opt('--out')) {
  let all = {}; try { all = JSON.parse(readFileSync(opt('--out'), 'utf8')); } catch { /* new file */ }
  all.generatedBy = 'node scripts/tip-metrics.mjs <snapshot> --label <name> --out <this file>'; all[label] = result;
  writeFileSync(opt('--out'), JSON.stringify(all, null, 2) + '\n');
}
