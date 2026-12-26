import { B, build, layer, partsOf, ridges, rng } from './kit.ts';
let poses = 0, diff = 0, status = 0, refused = 0, mismatch = 0;
const flat = ridges(3, 0.5);
const same = (a: any, b: any) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
const go = (q: any, os: number[]) => {
  for (const L of [[], partsOf(q).map((p) => layer(p, 'front', flat, 0))]) {
    const b: any = B.makeBud(q, L);
    for (const o of os) {
      const e = build(q, { opening: o }) as any;
      if (b.status !== 'ok' || !e.mesh) { refused++; if ((b.status === 'ok') !== !!e.mesh) { mismatch++; console.log('MISMATCH', q.name, b.status, e.status); } continue; }
      const p = b.pose(o); poses++;
      if (!same(p.solution.positions, e.mesh.positions)) { diff++; console.log('DIFF', q.name, o); }
      if (p.solution.status !== e.status) { status++; console.log('STATUS', q.name, o, p.solution.status, e.status); }
    }
  }
};
go(B.defaultRequest(), Array.from({ length: 21 }, (_, i) => i / 20));
go(B.twoPetalRequest(), [0, 0.37, 1]);
for (let s = 0; s < 30; s++) {
  const x = rng(77000 + s), q: any = B.defaultRequest(), f = (a: number, b: number) => a + (b - a) * x();
  q.name = `z${s}`;
  q.resolution = { along: 12 + 4 * Math.floor(f(0, 8)), across: 4 + 2 * Math.floor(f(0, 7)), rim: 4, strip: 1 + Math.floor(f(0, 4)) };
  q.clearance = f(0, 0.4);
  if (x() < 0.3) q.rings.splice(Math.floor(f(0, 3)), 1);
  for (const r of q.rings) {
    r.count = 1 + Math.floor(f(0, 11)); r.overlapDirection = [1, 0, -1][Math.floor(f(0, 3))]; r.petal.thickness = f(0.2, 0.9); r.petal.taper = f(0.5, 2);
    r.closed.cup = f(-30, 30); r.open.edgeRoll = f(-40, 40);
  }
  q.petals = { [`${q.rings[0].id}P0`]: { hold: x(), tipCurl: f(-40, 40), azimuthShift: f(-20, 20) } };
  if (x() < 0.2) q.fit.enabled = false;
  go(q, [0, x(), 1]);
}
console.log(JSON.stringify({ poses, diff, status, refused, mismatch }));
