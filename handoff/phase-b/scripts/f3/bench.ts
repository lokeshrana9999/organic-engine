// Cost of one question, by kind of stem, before this round and now, in one loop.
import { rng, makeTube } from '../v06c/lib.ts';
import * as B from './before/obstacle.ts';
import * as N from 'file:///E:/projects/personal/engine/src/solvers/leaf/obstacle.ts';
const R = 16, stems: [string, any][] = [['cylinder', { radius: R }], ['flat 2.4', { radius: R, oval: 0.42 }], ['bent', { radius: R, bend: 12 }], ['one ring', { radius: [[0, R], [0.49, R], [0.5, R + 1.5], [0.51, R], [1, R]] }], ['one flat ring', { oval: 0.6, radius: [[0, R], [0.49, R], [0.5, R + 1.5], [0.51, R], [1, R]] }], ['8 rings', { radius: [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => i === 0 ? [[0, R]] : [[i / 9 - 0.01, R], [i / 9, R + 1.5], [i / 9 + 0.01, R]]).concat([[1, R]]) }], ['wavy', { radius: Array.from({ length: 11 }, (_, i) => [i / 10, i % 2 ? 18 : 16]) }]];
for (const [name, { bend = 0, ...s }] of stems) {
  const c = (makeTube({ part: 's', points: [[0, 0, -90], [bend, 0, 0], [0, 0, 90]], ...s } as any) as any).carrier, r = rng(3), near: any[] = [], far: any[] = [];
  for (let i = 0; i < 3000; i++) { const q = c.evaluate('side', r(), 0.35 + 0.3 * r()), h = 0.3 + r() * 3, g = 5 + 40 * r(); near.push(q.point.map((x: number, k: number) => x + h * q.normal[k])); far.push(q.point.map((x: number, k: number) => x + g * q.normal[k])); }
  const t = (f: () => void, n = 15) => { const a: number[] = []; for (let i = 0; i < n; i++) { const x = performance.now(); f(); a.push(performance.now() - x); } return a.sort((x, y) => x - y)[n >> 1]; };
  const row = [name.padEnd(14)];
  for (const [w, M] of [['before', B], ['now', N]] as const) { const on = M.carrierObstacle(c); row.push(w, 'build', t(() => { M.carrierObstacle(c); }, 9).toFixed(1), 'ms, near', (t(() => { for (const p of near) on.clearance(p); }) / 3).toFixed(2), 'far', (t(() => { for (const p of far) on.clearance(p); }) / 3).toFixed(2), 'us |'); }
  console.log(row.join(' '));
}
