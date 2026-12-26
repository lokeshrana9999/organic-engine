// node why.ts kind seed k way : what convicts? Uses a copy of the checker that prints its readings.
import { grad, level, remesh, subject, through, add, mul, sub, dot, len, unit, type Tri, type V } from './lib.ts';
import { make } from './run.ts';
const { check } = await import('./chk/src/check/index.ts');
const [kind, seed, k, way] = process.argv.slice(2), s = make(kind, +seed), base0 = level(s, Math.min(.3 * s.radius, s.h ? .8 * s.h : 1), 2), e = +k * s.fillet, E = Math.max(e, s.coarse);
const size = (q: V) => Math.min(E, Math.max(e, .35 * Math.abs(s.a(q) - s.b(q))));
const m: Tri = remesh(s, way === 'zig' ? base0 : through(s, base0), size), g: any = globalThis; g.DBG = [];
const r = check(subject(s, m)), j = r.items.find((x: any) => x.name === 'join'), log = g.DBG; g.DBG = undefined;
console.log(j.outcome, JSON.stringify(j.issues.map((x: any) => [x.code, x.observed, x.at])));
// Every edge that was convicted, with how the exact surface bends there.
let from = 0, n = 0, conv = 0; const G = grad(s.field);
for (let i = 0; i < log.length; i++) if (log[i][0] === 'END') { const [, plain, usual, angle, error, u] = log[i]; n++; if (!u && angle - error > 5) { conv++; if (conv <= 6) { const [p, q] = log[from], P = m.P[p], Q = m.P[q];
  console.log(`edge ${len(sub(P, Q)).toFixed(3)} mm, field a,b at ends ${[P, Q].map((x) => s.a(x).toFixed(3) + ',' + s.b(x).toFixed(3))}; facets ${plain.toFixed(1)} usual ${usual.toFixed(1)} -> ${angle.toFixed(1)} +- ${error.toFixed(1)}`);
  for (let x = from; x < i; x++) console.log('    ', log[x][2] === p ? 'p' : 'q', log[x][3], log[x][4]?.map?.((y: any) => (typeof y === 'number' ? y.toFixed(2) : y)).join(' ')); } } from = i + 1; }
console.log('edges measured', n, 'convicted', conv);
