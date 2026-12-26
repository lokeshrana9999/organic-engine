// One full assessment of a recipe. It solves the recipe again from scratch, then judges the exported mesh.
// The result names the exact recipe hash it belongs to; nothing else may display it.
import { solve, restLeaves } from '../core/model.js';
import { validateRecipe, recipeHash } from '../core/recipe.js';
import { scanCrossings } from './crossings.js';
import { inspectSeal } from './seal.js';
import { retention, sweepProbe, shell, passage, wrapOf, support } from './measure.js';
import { frameAt } from '../core/pose.js';
import { reliefSampling } from './sampling.js';

export const LIMIT = { ribbonDrift: 0.005, leafVolume: 0.03, thickness: 0.9, probe: 12, shell: 2.5, perimeter: 0.01, joinAngle: 5, ground: 0.02 };
const now = () => performance.now();

/** Returns the report; `onStep(report)` receives partial results in order of usefulness. */
export function assess(recipe, { onStep = () => {}, seal = 'auto', full = true, model = null } = {}) {
  const t0 = now(), out = { hash: null, status: 'unverified', reasons: [], conflicts: [], checks: {}, timing: {} };
  const timed = (k, f) => { const t = now(), r = f(); out.timing[k] = now() - t; return r; }, blame = (status, code, message, extra = {}) => out.reasons.push({ status, code, message, ...extra });
  try { validateRecipe(recipe); out.hash = recipeHash(recipe); } catch (e) { blame('invalid-input', 'invalid-input', e.message); out.status = 'invalid-input'; return out; }
  const m = model ?? timed('solve', () => solve(recipe)); for (const q of m.issues) blame(q.status, q.code, q.message, { requested: q.requested, achieved: q.achieved, unit: q.unit, locks: q.locks });
  if (!m.X) { out.status = out.reasons[0]?.status ?? 'numerical-failure'; return out; }
  const { X, T } = m, r = recipe, C = out.checks;
  const c = timed('crossings', () => scanCrossings(X, T.triangles, T.materials, { witnesses: 24 }));
  C.crossings = { total: c.total, truncated: c.truncated, tested: c.tested, pairs: c.pairs.map((p) => ({ pair: p.pair, count: p.count })) };
  if (c.total) { out.conflicts = c.pairs.map((p) => ({ pair: p.pair, count: p.count, points: p.witnesses.map((w) => w.point), triangles: p.witnesses.map((w) => w.triangles) })); blame('infeasible', 'surfaces-cross', `${c.pairs.slice(0, 3).map((p) => `${p.pair.replace('|', ' crosses ')} at ${p.count} triangle pairs`).join('; ')}.`); }
  onStep(out);
  const closed = r.active.opening === 0;
  if (seal === 'always' || (seal === 'auto' && closed)) {
    const s = timed('seal', () => inspectSeal(X, T)); C.seal = s;
    if (closed && s.verdict !== 'closed') blame(s.verdict === 'unresolved' ? 'unverified' : 'infeasible', `seam-${s.verdict}`, s.verdict === 'open' ? `The seam is open: ${s.reasons[0]?.message ?? 'no certified contact'}.` : `Exact closure failed: ${s.reasons[0]?.message ?? s.verdict}.`);
  } else C.seal = { verdict: 'not-requested' };
  onStep(out);
  const p = timed('probe', () => sweepProbe(X, T, { diameter: LIMIT.probe })); C.probe = { ...p, profile: p.profile.filter((_, i) => i % 3 === 0) };
  if (!p.passes) blame('infeasible', p.first.kind.startsWith('lid') ? 'well-lid' : 'well-wall', `The 12 mm probe stops at station ${p.first.station.toFixed(2)} (${p.first.clearDiameter.toFixed(1)} mm clear): ${p.first.kind}.`, { point: p.first.point, requested: 12, achieved: 2 * p.first.clearDiameter / 2, unit: 'mm' });
  if (full) {
    C.support = timed('support', () => support(X, T)); if (C.support.deepest < -LIMIT.ground) blame('infeasible', 'below-ground', `Part of the plant is ${(-C.support.deepest).toFixed(2)} mm below the ground.`, { requested: 0, achieved: C.support.deepest, unit: 'mm' });
    C.shell = timed('shell', () => shell(X, T)); if (C.shell.least < LIMIT.shell) blame('infeasible', 'shell-too-thin', `Only ${C.shell.least.toFixed(1)} mm of clay is left between the well and the outside at station ${C.shell.at.toFixed(2)}.`, { point: C.shell.point, requested: LIMIT.shell, achieved: C.shell.least, unit: 'mm' });
    C.passage = timed('passage', () => passage(X, T, m.W.specs));
    if (r.well.lockPerimeter) for (const q of C.passage.profiles) if (Math.abs(q.error) > LIMIT.perimeter) blame('infeasible', 'perimeter-drift', `Station ${q.station} holds ${q.perimeter.toFixed(1)} mm around instead of ${q.requested.toFixed(1)} mm.`);
    if (C.passage.joinAngle > LIMIT.joinAngle) blame('infeasible', 'join-angle', `The bed meets the well at ${C.passage.joinAngle.toFixed(1)}°, past the ${LIMIT.joinAngle}° limit.`, { requested: LIMIT.joinAngle, achieved: C.passage.joinAngle, unit: 'deg' });
    const flat = timed('flat', () => restLeaves(m)); C.retention = timed('retention', () => retention(X, flat, T, r));
    const F = frameAt(m.P, 78), F2 = frameAt(m.P, 60), dir = [0, 1, 2].map((d) => F.C[d] - F2.C[d]), sx = r.mirror ? -1 : 1; C.wrap = wrapOf(X, T, { at: [sx * F.C[0], F.C[1], F.C[2]], dir: [sx * dir[0], dir[1], dir[2]], ref: [sx * F.n[0], F.n[1], F.n[2]] });
    C.sampling = timed('sampling', () => reliefSampling(r, T, { step: 3 }));
    C.ribbonEdgeStrain = m.stage.leaf['R-1'].inPlaneStrain;
  }
  out.status = out.reasons.length ? worst(out.reasons) : 'valid'; out.timing.total = now() - t0; onStep(out); return out;
}
const ORDER = ['invalid-input', 'numerical-failure', 'infeasible', 'unverified'];
const worst = (R) => ORDER.find((s) => R.some((r) => r.status === s)) ?? 'unverified';
