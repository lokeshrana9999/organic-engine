// npm run transfer   Runs the transfer fixture through the public API only: no viewer globals, no
// branch for any particular shape. Everything reported as "own" is measured on exported triangles.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { build, merge } from '../core/index.js';
import * as M from './measure.mjs';
import { audit, resample } from './sweeps.mjs';

const here = (p) => new URL(p, import.meta.url), T = JSON.parse(readFileSync(here('../examples/transfer-fixture.json'), 'utf8')), t0 = performance.now();
const hashes = Object.fromEntries(readdirSync(here('../core')).filter((f) => f.endsWith('.js')).sort().map((f) => [f, createHash('sha256').update(readFileSync(here(`../core/${f}`))).digest('hex')]));
const frozen = createHash('sha256').update(Object.entries(hashes).map((e) => e.join(' ')).join('\n')).digest('hex'), viewer = ['window', 'document'].filter((k) => k in globalThis);
const make = (request = {}, fixture = {}) => { const q = { request: merge(T.request, request), fixture: merge(T.fixture, fixture) }; return { q, r: build(q.request, q.fixture) }; };
const codes = (r) => [...new Set(r.issues.map((i) => i.code))], f = (v, n = 3) => (Number.isFinite(v) ? v.toFixed(n) : '-'), checks = [], check = (name, pass, note) => { checks.push({ name, pass, note }); console.log(`  ${pass ? 'pass' : 'FAIL'}  ${name}  - ${note}`); };
console.log(`Transfer: ${T.name}\ncore sha256 (all files) ${frozen}\nviewer globals: ${viewer.join() || 'none'}`);

// ---- 1. the fixture as given, with 'relax' ----
function measure(r) {
  const e = M.exported(r), branch = M.branchFrom(e.fixture.branch), mid = M.midSheet(e), sheets = { front: M.sheet(e, 'front'), back: M.sheet(e, 'back') };
  const touching = e.request.route.face, gap = e.request.limits.contactGap, contact = {};
  for (const w of ['spine', 'left', 'right']) { const rows = M.materialLine(sheets[touching], w).map((q) => ({ s: q.r[0], d: branch.distance(q.p) })); contact[w] = { nearest: rows.reduce((a, q) => (q.d < a.d ? q : a)), withinGap: M.intervalsBelow(rows, gap), tangentToTangent: w === 'spine' ? M.tangentByRoot(rows) : null }; }
  const st = (s) => { const q = M.stretch(s); return { max: q.max.value, min: q.min.value, at: { s: q.at.s, w: q.at.w, ids: q.at.ids } }; };
  return { clearance: { front: M.minClearance(sheets.front, branch), back: M.minClearance(sheets.back, branch) }, stretch: { front: st(sheets.front), back: st(sheets.back), mid: st(mid) }, contact, mid, e };
}
const main = make(), fine = make({ sampling: { refine: 2 } }), A = measure(main.r), B = measure(fine.r), own = A.contact.spine.tangentToTangent, says = main.r.contact.route, aud = audit(main.r, { closed: true });
console.log(`\nAs given (wrap ${main.q.request.route.wrap} deg, strain relax): core says ${main.r.status} ${codes(main.r).join()}`);
for (const [n, m] of [['baseline', A], ['double sampling', B]]) {
  console.log(`  ${n}: clearance front ${f(m.clearance.front.d, 4)} mm at s ${f(m.clearance.front.s, 1)}, back ${f(m.clearance.back.d, 4)} mm at s ${f(m.clearance.back.s, 1)}`);
  console.log(`    largest stretch mid ${f(100 * m.stretch.mid.max, 2)}%, front ${f(100 * m.stretch.front.max, 2)}%, back ${f(100 * m.stretch.back.max, 2)}%; compression mid ${f(100 * m.stretch.mid.min, 2)}%, front ${f(100 * m.stretch.front.min, 2)}%, back ${f(100 * m.stretch.back.min, 2)}%`);
  for (const w of ['spine', 'left', 'right']) { const c = m.contact[w]; console.log(`    ${w.padEnd(6)} within the contact gap: ${c.withinGap.map((v) => v.map((x) => x.toFixed(1)).join(' to ')).join(', ') || 'nowhere'}; nearest ${f(c.nearest.d, 3)} mm at s ${f(c.nearest.s, 1)}${c.tangentToTangent ? `; tangent to tangent ${f(c.tangentToTangent.start, 2)} to ${f(c.tangentToTangent.end, 2)} mm` : ''}`); }
}
console.log('');
const tol = main.q.request.limits.penetration, least = (m) => Math.min(m.clearance.front.d, m.clearance.back.d);
check('no viewer globals', !viewer.length, viewer.join() || 'none');
check('core accepts the fixture', main.r.status === 'ok', `${main.r.status} ${codes(main.r).join()}`);
check('faces stay out of the branch, baseline', least(A) >= -tol, `${f(least(A), 4)} mm, tolerance ${tol}`);
check('faces stay out of the branch, double sampling', least(B) >= -tol, `${f(least(B), 4)} mm`);
check('own stretch agrees with the core, and closes in at double sampling', Math.abs(B.stretch.mid.max - fine.r.stretch.max) < 0.002 && Math.abs(B.stretch.mid.max - fine.r.stretch.max) < Math.abs(A.stretch.mid.max - main.r.stretch.max) && fine.r.status === 'ok', `${f(100 * A.stretch.mid.max, 3)}% against ${f(100 * main.r.stretch.max, 3)}%; double sampling ${f(100 * B.stretch.mid.max, 3)}% against ${f(100 * fine.r.stretch.max, 3)}%, ${fine.r.status}`);
check('own contact interval agrees with the core', Math.max(Math.abs(own.start - says.start), Math.abs(own.end - says.end)) < 0.5, `${f(own.start, 2)} to ${f(own.end, 2)} against ${f(says.start, 2)} to ${f(says.end, 2)} mm`);

