// Verifier: the sleeve strokes of Engine-Study/experiments/probes/clay-selfcross.mjs from the vendored solver, own conversion, own crossing count.
import { readFileSync } from 'node:fs';
import { ROOT, check, crossings, bad } from './lib.mjs';
const c = await import(ROOT + 'vendor/study/clay/core/index.js');
const f = JSON.parse(readFileSync('E:/projects/personal/engine/vendor/study/clay/fixtures/transfer-sleeve.json', 'utf8'));
const V = f.vertices, ys = V.map((v) => v[1]), half = (Math.min(...ys) + Math.max(...ys)) / 2;
export function sleeve(strength, radius = 0.45, budget = 40000, kind = 'groove', pick = 0, bary = [0.33, 0.33, 0.34]) {
  const face = f.faces.map((fc, i) => [i, fc.reduce((s, v) => s + V[v][1], 0) / fc.length]).sort((a, b) => Math.abs(a[1] - half) - Math.abs(b[1] - half))[pick][0], imp = c.importFixture(f), q = imp.topology.quadId ? Array.from(imp.topology.quadId).indexOf(face) : -1;
  const r = c.build({ ...c.defaultRequest(f), budget: { triangles: budget }, strokes: [{ id: 'g', kind, ...(kind === 'stamp' ? { stamp: 'dimple' } : {}), radius, strength, falloff: 0.9, spacing: 0.1, points: [{ face: q >= 0 ? q : face, bary }] }] }, f);
  return { status: r.status, w: r.meshes?.work };
}
export function subjectOf(w, MM = 10) {
  const n = w.height.length, I = w.indices, bend = new Float64Array(n), R = w.rest, N = w.restNormals;
  // Curvature of the rest surface towards the relief side, from the worst edge at each vertex.
  for (let i = 0; i < I.length; i++) { const t = i - (i % 3), a = I[i]; for (const b of [I[t + ((i + 1) % 3)], I[t + ((i + 2) % 3)]]) { if (a === b) continue; let x = 0, l = 0; for (let k = 0; k < 3; k++) { const d = R[3 * b + k] - R[3 * a + k]; x += d * (N[3 * b + k] - N[3 * a + k]); l += d * d; } bend[a] = Math.max(bend[a], (w.height[a] < 0 ? x : -x) / l); } }
  return { mesh: { units: 'mm', parts: [{ name: 's', kind: 'tube', closed: false, charts: [{ id: 'c', periodic: [false, false], restSize: [1, 1] }] }], positions: w.positions.map((x) => x * MM), indices: Uint32Array.from(I), trianglePart: new Uint16Array(I.length / 3), vertexPart: new Uint16Array(n), vertexChart: new Uint16Array(n), uv: new Float64Array(2 * n).fill(0.5), pointId: Uint32Array.from({ length: n }, (_, i) => i), surfaceNormals: w.restNormals.slice(), relief: w.height.map((h) => h * MM), bend: bend.map((k) => k / MM) }, contacts: [], joins: [] };
}
if (process.argv[1]?.endsWith('sleeve.mjs')) {
  const cases = [...[0.1, 0.3, 0.5, 0.8, 1.1, 1.4].map((s) => [s]), ...[0.35, 0.4, 0.42, 0.44, 0.46, 0.48, 0.65, 0.95, 2].map((s) => [s]), [0.6, 0.3], [0.9, 0.3], [0.5, 0.45, 12000], [0.8, 0.45, 8000], [0.8, 0.45, 40000, 'stamp'], [0.7, 0.45, 20000, 'groove', 3, [0.2, 0.5, 0.3]], [-0.8, 0.45, 20000], [1.2, 0.3, 30000, 'ridge', 1]];
  for (const k of cases) {
    const { status, w } = sleeve(...k); if (!w) { console.log(JSON.stringify(k), status); continue; }
    const mine = crossings(w.positions, w.indices).length, r = check(subjectOf(w)), x = r.items.find((i) => i.name === 'self-crossing');
    console.log(`${mine > 0 && r.valid ? 'FALSE PASS ' : ''}${mine === 0 && x.outcome === 'fail' ? 'NOTE no own crossing ' : ''}${JSON.stringify(k)} ${status} tris ${w.indices.length / 3} own crossings ${mine}; gate ${x.outcome} ${x.measured.crossingPairs}; ${r.valid ? 'VALID' : 'refused'} ${bad(r)}`);
  }
}
