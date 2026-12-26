// Repeated pose edits; prints median stage times.
import { solve } from '../src/core/model.js'; import { defaultRecipe } from '../src/core/recipe.js';
const r = defaultRecipe(), T = {}; r.active.opening = +(process.argv[2] ?? 1); solve(r); for (let i = 0; i < 40; i++) { r.pose.spreadL = 5 + (i * 7.3) % 30; r.pose.swingR = (i * 5.1) % 20; for (const [k, v] of Object.entries(solve(r).timing)) (T[k] ??= []).push(v); }
console.log(Object.fromEntries(Object.entries(T).map(([k, a]) => [k, +a.sort((x, y) => x - y)[a.length >> 1].toFixed(1)])));
