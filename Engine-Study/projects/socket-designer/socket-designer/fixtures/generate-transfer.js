// Writes fixtures/transfer.tube.json: a tube with a tilted OVAL mounting ring and an OFFSET fixed outlet.
// Generated from the numbers below only; pairs with fixtures/round.panel.json. Run: node fixtures/generate-transfer.js
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPEC = {
  count: 60, rings: 25, length: 70,                      // samples per ring, rings, centreline length (mm)
  mount: { u: 3, v: 0, depth: 27, a: 17, b: 14, tiltDeg: 10 }, // semi axes along the ring's lateral axis and v
  outlet: { u: 10, v: 6, slopeU: -0.06, slopeV: 0.1, a: 14.5, b: 14 }, // offset sideways, leaving direction du/dn, dv/dn
  listStart: 23, seamColumn: 0, idBase: 100001, idStride: 100,
};
// aperture frame of the panel it is meant for: origin 0, u=(1,0,0), v=(0,-1,0), n=(0,0,-1)
const toWorld = ([u, v, n]) => [u, -v, -n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.sqrt(dot(a, a)), unit = (a) => a.map((x) => x / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const comb = (a, s, b, t) => a.map((x, i) => x * s + b[i] * t);

export function transferTube(S = SPEC) {
  const tilt = (S.mount.tiltDeg * Math.PI) / 180, slope0 = Math.tan(tilt);
  // Hermite centreline in frame coordinates (u, v, n); the depth D is solved so that its arc length is S.length
  const curve = (D) => (w) => { const h1 = w * w * (3 - 2 * w), h0 = 1 - h1, g0 = w * (1 - w) ** 2, g1 = w * w * (w - 1);
    return [S.mount.u * h0 + S.outlet.u * h1 + D * (slope0 * g0 + S.outlet.slopeU * g1), S.mount.v * h0 + S.outlet.v * h1 + D * S.outlet.slopeV * g1, S.mount.depth + D * w]; };
  const M = 4000, table = (D) => { const c = curve(D), acc = [0]; let p = c(0); for (let i = 1; i <= M; i++) { const q = c(i / M); acc.push(acc[i - 1] + len(comb(q, 1, p, -1))); p = q; } return acc; };
  let lo = S.length * 0.5, hi = S.length; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (table(mid)[M] < S.length) lo = mid; else hi = mid; }
  const D = (lo + hi) / 2, c = curve(D), acc = table(D);
  const atStation = (s) => { let i = 1; while (i < M && acc[i] < s) i++; const f = (s - acc[i - 1]) / (acc[i] - acc[i - 1]); return Math.min(1, (i - 1 + f) / M); };
  const tangent = (w) => { const h = 1e-5, a = Math.max(0, w - h), b = Math.min(1, w + h); return unit(comb(c(b), 1, c(a), -1)); };

  const positions = [], stations = [], vertexIds = [], triangles = [], N = S.count;
  let e = [Math.cos(tilt), 0, -Math.sin(tilt)];
  for (let j = 0; j < S.rings; j++) {
    const s = (S.length * j) / (S.rings - 1), w = j === 0 ? 0 : j === S.rings - 1 ? 1 : atStation(s), o = c(w);
    const t = j === 0 ? [Math.sin(tilt), 0, Math.cos(tilt)] : tangent(w); e = unit(comb(e, 1, t, -dot(e, t))); const f = cross(t, e);
    const k = (s / S.length) ** 2 * (3 - (2 * s) / S.length), a = S.mount.a + (S.outlet.a - S.mount.a) * k, b = S.mount.b + (S.outlet.b - S.mount.b) * k;
    for (let i = 0; i < N; i++) { const q = (2 * Math.PI * i) / N, r = comb(e, a * Math.cos(q), f, b * Math.sin(q)); positions.push(...toWorld(comb(o, 1, r, 1))); stations.push(s); vertexIds.push(S.idBase + j * S.idStride + i); }
  }
  // columns run counter-clockwise about n; normals point into the lumen
  for (let j = 0; j + 1 < S.rings; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N, a = j * N + i, b = j * N + k; triangles.push(a, a + N, b, b, a + N, b + N); }
  const loop = (j, start) => Array.from({ length: N }, (_, i) => vertexIds[j * N + ((start + i) % N)]);
  return {
    schema: 'socket-designer/part@1', kind: 'tube', name: 'transfer: tilted oval mount, offset outlet', units: 'mm', handedness: 'right',
    types: { positions: 'Float64', triangles: 'Uint32', vertexIds: 'Uint32', triangleMaterialIds: 'Uint32', stations: 'Float64' },
    positions, triangles, vertexIds, triangleMaterialIds: triangles.filter((_, i) => i % 3 === 0).map(() => 20), materials: { 20: 'tube' },
    loops: { mount: { vertexIds: loop(0, S.listStart), seamId: vertexIds[S.seamColumn] }, outlet: { vertexIds: loop(S.rings - 1, 0) } },
    stations, envelope: { clearRadius: 9 },
    incomingTangent: { axis: toWorld([Math.sin(tilt), 0, Math.cos(tilt)]), maxAngleDeg: 25 },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const part = transferTube(), out = new URL('./transfer.tube.json', import.meta.url);
  writeFileSync(out, JSON.stringify(part) + '\n'); console.log(`wrote ${fileURLToPath(out)}: ${part.vertexIds.length} vertices, ${part.triangles.length / 3} triangles`);
}
