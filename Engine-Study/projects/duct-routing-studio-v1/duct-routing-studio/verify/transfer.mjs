// Transfer trial. Loads a fixture the construction was not developed on, through the public API only.
//   node verify/transfer.mjs [--fixture file] [--unadapted file] [--out file] [--strip inlet.resample]
// Run it after the core is frozen; the printed SHA-256 ties the outcome to that construction.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as M from './measure.mjs';
import { build, refine, toSnapshot, loadSnapshot } from '../core/index.js';

const root = fileURLToPath(new URL('..', import.meta.url)), args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const files = { adapted: option('--fixture', `${root}examples/transfer.json`), unadapted: option('--unadapted', `${root}examples/transfer-unadapted.json`) };
const COMMAND = ['node verify/transfer.mjs', ...args].join(' '), clone = (v) => JSON.parse(JSON.stringify(v));
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

const hash = createHash('sha256');
for (const f of readdirSync(`${root}core`).filter((n) => n.endsWith('.js')).sort()) hash.update(readFileSync(`${root}core/${f}`));
const coreSha256 = hash.digest('hex');

const checks = [];
let file = null, reproduce = COMMAND;
function check(name, pass, { expected = null, observed = null, witness = null, unit = null } = {}) {
  checks.push({ name, fixture: file, pass: Boolean(pass), expected, observed, unit, witness, reproduce });
  return Boolean(pass);
}
/** build() and the snapshot loader must diagnose, never throw. An exception is itself the recorded failure. */
function attempt(name, f) { try { return f(); } catch (e) { check(name, false, { expected: 'no exception', observed: String(e.stack).split('\n').slice(0, 4).join(' | ') }); return null; } }
const diagnosis = (r) => ({ status: r.status, issues: r.issues.map(({ code, stage, message, locks, requested, achieved, unit, witness, suggest }) => ({ code, stage, message, locks, requested, achieved, unit, witness, suggest })) });

/** Distance from a point to a closed polygon, with the position along it as a fraction of its edges. */
function onPolygon(x, points) {
  let best = { distance: Infinity, at: 0 };
  points.forEach((a, i) => { const b = points[(i + 1) % points.length], e = M.sub(b, a), t = Math.min(1, Math.max(0, M.dot(M.sub(x, a), e) / M.dot(e, e))), d = M.norm(M.sub(x, M.lerp(a, b, t))); if (d < best.distance) best = { distance: d, at: (i + t) / points.length }; });
  return best;
}

function measureFlange(side, ring, flange, mesh) {
  const loop = flange.loop, mark = flange.mark ?? 0, own = M.polygonMeasure(loop), diameter = own.perimeter / Math.PI, id = (v) => mesh.materialIds[v];
  const hits = loop.map((x) => onPolygon(x, ring.points)), worst = hits.reduce((b, h, i) => (h.distance > hits[b].distance ? i : b), 0);
  check(`${side}: all ${loop.length} loop samples lie on the exported ring`, hits[worst].distance <= 0.01 * diameter, { expected: `<= ${(0.01 * diameter).toFixed(4)}`, observed: hits[worst].distance, unit: 'du', witness: { sample: worst, position: loop[worst], nearestMaterialId: id(ring.vertices[Math.round(hits[worst].at * ring.vertices.length) % ring.vertices.length]) } });
  const seam = M.norm(M.sub(ring.points[0], loop[mark]));
  check(`${side}: material coordinate 0 sits on the mark`, seam <= 0.01 * diameter, { expected: 0, observed: seam, unit: 'du', witness: { sample: mark, vertex: ring.vertices[0], materialId: id(ring.vertices[0]) } });
  const turn = loop.map((_, i) => hits[(mark + i) % loop.length].at), back = turn.findIndex((v, i) => i > 1 && v <= turn[i - 1]);
  check(`${side}: samples keep their order along the ring`, back < 0, { expected: 'increasing material coordinate', observed: back < 0 ? 'increasing' : `sample ${back} steps back`, witness: back < 0 ? null : { sample: (mark + back) % loop.length } });
  check(`${side}: ring perimeter equals the loop within 1%`, Math.abs(ring.perimeter / own.perimeter - 1) <= 0.01, { expected: own.perimeter, observed: ring.perimeter, unit: 'du' });
  const lean = M.dot(ring.normal, M.unit(flange.tangent));
  check(`${side}: ring plane is normal to the flange tangent`, lean > 1 - 1e-9, { expected: 1, observed: lean });
}

