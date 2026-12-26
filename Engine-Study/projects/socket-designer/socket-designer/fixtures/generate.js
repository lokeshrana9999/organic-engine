// Writes fixtures/{round,oblique}.{panel,tube}.json. Every coordinate comes from the numbers below; nothing is imported.
// Run: node fixtures/generate.js
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TAU = 2 * Math.PI, rad = (d) => (d * Math.PI) / 180;
// Aperture frame: origin on the aperture plane, u=(1,0,0), v=(0,-1,0), n=(0,0,-1) pointing downstream (z is up).
const toWorld = ([u, v, n]) => [u + 0, 0 - v, 0 - n];
const TYPES = { positions: 'Float64', triangles: 'Uint32', vertexIds: 'Uint32', triangleMaterialIds: 'Uint32' };

/**
 * Curved sheet with an oval aperture, a rounded-rectangle perimeter and a blind dimple.
 * Rings run from the aperture outwards; the sample count doubles once so the sheet stays well shaped.
 */
export function panel(S) {
  const angles = Array.from({ length: S.count }, (_, i) => (TAU * i) / S.count + (S.uneven ?? 0) * Math.sin((3 * TAU * i) / S.count));
  const doubled = angles.flatMap((a, i) => [a, (a + (i + 1 < angles.length ? angles[i + 1] : angles[0] + TAU)) / 2]);
  const outer = (a) => { const c = Math.cos(a), s = Math.sin(a), p = 8; return (Math.abs(c / S.halfU) ** p + Math.abs(s / S.halfV) ** p) ** (-1 / p); };
  const sheet = (u, v) => (u * u) / (2 * S.bendU) + (v * v) / (2 * S.bendV);
  const raw = [], tris = [], mats = []; // raw = [u, v] in frame coordinates
  const start = [];
  for (let k = 0; k < S.rings.length; k++) {
    const f = S.rings[k], list = k <= S.doubleAt ? angles : doubled; start.push(raw.length);
    for (const a of list) { const au = S.apertureU * Math.cos(a), av = S.apertureV * Math.sin(a), r = outer(a); raw.push([au + (r * Math.cos(a) - au) * f, av + (r * Math.sin(a) - av) * f]); }
  }
  // put one vertex exactly on the bottom of the dimple
  const D = S.dimple; let centre = -1, best = Infinity;
  raw.forEach(([u, v], i) => { const d = Math.hypot(u - D.u, v - D.v); if (d < best) { best = d; centre = i; } });
  raw[centre] = [D.u, D.v];
  const inside = (i) => Math.hypot(raw[i][0] - D.u, raw[i][1] - D.v) < D.radius;
  const tri = (a, b, c) => { tris.push(a, b, c); mats.push(inside(a) && inside(b) && inside(c) ? 2 : 1); };
  // normals point to the front, i.e. against n
  for (let k = 0; k + 1 < S.rings.length; k++) {
    const n = k <= S.doubleAt ? S.count : 2 * S.count, A = start[k], B = start[k + 1];
    for (let i = 0; i < n; i++) {
      const a = A + i, b = A + ((i + 1) % n);
      if (k === S.doubleAt) { const p = B + 2 * i, q = p + 1, r = B + ((2 * i + 2) % (2 * n)); tri(a, q, p); tri(a, b, q); tri(b, r, q); }
      else { const p = B + i, q = B + ((i + 1) % n); tri(a, b, p); tri(b, q, p); }
    }
  }
  const bump = (u, v) => { const x = ((u - D.u) ** 2 + (v - D.v) ** 2) / (D.reach * D.reach); return x < 1 ? D.depth * (1 - x) ** 3 : 0; };
  const pts = raw.map(([u, v]) => [u, v, sheet(u, v) + bump(u, v)]);
  // origin at the arc-length centroid of the aperture loop
  let L = 0, c = [0, 0, 0];
  for (let i = 0; i < S.count; i++) { const p = pts[i], q = pts[(i + 1) % S.count], l = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); L += l; for (let k = 0; k < 3; k++) c[k] += (l * (p[k] + q[k])) / 2; }
  const shift = c[2] / L; for (const p of pts) p[2] -= shift;
  const id = (i) => i + 1, loop = (s, n, from) => Array.from({ length: n }, (_, i) => id(s + ((from + i) % n)));
  return {
    schema: 'socket-designer/part@1', kind: 'panel', name: S.name, units: 'mm', handedness: 'right', types: TYPES,
    positions: pts.flatMap(toWorld), triangles: tris, vertexIds: pts.map((_, i) => id(i)), triangleMaterialIds: mats,
    materials: { 1: 'panel', 2: 'panel.dimple' },
    loops: { aperture: { vertexIds: loop(0, S.count, S.listStart), seamId: id(0) }, perimeter: { vertexIds: loop(start[S.rings.length - 1], 2 * S.count, 0) } },
    frame: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, -1, 0], n: [0, 0, -1] },
    regions: { dimple: { materialId: 2, centerId: id(centre) } },
    installation: { type: 'box', halfU: S.box[0], halfV: S.box[1], depth: S.box[2] },
  };
}

