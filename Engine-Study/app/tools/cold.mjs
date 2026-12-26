// Cold and warm solve times by stage.
import { solve } from '../src/core/model.js'; import { defaultRecipe } from '../src/core/recipe.js'; import { heightMaps } from '../src/ui/heights.js';
const f = +(process.argv[2] ?? 1), r = defaultRecipe(); r.fidelity = f; const show = (n, o) => console.log(n, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)])));
let t = performance.now(); let m = solve(r); show('cold', { ...m.timing, wall: performance.now() - t, triangles: m.T.triangles.length / 3 }); t = performance.now(); heightMaps(r); console.log('maps', Math.round(performance.now() - t));
r.pose.spreadL = 20; show('pose', solve(r).timing); r.active.opening = 0.5; show('open', solve(r).timing);