function adaptedTrial() {
  file = files.adapted;
  const d = load(file), result = attempt('adapted request builds without an exception', () => build(d.request, d.fixture));
  if (!result) return null;
  check(`status is ${d.expect.status}`, result.status === d.expect.status, { expected: d.expect.status, observed: diagnosis(result), witness: result.issues[0]?.witness ?? null });
  const asked = Object.entries(d.request.adapters).flatMap(([side, a]) => Object.entries(a).filter(([, v]) => v !== null).map(([k, v]) => `${side}.${k}=${v}`)), applied = result.adaptersApplied.map((a) => `${a.flange}.${a.adapter}=${a.value}`);
  check('the adapters applied are exactly the ones requested', [...asked].sort().join() === [...applied].sort().join(), { expected: asked, observed: applied });
  if (!result.mesh) return { result: diagnosis(result), measured: null };
  for (const [name, verdict] of Object.entries(d.expect.goals ?? {})) { const g = result.goals.find((q) => q.name === name); check(`goal ${name} is ${verdict}`, g?.verdict === verdict, { expected: verdict, observed: g ?? null, witness: g?.witness ?? null, unit: g?.unit ?? null }); }

  const snapshot = attempt('snapshot survives text export and load', () => loadSnapshot(JSON.stringify(toSnapshot(result, d.fixture))));
  if (!snapshot) return { result: diagnosis(result), measured: null };
  const { mesh } = snapshot, id = (v) => mesh.materialIds[v], topology = M.auditTopology(mesh), quality = M.triangleQuality(mesh), rings = M.ringsOf(mesh), x = M.selfIntersections(mesh), advance = M.axialAdvance(rings), frames = M.frameContinuity(rings);
  const corner = (t) => ({ triangle: t, materialIds: [0, 1, 2].map((k) => id(mesh.indices[3 * t + k])) });
  check('triangles form an oriented manifold with the declared loops', topology.ok, { expected: [], observed: topology.problems });
  check('no degenerate triangle, no fan apex', quality.degenerate === 0 && quality.maxValence <= 8, { observed: { minArea: quality.minArea, maxValence: quality.maxValence }, witness: corner(quality.minAreaAt) });
  check('triangles do not cross', x.count === 0, { expected: 0, observed: x.count, witness: x.worst && { position: x.worst.position, triangles: x.worst.triangles.map(corner) } });
  check('no wall sample moves backwards between rings', advance.min > 0, { expected: '> 0', observed: advance.min, witness: { ...advance.at, materialId: id(advance.at.vertex) } });
  check('adjacent frames do not flip', frames.maxSeamStepDeg < 30 && frames.maxTurnDeg < 30, { expected: '< 30', observed: frames, unit: 'deg' });
  measureFlange('inlet', rings[0], d.fixture.flanges.inlet, mesh);
  measureFlange('outlet', rings.at(-1), d.fixture.flanges.outlet, mesh);
  const stations = d.request.stations.map((st) => { const q = M.ringNear(rings, st.s); check(`station ${st.s}: requested perimeter within 1%`, Math.abs(q.perimeter / st.perimeter - 1) <= 0.01, { expected: st.perimeter, observed: q.perimeter, unit: 'du', witness: { firstMaterialId: id(q.vertices[0]) } }); return { s: st.s, perimeter: q.perimeter, area: q.area }; });
  const cuts = rings.slice(0, -1).filter((_, i) => i % 9 === 4).map((_, i) => M.sectionBetween(mesh, rings, 9 * i + 4, 0.43));
  check('offset cuts between rings are single closed loops', cuts.every((c) => c.openChains === 0 && c.area > 0), { observed: cuts.map((c) => [c.s, c.perimeter, c.area]) });

  // S-bend: the strongest turns of the two halves point to opposite sides.
  const line = M.centreline(rings), bend = line.slice(1, -1).map((p, i) => M.sub(M.unit(M.sub(line[i + 2], p)), M.unit(M.sub(p, line[i])))), strongest = (list) => list.reduce((a, b) => (M.norm(b) > M.norm(a) ? b : a), [0, 0, 0]);
  const quarter = Math.floor(bend.length / 5), body = bend.slice(quarter, -quarter), half = Math.floor(body.length / 2), a = strongest(body.slice(0, half)), b = strongest(body.slice(half)), opposite = M.dot(a, b) / (M.norm(a) * M.norm(b));
  check('the exported route is an S-bend', opposite < 0, { expected: '< 0', observed: opposite });
  const chord = M.norm(M.sub(line.at(-1), line[0])), arc = M.polylineLength(line);

  let clearance = null;
  if (d.fixture.obstacle) {
    const c = M.meshBoxDistance(mesh, d.fixture.obstacle), core = result.checks.obstacle, need = d.request.requirements.clearance; clearance = c.value;
    check('core clearance matches the triangle distance', Math.abs(c.value - core.tessellated) <= 1.001e-3, { expected: c.value, observed: core.tessellated, unit: 'du', witness: corner(c.triangle) });
    check('triangles keep the required clearance', c.value >= need, { expected: `>= ${need}`, observed: c.value, unit: 'du', witness: corner(c.triangle) });
    check('obstacle is not inside the duct', M.boxInsideDuct(mesh, d.fixture.obstacle) === null, { observed: M.boxInsideDuct(mesh, d.fixture.obstacle) });
  }
  const fine = attempt('refine() builds without an exception', () => refine(result, d.fixture));
  if (fine) {
    check('doubled sampling keeps the status', fine.status === result.status, { expected: result.status, observed: diagnosis(fine) });
    if (fine.mesh) {
      const twice = M.ringsOf(loadSnapshot(JSON.stringify(toSnapshot(fine, d.fixture))).mesh), drift = Math.max(...rings.map((q) => Math.abs(M.ringNear(twice, q.s).perimeter / q.perimeter - 1)));
      check('ring perimeters change by less than 0.5% when sampling doubles', drift < 5e-3, { expected: '< 0.005', observed: drift });
    }
  }
  return { result: diagnosis(result), adaptersApplied: result.adaptersApplied, relabel: result.relabel, measured: { stations, chord, arc, clearance, frames, axialAdvance: advance.min, crossings: x.count, triangles: topology.faces } };
}

