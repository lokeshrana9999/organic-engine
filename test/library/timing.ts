// How long the self-crossing gate takes at 40,000 triangles: the median and the worst of 20 runs, after 10 that
// do not count. Run it on a quiet machine: node test/library/timing.ts
import { cpus } from 'node:os';
import { findHits } from '../../src/check/crossings.ts';
import { prepare } from '../../src/check/prepare.ts';
import type { Mesh } from '../../src/contract/types.ts';
import { subject, turned } from '../check/shapes.ts';
import { claySubject } from './clay.ts';
import { sweepBuilds, sweepMesh, sweepSubject, type Build } from './sweep.ts';

const stem = turned('stem', Array.from({ length: 200 }, (_, i): [number, number] => [5 + Math.sin(i / 9), i * 0.3]), 100, true, true);
const largest = sweepBuilds().find((b) => b.tag === 'budget 100') as Build;
const meshes: [string, Mesh | undefined][] = [
  ['wavy stem', subject([stem]).mesh],
  ['groove on a pair of sheets', sweepSubject(sweepMesh(largest).mesh as NonNullable<ReturnType<typeof sweepMesh>['mesh']>).mesh],
  ['sleeve, strength 0.3', claySubject(0.3).mesh],
  ['sleeve, strength 1.4', claySubject(1.4).mesh],
];
console.log(`${cpus()[0].model}, Node ${process.version}`);
for (const [name, mesh] of meshes) {
  if (!mesh) continue;
  const run = (): number => { const start = performance.now(); findHits(prepare(mesh)); return performance.now() - start; };
  for (let i = 0; i < 10; i++) run();
  const times = Array.from({ length: 20 }, run).sort((a, b) => a - b);
  console.log(`${name}: ${mesh.indices.length / 3} triangles, median ${((times[9] + times[10]) / 2).toFixed(1)} ms, worst ${times[19].toFixed(1)} ms`);
}
