// node tools/route.mjs stance : final R-1 route, frames and rates
import { solve } from '../src/core/model.js'; import { defaultRecipe, STANCES } from '../src/core/recipe.js'; import { chain } from '../src/core/strip.js';
const r = defaultRecipe(); Object.assign(r.pose, STANCES[process.argv[2] ?? 'rest']); if (process.argv[3]) r.leaves['R-1'].wrap = +process.argv[3]; const m = solve(r), L = m.stage.leaf['R-1'], F = chain(L.final, L.base, L.L / L.n), f = (a, k = 0) => a.map((x) => x.toFixed(k).padStart(k ? 5 : 4)).join(' ');
for (let i = 0; i <= L.n; i += +(process.argv[4] ?? 9)) { const q = Math.min(i, L.n - 1); console.log(String(Math.round((i * L.L) / L.n)).padStart(4), f(F[i].P), '| T', f(F[i].T, 2), '| N', f(F[i].N, 2), '| bend twist side', f([...L.final.slice(3 * q, 3 * q + 3)], 3)); }
console.log('strain', L.inPlaneStrain.toFixed(3), 'at', L.sideAt.toFixed(0), 'route', L.routeLength.toFixed(0), 'knots', L.knots?.map((k) => k.map((x) => x.toFixed(0)).join()).join('  '));
