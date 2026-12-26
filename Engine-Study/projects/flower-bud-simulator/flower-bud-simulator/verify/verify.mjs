// Runs every check on one parsed snapshot and compares its claimed status with the measured one.
import { checkTopology, buildTrees, selfCrossings } from './topology.mjs';
import { allPairs, baseContact } from './contact.mjs';
import { measurePetals } from './measure.mjs';
import { sections } from './sections.mjs';
import { coverage } from './coverage.mjs';
import { TOL } from './tolerances.mjs';

export function verifySnapshot(snap, opts = {}) {
  const defects = [...snap.defects], warnings = [], add = (code, text, ids = [], geometry = false) => defects.push({ code, text, ids, ...(geometry ? { geometry } : {}) }), warn = (code, text, ids = []) => warnings.push({ code, text, ids });
  const report = { claimed: snap.status, opening: snap.opening, vertices: snap.nv, triangles: snap.nt, defects, warnings, tolerances: TOL };
  const finish = () => {
    // Shapes that pass through themselves or the base break an "ok" claim, but they are what "infeasible" admits to.
    report.geometryFailures = defects.filter((d) => d.geometry);
    if (snap.status !== 'ok') for (const d of report.geometryFailures) defects.splice(defects.indexOf(d), 1);
    report.verdict = judge(report, snap);
    if (report.verdict.unconfirmed) warn('UNCONFIRMED_LIMIT', report.verdict.reason);
    if (opts.strict) defects.push(...warnings.splice(0).map((w) => ({ ...w, strict: true })));
    report.exitCode = report.verdict.agrees && !defects.length ? 0 : 1;
    return report;
  };
  if (defects.some((d) => d.fatal)) return finish();
  const topo = checkTopology(snap); defects.push(...topo.defects); report.topology = topo.petals; report.recomputedHash = topo.hash;
  if (!topo.blocksOk || topo.defects.some((d) => ['MISSING_LIST', 'LIST_RANGE', 'SPINE_PAIRS'].includes(d.code))) return finish();

  const { trees, baseTree } = buildTrees(snap);
  report.petals = measurePetals(snap, trees);
  report.petals.forEach((p, i) => {
    p.selfCrossings = selfCrossings(snap, trees[i]);
    if (p.selfCrossings.count) add('SELF_CROSSING', `${p.id} passes through itself: ${p.selfCrossings.count} triangle pair(s), first ${p.selfCrossings.witness.triangles}`, [p.id], true);
    if (Math.abs(p.lengthDriftPct) > TOL.spineDriftPct) add('SPINE_DRIFT', `${p.id}: spine ${p.length.toFixed(3)} mm, ${p.lengthDriftPct.toFixed(2)}% from its rest length ${p.restLength.toFixed(3)} mm`, [p.id], true);
    if (p.lengthVsRequestedPct !== null && Math.abs(p.lengthVsRequestedPct) > TOL.spineDriftPct) add('LENGTH_VS_REQUEST', `${p.id}: spine ${p.length.toFixed(3)} mm, requested ${p.requestedLength.toFixed(3)} mm`, [p.id], true);
    if (p.requestedThickness && p.thickness.min < 0.8 * p.requestedThickness) warn('THIN', `${p.id}: thinnest reading ${p.thickness.min.toFixed(3)} mm, requested ${p.requestedThickness} mm`, [p.id]);
  });
  report.pairs = allPairs(snap, trees, opts.touch);
  report.base = baseContact(snap, trees, baseTree);
  for (const b of report.base) if (b.crossingOutsideStrip) add('BASE_CROSSING', `${b.id}: ${b.crossingOutsideStrip} triangle pair(s) outside the attachment strip pass through the base, depth ${b.depthOutsideStrip.toFixed(3)} mm, first ${b.witness.triangles}`, [b.id, 'base'], true);
  for (const p of report.petals) {
    let best = null; for (const q of report.pairs) if ((q.a === p.id || q.b === p.id) && (!best || q.distance < best.distance)) best = q;
    p.minGap = best?.distance ?? null; p.minGapTo = best ? (best.a === p.id ? best.b : best.a) : null;
  }
  const s = opts.sections ?? 6; if (s > 0) report.sections = sections(snap, s);
  if (report.sections?.openLoops) add('OPEN_SECTION', `${report.sections.openLoops} section loop(s) do not close`);
  const crossing = report.pairs.filter((p) => p.crossing), free = report.pairs.filter((p) => !p.crossing);
  const key = (p) => `${p.a}|${p.b}`, set = new Set(crossing.map(key)), stray = report.sections?.overlaps.filter((o) => !set.has(key(o))) ?? [];
  if (stray.length) add('SECTION_DISAGREES', `sections show overlap where the triangle test found none: ${stray.map((o) => `${o.a}-${o.b} at ${o.plane}`).join('; ')}`);
  if (opts.coverage) report.coverage = coverage(snap, opts.coverage === true ? {} : opts.coverage);
  const close = free.reduce((m, p) => (!m || p.distance < m.distance ? p : m), null), clearance = snap.request.clearance ?? null;
  report.summary = {
    crossingPairs: crossing.length, deepest: crossing.reduce((m, p) => (!m || p.depth > m.depth ? p : m), null),
    minDistance: crossing.length ? 0 : close?.distance ?? null, minFreeDistance: close?.distance ?? null, minFreePair: close ? [close.a, close.b] : null,
    inContact: free.filter((p) => p.inContact).length, touching: free.filter((p) => p.verdict === 'edge-touching').length, projecting: free.filter((p) => p.verdict === 'overlapping-in-projection').length, separate: free.filter((p) => p.verdict === 'separate').length,
    clearance, pairsBelowClearance: clearance === null ? null : free.filter((p) => p.distance < clearance).length,
    minThickness: Math.min(...report.petals.map((p) => p.thickness.min)), maxLengthDriftPct: Math.max(...report.petals.map((p) => Math.abs(p.lengthDriftPct))),
    tipsOutsideEnvelope: report.petals.filter((p) => p.tipState === 'outside').map((p) => p.id),
  };
  if (report.summary.pairsBelowClearance && snap.status === 'ok') { const n = report.summary; warn('BELOW_CLEARANCE', `${n.pairsBelowClearance} pair(s) do not cross but are closer than the requested ${clearance} mm; closest ${n.minFreePair.join('-')} at ${n.minFreeDistance.toFixed(4)} mm`, n.minFreePair); }
  checkClaims(snap, report, add);
  return finish();
}

