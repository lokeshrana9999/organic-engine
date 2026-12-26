// Shared orchestration and printing for verify.js and transfer.js.
import { runTasks } from './pool.js';
import { SCALARS, SEED, loadPair, specOf, baseRequest, getKey, usable } from './suite.js';

/** All trials for one or more fixture pairs: close look, sweeps, then paired extremes and mixed requests. */
export async function runFixtures(pairsOf, { steps = 101, mixedCount = 200, onDone } = {}) {
  const names = Object.keys(pairsOf), first = names.flatMap((fixture) => [{ kind: 'statics', args: { fixture, src: pairsOf[fixture] } }, ...SCALARS.map((key) => ({ kind: 'sweep', args: { fixture, src: pairsOf[fixture], key, steps } }))]);
  const a = await runTasks(first, { onDone }), second = [];
  for (const fixture of names) {
    const fx = loadPair(pairsOf[fixture]), spec = specOf(fx), ranges = {};
    for (const key of SCALARS) { const row = a.find((r, i) => first[i].args.fixture === fixture && first[i].args.key === key), d = getKey(baseRequest(fx, key), key), full = spec[key] ? [spec[key].min, spec[key].max] : [d, d]; ranges[key] = { ok: usable(row ?? {}, d), full }; }
    second.push({ kind: 'pairs', args: { fixture, src: pairsOf[fixture], ranges } }, { kind: 'mixed', args: { fixture, src: pairsOf[fixture], ranges, count: mixedCount, seed: SEED } });
  }
  return [...a, ...(await runTasks(second, { onDone }))];
}

const f = (x, d = 3) => (x === undefined || x === null || !Number.isFinite(x) ? '-' : Math.abs(x) > 0 && Math.abs(x) < 10 ** -d ? x.toExponential(1) : x.toFixed(d));
const pad = (row, w) => row.map((c, i) => String(c).padEnd(w[i])).join('  ').trimEnd();
export function table(head, rows) { const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length))); console.log('  ' + pad(head, w)); console.log('  ' + w.map((n) => '-'.repeat(n)).join('  ')); for (const r of rows) console.log('  ' + pad(r, w)); }