/** Straight tube square to its own axis; the axis may be tilted in the u-n plane. */
export function tube(S) {
  const t = rad(S.tiltDeg), axis = [Math.sin(t), 0, Math.cos(t)], e = [Math.cos(t), 0, -Math.sin(t)], f = [0, 1, 0];
  const positions = [], stations = [], vertexIds = [], triangles = [], N = S.count;
  for (let j = 0; j < S.rings; j++) {
    const s = (S.length * j) / (S.rings - 1);
    for (let i = 0; i < N; i++) {
      const a = (TAU * i) / N + rad(S.seamOffsetDeg), x = S.radiusU * Math.cos(a), y = S.radiusV * Math.sin(a);
      positions.push(...toWorld([0, 1, 2].map((k) => [S.bias, 0, S.depth][k] + axis[k] * s + e[k] * x + f[k] * y))); stations.push(s); vertexIds.push(100001 + j * N + i);
    }
  }
  for (let j = 0; j + 1 < S.rings; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N, a = j * N + i, b = j * N + k; triangles.push(a, a + N, b, b, a + N, b + N); }
  const loop = (j, from) => Array.from({ length: N }, (_, i) => vertexIds[j * N + ((from + i) % N)]);
  return {
    schema: 'socket-designer/part@1', kind: 'tube', name: S.name, units: 'mm', handedness: 'right', types: { ...TYPES, stations: 'Float64' },
    positions, triangles, vertexIds, triangleMaterialIds: Array(triangles.length / 3).fill(20), materials: { 20: 'tube' },
    loops: { mount: { vertexIds: loop(0, S.listStart), seamId: vertexIds[0] }, outlet: { vertexIds: loop(S.rings - 1, 0) } },
    stations, envelope: { clearRadius: S.clearRadius }, incomingTangent: { axis: toWorld(axis), maxAngleDeg: S.maxAngleDeg },
  };
}

const RINGS = [0, 0.035, 0.075, 0.12, 0.17, 0.225, 0.28, 0.335, 0.39, 0.445, 0.5, 0.56, 0.625, 0.7, 0.78, 0.885, 1];
const DIMPLE = { u: 44, v: 15, radius: 11.5, reach: 10, depth: 3 };
export const PARTS = {
  'round.panel': () => panel({ name: 'round: 48-sample aperture in a curved sheet', count: 48, listStart: 0, apertureU: 26, apertureV: 26, halfU: 80, halfV: 62, bendU: 260, bendV: 900, rings: RINGS, doubleAt: 3, dimple: DIMPLE, box: [42, 42, 112] }),
  'round.tube': () => tube({ name: 'round: 48-sample straight tube', count: 48, listStart: 0, seamOffsetDeg: 0, radiusU: 16, radiusV: 16, bias: 0, tiltDeg: 0, depth: 26, length: 70, rings: 26, clearRadius: 10, maxAngleDeg: 25 }),
  'oblique.panel': () => panel({ name: 'oblique: 47-sample oval aperture', count: 47, listStart: 11, uneven: 0.05, apertureU: 28, apertureV: 25, halfU: 80, halfV: 62, bendU: 240, bendV: 1100, rings: RINGS, doubleAt: 3, dimple: { ...DIMPLE, u: 46 }, box: [48, 42, 116] }),
  'oblique.tube': () => tube({ name: 'oblique: 64-sample tilted tube, shifted seam', count: 64, listStart: 29, seamOffsetDeg: 9, radiusU: 15.5, radiusV: 15.5, bias: 4, tiltDeg: 12, depth: 29, length: 72, rings: 28, clearRadius: 9, maxAngleDeg: 22 }),
};
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const [name, make] of Object.entries(PARTS)) {
  const part = make(), out = new URL(`./${name}.json`, import.meta.url);
  writeFileSync(out, JSON.stringify(part) + '\n'); console.log(`wrote ${fileURLToPath(out)}: ${part.vertexIds.length} vertices, ${part.triangles.length / 3} triangles`);
}
