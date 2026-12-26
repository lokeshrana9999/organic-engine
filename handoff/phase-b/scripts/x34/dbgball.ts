import { check } from 'file:///E:/projects/personal/engine/src/check/index.ts';
import { subject, turned, grid } from 'file:///E:/projects/personal/engine/test/check/shapes.ts';
const DEG = Math.PI / 180;
const joined = (a: any, b: any, radius = 5): any => subject([a, b], { fused: [['a', 'b']], joins: [{ a: 'a', b: 'b', radius }] });
const ball = (rows: number, kink: number): any => {
  const step = 90 / rows * DEG;
  const lower = Array.from({ length: rows }, (_, i): [number, number] => [10 * Math.cos((i + 1 - rows) * step), 10 * Math.sin((i + 1 - rows) * step)]);
  const upper = Array.from({ length: rows }, (_, i): [number, number] => { const x = 10 * Math.cos(i * step) - 10, z = 10 * Math.sin(i * step), k = kink * DEG; return [10 + x * Math.cos(k) - z * Math.sin(k), x * Math.sin(k) + z * Math.cos(k)]; });
  return joined(turned('a', lower, 4 * rows, true, false), turned('b', upper, 4 * rows, false, true));
};
for (const rows of [3, 4, 8]) { const r = check(ball(rows, 0)); console.log(rows, r.valid, JSON.stringify(r.items[4])); }
const TURN = 2 * Math.PI, ring = (R: number, r: number, slant = 0) => (a: number, s: number): any => { const g = s + slant * Math.sin(TURN * a), q = R + r * Math.cos(TURN * a); return [q * Math.cos(g), q * Math.sin(g), r * Math.sin(TURN * a)]; };
for (const [sides, round] of [[12, 18], [16, 24], [24, 36]]) {
  const f = ring(6, 2.5, 0.3), al = Array.from({ length: 9 }, (_, i) => i * TURN / round);
  const P = (n: string, xs: number[]) => grid(n, sides, 8, (i, j) => f((i % sides) / sides, xs[j]));
  const r = check(joined(P('a', al.map((x) => -x).reverse()), P('b', al), 2.5)); console.log(sides, r.valid, JSON.stringify(r.items[4]));
}
