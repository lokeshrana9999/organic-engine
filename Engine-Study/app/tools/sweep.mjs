// node tools/sweep.mjs stance[,stance] samples [fidelity] [mirror] : crossing pairs along deployment, with their ranges
import { solve } from '../src/core/model.js'; import { defaultRecipe, STANCES } from '../src/core/recipe.js'; import { scanCrossings } from '../src/check/crossings.js';
const [,, st = 'rest', n = 21, f = 1, mir = 0] = process.argv, X = new Map();
for (const s of st.split(',')) {
  let clean = 0; const seen = new Map(), codes = new Set(), r = defaultRecipe(); Object.assign(r.pose, STANCES[s]); r.fidelity = +f; r.mirror = !!+mir;
  for (let i = 0; i < +n; i++) { r.active.opening = i / (+n - 1); const m = solve(r); m.issues.forEach((q) => codes.add(q.code)); if (!m.X) { codes.add('no-geometry'); continue; } const c = scanCrossings(m.X, m.T.triangles, m.T.materials); if (!c.total) clean++; for (const p of c.pairs) { const e = seen.get(p.pair) ?? { lo: 9, hi: 0, max: 0, k: 0 }; e.lo = Math.min(e.lo, r.active.opening); e.hi = Math.max(e.hi, r.active.opening); e.max = Math.max(e.max, p.count); e.k++; seen.set(p.pair, e); } }
  console.log(s.padEnd(15), `clean ${clean}/${n}`, [...codes].join(), [...seen].map(([p, e]) => `${p} ${e.lo.toFixed(2)}-${e.hi.toFixed(2)} n${e.k} max${e.max}`).join('; '));
}
