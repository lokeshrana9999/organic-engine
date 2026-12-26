// Sweeps, paired extremes and seeded mixed requests. `audit` compares what the core claims
// about one result with what the exported triangles show.
import * as core from '../core/index.js';
import * as M from './measure.mjs';

const { build, digest, merge, RANGES } = core;
const r = (path) => [RANGES[path].min, RANGES[path].max];
const center = (axis, lo, hi) => ({ range: [lo, hi], axis });
// Every primary scalar. Branch position has no documented range, so a working window is used.
export const SCALARS = {
  ...Object.fromEntries(['controls.rootBend', 'controls.middleBend', 'controls.tipBend', 'controls.roll', 'controls.curlLeft', 'controls.curlRight', 'controls.cup', 'controls.looseTip', 'route.wrap', 'base.yaw', 'base.pitch', 'base.roll'].map((k) => [`request.${k}`, { range: r(`request.${k}`) }])),
  ...Object.fromEntries(['radius', 'yaw', 'tilt', 'oval', 'taper', 'bend'].map((k) => [`fixture.branch.${k}`, { range: r(`fixture.branch.${k}`) }])),
  'fixture.branch.center.x': center(0, 10, 160), 'fixture.branch.center.y': center(1, -60, 60), 'fixture.branch.center.z': center(2, -50, 50),
};
const FREE = ['controls.rootBend', 'controls.middleBend', 'controls.tipBend', 'controls.roll', 'controls.curlLeft', 'controls.curlRight', 'controls.cup', 'controls.looseTip'].map((k) => `request.${k}`);
export const SWEEPS = [...Object.keys(SCALARS).map((k) => ({ scalar: k, mode: 'follow' })), ...FREE.map((k) => ({ scalar: k, mode: 'free' }))];
const START = { follow: { request: {}, fixture: {} }, free: { request: { mode: 'free' }, fixture: { branch: { center: [60, -40, 0] } } } };

export function put(start, path, value) { // returns a new { request, fixture }
  const o = structuredClone(start), parts = path.split('.'), last = parts.pop(); let c = o;
  const ax = SCALARS[path]?.axis; if (ax !== undefined) { const b = (o.fixture.branch ||= {}); b.center = [...(b.center || core.DEFAULT_FIXTURE.branch.center)]; b.center[ax] = value; return o; }
  for (const k of parts) c = c[k] ||= {}; c[last] = value; return o;
}
const say = (res) => res.issues.map((i) => i.code);

/** Independent look at one result. Returns measurements and the list of contradictions. */
export function audit(res, { crossings = true, closed = false } = {}) {
  const o = { status: res.status, codes: say(res), against: [], measured: {} }; if (!res.mesh) return o;
  const e = M.exported(res), mid = M.midSheet(e), line = M.materialLine(mid, 'spine'), L = e.fixture.blade.length, lim = e.request.limits, m = o.measured, no = (what, expected, observed, extra = {}) => o.against.push({ what, expected, observed, ...extra });
  const branch = M.branchFrom(e.fixture.branch), c = M.minClearance(e, branch), st = M.stretch(mid), arc = M.arcLength(line);
  m.clearance = c.d; m.stretch = st.worst; m.root = M.dist(line[0].p, e.request.base.position); m.length = arc.length - L; m.tip = line.at(-1).p; m.tightest = arc.tightest;
  m.strip = ['spine', 'left', 'right'].flatMap((w) => M.materialLine(mid, w).filter((q) => q.r[0] <= 5).map((q) => q.p)); // pinned strip, mid-surface
  // Holds for every shape, accepted or not.
  if (!(m.root <= 0.001)) no('root moved', '<= 0.001 mm', m.root);
  if (!(Math.abs(m.length) <= 0.05)) no('spine length', '<= 0.05 mm', m.length);
  if (closed) { const k = M.meshChecks(e); if (k.openEdges || k.duplicateEdges || !(k.minArea > 1e-6) || !(k.volume > 0)) no('mesh', 'closed, oriented, not degenerate', `${k.openEdges} open, ${k.duplicateEdges} duplicate, area ${k.minArea}, volume ${k.volume}`); }
  const hits = crossings ? M.selfCrossings(e, { limit: 1 }) : null; if (hits) m.crossings = hits.length;
  const where = (q) => ({ s: q.s, w: q.w, ids: q.ids });
  if (res.status === 'ok') {
    if (!(c.d >= -lim.penetration)) no('penetration', `>= ${-lim.penetration} mm`, c.d, where(c));
    if (!(st.worst <= lim.maxStretch + 1e-9)) no('stretch', `<= ${lim.maxStretch}`, st.worst, where(st.at));
    if (!(arc.tightest >= lim.minBendRadius * 0.99)) no('bend radius', `>= ${lim.minBendRadius} mm`, arc.tightest);
    if (hits?.length) no('self-crossing', 'none', `${hits[0].s.map((v) => v.toFixed(1)).join(' mm meets ')} mm`, hits[0]);
    if (res.route) {
      const { contactStart: a, contactEnd: b } = e.snap.route, h = e.fixture.blade.thickness / 2; let off = 0; for (const q of line) if (q.r[0] >= a && q.r[0] <= b) off = Math.max(off, Math.abs(branch.distance(q.p) - h)); m.contactDrift = off;
      if (!(off <= 0.02)) no('contact span off the branch', '<= 0.02 mm', off);
    }
  } else { // a refusal has to be real as well
    const s = o.codes;
    if ((s.includes('margin-clip') || s.includes('branch-clip')) && !(c.d < -lim.penetration)) no('claimed clip', `< ${-lim.penetration} mm`, c.d);
    if (s.includes('self-crossing') && hits && !hits.length) no('claimed self-crossing', 'a crossing', 'none found');
    if (res.issues.some((i) => i.code === 'unsupported-bend' && i.witness.limit !== undefined) && !(st.worst > lim.maxStretch)) {
      // The core judges the peak on the continuous strip; triangles average it. Measure again at double sampling.
      // If my average still stays under the limit the refusal is conservative: counted and listed, not a contradiction.
      const own = M.stretch(M.midSheet(M.exported(build(merge(res.request, { sampling: { refine: 2 } }), res.fixture)))).worst;
      if (!(own > lim.maxStretch)) o.conservative = { core: Math.max(res.stretch.max, -res.stretch.min), own };
    }
  }
  return o;
}

