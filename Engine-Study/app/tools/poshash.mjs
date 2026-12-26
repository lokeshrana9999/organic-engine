// Position hashes of a few poses, to confirm that a speed change did not move anything.
import { solve } from '../src/core/model.js'; import { make } from '../verify/jobs.mjs';
for (const q of [{ a: 0 }, { a: 1 }, { a: 1, stance: 'wide' }, { a: 0.6, stance: 'right-lift' }, { a: 1, f: 2 }]) { const X = solve(make(q)).X; let h = 0; for (const x of X) h = (h * 31 + Math.round(x * 1e6)) % 9007199254740881; console.log(JSON.stringify(q), h); }
