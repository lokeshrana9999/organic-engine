// Verifier: self-crossing gate at 40,000 triangles, 10 warm-up runs, then 20 timed. Gate = prepare + findHits + the item itself.
import { cpus } from 'node:os';
import { ROOT, check, make, tube, shell, rng } from './lib.mjs';
import { sleeve, subjectOf } from './sleeve.mjs';
const { findHits, selfCrossingItem } = await import(ROOT + 'src/check/crossings.ts'), { prepare } = await import(ROOT + 'src/check/prepare.ts');
const free = { allowed: () => false, undecided: () => false };
const shuffled = (s, seed) => { const r = rng(seed), m = s.mesh, nt = m.trianglePart.length, o = Array.from({ length: nt }, (_, i) => i); for (let i = nt - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return { ...s, mesh: { ...m, indices: Uint32Array.from(o.flatMap((t) => [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]])), trianglePart: Uint16Array.from(o, (t) => m.trianglePart[t]) } }; };
const stem = (ni, nj, wob) => make([tube('s', ni, nj, (u, v) => { const r = 5 + wob * Math.sin(9 * u * 2 * Math.PI) * Math.sin(40 * v), a = 2 * Math.PI * u; return [r * Math.cos(a) + 20 * Math.sin(2 * v), r * Math.sin(a), 120 * v]; }, [0, 0, 0], [20 * Math.sin(2), 0, 120])]);
const R = 14, lay = (d) => make([shell('leaf', 100, 98, (u, v, s) => { const q = 2 * (u - 0.5), r = R + d + s * 0.3; return [r * Math.cos(q), r * Math.sin(q), 24 * v - 12]; }), tube('branch', 100, 97, (u, v) => [R * Math.cos(2 * Math.PI * u), R * Math.sin(2 * Math.PI * u), 40 * v - 20], [0, 0, -20], [0, 0, 20])], [['leaf', 'branch']]);
const set = [
  ['sleeve 0.3', subjectOf(sleeve(0.3).w)], ['sleeve 0.8', subjectOf(sleeve(0.8).w)], ['sleeve 1.4', subjectOf(sleeve(1.4).w)],
  ['wobbly bent stem 100x200', stem(100, 199, 0.8)], ['same, triangles in random order', shuffled(stem(100, 199, 0.8), 7)], ['stem of slivers 1000x19', stem(1000, 19, 0.8)],
  ['leaf 100x98 in contact with a branch', lay(-0.004)], ['sleeve 0.3 in random order', shuffled(subjectOf(sleeve(0.3).w), 5)],
];
console.log(cpus()[0].model, process.version);
for (const [name, s] of set) {
  const run = () => { const a = performance.now(), m = prepare(s.mesh), h = findHits(m); const b = performance.now(); selfCrossingItem(m, h, free); return [b - a, performance.now() - a]; };
  for (let i = 0; i < 10; i++) run();
  const all = Array.from({ length: 20 }, run), st = (k) => { const x = all.map((r) => r[k]).sort((p, q) => p - q); return `median ${((x[9] + x[10]) / 2).toFixed(1)} worst ${x[19].toFixed(1)}`; };
  const c = performance.now(); check(s); const full = performance.now() - c;
  console.log(`${name}: ${s.mesh.trianglePart.length} tris; search ${st(0)}; with the item ${st(1)}; whole check once ${full.toFixed(0)} ms`);
}
