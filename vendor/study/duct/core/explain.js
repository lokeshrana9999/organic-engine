// Lock diagnosis: release one lock at a time and see which release alone removes the conflict.
import { build } from './build.js';
import { mad, unit } from './math.js';

const clears = (r) => r.status === 'ok' && r.goals.every((g) => g.verdict === 'pass');

/**
 * Smallest x in [0, max] for which trial(x) clears: a coarse scan and bisection on a light mesh, then
 * confirmed at the requested sampling. Later scan intervals are not searched, so this is an observation.
 */
function firstClear(trial, max, scan = 16) {
  let lo = 0, hi = null;
  if (clears(trial(0, true))) hi = 0;
  for (let k = 1; k <= scan && hi === null; k++) {
    if (!clears(trial((max * k) / scan, true))) { lo = (max * k) / scan; continue; }
    hi = (max * k) / scan;
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (clears(trial(mid, true))) hi = mid; else lo = mid; }
  }
  for (let i = 0; hi !== null && i < 8; i++, hi += 0.002 * max) {
    const result = trial(hi, false);
    if (clears(result)) return { amount: hi, result };
  }
  return null;
}

/**
 * Explains a failed build or a missed goal. A lock is the cause when releasing it alone is enough; several entries can qualify.
 */
export function explainLocks(request, fixture) {
  const now = build(request, fixture), q = now.requested;
  if (clears(now)) return { conflict: false, status: now.status, cause: null, locks: [], trials: [] };
  const direct = now.issues[0];
  if (!q || (direct && ['pre-solve', 'route', 'flange', 'cover', 'request', 'frame', 'section'].includes(direct.stage))) {
    return { conflict: true, status: now.status, cause: direct.locks[0] ?? null, locks: direct.locks, message: direct.message, suggest: direct.suggest, trials: [] };
  }
  if (q.hold === 'area' && now.goals.some((g) => g.name === 'perimeter' && g.verdict === 'fail')) {
    // Every other release would still let the perimeter grow, so test this one first.
    const held = build({ ...q, hold: 'perimeter' }, fixture), left = held.goals.filter((g) => g.verdict !== 'pass').map((g) => g.name);
    if (held.status === 'ok' && !left.includes('perimeter')) {
      return { conflict: true, status: now.status, cause: 'hold', locks: ['hold'], message: 'Holding area lets the perimeter grow.',
        suggest: `Hold perimeter instead.${left.length ? ` The ${left.join(' and ')} goal would then be missed.` : ''}`,
        trials: [{ lock: 'hold', resolves: left.length === 0, change: 'hold perimeter instead of area', needed: { hold: 'perimeter' }, unit: null }] };
    }
  }
  const at = (light) => (light ? { ...q, sampling: { stations: 40, around: 32 } } : q);
  const chord = Math.hypot(...fixture.flanges.inlet.origin.map((v, i) => v - fixture.flanges.outlet.origin[i]));
  const lock = q.route.lengthLock, down = unit(lock.direction), trials = [];
  const slide = (sign) => (x, light) => build({ ...at(light), route: { ...q.route, handles: q.route.handles.map((h) => mad(h, down, sign * x)), lengthLock: { ...lock, enabled: false } } }, fixture);
  const best = [1, -1].map((s) => ({ s, hit: firstClear(slide(s), chord / 3) })).filter((v) => v.hit).sort((a, b) => a.hit.amount - b.hit.amount)[0];
  const name = lock.enabled ? 'length' : 'handles';
  trials.push(best
    ? { lock: name, resolves: true, change: lock.enabled ? `let the route grow to ${best.hit.result.achieved.length.smooth.toFixed(3)} du` : `slide both handles ${(best.s * best.hit.amount).toFixed(3)} du along the slack direction`, needed: { length: best.hit.result.achieved.length.smooth, handleShift: best.s * best.hit.amount }, unit: 'du' }
    : { lock: name, resolves: false, change: null, needed: null, unit: 'du' });
  const interior = (f, light) => ({ ...at(light), stations: q.stations.map((st, k) => (k === 0 || k === 4 ? st : { ...st, ...f(st) })) });
  const flat = firstClear((x, light) => build(interior((st) => ({ aspect: Math.max(st.aspect, 1 + x) }), light), fixture), 5, 10);
  trials.push(flat ? { lock: 'aspect', resolves: true, change: `flatten the interior stations to aspect ${(1 + flat.amount).toFixed(3)}`, needed: { aspect: 1 + flat.amount, minArea: Math.min(...flat.result.achieved.series.area) }, unit: 'ratio' } : { lock: 'aspect', resolves: false, change: null, needed: null, unit: 'ratio' });
  const thin = firstClear((x, light) => build(interior((st) => ({ perimeter: st.perimeter * (1 - x) }), light), fixture), 0.6, 10);
  trials.push(thin ? { lock: 'perimeter', resolves: true, change: `cut the interior perimeters by ${(100 * thin.amount).toFixed(1)}%`, needed: { perimeterScale: 1 - thin.amount }, unit: 'ratio' } : { lock: 'perimeter', resolves: false, change: null, needed: null, unit: 'ratio' });
  const cause = trials.find((t) => t.resolves);
  const missed = now.goals.find((g) => g.verdict !== 'pass');
  return { conflict: true, status: now.status, cause: cause?.lock ?? null, locks: trials.filter((t) => t.resolves).map((t) => t.lock),
    message: missed ? `The ${missed.name} goal asks for ${missed.requested} and the duct reaches ${missed.achieved.toFixed(4)}.` : direct?.message,
    suggest: cause ? `Release ${cause.lock}: ${cause.change}.` : 'No single release resolves this conflict within the searched range.', trials };
}

/** Build named variants of one base request and tabulate what separates them. */
export function compareOptions(base, fixture, options) {
  const rows = options.map((o) => {
    const request = { ...base, ...o.request, route: { ...base.route, ...o.request.route }, stations: o.request.stations ?? base.stations };
    const r = build(request, fixture), a = r.achieved;
    return { name: o.name, request, result: r, status: r.status, length: a?.length.smooth ?? null,
      perimeterError: a ? Math.max(...a.stations.map((s) => Math.abs(s.perimeterError))) : null,
      clearance: r.checks?.obstacle.value ?? null, minArea: a ? Math.min(...a.series.area) : null, minOpposing: a ? Math.min(...a.series.opposing) : null,
      minBendRadius: a?.minimumBendRadius.value ?? null, goalsMet: r.status === 'ok' && r.goals.every((g) => g.verdict === 'pass'),
      explanation: explainLocks(request, fixture) };
  });
  const built = rows.filter((r) => r.length !== null), L = built.map((r) => r.length);
  return { rows, sameLength: built.length === rows.length && Math.max(...L) - Math.min(...L) < 1e-6 * Math.max(...L), samePerimeter: built.every((r) => r.perimeterError < 0.01) };
}
