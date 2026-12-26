// Scalar sweeps on the minimal scene. `node scripts/sweep.mjs [--steps 101] [--mixed 200]`
import * as core from '../src/core/index.js';
import { Report, table } from './verify/lib/harness.mjs';
import { gap } from './verify/lib/proximity.mjs';
import { meshRawHash, topology, maxEdgeWhere, subset, at, sub, len } from './verify/lib/mesh.mjs';
import { heights, restOf, rootCoverage } from './verify/lib/measures.mjs';
import { clone, gridOn, anchorsNear, triangles, rootCount } from './verify/lib/trial.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : +process.argv[i + 1]; }, N = arg('steps', 101), MIXED = arg('mixed', 200);
const R = new Report('sweep', { steps: N, mixed: MIXED }), fx = core.createMinimalScene(), base0 = clone(core.defaultRequest(fx)), E = core.build({ ...base0, strokes: [] }, fx).meshes.eval, g = gridOn(E), roots = rootCount(E), loops0 = topology(E).boundaryLoops;
const front = E.faceComponent[g.closest([0, 0, 5], Infinity)?.face ?? 0], gp = gridOn(E, f => E.faceComponent[f] === front), box = [0, 1].map(j => { let a = Infinity, b = -Infinity; E.faceComponent.forEach((c, f) => { if (c === front) for (let k = 0; k < 3; k++) { const x = E.rest[3 * E.indices[3 * f + k] + j]; a = Math.min(a, x); b = Math.max(b, x); } }); return [a, b]; });
const P = (u, v) => anchorsNear(E, gp, [[box[0][0] + u * (box[0][1] - box[0][0]), box[1][0] + v * (box[1][1] - box[1][0]), 0.05]])[0].anchor, SPAN = box[0][1] - box[0][0];
const points = [P(0.28, 0.42), P(0.55, 0.5), P(0.62, 0.72)];
const nominal = { radius: 0.1 * SPAN, strength: 0.03 * SPAN, falloff: 0.8, spacing: 0.05 * SPAN, budget: 12000 };
const range = { radius: [0.02 * SPAN, 0.3 * SPAN], strength: [0, 0.12 * SPAN], falloff: [0.05, 1], spacing: [0.005 * SPAN, 0.2 * SPAN], budget: [200, 40000] };
// Spacing has no visible effect on a groove by design, so that sweep uses dimples, where it places every dab.
const request = (p, kind = 'groove') => ({ ...clone(base0), id: 'sweep', budget: { triangles: Math.round(p.budget) }, strokes: [{ id: 's', kind, ...(kind === 'stamp' ? { stamp: p.stamp ?? 'dimple' } : {}), points: clone(points), radius: p.radius, strength: p.strength, falloff: p.falloff, spacing: p.spacing }] });
const ctx = core.createContext(), count = { ok: 0, infeasible: 0, unverified: 0, skipped: 0, unexpected: 0 }, open = [], faults = [];
function run(tag, req, ownChecks = true) {
  let r; try { r = core.build(req, fx, ctx); } catch (e) { count.unexpected++; open.push({ tag, status: 'threw', message: e.message, request: req.strokes, budget: req.budget }); return { hash: 'threw' }; }
  if (r.status in count) count[r.status]++; else count.unexpected++;
  const m = r.meshes?.work, hash = r.status + ':' + (m ? ['eval', 'work', 'A', 'B'].map(k => r.meshes[k] ? meshRawHash(r.meshes[k]) : '-').join('/') : r.message);
  if (r.status !== 'ok') open.push({ tag, status: r.status, code: r.code, message: r.message, budget: req.budget.triangles, stroke: { ...req.strokes[0], points: undefined }, minTriangles: r.stats?.minTriangles ?? r.displays?.A?.minTriangles ?? null });
  if (r.status === 'ok' && ownChecks && m) {
    const t = topology(m), cov = rootCoverage(m, roots).length, bad = []; if (t.failures || cov || t.boundaryLoops !== loops0) bad.push(`topology ${t.failures}, coverage ${cov}, loops ${t.boundaryLoops}`); if (triangles(m) > req.budget.triangles) bad.push(`over budget: ${triangles(m)} > ${req.budget.triangles}`);
    const lam = r.strokes[0]?.lambda, h = heights(m), e = maxEdgeWhere(restOf(m), f => [0, 1, 2].some(k => h[m.indices[3 * f + k]] !== 0)); if (e.faces && e.max > lam / 8 * (1 + 1e-9)) bad.push(`edge ${e.max} > lambda/8 ${lam / 8}`); if (bad.length) faults.push({ tag, bad, stroke: { ...req.strokes[0], points: undefined }, budget: req.budget.triangles });
  }
  return { hash, status: r.status, r };
}
const rows = [];
for (const key of Object.keys(nominal)) {
  const [a, b] = range[key], val = i => a + (b - a) * i / (N - 1), kind = key === 'spacing' ? 'stamp' : 'groove', fwd = [], c0 = { ...count }; let same = 0, first = null;
  for (let i = 0; i < N; i++) fwd.push(run(`${key} fwd ${i} = ${val(i)}`, request({ ...nominal, [key]: val(i) }, kind)));
  for (let i = N - 1; i >= 0; i--) { const h = run(`${key} back ${i} = ${val(i)}`, request({ ...nominal, [key]: val(i) }, kind), false).hash; if (h === fwd[i].hash) same++; else first ??= { index: i, value: val(i), forward: fwd[i].hash, back: h }; }
  const d = new Set(fwd.map(f => f.hash)).size, st = s => count[s] - c0[s]; R.check(key, `${N} values forward and back give equal bytes`, same === N, { requested: N, achieved: same, unit: 'values', witness: first }); R.check(key, 'the scalar has an effect', d > N / 4, { requested: `> ${N / 4}`, achieved: d, unit: 'distinct results' });
  rows.push({ scalar: key, from: a, to: b, values: 2 * N, ok: st('ok'), infeasible: st('infeasible'), unverified: st('unverified'), unexpected: st('unexpected'), distinct: d, okRange: JSON.stringify([fwd.findIndex(f => f.status === 'ok'), fwd.findLastIndex(f => f.status === 'ok')]) });
}
{ const keys = Object.keys(nominal), c0 = { ...count }; let n = 0; for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) for (const x of [0, 1]) for (const y of [0, 1]) for (const kind of ['groove', 'stamp']) { run(`extremes ${kind} ${keys[i]}=${range[keys[i]][x]} ${keys[j]}=${range[keys[j]][y]}`, request({ ...nominal, [keys[i]]: range[keys[i]][x], [keys[j]]: range[keys[j]][y] }, kind)); n++; } rows.push({ scalar: 'paired extremes', values: n, ok: count.ok - c0.ok, infeasible: count.infeasible - c0.infeasible, unverified: count.unverified - c0.unverified, unexpected: count.unexpected - c0.unexpected }); }
{ let s = 987654321; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, c0 = { ...count }, again = []; for (let i = 0; i < MIXED; i++) { const p = Object.fromEntries(Object.entries(range).map(([k, [a, b]]) => [k, a + (b - a) * rnd()])), kind = ['groove', 'ridge', 'stamp', 'stamp'][Math.floor(rnd() * 4)]; if (kind === 'stamp' && rnd() < 0.5) p.stamp = 'ring'; const q = request(p, kind), r = run(`mixed ${i} ${kind}${p.stamp ?? ''}`, q); if (i % 20 === 0) again.push([q, r.hash]); }
  rows.push({ scalar: `mixed (seed 987654321)`, values: MIXED, ok: count.ok - c0.ok, infeasible: count.infeasible - c0.infeasible, unverified: count.unverified - c0.unverified, unexpected: count.unexpected - c0.unexpected });
  let same = 0; for (const [q, h] of again) { const r = core.build(q, fx), k = r.status + ':' + (r.meshes?.work ? ['eval', 'work', 'A', 'B'].map(n => r.meshes[n] ? meshRawHash(r.meshes[n]) : '-').join('/') : r.message); if (k === h) same++; } R.check('cache', 'results without the shared ctx are identical', same === again.length, { requested: again.length, achieved: same, unit: 'requests' }); }