// ---- 2. how the blade adjusts ----
// Section turning from spine to edge: nominal (hold, rigid), opened (relax, rigid), opened and lifted (as given).
function adjust(title, controls) {
  const [nominal, opened, final] = [{ strain: 'hold', margins: 'rigid' }, { strain: 'relax', margins: 'rigid' }, { strain: 'relax', margins: 'lift' }].map((response) => make({ controls, response })), mids = [nominal, opened, final].map((q) => M.midSheet(M.exported(q.r))), L = T.fixture.blade.length, S = final.r.mesh.stations, rows = [];
  for (let s = 50; s <= 115; s += 5) {
    const i = Math.round(s / L * S), t = mids.map((m) => M.marginTurn(m, s)), row = { s, zone: final.r.spine.zones[i] };
    for (const side of ['left', 'right']) { const k = side === 'left' ? 'Left' : 'Right'; row[side] = { nominalDeg: t[0][side], openedDeg: t[1][side], finalDeg: t[2][side], ownKept: Math.abs(t[0][side]) > 0.5 ? t[1][side] / t[0][side] : null, coreKept: final.r.margins[`open${k}`][i], ownLiftDeg: t[2][side] - t[1][side], coreLiftDeg: final.r.margins[`lift${k}`][i] * t[2].half * t[2].share / M.DEG }; }
    rows.push(row);
  }
  console.log(`\n${title}: ${nominal.r.status} with rigid, held margins; ${opened.r.status} opened; ${final.r.status} opened and lifted\n  Section turning from spine to edge, degrees, + toward the front (own sections of the three builds)\n     s  zone       left: nominal  final  kept own/core  lift own/core   right: nominal  final  kept own/core  lift own/core`);
  for (const q of rows) { const c = (v) => `${f(v.nominalDeg, 2).padStart(8)}${f(v.finalDeg, 2).padStart(8)}   ${f(v.ownKept, 3)}/${f(v.coreKept, 3)}  ${`${f(v.ownLiftDeg, 2)}/${f(v.coreLiftDeg, 2)}`.padStart(13)}`; console.log(`  ${String(q.s).padStart(4)}  ${q.zone.padEnd(9)}  ${c(q.left)}       ${c(q.right)}`); }
  const sides = rows.flatMap((q) => [q.left, q.right]), kept = sides.filter((v) => v.ownKept !== null), keptErr = Math.max(...kept.map((v) => Math.abs(v.ownKept - v.coreKept))), liftErr = Math.max(...sides.map((v) => Math.abs(v.ownLiftDeg - v.coreLiftDeg)));
  check(`${title}: sections open by the share the core reports`, keptErr < 0.02, `largest difference ${f(keptErr, 4)}; flattest section keeps ${f(100 * Math.min(...kept.map((v) => v.ownKept)), 1)}%`);
  check(`${title}: sections lift by the angle the core reports`, liftErr < 0.5, `largest difference ${f(liftErr, 3)} deg; largest lift ${f(Math.max(...sides.map((v) => Math.abs(v.ownLiftDeg))), 1)} deg`);
  return { title, statuses: [nominal.r.status, opened.r.status, final.r.status], codes: [nominal, opened, final].map((q) => codes(q.r)), rows };
}
const sections = [adjust('As given', {}), adjust('Margins curled toward the branch', { cup: 0, curlLeft: -35, curlRight: -20 })];

