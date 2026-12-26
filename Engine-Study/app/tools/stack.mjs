// node tools/stack.mjs stance : stored leaves, height of centre and edges along each strip
import { solve } from '../src/core/model.js'; import { defaultRecipe, STANCES } from '../src/core/recipe.js';
const r = defaultRecipe(); r.active.opening = 0; Object.assign(r.pose, STANCES[process.argv[2] ?? 'rest']); const m = solve(r);
for (const id of ['I-3', 'I-1', 'I-2', 'I-4', 'I-5']) { const F = m.leaves.frames[id], L = m.stage.leaf[id]; console.log(id, 'level', m.stage.heights[id]); for (let i = 8; i <= L.n; i += 8) { const f = F[i], h = L.outline.half(i / L.n); console.log('  ', (i / L.n).toFixed(2), f.P.map((x) => x.toFixed(1)).join(' '), 'edges z', (f.P[2] - h * f.B[2]).toFixed(1), (f.P[2] + h * f.B[2]).toFixed(1), 'B', f.B.map((x) => x.toFixed(2)).join(' ')); } }
