// node tight.ts : what the last measurement left, per case; also for buds whose only relief is a tiny bump
import { B, layer, ownVeins, partsOf, plateau, studyVeins } from '../vbud/lib.ts';
import { prepare, solve } from 'file:///E:/projects/personal/engine/src/solvers/bud/solve.ts';
import { randomRequest } from '../vbud/random.ts';
const run = (name: string, q: any, L: any[], os: number[]) => {
  const m: any = prepare(q, L); if (m.status !== 'ok') return console.log(name, m.issues[0].message);
  for (const o of os) {
    const t0 = performance.now(), s = solve(m.prepared, o), ms = Math.round(performance.now() - t0);
    console.log(name, o, s.status, s.fit.passes, ms, m.prepared.rings.map((r: any) => r.tight.amount ? `${r.tight.inner}/${r.tight.outer} short ${r.tight.amount.toFixed(4)} gap ${r.tight.observed.toFixed(4)} at ${r.tight.s.toFixed(2)}` : '-').join(' | '));
  }
};
const d = () => B.defaultRequest(), all = (q: any, t: any, a = 0.45) => partsOf(q).map((p) => layer(p, 'back', t, a));
const os = [0, 0.15, 0.3, 0.55, 0.8, 0.9, 1];
run('study', d(), all(d(), studyVeins()), os);
run('tiny', d(), all(d(), studyVeins(), 1e-6), os);
run('own', d(), all(d(), ownVeins()), [0, 0.05]);
run('plateau', d(), all(d(), plateau()), [0]);
for (let i = 0; i < 24; i++) { const q = randomRequest(i); run(`random${i}`, q, all(q, studyVeins()), [0, 0.3, 0.9]); run(`random${i} tiny`, q, all(q, studyVeins(), 1e-6), [0, 0.9]); }
