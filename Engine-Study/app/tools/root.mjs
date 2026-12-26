// Exact crossings of the whole model: every stance through deployment, at both mesh densities.
// node tools/root.mjs [stance,stance…]
import { solve } from '../src/core/model.js'; import { make } from '../verify/jobs.mjs'; import { scanCrossings } from '../src/check/crossings.js';
const names = (process.argv[2] ?? 'rest,narrow,wide,right-lift,left-lift,stride,stride-reverse').split(','); let bad = 0;
for (const stance of names) for (const f of [1, 2]) { const o = []; for (let a = 0; a <= 1.0001; a += f === 1 ? 0.025 : 0.05) { const m = solve(make({ stance, a, f })), x = scanCrossings(m.X, m.T.triangles, m.T.materials); if (x.total) { bad++; o.push(`${a.toFixed(3)} ${x.pairs.map((p) => `${p.pair}:${p.count ?? x.total}`).join(' ')}`); } } console.log(stance, `f=${f}`, o.length ? o.join(' | ') : 'clear'); }
console.log(bad ? `${bad} poses cross` : 'all poses clear');
