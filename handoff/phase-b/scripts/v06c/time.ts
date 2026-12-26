import { straight, makeLeaf, carrierObstacle, why, ROOT } from './lib.ts';
import { loadavg, cpus } from 'node:os';
const study = await import(ROOT + 'vendor/study/leaf/core/index.js') as any;
const rows: any[] = [];
for (const r of [18, 25]) for (const aspect of [1, 1.4, 2.4]) for (const face of ['back', 'front']) for (const [length, maxWidth] of [[160, 24], [210, 24], [220, 40]]) {
  const S = straight(r, aspect, 0, face), on = carrierObstacle(S.carrier);
  // Root moves a hair each time, as when a slider is dragged: nothing is answered from the last build.
  const spec = (i: number): any => ({ part: 'leaf', blade: { length, maxWidth }, base: { position: [0, 0, i * 0.01], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap: 100, face } });
  const st = why(makeLeaf(spec(0), on)); rows.push({ name: `r${r} a${aspect} ${face} ${length}x${maxWidth} ${st}`, run: (i: number) => makeLeaf(spec(i), on), t: [] as number[] });
}
rows.push({ name: 'study round build', run: (i: number) => study.build({ base: { position: [0, 0, i * 0.01] } }, {}), t: [] });
for (let i = 0; i < 70; i++) for (const q of rows) { const a = performance.now(); q.run(i); const d = performance.now() - a; if (i >= 20) q.t.push(d); }
console.log(cpus()[0].model, 'load', loadavg());
for (const q of rows) { q.t.sort((a: number, b: number) => a - b); console.log(q.name.padEnd(48), 'min', q.t[0].toFixed(1), 'median', q.t[25].toFixed(1), 'p95', q.t[47].toFixed(1)); }