const diagnosed = (r) => r.status !== 'ok' && r.mesh === null && r.issues.length > 0 && r.issues.every((i) => i.code && i.message && i.locks.length);
function unadaptedTrial() {
  file = files.unadapted;
  const d = load(file), r = attempt('unadapted request builds without an exception', () => build(d.request, d.fixture));
  if (!r) return null;
  check(`without adapters the request comes back as a diagnosed "${d.expect.status}"`, r.status === d.expect.status && diagnosed(r), { expected: d.expect.status, observed: diagnosis(r), witness: r.issues[0]?.witness ?? null });
  return diagnosis(r);
}

/** Remove one requested adapter at a time; each absence needs its own diagnosis naming that adapter. */
function strippedTrials(wanted) {
  file = files.adapted;
  const d = load(file), rows = [];
  for (const [side, a] of Object.entries(d.request.adapters)) for (const [key, value] of Object.entries(a)) {
    if (value === null || (wanted && wanted !== `${side}.${key}`)) continue;
    const v = clone(d); v.request.adapters[side][key] = null; reproduce = `${COMMAND}${wanted ? '' : ` --strip ${side}.${key}`}`;
    const r = attempt(`strip ${side}.${key}`, () => build(v.request, v.fixture));
    if (!r) continue;
    const named = r.issues.some((i) => i.suggest?.includes(`adapters.${side}.${key}`));
    check(`without ${side}.${key} the request is refused and the missing adapter is named`, diagnosed(r) && named, { expected: `a diagnosis suggesting adapters.${side}.${key}`, observed: diagnosis(r), witness: r.issues[0]?.witness ?? null });
    rows.push({ removed: `${side}.${key}=${value}`, ...diagnosis(r) });
  }
  reproduce = COMMAND;
  return rows;
}

console.log(`Transfer trial\n  core sha256 ${coreSha256}\n  fixture     ${files.adapted}`);
const wanted = option('--strip', null), report = { schema: 'duct-transfer/1', command: COMMAND, node: process.version, coreSha256, fixtures: files };
if (!wanted) { report.adapted = adaptedTrial(); report.unadapted = unadaptedTrial(); }
report.stripped = strippedTrials(wanted);
const bad = checks.filter((c) => !c.pass), parameters = load(files.adapted).request;
report.passed = bad.length === 0;
report.firstFailure = bad.length ? { ...bad[0], parameters } : null;
report.failures = bad.length; report.parameters = parameters; report.checks = checks;

const short = (v) => { const s = JSON.stringify(v, (_, x) => (typeof x === 'number' ? Number(x.toPrecision(6)) : x)); return s.length > 260 ? `${s.slice(0, 260)}...` : s; };
for (const c of checks) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.pass ? (typeof c.observed === 'number' ? `  (${short(c.observed)}${c.unit ? ` ${c.unit}` : ''})` : '') : `\n         expected ${short(c.expected)}\n         observed ${short(c.observed)}\n         witness  ${short(c.witness)}\n         ${c.reproduce}`}`);
console.log('  Diagnosis when one adapter is removed:');
for (const s of report.stripped) console.log(`    ${s.removed.padEnd(28)} -> ${s.status} ${s.issues.map((i) => `${i.code}: ${i.message}`).join(' ')}`);
if (report.unadapted) console.log(`  All adapters removed -> ${report.unadapted.status} ${report.unadapted.issues.map((i) => i.code).join(', ')}`);
console.log(bad.length ? `First failure: ${bad[0].name}\n${bad.length} of ${checks.length} checks FAILED` : `All ${checks.length} checks passed. No first failure to record.`);
const out = option('--out', wanted ? null : `${root}verify/transfer-report.json`);
if (out) { writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`); console.log(`Wrote ${out}`); }
process.exitCode = bad.length ? 1 : 0;
