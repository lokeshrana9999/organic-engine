// Fourth review, second round. Truth by construction, or by a separating-axis test for two boxes written here.
import { check, checkInterval, checkClip } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { box, contact, map, merge, subject, turned, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';
type V = [number, number, number];
const rnd = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const bad = (r: any): string => r.items.filter((i: any) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i: any) => `${i.name}:${i.outcome}:${i.issues.map((x: any) => x.code).join('/')}`).join(' | ');

// I2b: a thorn drawn sideways through a leaf, tip sticking out below it. Both end frames are clear of the leaf.
for (const skins of [2, 1]) for (const thick of [0.004, 0.008, 0.012]) for (const out of [0.002, 0.005]) {
  const slab = box('leaf', [-1, -3, -thick], [1, 3, 0]);
  const parts: Piece[] = skins === 1 ? [slab] : [{ ...slab, name: 'upper', triangles: slab.triangles.slice(2) }, { ...slab, name: 'lower', triangles: slab.triangles.slice(0, 2) }];
  const p: V[] = [[0, 0.07, -thick - out]], tr: [number, number, number][] = [], z = -thick - out;
  for (let i = 0; i < 5; i++) p.push([1 * Math.cos(1.2566 * i + 0.3), 0.07 + 1 * Math.sin(1.2566 * i + 0.3), z + 2]);
  p.push([0, 0.07, z + 2]);
  for (let i = 0; i < 5; i++) tr.push([0, 1 + (i + 1) % 5, 1 + i], [6, 1 + i, 1 + (i + 1) % 5]);
  const at = (x: number) => subject([...parts, map({ name: 'thorn', points: p, triangles: tr }, ([a, b, c]) => [a + x, b, c])], skins === 1 ? contact('leaf', 'thorn')
    : { fused: [['upper', 'lower']], joins: [{ a: 'upper', b: 'lower', radius: 3 }], contacts: [{ a: 'upper', b: 'thorn' }, { a: 'lower', b: 'thorn' }] });
  const pen = (s: any) => check(s).items.find((i) => i.name === 'penetration')?.outcome;
  const r = checkInterval(at(-1.5), at(1.5)), clip = checkClip([{ time: 0, subject: at(-1.5) }, { time: 1, subject: at(1.5) }]);
  console.log(r.outcome === 'pass' ? 'ACCEPTED' : 'refused ', `I2b thorn dragged through a ${thick} leaf of ${skins} part(s), tip ${out} below it; penetration item start/middle/end`, pen(at(-1.5)), pen(at(0.013)), pen(at(1.5)), 'clip', clip.item.outcome, 'certifiedShare', r.measured.certifiedShare, r.issues.map((i) => i.code).join(), 'ends otherwise', bad(check(at(-1.5))));
}

// J3: irregular surfaces of revolution with one sharp ring close beside the seam. Truth: the angle put there.
const tally: Record<string, number> = {}, shown: Record<string, number> = {};
for (let seed = 1; seed <= 1500; seed++) {
  const next = rnd(seed), p = (a: number, b: number) => a + (b - a) * next();
  const R = 5, sides = Math.round(p(5, 40)), kink = p(9, 80), dir = next() < 0.5 ? 1 : -1, collar = p(0.03, 0.42) * R, rowsUp = 1 + Math.floor(p(0, 5)), rowsDown = 1 + Math.floor(p(0, 5)), rowsIn = 1 + Math.floor(p(0, 2.5)), lookup = next() < 0.5;
  const twist = next() < 0.6 ? p(0, 1) : 0, slope = Math.tan(kink * Math.PI / 180) * dir;
  // Ring z=0 is the seam, z=-collar the crease; below it the wall leans by `kink`.
  const spaced = (n: number, len: number) => { const w = Array.from({ length: n }, () => p(0.2, 1)), s = w.reduce((a, b) => a + b, 0); let t = 0; return w.map((x) => (t += (x / s) * len)); };
  const down = Math.min(p(2, 12), dir < 0 ? 3.5 / Math.abs(slope) : 12);
  const inner = spaced(rowsIn, collar).slice(0, -1).map((z) => -z);
  const zsLow = [0, ...inner, -collar, ...spaced(rowsDown, down).map((z) => -collar - z)].reverse(), zsHigh = [0, ...spaced(rowsUp, p(2, 14))];
  const radius = (z: number) => (z < -collar ? R + (-collar - z) * slope : R);
  const offs = new Map<number, number>(); const off = (z: number) => { let o = offs.get(z); if (o === undefined) offs.set(z, o = twist * next() * 2 * Math.PI / sides); return o; };
  const wall = (name: string, zs: number[], a: boolean, b: boolean): Piece => {
    const points: V[] = [], triangles: [number, number, number][] = [];
    for (const z of zs) for (let i = 0; i < sides; i++) { const t = 2 * Math.PI * i / sides + off(z); points.push([radius(z) * Math.cos(t), radius(z) * Math.sin(t), z]); }
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i < sides; i++) { const c = j * sides + i, d = j * sides + (i + 1) % sides; if (off(zs[j]) <= off(zs[j + 1])) triangles.push([c, d, c + sides], [d, d + sides, c + sides]); else triangles.push([c, d, d + sides], [c, d + sides, c + sides]); }
    if (a) { const o = points.length; points.push([0, 0, zs[0]]); for (let i = 0; i < sides; i++) triangles.push([(i + 1) % sides, i, o]); }
    if (b) { const o = points.length, q = (zs.length - 1) * sides; points.push([0, 0, zs[zs.length - 1]]); for (let i = 0; i < sides; i++) triangles.push([q + i, q + (i + 1) % sides, o]); }
    return { name, points, triangles };
  };
  let s: any = subject([wall('a', zsLow, true, false), wall('b', zsHigh, false, true)], { joins: [{ a: 'a', b: 'b', radius: 4 }], fused: [['a', 'b']] });
  if (lookup) { const P = s.mesh.positions, n = P.length / 3; s = { ...s, mesh: { ...s.mesh, uv: Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n)) }, resolve: (_a: any, _b: any, u: number) => { const v = Math.round(u * n); return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; } }; }
  const r = check(s), join = r.items.find((i) => i.name === 'join')!, k = `twist ${twist > 0} ${r.valid ? 'ACCEPTED' : join.outcome}`;
  tally[k] = (tally[k] ?? 0) + 1;
  if (r.valid && (shown[k] = (shown[k] ?? 0) + 1) <= 6) console.log('ACCEPTED J3 seed', seed, JSON.stringify({ sides, kink: +kink.toFixed(1), dir, collarOfRadius: +(collar / R).toFixed(3), rowsUp, rowsDown, rowsIn, lookup, twist: +twist.toFixed(2), measured: join.measured.largestCreaseDeg }));
}
console.log('J3 tally of 1500 creased joins (9 to 80 degrees)', JSON.stringify(tally));

