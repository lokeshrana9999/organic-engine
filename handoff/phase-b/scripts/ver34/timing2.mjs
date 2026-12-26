// Verifier: the gate at 40,000 triangles on shapes the builder did not time: contacts and long thin triangles. 10 warm-up, 20 timed.
import { ROOT, make, tube, shell } from './lib.mjs';
const { findHits } = await import(ROOT + 'src/check/crossings.ts'), { prepare } = await import(ROOT + 'src/check/prepare.ts');
const stem = (ni, nj) => make([tube('s', ni, nj, (u, v) => { const a = 2 * Math.PI * u; return [5 * Math.cos(a) + 20 * Math.sin(2 * v), 5 * Math.sin(a), 120 * v]; }, [0, 0, 0], [20 * Math.sin(2), 0, 120])]);
const R = 14, lay = (d, nu, nv, ni, nj) => make([shell('leaf', nu, nv, (u, v, s) => { const q = 2 * (u - 0.5), r = R + d + s * 0.3; return [r * Math.cos(q), r * Math.sin(q), 24 * v - 12]; }), tube('branch', ni, nj, (u, v) => [R * Math.cos(2 * Math.PI * u), R * Math.sin(2 * Math.PI * u), 40 * v - 20], [0, 0, -20], [0, 0, 20])], [['leaf', 'branch']]);
for (const [name, s] of [
  ['leaf resting on a branch, coarse branch', lay(-0.004, 80, 78, 72, 97)], ['leaf resting on a branch, even', lay(-0.004, 70, 69, 100, 98)], ['same leaf 1 mm clear of the branch', lay(1, 70, 69, 100, 98)],
  ['round stem 200x99', stem(200, 99)], ['round stem 400x49 (edge ratio 1:30)', stem(400, 49)], ['round stem 1000x19', stem(1000, 19)],
]) {
  const run = () => { const a = performance.now(), h = findHits(prepare(s.mesh)); return [performance.now() - a, h]; };
  for (let i = 0; i < 10; i++) run();
  const x = Array.from({ length: 20 }, () => run()[0]).sort((p, q) => p - q), h = run()[1];
  console.log(`${name}: ${s.mesh.trianglePart.length} tris, median ${((x[9] + x[10]) / 2).toFixed(1)} worst ${x[19].toFixed(1)} ms, pairs tested ${h.tested}, hits ${h.count}`);
}
