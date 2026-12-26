// Independent of the checker: the dihedral of every edge that lies in the crease ring of the two J3 cases it accepts.
import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('../r4/more.ts', 'utf8').split('// C6:')[0].replace('for (let seed = 1; seed <= 1500; seed++) {', 'for (const seed of [310, 1299]) {');
t = t.split('// I2b')[0] + '// J3' + t.split('// J3')[1];
t = t.replace('  const r = check(s)', '  (globalThis as any).ring(s, collar, seed); const r = check(s)');
writeFileSync('ringrun.ts', t);
(globalThis as any).ring = (s: any, collar: number, seed: number): void => {
  const m = s.mesh, at = (i: number) => [0, 1, 2].map((k) => m.positions[3 * i + k]), nor = (q: number) => { const [a, b, c] = [0, 1, 2].map((k) => at(m.indices[3 * q + k])), u = b.map((x: number, k: number) => x - a[k]), v = c.map((x: number, k: number) => x - a[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); return n.map((x) => x / l); };
  const seen = new Map<string, number>(), out: number[] = [];
  for (let i = 0; i < m.indices.length; i++) { const q = Math.floor(i / 3), a = m.indices[i], b = m.indices[i % 3 === 2 ? i - 2 : i + 1]; if (Math.abs(at(a)[2] + collar) > 1e-9 || Math.abs(at(b)[2] + collar) > 1e-9) continue; const k = [Math.min(a, b), Math.max(a, b)].join(), o = seen.get(k); if (o === undefined) { seen.set(k, q); continue; } const x = nor(q), y = nor(o); out.push(Math.acos(Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2])) * 180 / Math.PI); }
  console.log('seed', seed, 'ring edges', out.length, 'dihedral', Math.min(...out).toFixed(3), 'to', Math.max(...out).toFixed(3));
};
await import('./ringrun.ts');
