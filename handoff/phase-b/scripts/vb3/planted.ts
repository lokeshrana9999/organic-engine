import { B, cross, mesh } from './kit.ts';
const sheet = (z: number, tilt: number, own: number, P: number[], I: number[], O: number[]) => {
  const b = P.length / 3;
  for (let j = 0; j <= 10; j++) for (let i = 0; i <= 10; i++) P.push(i * 0.5, j * 0.5, z + tilt * (i - 5));
  for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) { const o = b + j * 11 + i; I.push(o, o + 1, o + 12, o, o + 12, o + 11); O.push(own, own); }
};
for (const [z, t] of [[0.05, 0], [0.05, 0.02], [0.03, 0.001]]) {
  const P: number[] = [], I: number[] = [], O: number[] = [];
  sheet(0, 0, 0, P, I, O); sheet(z, t, 1, P, I, O);
  const c = cross({ P: Float64Array.from(P), I: Int32Array.from(I), own: Int32Array.from(O) }, 0.1);
  console.log('sheets', z, t, 'crossings', c.count, 'gap', c.gap);
}
const m = mesh((B.makeBud(B.defaultRequest()) as any).pose(0), [], 60, 110);
console.log('bare bud', cross(m, 0.1).count);
const seen = new Set<number>();
for (let t = 0; t < m.own.length; t++) if (m.own[t] === 3) for (let k = 0; k < 3; k++) seen.add(m.I[3 * t + k]);
for (const v of seen) m.P[3 * v] += 0.7;
console.log('one petal moved 0.7 mm', cross(m, 0.1).count);