R.check('status', 'no unexpected status or exception', count.unexpected === 0, { requested: 0, achieved: count.unexpected, witness: open.filter(o => !['infeasible', 'unverified'].includes(o.status)).slice(0, 3) }); R.check('status', 'every ok result passes own topology, budget and edge checks', faults.length === 0, { requested: 0, achieved: faults.length, witness: faults.slice(0, 3) });
// An infeasible answer is a claim, so it is audited: the stated reason has to be true.
const audit = { 'anchor-resolution': [0, 0], 'contact-penetration': [0, 0], 'feature-sampling': [0, 0], other: [0, 0] }, wrong = [];
{ const seen = {}; let longest = 0; for (let i = 0; i < E.indices.length; i++) longest = Math.max(longest, len(sub(at(E.rest, E.indices[i]), at(E.rest, E.indices[3 * Math.floor(i / 3) + (i + 1) % 3])))); longest *= 32; // eval is level 5
  const redo = o => { const s = { ...o.stroke, points: clone(points) }; return { ...clone(base0), id: 'sweep', budget: { triangles: o.budget }, strokes: [s] }; }, judge = (o, k, ok, why) => { audit[k][ok ? 0 : 1]++; if (!ok) wrong.push({ tag: o.tag, code: o.code, claim: o.message, found: why, stroke: o.stroke, budget: o.budget }); };
  for (const o of open.filter(o => o.status === 'infeasible' && !/ back /.test(o.tag))) {
    const s = o.stroke, need = 2 * (s.stamp === 'ring' ? 0.38 : 1) * s.radius * s.falloff / 8; seen[o.code] = (seen[o.code] ?? 0) + 1;
    if (o.code === 'anchor-resolution') judge(o, o.code, need < 8 * longest / 8192, `needs edges of ${need.toFixed(5)} du; the anchor grid resolves ${(longest / 8192).toExponential(1)} du`);
    else if (o.code === 'contact-penetration' && seen[o.code] % 10 === 1) { const m = core.build(redo(o), fx, ctx).meshes.eval, [a, b] = [0, 1].map(c => subset(m, f => m.faceComponent[f] === c)), g = gap(a, b, { maxDist: 0.2, cell: 0.05 }); judge(o, o.code, g.crossings > 0, `${g.crossings} own edge/face crossings, vertex gap ${g.vertexGap}`); }
    else if (o.code === 'feature-sampling' && !/extrapolated/.test(o.message) && seen[o.code] % 10 === 1) { const n = +o.message.match(/about ([0-9]+) triangles/)?.[1], q = redo(o); if (!(n > 0) || n > 300000) continue; q.budget.triangles = Math.ceil(n * 1.02); const r = core.build(q, fx, ctx); judge(o, o.code, r.status === 'ok' || r.code !== 'feature-sampling', `with ${q.budget.triangles} triangles: ${r.status} ${r.code}`); }
    else if (!audit[o.code]) audit.other[0]++;
  }
  R.check('status', 'infeasible claims hold when audited', wrong.length === 0, { requested: '0 false claims', achieved: `${wrong.length} false; ${JSON.stringify(Object.fromEntries(Object.entries(audit).map(([k, [a, b]]) => [k, `${a} true ${b} false`])))}`, guarantee: 'sampled', witness: wrong.slice(0, 2) }); R.note(`${audit.other[0]} infeasible cases with other codes were listed but not audited.`); }
{ const lone = open.filter(o => o.status === 'infeasible' && !(o.minTriangles > o.budget || o.message)); R.check('status', 'each infeasible case says what it lacks', lone.length === 0, { requested: 0, achieved: lone.length, witness: lone[0] }); }
R.out.data = { falseClaims: wrong, ranges: range, nominal, rows, count, notOk: open, faults }; R.note('A sweep observes the listed values only; it says nothing about values in between.'); table(rows, ['scalar', 'from', 'to', 'values', 'ok', 'infeasible', 'unverified', 'unexpected', 'distinct', 'okRange']); console.log('counts', JSON.stringify(count), `non-ok cases listed: ${open.length}\n`);
process.exit(R.finish());
