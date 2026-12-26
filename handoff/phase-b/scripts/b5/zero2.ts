// Zero relief against the vendored solver, in shards with progress. node zero2.ts <shard> <of>
import { B, build, layer, partsOf, ridges, rng } from './kit.ts';
const [s0, of] = process.argv.slice(2).map(Number), flat = ridges(3, 0.5);
const same = (a: any, b: any) => Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
const list: [any, number[]][] = [];
for (let i = 0; i <= 20; i++) list.push([B.defaultRequest(), [i / 20]]);
list.push([B.twoPetalRequest(), [0, 0.37, 1]]);
for (let s = 0; s < 30; s++) {
  const x = rng(88000 + s), q: any = B.defaultRequest(), f = (a: number, b: number) => a + (b - a) * x();
  q.name = `y${s}`; q.clearance = f(0, 0.3); q.resolution = { along: 12 + 4 * Math.floor(f(0, 6)), across: 4 + 2 * Math.floor(f(0, 6)), rim: 4, strip: 1 + Math.floor(f(0, 4)) };
  if (x() < 0.3) q.rings.splice(Math.floor(f(0, 3)), 1);
  for (const r of q.rings) { r.count = Math.max(1, r.count + Math.floor(f(-3, 3))); r.overlapDirection = [1, 1, 0, -1][Math.floor(f(0, 4))]; r.petal.thickness = f(0.25, 0.7); r.petal.taper = f(0.8, 1.6); r.closed.cup = f(-15, 15); r.open.edgeRoll = f(-30, 30); }
  q.petals = { [`${q.rings[0].id}P0`]: { hold: x(), tipCurl: f(-30, 30), azimuthShift: f(-10, 10) } };
  if (x() < 0.2) q.fit.enabled = false;
  list.push([q, [0, x(), 1]]);
}
let poses = 0, diff = 0, status = 0, refused = 0, mismatch = 0; const seen: Record<string, number> = {};
list.forEach(([q, os], i) => {
  if (i % of !== s0) return;
  const t = performance.now(), buds = [B.makeBud(q), B.makeBud(q, partsOf(q).map((p) => layer(p, 'front', flat, 0)))] as any[];
  for (const o of os) {
    const e = build(q, { opening: o }) as any; seen[e.status] = (seen[e.status] ?? 0) + 1;
    for (const b of buds) {
      if (b.status !== 'ok' || !e.mesh) { refused++; if ((b.status === 'ok') !== !!e.mesh) { mismatch++; console.log('MISMATCH', q.name, b.status, e.status); } continue; }
      const p = b.pose(o); poses++;
      if (!same(p.solution.positions, e.mesh.positions)) { diff++; console.log('DIFF', q.name, o); }
      if (p.solution.status !== e.status) { status++; console.log('STATUS', q.name, o, p.solution.status, e.status); }
    }
  }
  console.log(q.name, os.map((o) => o.toFixed(2)).join(','), Math.round(performance.now() - t), 'ms');
});
console.log(JSON.stringify({ poses, diff, status, refused, mismatch, seen }));
