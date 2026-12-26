// Zero relief against the vendored solver, on the default flower and on random requests.
import { B, build, layer, partsOf, plateau, rng } from './lib.ts';
import { randomRequest } from './random.ts';
const same = (a: Float64Array, b: Float64Array) => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
let poses = 0, diff = 0, statusDiff = 0, refusedBoth = 0, refusedOne = 0;
const flat = plateau();
const go = (name: string, q: any, openings: number[]) => {
  const variants = [B.makeBud(q), B.makeBud(q, partsOf(q).map((p) => layer(p, 'back', flat, 0)))] as any[];
  for (const o of openings) {
    const e = build(q, { opening: o }) as any;
    for (const b of variants) {
      if (b.status !== 'ok' || !e.mesh) { (b.status !== 'ok') === !e.mesh ? refusedBoth++ : (refusedOne++, console.log('refused by one', name, b.status, b.issues?.[0], e.status, e.messages?.[0])); continue; }
      const p = b.pose(o); poses++;
      if (!same(p.solution.positions, e.mesh.positions)) { diff++; console.log('DIFF', name, o); }
      if (p.solution.status !== e.status) { statusDiff++; console.log('STATUS', name, o, p.solution.status, e.status); }
    }
  }
};
go('default', B.defaultRequest(), Array.from({ length: 21 }, (_, i) => i / 20));
for (let i = 0; i < 40; i++) { const x = rng(9000 + i); go(`random ${i}`, randomRequest(i), [0, x(), 1]); }
console.log({ poses, diff, statusDiff, refusedBoth, refusedOne });
