// Fourth review, last round: smallest creases beside the seam that pass, with the dihedral measured here.
import { check, checkInterval } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { box, map, subject, type Piece } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cr = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const un = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
/** Least and most dihedral over the edges that lie in the plane z = level at radius 5. */
function ringAngles(s: any, level: number): [number, number, number] {
  const m = s.mesh, at = (i: number): V => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]], on = (p: V) => Math.abs(p[2] - level) < 1e-9 && Math.abs(Math.hypot(p[0], p[1]) - 5) < 1e-6;
  const nor = (t: number): V => un(cr(sub(at(m.indices[3 * t + 1]), at(m.indices[3 * t])), sub(at(m.indices[3 * t + 2]), at(m.indices[3 * t])))), first = new Map<string, number>(), out: number[] = [];
  for (let i = 0; i < m.indices.length; i++) {
    const t = Math.floor(i / 3), a = m.indices[i], b = m.indices[i % 3 === 2 ? i - 2 : i + 1]; if (!on(at(a)) || !on(at(b))) continue;
    const k = [Math.min(a, b), Math.max(a, b)].join(), o = first.get(k); if (o === undefined) { first.set(k, t); continue; }
    const x = nor(t), y = nor(o); out.push(Math.acos(Math.max(-1, Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]))) * 180 / Math.PI);
  }
  return [Math.min(...out), Math.max(...out), out.length];
}
const count: Record<string, number> = {};
for (const lookup of [true, false]) for (const twist of [0, 0.5]) for (const sides of [12, 16, 24, 32]) for (const kink of [20, 45, 75]) for (const collar of [0.5, 1, 2]) for (const down of [1, 2, 4]) {
  const slope = Math.tan(kink * Math.PI / 180), rows = Array.from({ length: down }, (_, i) => -collar - ((i + 1) * 4) / down).reverse();
  const wall = (name: string, zs: number[], a: boolean, b: boolean): Piece => {
    const points: V[] = [], triangles: [number, number, number][] = [], row = (z: number) => Math.round(z * 1000);
    const off = (z: number) => (twist && Math.abs(row(z)) % 2000 === 1000 ? twist : 0) * 2 * Math.PI / sides, rad = (z: number) => (z < -collar ? 5 + (-collar - z) * slope : 5);
    for (const z of zs) for (let i = 0; i < sides; i++) { const t = 2 * Math.PI * i / sides + off(z); points.push([rad(z) * Math.cos(t), rad(z) * Math.sin(t), z]); }
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i < sides; i++) { const c = j * sides + i, d = j * sides + (i + 1) % sides; if (off(zs[j]) <= off(zs[j + 1])) triangles.push([c, d, c + sides], [d, d + sides, c + sides]); else triangles.push([c, d, d + sides], [c, d + sides, c + sides]); }
    if (a) { const o = points.length; points.push([0, 0, zs[0]]); for (let i = 0; i < sides; i++) triangles.push([(i + 1) % sides, i, o]); }
    if (b) { const o = points.length, q = (zs.length - 1) * sides; points.push([0, 0, zs[zs.length - 1]]); for (let i = 0; i < sides; i++) triangles.push([q + i, q + (i + 1) % sides, o]); }
    return { name, points, triangles };
  };
  let s: any = subject([wall('a', [...rows, -collar, 0], true, false), wall('b', [0, 1, 2, 3, 5, 8], false, true)], { joins: [{ a: 'a', b: 'b', radius: 4.9 }], fused: [['a', 'b']] });
  if (lookup) { const P = s.mesh.positions, n = P.length / 3; s = { ...s, mesh: { ...s.mesh, uv: Float64Array.from({ length: 2 * n }, (_, i) => (i % 2 ? 0 : i / 2 / n)) }, resolve: (_a: any, _b: any, u: number) => { const v = Math.round(u * n); return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; } }; }
  const r = check(s), k = `twist ${twist}, ${down} rows past the crease: ${r.valid ? 'ACCEPTED' : r.items.find((i) => i.name === 'join')!.outcome}`; count[k] = (count[k] ?? 0) + 1;
  if (r.valid && count[k] <= 4) console.log('ACCEPTED', JSON.stringify({ lookup, twist, sides, kink, collarMm: collar, down }), 'dihedral on the ring min/max/edges', ringAngles(s, -collar).map((x) => +x.toFixed(1)).join('/'), 'join measured', r.items.find((i) => i.name === 'join')!.measured.largestCreaseDeg);
}
console.log(JSON.stringify(count));
// The internal error met in round two.
const T = 0.004, slab = box('leaf', [-1, -3, -T], [1, 3, 0]), z = -T - 0.005, p: V[] = [[0, 0.07, z]], tr: [number, number, number][] = [];
for (let i = 0; i < 5; i++) p.push([Math.cos(1.2566 * i + 0.3), 0.07 + Math.sin(1.2566 * i + 0.3), z + 2]);
p.push([0, 0.07, z + 2]); for (let i = 0; i < 5; i++) tr.push([0, 1 + (i + 1) % 5, 1 + i], [6, 1 + i, 1 + (i + 1) % 5]);
const at = (x: number) => subject([{ ...slab, name: 'upper', triangles: slab.triangles.slice(2) }, { ...slab, name: 'lower', triangles: slab.triangles.slice(0, 2) }, map({ name: 'thorn', points: p, triangles: tr }, ([a, b, c]) => [a + x, b, c])], { fused: [['upper', 'lower']], joins: [{ a: 'upper', b: 'lower', radius: 3 }], contacts: [{ a: 'upper', b: 'thorn' }, { a: 'lower', b: 'thorn' }] });
console.log('internal error:', JSON.stringify(checkInterval(at(-1.5), at(1.5)).issues));