// C6: one part made of an honest pad and a random thin plate, against a leaf. Truth: shortest push that parts two boxes (separating axes).
const mtd = (A: V[], B: V[], ax: V[]): number => Math.min(...ax.map((d) => { const a = A.map((q) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2]), b = B.map((q) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2]); return Math.min(Math.max(...a) - Math.min(...b), Math.max(...b) - Math.min(...a)); }));
const count: Record<string, number> = {}; let n6 = 0;
for (let seed = 1; seed <= 500; seed++) {
  const next = rnd(seed + 9000), p = (a: number, b: number) => a + (b - a) * next();
  const thick = p(0.01, 0.039), t2 = p(0.004, 0.039), [a, b, c] = [p(0, 6.28), next() < 0.4 ? p(-0.05, 0.05) : p(-1.5, 1.5), p(0, 6.28)], flip = next() < 0.5;
  const rot = ([x, y, z]: V): V => { const x1 = x * Math.cos(c) - y * Math.sin(c), y1 = x * Math.sin(c) + y * Math.cos(c), y2 = y1 * Math.cos(b) - z * Math.sin(b), z2 = y1 * Math.sin(b) + z * Math.cos(b); return [x1 * Math.cos(a) - y2 * Math.sin(a), x1 * Math.sin(a) + y2 * Math.cos(a), z2]; };
  const w = p(0.2, 1.5), l = p(0.2, 1.5), o: V = [flip ? 10 + p(-0.5, 0.5) : 6, p(-1, 1), p(-0.4, 0.4) * (next() < 0.5 ? 0.05 : 1)];
  const leaf = box('leaf', [-10, -10, -thick], [10, 10, 0]), plate = map(box('b', [-w, -l, -t2 / 2], [w, l, t2 / 2]), (q) => { const r = rot(q as V); return [r[0] + o[0], r[1] + o[1], r[2] + o[2]]; });
  const e1: V[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], e2 = e1.map(rot), ax: V[] = [...e1, ...e2];
  for (const x of e1) for (const y of e2) { const k: V = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], h = Math.hypot(...k); if (h > 1e-9) ax.push([k[0] / h, k[1] / h, k[2] / h]); }
  const push = mtd(leaf.points as V[], plate.points as V[], ax);
  if (!(push > 0.0201)) continue;
  n6++;
  for (const pad of [0, 4]) {
    const s = subject([leaf, pad ? merge('b', [box('b', [-pad, -pad, -0.003], [pad, pad, 3]), plate]) : plate], contact('leaf', 'b')), r = check(s), k = `pad ${pad} ${r.valid ? 'ACCEPTED' : r.contacts[0].state}`;
    count[k] = (count[k] ?? 0) + 1;
    if (r.valid && count[k] <= 6) console.log('ACCEPTED C6 seed', seed, 'pad', pad, 'needs a push of', push.toFixed(4), 'leaf', thick.toFixed(4), 'plate', t2.toFixed(4), 'tilt', b.toFixed(3), 'size', (2 * w).toFixed(2), (2 * l).toFixed(2), 'offset', o.map((x) => x.toFixed(3)).join(), 'depth', r.contacts[0].depth.toFixed(4));
  }
}
console.log('C6 tally of', n6, 'plates that no push of 0.02 mm can free', JSON.stringify(count));
