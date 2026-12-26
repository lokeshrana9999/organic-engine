// Independent checking thread. It never receives geometry: it solves the recipe itself and judges that mesh.
import { assess } from '../check/assess.js';
import { inspectMotion } from '../check/seal.js';
import { solve } from '../core/model.js';
import { recipeHash } from '../core/recipe.js';
let queue = [], busy = false;
onmessage = (e) => { const q = e.data; if (q.type === 'assess') queue = queue.filter((x) => x.type !== 'assess'); if (q.type === 'cancel-motion') { queue = queue.filter((x) => x.type !== 'motion'); return; } queue.push(q); if (!busy) next(); };
const next = () => { busy = true; setTimeout(() => { const q = queue.shift(); if (!q) { busy = false; return; } try { work(q); } catch (error) { postMessage({ id: q.id, type: q.type, done: true, report: { hash: recipeHash(q.recipe ?? q.from), status: 'numerical-failure', reasons: [{ status: 'numerical-failure', code: 'internal-error', message: String(error?.message ?? error) }], conflicts: [], checks: {}, timing: {} } }); } next(); }, 0); };
function work(q) {
  if (q.type === 'assess') { const report = assess(q.recipe, { onStep: (r) => postMessage({ id: q.id, type: 'assess', done: false, report: { ...r, status: r.reasons.length ? r.status : 'unverified' } }) }); postMessage({ id: q.id, type: 'assess', done: true, report }); }
  else if (q.type === 'motion') { // every instant of the straight-line path between two solved poses
    const a = solve(q.from), b = solve(q.to); if (!a.X || !b.X) { postMessage({ id: q.id, type: 'motion', done: true, verdict: 'unresolved', part: q.part, t0: q.t0, t1: q.t1 }); return; }
    const X0 = Float64Array.from(a.X), X1 = Float64Array.from(b.X), r = inspectMotion(X0, X1, b.T); let move = 0; for (let i = 0; i < X0.length; i++) move = Math.max(move, Math.abs(X1[i] - X0[i]));
    postMessage({ id: q.id, type: 'motion', done: true, part: q.part, t0: q.t0, t1: q.t1, verdict: r.verdict, move, ms: r.stats.totalMs, reasons: r.reasons });
  }
}