/** Numbers and witnesses the snapshot itself states, tested against the measured ones. */
function checkClaims(snap, report, add) {
  const got = snap.json.achieved?.petals ?? {}, out = [];
  for (const p of report.petals) {
    const c = got[p.id]; if (!c) continue;
    for (const [name, claimed, measured] of [['spine length', c.spineLength, p.length], ['width', c.width, p.width]]) {
      if (typeof claimed !== 'number' || measured === null) continue;
      const pct = 100 * (claimed / measured - 1); out.push({ id: p.id, name, claimed, measured, pct });
      if (Math.abs(pct) > TOL.claimPct) add('CLAIMED_VALUE', `${p.id}: snapshot states ${name} ${claimed.toFixed(3)} mm, triangles give ${measured.toFixed(3)} mm (${pct.toFixed(2)}%)`, [p.id]);
    }
  }
  report.claimedValues = out; report.claimedCrossings = [];
  for (const m of snap.json.messages ?? []) {
    if (m.code !== 'CROSSING' || !Array.isArray(m.ids) || m.ids.length < 2) continue;
    const [a, b] = m.ids, found = a === b ? report.petals.some((p) => p.id === a && p.selfCrossings.count) : m.ids.includes('base') ? report.base.some((x) => m.ids.includes(x.id) && x.crossingPairs) : report.pairs.some((p) => p.crossing && ((p.a === a && p.b === b) || (p.a === b && p.b === a)));
    report.claimedCrossings.push({ ids: [a, b], confirmed: found });
    if (!found) add('CLAIMED_CROSSING_NOT_FOUND', `snapshot says ${a} and ${b} cross; the triangles do not`, [a, b]);
  }
}

/** Does the claimed status match the triangles? */
export function judge(report, snap) {
  const s = report.summary, claimed = snap.status;
  if (!s) return { agrees: false, measured: 'unmeasurable', reason: 'the mesh could not be measured' };
  const measured = s.crossingPairs ? 'crossing' : 'no-crossing', closest = s.deepest;
  if (claimed === 'ok') return s.crossingPairs ? { agrees: false, measured, reason: `claims ok, but ${s.crossingPairs} petal pair(s) cross; deepest ${closest.a}-${closest.b}, ${closest.depth.toFixed(3)} mm` } : { agrees: true, measured, reason: 'claims ok; no petals cross' };
  if (claimed === 'infeasible') {
    if (s.crossingPairs) return { agrees: true, measured, reason: `claims infeasible; ${s.crossingPairs} petal pair(s) cross` };
    if (report.geometryFailures.length) return { agrees: true, measured: 'self-or-base-failure', reason: `claims infeasible; no pair crosses, but ${report.geometryFailures.length} petal(s) fail on their own: ${report.geometryFailures[0].text}` };
    if (s.pairsBelowClearance) return { agrees: true, measured, reason: `claims infeasible; no crossing, but ${s.pairsBelowClearance} pair(s) are closer than the requested clearance` };
    // A displacement budget is authored, not visible in triangles: neither confirmed nor contradicted.
    const limit = (snap.json.messages ?? []).find((m) => m.level === 'error' && m.needed > m.budget);
    if (limit) return { agrees: true, unconfirmed: true, measured, reason: `claims infeasible because ${limit.ids?.join(' and ')} need ${Number(limit.needed).toFixed(2)} mm of a ${limit.budget} mm budget; the triangles show no crossing and no clearance shortfall, so they cannot confirm it` };
    return { agrees: false, measured, reason: 'claims infeasible, but the triangles show neither a crossing nor a clearance shortfall' };
  }
  if (claimed === 'unverified' || claimed === 'numerical-failure') return { agrees: !s.crossingPairs, measured, reason: `status ${claimed} makes no claim; triangles show ${measured}` };
  return { agrees: false, measured, reason: `status ${claimed} should not carry a mesh` };
}