export function printFixture(name, results) {
  const mine = results.filter((r) => r.fixture === name), st = mine.find((r) => r.kind === 'statics');
  console.log(`\n== ${name} ==`);
  if (st?.rows) {
    console.log(' Close look (sampled geometry, exact index topology)');
    table(['request', 'smp', 'status', 'vert', 'tri', 'loops', 'euler', 'comp', 'drift% max', 'join ap/mt deg', 'turn deg', 'quality', 'clear mm', 'self-x', 'pinned', 'held', 'response err'], st.rows.map((r) => (r.status !== 'ok' ? [r.label, r.sampling, `${r.status} ${r.code}`, ...Array(14).fill('-')] : [r.label, r.sampling, 'ok', r.vertices, r.triangles, r.topology.boundaryLoops, r.topology.euler, r.topology.components, f(Math.max(...Object.values(r.values).map((v) => v.driftPct))), `${f(r.turn.aperture.deg, 2)}/${f(r.turn.mount.deg, 2)}`, f(r.sharpestTurn.deg, 1), f(r.minQuality), `${f(r.lumen?.minClearance, 2)}>=${r.lumen?.required}`, r.selfIntersections, f(r.pinnedDrift, 1), f(r.heldDrift, 1), f(r.response?.maxError)])));
    const d = st.rows.find((r) => r.status === 'ok'); if (d) table(['default request', 'requested', 'measured from triangles', 'unit', 'drift %'], Object.entries(d.values).map(([k, v]) => [k, f(v.requested), f(v.measured), v.unit, f(v.driftPct)]));
    for (const r of st.rows) if (r.offsetCuts) console.log(`  offset cuts, ${r.label}: ${r.offsetCuts.cuts} planes on both samplings, area differs <= ${f(r.offsetCuts.maxAreaPct)}%, centroid <= ${f(r.offsetCuts.maxCentroid)} mm, lengthwise <= ${f(r.offsetCuts.maxLengthPct)}%`);
    if (st.solid && !st.solid.thickness) console.log('  solid: none delivered');
    if (st.solid?.thickness) console.log(`  solid (separate from the lining): closed=${st.solid.boundaryEdges === 0}, volume ${f(st.solid.volume, 1)} mm3, wall ${f(st.solid.thickness.min)}..${f(st.solid.thickness.max)} mm (asked ${st.solid.asked}), volume / (area x thickness) ${f(st.solid.volume / st.solid.areaTimesThickness)}, self-x ${st.solid.selfIntersections}`);
    if (st.mirrored) console.log(`  reversed input: ${st.mirrored.status}, correspondence differs by <= ${f(st.mirrored.maxCorrespondenceDifferenceTurns, 4)} turn`);
    if (st.session) console.log(`  session rules: ${Object.entries(st.session).map(([k, v]) => `${k}=${v}`).join('; ')}`);
  }
  const sw = mine.filter((r) => r.kind === 'sweep' && r.intervals);
  if (sw.length) { console.log(' Sweeps, forward and back (sampled)'); table(['scalar', 'range', 'accepted', 'feasible part', 'drift% max', 'quality min', 'clear min', 'turn max', 'profile err', 'largest step mm', 'fwd-back mm'], sw.map((r) => [r.key, `${f(r.range[0], 2)}..${f(r.range[1], 2)} ${r.unit ?? ''}`, `${r.accepted}/${r.steps}`, r.intervals.map(([a, b]) => `${f(a, 2)}..${f(b, 2)}`).join(', ') || 'none', f(r.worstDrift.drift), f(r.minQuality.value), f(r.minClearance, 2), f(r.sharpestTurn.deg, 1), f(r.responseProfileError), f(r.largestStep), f(r.repeatError)])); }
  const co = mine.filter((r) => r.label); if (co.length) { console.log(' Combinations, replayed in reverse (sampled)'); table(['trial', 'accepted', 'drift% max', 'quality min', 'clear min', 'fwd-back mm', 'cold vs warm mm'], co.map((r) => [r.label, `${r.accepted}/${r.requested}`, f(r.worstDrift?.drift), f(r.minQuality?.value), f(r.minClearance, 2), f(r.repeatError), `${f(r.coldVsWarm?.maxDifference)} (${r.coldVsWarm?.compared})`])); }
}
export function printRefusals(results) {
  const all = results.flatMap((r) => r.refusals); console.log(`\n== Refused requests: ${all.reduce((s, r) => s + r.count, 0)} (counted, not dropped) ==`);
  if (all.length) table(['fixture', 'trial', 'status', 'code', 'count', 'first witness'], all.map((r) => [r.fixture, r.trial, r.status, r.code, r.count, JSON.stringify(r.first.parameters, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)).slice(0, 90)]));
}
export function printFailures(results) {
  const all = results.flatMap((r) => r.failures); console.log(`\n== Failures: ${all.length} distinct ==`);
  for (const x of all) console.log(` FAIL ${x.fixture}: ${x.check} (x${x.count})\n   parameters ${JSON.stringify(x.parameters)}\n   expected ${JSON.stringify(x.expected)}  observed ${JSON.stringify(x.observed)}\n   witness IDs ${JSON.stringify(x.witnessIds)}\n   ${x.repro}`);
  return all;
}
export const EVIDENCE = {
  exact: ['Index topology (two faces per interior edge, one fan per vertex, orientation, components, Euler number, boundary loops) depends only on the triangle list. The list was compared after every edit and is frozen, so these hold for every shape a session can produce with that list.', 'Pinned IDs are compared with the fixture file at zero tolerance on every accepted request.'],
  sampled: ['Dimensions, join angles, triangle quality, held drift, coincidence, clearance and the open route were measured at the listed requests only. Nothing is claimed between samples.', 'Self-intersection, hanging nodes and wall continuity between sections were measured at every 10th sweep step, every 5th combination and all close looks.', 'The route is exact on each cut plane; between planes only the cast tracks were tested.'],
};
export function printEvidence() { console.log('\n== What kind of evidence this is =='); for (const x of EVIDENCE.exact) console.log(` EXACT    ${x}`); for (const x of EVIDENCE.sampled) console.log(` SAMPLED  ${x}`); }
export const totals = (results) => ({ checkedMeshes: results.reduce((s, r) => s + r.checked, 0), attempts: results.reduce((s, r) => s + r.edits, 0), byStatus: results.reduce((o, r) => { for (const [k, v] of Object.entries(r.byStatus)) o[k] = (o[k] ?? 0) + v; return o; }, {}) });
