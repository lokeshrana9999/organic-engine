import { straight, deepest, judge, makeLeaf, carrierObstacle, why } from './lib.ts';
// The two leaves the builder says the checker cannot settle, and the plain ones beside them.
for (const r of [18, 25]) for (const deg of [0, 5, 90]) for (const [length, maxWidth, wrap] of [[200, 24, 120], [200, 60, 120]]) {
  const S = straight(r, 2.4, deg, 'front'), m = makeLeaf({ part: 'leaf', blade: { length, maxWidth }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap, face: 'front' } } as any, carrierObstacle(S.carrier));
  if (m.status !== 'ok') { console.log(r, deg, maxWidth, why(m)); continue; }
  const j = judge(m.carrier, S.carrier); console.log(r, deg, maxWidth, 'skin', deepest(m.carrier, S.dist, 1201, 49).least.toFixed(5), j.state, j.valid, j.note.slice(-140));
}
