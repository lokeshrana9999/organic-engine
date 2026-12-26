// Smallest input I found that makes makeLeaf throw, and how often a refusal throws. Also: same input, same bytes.
import * as L from './lib.ts';
import { createHash } from 'node:crypto';
const { a, b } = L.oval(18, 1.4), s = L.flat(a, b, [62, -b - 0.4, 0], [0, 0, 1], [1, 0, 0]), on = L.carrierObstacle(s.carrier);
let n = 0, thrown = 0, first = '';
for (const maxWidth of [16, 20, 24, 28, 32, 36, 40]) for (const cup of [0, 14, 30, 45, 60, 80]) for (const roll of [0, 60, 120, 180]) for (const strain of ['relax', 'hold']) {
  const spec: any = { part: 'leaf', blade: { length: 210, maxWidth }, controls: { cup, roll }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, response: { strain } };
  n++;
  try { L.makeLeaf(spec, on); } catch (e: any) { thrown++; first ||= `${JSON.stringify(spec)}: ${e.message}\n${e.stack.split('\n').slice(1, 5).join('\n')}`; }
}
console.log(`${thrown} of ${n} valid specs throw. First: ${first}`);
const h = (x: any) => createHash('sha256').update(new Uint8Array(L.facesOf(x.carrier.lattice).buffer)).update(new Uint8Array(x.carrier.tessellate(1).positions.buffer)).digest('hex').slice(0, 16);
const spec: any = { part: 'leaf', blade: { length: 210 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
const one = h(L.makeLeaf(spec, on)); on.clearance([1, 2, 3]); L.makeLeaf({ ...spec, controls: { cup: 40 } }, on);
console.log('repeat hashes', one, h(L.makeLeaf(spec, on)), h(L.makeLeaf(spec, L.carrierObstacle(s.carrier))));