// ---- 3. first unsupported bend, with 'hold' and in sweeps ----
const describe = (q, r, how) => {
  const a = audit(r), e = r.mesh && M.exported(r), st = e && M.stretch(M.midSheet(e)), i = r.issues[0] ?? {}, w = i.witness ?? {}, near = e && Number.isFinite(w.s) ? e.ids[(() => { let b = 0, bd = Infinity; for (let v = 0; v < e.ids.length; v++) { const d = Math.hypot(e.rest[3 * v] - w.s, e.rest[3 * v + 1] - (w.w ?? 0)); if (d < bd) { bd = d; b = v; } } return b; })()] : null;
  return { how, status: r.status, codes: codes(r), message: i.message, fixture: q.fixture, request: q.request, witness: { ...w, nearestMaterialId: near, ownWorstTriangleIds: st?.at.ids, ownWorstAt: st && { s: st.at.s, w: st.at.w } }, expected: `stretch <= ${q.request.limits.maxStretch}`, observed: { coreStretch: r.stretch?.max, ownStretch: st?.worst }, independent: a.against };
};
let nth = 0; rmSync(here('./out/transfer'), { recursive: true, force: true }); mkdirSync(here('./out/transfer'), { recursive: true });
const record = (d) => { const file = `verify/out/transfer/${++nth}-${d.how.replace(/[^a-z0-9.-]+/gi, '-')}.json`; writeFileSync(here(`../${file}`), JSON.stringify({ name: d.how, what: d.codes.join('+'), expected: d.expected, observed: d.observed.ownStretch, ids: d.witness.ownWorstTriangleIds, request: d.request, fixture: d.fixture }, null, 1)); return { ...d, reproduce: `node verify/repro.mjs ${file}` }; };
const show = (d) => console.log(`  ${d.how}: ${d.status} ${d.codes.join('+')}\n    ${d.message}\n    expected ${d.expected}; observed core ${f(d.observed.coreStretch, 4)}, own ${f(d.observed.ownStretch, 4)} at s ${f(d.witness.ownWorstAt?.s, 1)}, w ${f(d.witness.ownWorstAt?.w, 1)} mm, triangle ids ${d.witness.ownWorstTriangleIds}\n    ${d.reproduce}`);
const failures = [], contradictions = aud.against.map((x) => ({ where: 'as given', ...x })), sweeps = [];
const hold = make({ response: { strain: 'hold' } }); console.log(`\nWith strain 'hold' the fixture as given is ${hold.r.status}.`);
if (hold.r.status !== 'ok') { const d = record(describe(hold.q, hold.r, 'fixture as given, hold')); failures.push(d); show(d); }
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => +(a + (b - a) * i / n).toFixed(6));
for (const strain of ['hold', 'relax']) for (const [name, values, patch] of [
  ['wrap', span(0, 270, 135), (v) => [{ route: { wrap: v } }, {}]], ['branch bend', span(0, 0.015, 60), (v) => [{}, { branch: { bend: v } }]], ['branch oval', span(1, 0.5, 50), (v) => [{}, { branch: { oval: v } }]],
]) {
  const runs = []; let first = null, ok = 0; const flips = [];
  for (const v of values) {
    const [rq, fx] = patch(v), { q, r } = make({ response: { strain }, ...rq }, fx), tag = r.status === 'ok' ? 'ok' : codes(r).join('+'); if (runs.at(-1)?.tag !== tag) runs.push({ tag, from: v }); runs.at(-1).to = v;
    if (r.status === 'ok') { ok++; const a = audit(r, { crossings: false }); for (const x of a.against) contradictions.push({ where: `${strain}, ${name} ${v}`, ...x }); const z = ok % 4 === 1 ? resample(q, r) : null; if (z?.wrong) flips.push({ value: v, was: r.stretch.max, now: z.stretch }); }
    else if (!first) first = describe(q, r, `${strain}, ${name} ${v}`);
  }
  sweeps.push({ strain, name, values: values.length, ok, runs, flips }); console.log(`\nSweep of ${name}, ${strain}: ${runs.map((x) => `${x.tag} ${x.from} to ${x.to}`).join('; ')}${flips.length ? `\n  accepted at baseline, refused at double sampling: ${flips.map((x) => `${x.value} (${f(100 * x.was, 1)}% to ${f(100 * x.now, 1)}%)`).join(', ')}` : ''}`);
  if (first) { const d = record(first); failures.push(d); show(d); } else console.log('  no failure in this range');
}
console.log('');
const supported = failures.filter((d) => d.codes.includes('unsupported-bend')); check('first unsupported bend is confirmed by own stretch', supported.length > 0 && supported[0].observed.ownStretch > 0.12 && supported.every((d) => d.observed.ownStretch > 0.12 || d.observed.coreStretch < 1.05 * 0.12), `${supported.filter((d) => d.observed.ownStretch > 0.12).length} of ${supported.length} are over the limit in my triangles too; the rest sit within 5% above it in the core's peak measure`);
check('no accepted pose is contradicted at baseline', !contradictions.length, contradictions.length ? `${contradictions.length}, worst ${f(Math.min(...contradictions.filter((c) => c.what === 'penetration').map((c) => c.observed)), 4)} mm; first at ${contradictions[0].where}: ${contradictions[0].what}` : 'none');
const flips = sweeps.flatMap((q) => q.flips.map((x) => `${q.strain} ${q.name} ${x.value}`)); check('accepted poses stay accepted at double sampling', !flips.length, flips.length ? flips.join(', ') : 'every 4th accepted value rebuilt');
const failed = checks.filter((c) => !c.pass).length, seconds = (performance.now() - t0) / 1000, strip = ({ mid, e, ...m }) => m;
writeFileSync(here('./out/transfer.json'), JSON.stringify({ version: 1, name: T.name, coreFiles: hashes, coreSha256: frozen, viewerGlobals: viewer, seconds, status: main.r.status, baseline: strip(A), doubleSampling: strip(B), coreContact: says, sections, firstFailures: failures, sweeps, contradictions, checks }, null, 1));
console.log(`\n${checks.length - failed} of ${checks.length} checks pass, ${seconds.toFixed(1)} s. Wrote verify/out/transfer.json`); process.exitCode = failed ? 1 : 0;