/** An 'ok' at baseline must survive double linear sampling. Within 5% of the stretch limit a flip is
 *  counted as sensitive to sampling; beyond that the baseline verdict was wrong. */
export function resample(q, res) {
  if (res.status !== 'ok') return null; const fine = build(merge(q.request, { sampling: { refine: 2 } }), q.fixture), lim = res.request.limits.maxStretch; if (!fine.mesh) return { status: fine.status, wrong: true, stretch: null, codes: say(fine) };
  const st = M.stretch(M.midSheet(M.exported(fine))), codes = say(fine); return { status: fine.status, codes, stretch: st.worst, at: st.at, wrong: fine.status !== 'ok' && !(codes.every((c) => c === 'unsupported-bend') && st.worst <= 1.05 * lim) };
}

const tally = () => ({ ok: 0, infeasible: 0, 'numerical-failure': 0, unverified: 0, skipped: 0, codes: {}, measuredOk: 0, crossingChecked: 0, conservative: 0 });
function count(t, a) { t[a.status]++; if (a.conservative) t.conservative++; for (const c of new Set(a.codes)) t.codes[c] = (t.codes[c] || 0) + 1; if (a.status === 'ok' && a.measured.clearance !== undefined) { t.measuredOk++; if (a.measured.crossings !== undefined) t.crossingChecked++; } }
const worse = (o, a) => { const m = a.measured; if (a.status === 'ok') { if (m.clearance < o.clearance) o.clearance = m.clearance; if (m.stretch > o.stretch) o.stretch = m.stretch; if (m.contactDrift > o.contactDrift) o.contactDrift = m.contactDrift; } if (m.root !== undefined) { o.root = Math.max(o.root, m.root); o.length = Math.max(o.length, Math.abs(m.length)); } };
const extremes = () => ({ clearance: Infinity, stretch: 0, contactDrift: 0, root: 0, length: 0 });

/** 101 values forward and back. Clearance, stretch, root and length are measured on every forward shape,
 *  crossings on every 5th; the backward pass must give the same digests. */
