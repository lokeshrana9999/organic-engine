/** Timings on generated meshes shaped like the default scene. Run: node test/metrics/bench.mjs */
import * as M from '../../src/metrics/index.js';
import { grid, join, persp } from './shapes.mjs';

/** Panel + hairpin fold + two close sheets; k scales the total triangle count (k = 1 gives about 200k). */
export function scene(k = 1) {
  const s = Math.sqrt(k), n = (x) => Math.max(2, Math.round(x * s));
  const panel = grid(n(256), n(192), [-2.95, 1.05], [-1.5, 1.5], (x, y) => [x, y, 0.35 * Math.cos(x + 0.95) * Math.cos(y) + 0.03 * Math.sin(3 * x + 2 * y)]);
  const fold = grid(n(200), n(110), [0, 2.1], [0.15, 1.5], (t, y) => {
    const r = 0.06, a = 0.95, bend = Math.PI * r;
    if (t < a) return [1.45 + t, y, r];
    if (t < a + bend) { const q = (t - a) / r; return [2.4 + r * Math.sin(q), y, r * Math.cos(q)]; }
    return [2.4 - (t - a - bend), y, -r];
  });
  const sheet = (dx, z) => grid(n(130), n(110), [1.4 + dx, 2.5 + dx], [-1.5, -0.2], (x, y) => [x, y, z + 0.08 * Math.sin(2 * x) * Math.cos(1.5 * y)]);
  const m = join(panel, fold, sheet(0, 0), sheet(0.1, -0.05));
  const F = m.labels.length, faceRegion = new Uint32Array(F);
  for (let f = 0; f < F; f++) {
    let z = 0, x = 0;
    for (let c = 0; c < 3; c++) { x += m.positions[3 * m.indices[3 * f + c]] / 3; z += m.positions[3 * m.indices[3 * f + c] + 2] / 3; }
    faceRegion[f] = m.labels[f] === 1 ? (x > 2.36 ? 11 : z > 0 ? 10 : 12) : m.labels[f];
  }
  return { ...m, faceComponent: m.labels, faceRegion };
}
export const camera = persp({ position: [3, 2.2, 8], target: [-0.1, 0, 0], fovY: 32 });
export const pairs = [
  { name: 'sheets', a: { component: 2 }, b: { component: 3 } }, { name: 'fold', a: { region: 10 }, b: { region: 12 } },
  { name: 'panel-fold', a: { component: 0 }, b: { component: 1 } }, { name: 'panel-sheet', a: { component: 0 }, b: { component: 2 } },
];

export function measure(fn, runs = 7) {
  const t = [];
  for (let i = 0; i < runs; i++) { const s = performance.now(); fn(); t.push(performance.now() - s); }
  const cold = t[0]; t.sort((a, b) => a - b);
  return { cold, median: t[runs >> 1], worst: t[runs - 1] };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const big = scene(1), a = scene(0.2), b = scene(0.19), c120 = scene(0.6);
  const crossing = { ...big, positions: big.positions.map((x, i) => x + (i % 3 === 2 && i / 3 >= 257 * 193 + 201 * 111 + 131 * 111 ? 0.05 + 0.02 * Math.sin(5 * big.positions[i - 2]) : 0)) };
  const tris = (m) => m.indices.length / 3;
  const row = (name, fn, runs) => { const r = measure(fn, runs); console.log(`${name.padEnd(46)} cold ${r.cold.toFixed(1).padStart(7)}  median ${r.median.toFixed(1).padStart(7)}  worst ${r.worst.toFixed(1).padStart(7)} ms`); };
  row(`silhouetteDeviation ${tris(a)} vs ${tris(b)}`, () => M.silhouetteDeviation(a, b, camera));
  row(`silhouetteDeviation ${tris(big)} vs ${tris(c120)}`, () => M.silhouetteDeviation(big, c120, camera));
  row(`contactProbe ${tris(big)}, 4 pairs`, () => M.contactProbe(big, pairs));
  row(`contactProbe crossing sheets`, () => M.contactProbe(crossing, pairs));
  row(`sectionMesh ${tris(big)}`, () => M.sectionMesh(big, { point: [0.1, 0.5, 0], normal: [0.1, 1, 0.05] }));
  const s1 = M.sectionMesh(big, { point: [0.1, 0.5, 0], normal: [0.1, 1, 0.05] }), s2 = M.sectionMesh(a, { point: [0.1, 0.5, 0], normal: [0.1, 1, 0.05] });
  row(`compareSections ${s1.segmentCount} vs ${s2.segmentCount} segments`, () => M.compareSections(s1, s2, { spacing: 0.002 }));
  row(`topologyReport ${tris(big)}`, () => M.topologyReport(big));
  row(`topologyReport ${tris(a)}`, () => M.topologyReport(a));
  row(`createTriangleIndex ${tris(big)}`, () => M.createTriangleIndex(big));
  row(`compareBranchOrder ${tris(a)} vs ${tris(b)}, 48x32`, () => M.compareBranchOrder(a, b, camera));
  console.log(JSON.stringify(M.contactProbe(big, pairs).pairs.concat(M.contactProbe(crossing, pairs).pairs[0]).map(({ name, class: c, minGap, gapError, crossings, side, probeCount }) => ({ name, class: c, minGap, gapError, crossings, side, probeCount })), null, 0));
  const s = M.silhouetteDeviation(a, b, camera); console.log(s.maxPx, s.p95Px, s.changedPixels, s.witness);
  const bo = M.compareBranchOrder(a, b, camera); console.log(bo.changed, bo.stable, bo.unstable, bo.empty, bo.witnesses[0]);
  const t = M.topologyReport(big); console.log(t.ok, t.euler, t.components, t.boundaryLoops);
}
