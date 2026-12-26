import { createHash } from 'node:crypto';
import { B, all, studyVeins } from './kit.ts';
const h = (p: any) => createHash('sha256').update(Buffer.from(p.solution.positions.buffer)).digest('hex').slice(0, 16), q = B.defaultRequest();
let asked = 0;
const L = all(q, 'back', studyVeins(), 0.45).map((l) => ({ ...l, height: (...a: any[]) => { asked++; return l.height(...a); } }));
const a: any = B.makeBud(q, L), b: any = B.makeBud(q, L);
const p = [0, 0.1, 1].map((o) => h(a.pose(o))), r = [1, 0.1, 0].map((o) => h(b.pose(o))).reverse();
console.log(p.join(' '), '|', r.join(' '), 'same', JSON.stringify(p) === JSON.stringify(r), 'heights asked', asked);
