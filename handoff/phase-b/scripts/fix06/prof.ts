import * as L from '../verify06/lib.ts';
const face = process.argv[2] ?? 'back', k = Number(process.argv[3] ?? 2.4), { a, b } = L.oval(18, k), g = face === 'back' ? -1 : 1;
const on = L.carrierObstacle(L.flat(a, b, [62, g * (b + 0.4), 0], [0, 0, 1], [1, 0, 0]).carrier);
const spec: any = { part: 'leaf', blade: { length: 160 }, route: { face }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
let foot = 0, clearance = 0, other = 0;
const spy = { ...on, foot: (p: any) => { foot++; return on.foot(p); }, clearance: (p: any) => { clearance++; return on.clearance(p); }, elsewhere: (p: any, w: number) => { other++; return on.elsewhere(p, w); } };
L.makeLeaf(spec, spy);
console.log(face, k, { foot, clearance, other });
for (let i = 0; i < 800; i++) L.makeLeaf(spec, on);