export function sweep({ scalar, mode }, n = 101) {
  const { range: [lo, hi] } = SCALARS[scalar], value = (i) => (i === n - 1 ? hi : lo + (hi - lo) * i / (n - 1)), t = tally(), worst = extremes(), against = [], digests = [], runs = []; let strip = null, stripMove = 0, refined = 0, flips = 0, first = null, last = null, jump = { step: 0 }; const steps = [];
  for (let i = 0; i < n; i++) {
    const q = put(START[mode], scalar, value(i)), res = build(q.request, q.fixture), a = audit(res, { crossings: i % 5 === 0 || say(res).includes('self-crossing'), closed: i % 20 === 0 }); count(t, a); worse(worst, a); digests.push(`${res.status}:${digest(res)}`);
    if (i % 10 === 0 && res.status === 'ok') { const f = resample(q, res); refined++; if (f.status !== 'ok') flips++; if (f.wrong) a.against.push({ what: 'verdict at double sampling', expected: 'ok, as at baseline', observed: `${f.status} ${f.codes.join('+')}, stretch ${f.stretch?.toFixed(4)}`, ...(f.at && { s: f.at.s, w: f.at.w, ids: f.at.ids }) }); }
    if (a.measured.strip && !scalar.includes('base.')) { strip ||= a.measured.strip; a.measured.strip.forEach((p, k) => { stripMove = Math.max(stripMove, M.dist(p, strip[k])); }); }
    for (const x of a.against) against.push({ name: `${mode} ${scalar} = ${value(i)}`, ...q, ...x, status: res.status });
    const tag = res.status === 'ok' ? 'ok' : a.codes.join('+'); if (runs.at(-1)?.tag === tag) runs.at(-1).to = value(i); else runs.push({ tag, from: value(i), to: value(i) });
    if (res.status !== 'ok' && !first) first = { value: value(i), status: res.status, codes: a.codes, message: res.issues[0]?.message, witness: res.issues[0]?.witness ?? null };
    if (res.status === 'ok') { if (last?.i === i - 1) { const step = M.dist(last.tip, a.measured.tip); steps.push(step); if (step > jump.step) jump = { step, from: value(i - 1), to: value(i), i }; } last = { i, tip: a.measured.tip }; }
  }
  let same = true; for (let i = n - 1; i >= 0; i--) { const q = put(START[mode], scalar, value(i)), res = build(q.request, q.fixture); if (`${res.status}:${digest(res)}` !== digests[i]) same = false; }
  // Halve the interval with the largest tip step: a continuous motion shrinks with it, a jump does not.
  if (jump.step > 0) {
    const tip = (v) => { const q = put(START[mode], scalar, v), x = build(q.request, q.fixture); return x.status === 'ok' ? x.tip.position : null; }; let a = jump.from, b = jump.to, A = tip(a), B = tip(b), left = jump.step;
    for (let k = 0; k < 10; k++) { const m = (a + b) / 2, C = tip(m); if (!C) { left = null; jump.gapAt = m; break; } if (M.dist(A, C) > M.dist(C, B)) { b = m; B = C; } else { a = m; A = C; } left = M.dist(A, B); }
    jump.after10Halvings = left; jump.continuous = left === null || left < 0.02 * jump.step + 1e-6;
  } else jump.continuous = true;
  steps.sort((a, b) => a - b); jump.median = steps[steps.length >> 1] ?? 0;
  return { scalar, mode, range: [lo, hi], samples: n, counts: t, worst, first, runs, jump, refined, flips, stripMove: strip ? stripMove : null, sameBack: same, against };
}

/** Corner pairs of all primary scalars, split into `parts` for the workers. */
export function pairs({ part, parts }) {
  const keys = Object.keys(SCALARS), t = tally(), worst = extremes(), against = []; let k = 0, n = 0;
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) for (const x of [0, 1]) for (const y of [0, 1]) {
    if (k++ % parts !== part) continue; n++;
    const q = put(put(START.follow, keys[i], SCALARS[keys[i]].range[x]), keys[j], SCALARS[keys[j]].range[y]), res = build(q.request, q.fixture), a = audit(res); count(t, a); worse(worst, a);
    for (const c of a.against) against.push({ name: `pair ${keys[i]} ${x ? 'max' : 'min'}, ${keys[j]} ${y ? 'max' : 'min'}`, ...q, ...c, status: res.status });
  }
  return { samples: n, counts: t, worst, against };
}

/** Request number `i` of a seed. Each scalar moves with probability 0.45, over a share of its range. */
export function mixed(seed, i) {
  const R = M.prng(seed * 100003 + i), pick = (...a) => a[Math.floor(R() * a.length)], share = pick(0.25, 0.5, 1), free = R() < 0.3; let q = structuredClone(START[free ? 'free' : 'follow']);
  for (const k of Object.keys(SCALARS)) {
    if (R() > 0.45) continue; const { range: [lo, hi], axis } = SCALARS[k], at = axis !== undefined ? [60, free ? -40 : -18, 0][axis] : k.endsWith('wrap') ? 120 : k.endsWith('radius') ? 14 : k.endsWith('oval') ? 1 : k.endsWith('looseTip') ? 30 : 0;
    q = put(q, k, at + share * ((lo + (hi - lo) * R()) - at));
  }
  if (R() < 0.3) q = put(q, 'fixture.branch.ovalAngle', 360 * R() - 180); if (R() < 0.3) q = put(q, 'fixture.blade.thickness', 0.2 + 1.3 * R()); if (R() < 0.3) q = put(q, 'fixture.blade.maxWidth', 8 + 32 * R());
  if (R() < 0.2) q = put(q, 'request.route.face', 'front'); if (R() < 0.2) q = put(q, 'request.response.margins', 'rigid'); if (R() < 0.2) q = put(q, 'request.response.strain', 'hold'); if (R() < 0.2) q = put(q, 'request.base.lockDirection', false);
  if (R() < 0.3) { const d = [0, 1, 2].map(() => 40 * R() - 20), c = q.fixture.branch?.center ?? core.DEFAULT_FIXTURE.branch.center; q.request.base = { ...q.request.base, position: d }; q.fixture.branch = { ...q.fixture.branch, center: c.map((v, k) => v + d[k]) }; } // whole setup moved
  return q;
}
export function random({ seed, from, to }) {
  const t = tally(), worst = extremes(), against = [], numerical = [];
  for (let i = from; i < to; i++) {
    const q = mixed(seed, i), res = build(q.request, q.fixture), a = audit(res, { closed: true }); count(t, a); worse(worst, a);
    if (res.status === 'numerical-failure') numerical.push({ i, codes: a.codes });
    for (const c of a.against) against.push({ name: `mixed seed ${seed} no. ${i}`, ...q, ...c, status: res.status });
  }
  return { samples: to - from, counts: t, worst, against, numerical };
}
