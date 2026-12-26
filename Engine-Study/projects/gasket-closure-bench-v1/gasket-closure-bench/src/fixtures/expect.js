// Compares an inspection report with an expectation. The expectation is never
// adjusted here; a mismatch is returned as data for the caller to record.
//
// Static `expected` fields, all optional except verdict:
//   verdict, codes (all must appear), codesAnyOf (one must appear), classes (event classes that must appear),
//   coverage { fraction, totalArea: { value, tol }, endpoints, interruption: { s, tol, class, nearEnd } },
//   path { status }, topology { components }, counts { name: number }, notes,
//   alternatives [ { ...replacement fields, reason } ]: other answers the geometry honestly allows.
// Motion `expected` fields:
//   verdict, states (segment states in order, ignoring segments shorter than 1e-3),
//   events [ { type, t, kind } ] (the reported bracket must contain t), codes, alternatives, notes.

const near = (x, { value, tol }) => typeof x === 'number' && Math.abs(x - value) <= tol;

function compareStatic(report, e) {
  const out = [];
  const check = (ok, field, expected, observed) => { if (!ok) out.push({ field, expected, observed: observed ?? null }); };
  const codes = new Set([...(report.events ?? []), ...(report.reasons ?? [])].map((x) => x.code));
  const classes = new Set((report.events ?? []).map((x) => x.class));
  check(report.verdict === e.verdict, 'verdict', e.verdict, report.verdict);
  for (const c of e.codes ?? []) check(codes.has(c), 'codes', c, [...codes]);
  if (e.codesAnyOf) check(e.codesAnyOf.some((c) => codes.has(c)), 'codesAnyOf', e.codesAnyOf, [...codes]);
  for (const c of e.classes ?? []) check(classes.has(c), 'classes', c, [...classes]);
  for (const [k, v] of Object.entries(e.counts ?? {})) check(report.counts?.[k] === v, `counts.${k}`, v, report.counts?.[k]);
  if (e.path) check(report.path?.status === e.path.status, 'path.status', e.path.status, report.path?.status);
  if (e.topology) check(report.topology?.components === e.topology.components, 'topology.components', e.topology.components, report.topology?.components);
  const c = e.coverage ?? {}, seen = report.coverage ?? {};
  for (const k of ['fraction', 'totalArea']) if (c[k]) check(near(seen[k], c[k]), `coverage.${k}`, c[k], seen[k]);
  for (const [k, v] of Object.entries(c.endpoints ?? {})) check(seen.endpoints?.[k] === v, `coverage.endpoints.${k}`, v, seen.endpoints?.[k]);
  if (c.interruption) {
    const w = c.interruption;
    const hit = (seen.interruptions ?? []).some((i) => Math.abs(i.s0 - w.s[0]) <= w.tol && Math.abs(i.s1 - w.s[1]) <= w.tol
      && (w.class === undefined || i.class === w.class) && (w.nearEnd === undefined || (i.nearEnd ?? null) === w.nearEnd));
    check(hit, 'coverage.interruption', w, seen.interruptions);
  }
  return out;
}

function compareMotion(report, e) {
  const out = [];
  const check = (ok, field, expected, observed) => { if (!ok) out.push({ field, expected, observed: observed ?? null }); };
  check(report.verdict === e.verdict, 'verdict', e.verdict, report.verdict);
  const segments = report.segments ?? [];
  const span = segments.length ? segments[segments.length - 1].t1 - segments[0].t0 : 0;
  const states = segments.filter((s) => s.t1 - s.t0 > 1e-3 * span).map((s) => s.state).filter((s, i, a) => s !== a[i - 1]);
  if (e.states) check(states.join() === e.states.join(), 'states', e.states, states);
  const codes = new Set([...segments, ...(report.reasons ?? [])].map((x) => x.code));
  for (const c of e.codes ?? []) check(codes.has(c), 'codes', c, [...codes]);
  for (const w of e.events ?? []) {
    // 1e-9 covers rounding of the ideal time in Float64, not detector error.
    const hit = (report.events ?? []).some((x) => x.type === w.type && x.bracket[0] - 1e-9 <= w.t && w.t <= x.bracket[1] + 1e-9
      && (w.kind === undefined || x.kind === w.kind));
    check(hit, 'events', w, (report.events ?? []).slice(0, 8).map(({ type, bracket, kind }) => ({ type, bracket, kind })));
  }
  return out;
}

/** Returns [] when the report matches the expectation or one of its alternatives, else the list of mismatches. */
export function compareReport(report, expected) {
  const compare = report.schema === 'gasket-closure-interval' ? compareMotion : compareStatic;
  const { alternatives = [], ...main } = expected;
  const mismatches = compare(report, main);
  if (!mismatches.length || alternatives.some((alt) => compare(report, { ...main, ...alt }).length === 0)) return [];
  return mismatches;
}
