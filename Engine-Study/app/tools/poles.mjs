import { solve } from '../src/core/model.js'; import { defaultRecipe } from '../src/core/recipe.js'; import { seamStations } from '../src/check/seal.js'; import { createFrame } from '../vendor/src8/gasket/inspect/frame.js';
const r = defaultRecipe(); r.active.opening = 0; const m = solve(r), T = m.T, st = seamStations(m.X, T), f = createFrame(st), g = (r, k) => [...m.X.slice(3 * T.shelter[r][k], 3 * T.shelter[r][k] + 3)];
console.log(st.slice(0, 3).map((q) => JSON.stringify(q, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v)).join('\n'));
for (const k of [T.rear, T.rear + 1, T.rear + 2]) for (let r = T.rowsOf.nf; r <= T.rowsOf.nf + 10; r++) console.log(k, r, g(r, k).map((x) => x.toFixed(2)).join(), 's', f.locate(g(r, k)).s.toFixed(3), 't', f.locate(g(r, k)).t.toFixed(2));
