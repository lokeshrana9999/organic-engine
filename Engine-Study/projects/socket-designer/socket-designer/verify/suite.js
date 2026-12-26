// Trial definitions. Everything goes through the public API (src/core/index.js), is exported with toSnapshot,
// passed through JSON text, and only then measured by checks.js.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { build, openSession, defaultRequest, parameterSpec, importPart, toSnapshot, loadSnapshot } from '../src/core/index.js';
import * as M from './measure.js';
import { ROOT, TARGETS, readPart, fileUrl, facts, check, checkSolid, crossCheck, driftPct } from './checks.js';

export const FIXTURES = {
  round: { panel: 'fixtures/round.panel.json', tube: 'fixtures/round.tube.json' },
  oblique: { panel: 'fixtures/oblique.panel.json', tube: 'fixtures/oblique.tube.json' },
  transfer: { panel: 'fixtures/round.panel.json', tube: 'fixtures/transfer.tube.json' },
};
export const SCALARS = ['width', 'length', 'sideBias', 'tiltDeg', 'adapterRadius', 'blendLength', 'heldStation', 'response', 'flex.amplitude', 'flex.rockDeg'];
export const SEED = 20260607;

const clone = (x) => JSON.parse(JSON.stringify(x));
export const patchOf = (o) => { const out = {}; for (const [k, v] of Object.entries(o)) { const p = k.split('.'); let t = out; while (p.length > 1) t = t[p[0]] ??= {}, p.shift(); t[p[0]] = v; } return out; };
export const getKey = (req, key) => key.split('.').reduce((o, p) => o?.[p], req);
export const merge = (a, b) => { const out = clone(a); for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(out[k] ?? {}, v) : v; return out; };
export const loadPair = (src) => { const read = (p) => (typeof p === 'string' ? readFileSync(fileUrl(p), 'utf8') : p); return { panel: importPart(read(src.panel)), tube: importPart(read(src.tube)) }; };
export const reproLine = (spec) => `node verify/repro.js '${JSON.stringify(spec)}'`;
/** The only way results reach the measurements: exported, turned to text, parsed again. */
export const exported = (result) => JSON.parse(JSON.stringify(toSnapshot(result)));
const accepted = (r) => r.status === 'ok';
const codes = (r) => r.reasons.map((x) => x.code);

/** Collects failures by (fixture, check): first witness kept, repeats counted. */
class Log {
  constructor(fixture, src) { this.fixture = fixture; this.src = src; this.failures = new Map(); this.refusals = new Map(); this.checked = 0; this.edits = 0; this.byStatus = {}; }
  fail(f, params, how) {
    const k = f.check, had = this.failures.get(k); if (had) { had.count++; return; }
    this.failures.set(k, { fixture: this.fixture, check: k, count: 1, parameters: params, expected: f.expected, observed: f.observed, witnessIds: f.witnessIds ?? [], repro: reproLine({ ...this.src, ...how }) });
  }
  refuse(r, trial, params, how) {
    const k = `${trial}|${r.status}|${codes(r)[0]}`, had = this.refusals.get(k), x = r.reasons[0] ?? {}; if (had) { had.count++; return; }
    this.refusals.set(k, { fixture: this.fixture, trial, status: r.status, code: x.code ?? null, count: 1, first: { parameters: params, message: x.message, expected: x.expected, observed: x.observed, unit: x.unit, witnessIds: x.witnessIds ?? [] }, repro: reproLine({ ...this.src, ...how }) });
  }
  status(r) { this.byStatus[r.status] = (this.byStatus[r.status] ?? 0) + 1; }
  contract(r, params, how) { // shape rules that hold for every attempt
    const bad = (check, expected, observed) => this.fail({ check, expected, observed }, params, how);
    const known = ['ok', 'unverified', 'infeasible', 'numerical_failure', 'rejected']; if (!known.includes(r.status)) bad('documented status', known.join('|'), r.status);
    if (r.status === 'ok' && r.reasons.length) bad('ok carries no reasons', '[]', codes(r)); if (r.status !== 'ok' && !(r.reasons.length && r.reasons.every((x) => x.code && x.message))) bad('refusal is explained', 'code + message', r.reasons);
    if (accepted(r) !== Boolean(r.mesh) && r.status !== 'unverified') bad('mesh only on valid results', accepted(r) ? 'mesh' : 'null', r.mesh ? 'mesh' : 'null');
  }
  out(extra = {}) { return { fixture: this.fixture, failures: [...this.failures.values()], refusals: [...this.refusals.values()], checked: this.checked, edits: this.edits, byStatus: this.byStatus, ...extra }; }
}
const maxDiff = (a, b) => { if (a.length !== b.length) return Infinity; let m = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (!(d <= m)) m = d; } return m; };
const sameArray = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Default request, plus a visible displacement for scalars that only shape how a displacement decays. */
export function baseRequest(fixture, key) {
  const d = defaultRequest(fixture); if (!['blendLength', 'heldStation', 'response'].includes(key)) return d;
  return merge(d, { sideBias: d.sideBias + 1.5, flex: { amplitude: 1, rockDeg: 0 } });
}
export function specOf(fixture) { return Object.fromEntries(parameterSpec(fixture).map((s) => [s.key, s])); }

// ---------------------------------------------------------------- sweeps

export function sweep({ fixture: name, src, key, steps = 101 }) {
  const log = new Log(name, src), fx = loadPair(src), F = facts(readPart(src.panel), readPart(src.tube)), spec = specOf(fx)[key];
  if (!spec) { log.fail({ check: 'parameterSpec lists every primary scalar', expected: key, observed: 'missing' }, {}, {}); return log.out({ key }); }
  const base = baseRequest(fx, key), s = openSession(fx, base), cache = {}, T0 = s.result?.mesh?.triangles && Array.from(s.result.mesh.triangles), I0 = T0 && Array.from(s.result.mesh.vertexIds);
  if (!s.result) { log.fail({ check: 'base request is accepted', expected: 'ok', observed: `${s.last?.status} ${codes(s.last ?? { reasons: [] })}` }, base, { request: base }); return log.out({ key }); }
  const rows = [], values = Array.from({ length: steps }, (_, i) => spec.min + ((spec.max - spec.min) * i) / (steps - 1)); let worst = { drift: 0 }, minQ = { value: Infinity }, minClear = Infinity, maxTurn = { deg: 0 }, maxResponse = 0, jump = 0, prev = null, repeat = 0;
  const forward = values.map((v, i) => {
    const patch = patchOf({ [key]: v }), how = { base, edit: patch }, before = s.result, P0 = before.mesh.positions, copy = Float64Array.from(P0), r = s.edit(patch); log.edits++; log.status(r); log.contract(r, { [key]: v }, how);
    if (getKey(r.request, key) !== v) log.fail({ check: 'request is never clamped', expected: v, observed: getKey(r.request, key) }, { [key]: v }, how);
    if (!accepted(r)) {
      log.refuse(r, `sweep ${key}`, { [key]: v }, how); prev = null;
      if (s.result !== before || maxDiff(s.result.mesh.positions, copy) !== 0) log.fail({ check: 'last valid result kept after a refused edit', expected: 'unchanged', observed: 'changed' }, { [key]: v }, how);
      return { v, status: r.status, code: codes(r)[0], P: null };
    }
    if (!sameArray(r.mesh.triangles, T0) || !sameArray(r.mesh.vertexIds, I0)) log.fail({ check: 'connectivity frozen during edits', expected: 'same triangles and IDs', observed: 'changed' }, { [key]: v }, how);
    const snap = exported(r), m = check(snap, F, { level: i % 10 === 0 ? 'full' : 'light', cache }); log.checked++;
    for (const f of m.fails) log.fail(f, { [key]: v }, how); if (i % 10 === 0) for (const f of crossCheck(snap, m)) log.fail(f, { [key]: v }, how);
    for (const [k, x] of Object.entries(m.obs.values ?? {})) if (x.driftPct > worst.drift) worst = { drift: x.driftPct, value: k, at: v };
    if (m.obs.minQuality < minQ.value) minQ = { value: m.obs.minQuality, at: v }; if (m.obs.lumen) minClear = Math.min(minClear, m.obs.lumen.minClearance); if (m.obs.sharpestTurn?.deg > maxTurn.deg) maxTurn = { deg: m.obs.sharpestTurn.deg, at: v };
    if (m.obs.response?.measurable) { maxResponse = Math.max(maxResponse, m.obs.response.maxError); }
    const P = Float64Array.from(r.mesh.positions); if (prev) jump = Math.max(jump, maxDiff(P, prev)); prev = P; return { v, status: r.status, code: null, P };
  });
  for (let i = steps - 1; i >= 0; i--) {
    const patch = patchOf({ [key]: values[i] }), how = { base, path: [patchOf({ [key]: values[Math.min(i + 1, steps - 1)] })], edit: patch }, r = s.edit(patch), f = forward[i]; log.edits++; log.status(r);
    if (r.status !== f.status || (codes(r)[0] ?? null) !== (f.code ?? null)) log.fail({ check: 'same status forward and back', expected: `${f.status} ${f.code}`, observed: `${r.status} ${codes(r)[0]}` }, { [key]: values[i] }, how);
    else if (f.P) { const d = maxDiff(r.mesh.positions, f.P); repeat = Math.max(repeat, d); if (d > TARGETS.pathRepeat) log.fail({ check: 'path independence (forward == back)', expected: `<= ${TARGETS.pathRepeat} mm`, observed: d }, { [key]: values[i] }, how); }
  }
  const ok = forward.map((f) => f.P !== null), intervals = []; for (let i = 0; i < steps; i++) if (ok[i] && !ok[i - 1]) intervals.push([values[i], values[i]]); else if (ok[i]) intervals[intervals.length - 1][1] = values[i];
  if (!intervals.length) log.fail({ check: 'some part of the range is feasible', expected: '>= 1 accepted value', observed: 0 }, { [key]: [spec.min, spec.max] }, { base });
  return log.out({ key, unit: spec.unit, range: [spec.min, spec.max], intervals, accepted: ok.filter(Boolean).length, steps, worstDrift: worst, minQuality: minQ, minClearance: minClear, sharpestTurn: maxTurn, responseProfileError: maxResponse, largestStep: jump, repeatError: repeat });
}

// ---------------------------------------------------------------- combinations

function combos({ fixture: name, src, label, patches, replay = true, coldEvery = 40 }) {
  const log = new Log(name, src), fx = loadPair(src), F = facts(readPart(src.panel), readPart(src.tube)), base = defaultRequest(fx), s = openSession(fx, base), cache = {}, kept = []; let worst = { drift: 0 }, minQ = { value: Infinity }, minClear = Infinity, repeat = 0, coldDiff = 0, coldCount = 0;
  if (!s.result) { log.fail({ check: 'base request is accepted', expected: 'ok', observed: s.last?.status }, base, { request: base }); return log.out({ label }); }
  patches.forEach((flat, i) => {
    const patch = merge(patchOf(Object.fromEntries(SCALARS.map((k) => [k, getKey(base, k)]))), patchOf(flat)), how = { base, edit: patch }, before = s.result, r = s.edit(patch); log.edits++; log.status(r); log.contract(r, flat, how);
    if (!accepted(r)) { log.refuse(r, label, flat, how); if (s.result !== before) log.fail({ check: 'last valid result kept after a refused edit', expected: 'unchanged', observed: 'changed' }, flat, how); kept.push({ patch, flat, status: r.status, code: codes(r)[0], P: null }); return; }
    const m = check(exported(r), F, { level: i % 5 === 0 ? 'full' : 'light', cache }); log.checked++; for (const f of m.fails) log.fail(f, flat, how);
    for (const [k, x] of Object.entries(m.obs.values ?? {})) if (x.driftPct > worst.drift) worst = { drift: x.driftPct, value: k, at: flat }; if (m.obs.minQuality < minQ.value) minQ = { value: m.obs.minQuality, at: flat }; if (m.obs.lumen) minClear = Math.min(minClear, m.obs.lumen.minClearance);
    kept.push({ patch, flat, status: 'ok', code: null, P: Float64Array.from(r.mesh.positions) });
    if (i % coldEvery === 0) { const c = build(merge(base, patch), fx); coldCount++; if (c.status === 'ok') coldDiff = Math.max(coldDiff, maxDiff(c.mesh.positions, r.mesh.positions)); else log.fail({ check: 'cold build agrees with the warm edit', expected: 'ok', observed: `${c.status} ${codes(c)[0]}` }, flat, { request: merge(base, patch) }); }
  });
  if (replay) for (let i = kept.length - 1; i >= 0; i--) { const k = kept[i], r = s.edit(k.patch); log.edits++; log.status(r); const how = { base, path: i + 1 < kept.length ? [kept[i + 1].patch] : [], edit: k.patch };
    if (r.status !== k.status) log.fail({ check: 'same status forward and back', expected: k.status, observed: r.status }, k.flat, how); else if (k.P) { const d = maxDiff(k.P, r.mesh.positions); repeat = Math.max(repeat, d); if (d > TARGETS.pathRepeat) log.fail({ check: 'path independence (forward == back)', expected: `<= ${TARGETS.pathRepeat} mm`, observed: d }, k.flat, how); } }
  return log.out({ label, requested: patches.length, accepted: kept.filter((k) => k.P).length, worstDrift: worst, minQuality: minQ, minClearance: minClear, repeatError: repeat, coldVsWarm: { compared: coldCount, maxDifference: coldDiff } });
}
/** The interval that contains the default (or the widest one) is what the combinations draw from. */
export function usable(sweepRow, dflt) { const c = sweepRow.intervals ?? []; return c.find(([a, b]) => a <= dflt && dflt <= b) ?? c.slice().sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] ?? [dflt, dflt]; }
export function pairs({ fixture, src, ranges }) {
  const patches = []; for (let i = 0; i < SCALARS.length; i++) for (let j = i + 1; j < SCALARS.length; j++) for (const a of ranges[SCALARS[i]].ok) for (const b of ranges[SCALARS[j]].ok) patches.push({ [SCALARS[i]]: a, [SCALARS[j]]: b });
  return combos({ fixture, src, label: 'paired extremes', patches });
}
const mulberry = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** 200 mixed requests: every scalar at once. The first 3/4 draw inside the single-scalar feasible ranges, the rest from the full UI ranges. */
export function mixed({ fixture, src, ranges, count = 200, seed = SEED }) {
  const rnd = mulberry(seed), patches = Array.from({ length: count }, (_, i) => Object.fromEntries(SCALARS.map((k) => { const [a, b] = i < count * 0.75 ? ranges[k].ok : ranges[k].full; return [k, a + (b - a) * rnd()]; })));
  return { ...combos({ fixture, src, label: `mixed (seed ${seed})`, patches }), seed };
}

// ---------------------------------------------------------------- one request looked at closely

export function requestSet(fx) {
  const d = defaultRequest(fx); return [
    { label: 'default', patch: {} }, { label: 'wider', patch: { width: d.width * 1.04 } }, { label: 'shifted + tilted', patch: { sideBias: d.sideBias + 1.5, tiltDeg: d.tiltDeg + 3 } },
    { label: 'flexed', patch: { flex: { amplitude: 1.5, rockDeg: 1 } } }, { label: 'longer, softer', patch: { length: d.length + 2, response: d.response * 1.3 } },
  ];
}
export function statics({ fixture: name, src }) {
  const log = new Log(name, src), panelText = readFileSync(fileUrl(src.panel), 'utf8'), tubeText = readFileSync(fileUrl(src.tube), 'utf8'), fx = loadPair(src), F = facts(readPart(src.panel), readPart(src.tube)), d = defaultRequest(fx), rows = [], before = JSON.stringify([fx.panel, fx.tube]);
  // the default request must be a measurement of the rest shape
  for (const k of ['width', 'length', 'sideBias', 'tiltDeg']) if (driftPct(d[k], F.rest[k]) > 1) log.fail({ check: `default ${k} is measured from the fixture`, expected: F.rest[k], observed: d[k] }, {}, {});
  let first = null;
  for (const { label, patch } of requestSet(fx)) {
    const pair = {};
    for (const sampling of [1, 2]) {
      const request = merge(d, { ...patch, sampling, validation: 'full' }), how = { request }, params = { ...patch, sampling }, r = build(request, fx); log.edits++; log.status(r); log.contract(r, params, how);
      if (!accepted(r)) { log.refuse(r, 'close look', params, how); if (label === 'default') log.fail({ check: 'default request is accepted', expected: 'ok', observed: `${r.status} ${codes(r)}` }, params, how); rows.push({ label, sampling, status: r.status, code: codes(r)[0] }); continue; }
      const snap = exported(r), m = check(snap, F, { level: 'full' }); log.checked++; for (const f of [...m.fails, ...crossCheck(snap, m)]) log.fail(f, params, how);
      if (m.obs.response?.measurable && m.obs.response.maxError > TARGETS.responseError) log.fail({ check: 'edit decays along the documented response profile', expected: `within ${TARGETS.responseError} of 1-S((s/B)^p)`, observed: `${m.obs.response.maxError.toFixed(4)} at station ${m.obs.response.atStation}` }, params, how);
      // round trip through the loader
      const back = loadSnapshot(JSON.stringify(snap)); if (!(back.mesh.positions instanceof Float64Array && back.mesh.triangles instanceof Uint32Array && sameArray(back.mesh.positions, r.mesh.positions) && sameArray(back.mesh.triangles, r.mesh.triangles) && sameArray(back.mesh.vertexIds, r.mesh.vertexIds))) log.fail({ check: 'snapshot round trip', expected: 'identical typed arrays', observed: 'different' }, params, how);
      if (sampling === 1) for (const f of preserved(snap, F)) log.fail(f, params, how); else for (const f of parentage(snap)) log.fail(f, params, how);
      for (const f of correspondence(snap, F, m)) log.fail(f, params, how);
      const twice = build(clone(request), loadPair(src)); if (twice.status !== 'ok' || maxDiff(twice.mesh.positions, r.mesh.positions) !== 0) log.fail({ check: 'same input gives the same output', expected: 0, observed: twice.status }, params, how);
      if (!first && sampling === 1) first = m; const { route, ...light } = m.obs; rows.push({ label, sampling, status: 'ok', ...light, response: m.obs.response && { ...m.obs.response, profile: undefined }, seconds: undefined }); pair[sampling] = { m, params, how };
    }
    if (pair[1] && pair[2]) { const c = compareSamplings(pair[1].m, pair[2].m); rows[rows.length - 1].offsetCuts = c; if (c.maxAreaPct > TARGETS.samplingAreaPct || c.maxCentroid > TARGETS.samplingCentroid || c.openMismatch) log.fail({ check: 'offset cuts agree at both samplings', expected: `area within ${TARGETS.samplingAreaPct}%, centroid within ${TARGETS.samplingCentroid} mm`, observed: c }, pair[2].params, pair[2].how); }
  }
  // solid, separately from the lining
  let solid = null; { const thickness = d.wall?.thickness || 1.5, request = merge(d, { wall: { mode: 'solid', thickness } }), r = build(request, fx); log.edits++; log.status(r);
    if (accepted(r)) { const snap = exported(r), lining = M.triangleStats(M.asMesh(snap)).totalArea, s = checkSolid(snap.solid, lining, thickness); solid = { asked: thickness, ...s.obs, reported: snap.solid?.report }; for (const f of s.fails) log.fail(f, { wall: request.wall }, { request }); } else log.refuse(r, 'solid wall', { wall: request.wall }, { request }); }
  const mirrored = mirror(log, src, fx, F, d);
  if (JSON.stringify([fx.panel, fx.tube]) !== before) log.fail({ check: 'fixtures are not modified by the core', expected: 'unchanged', observed: 'changed' }, {}, { request: d });
  return log.out({ rows, solid, mirrored, session: sessionRules(log, fx, d), inputBytes: panelText.length + tubeText.length });
}
/** Every source triangle (except a removable lid) must come through once, with its original IDs. */
function preserved(snap, F) {
  const map = snap.parentage?.idMap ? new Map(snap.parentage.idMap.filter((r) => r[0] === 'tube').map((r) => [r[1], r[2]])) : null, have = new Map(), key = (a) => a.slice().sort((x, y) => x - y).join();
  for (let t = 0; t < snap.triangles.length; t += 3) { const k = key([0, 1, 2].map((i) => snap.vertexIds[snap.triangles[t + i]])); have.set(k, (have.get(k) ?? 0) + 1); }
  const lost = []; for (const [part, f] of [[F.panel, (x) => x], [F.tube, (x) => (map ? map.get(x) : x)]]) for (let t = 0; t < part.triangleMaterialIds.length; t++) if (part.triangleMaterialIds[t] !== F.lidMat) { const ids = [0, 1, 2].map((i) => f(part.vertexIds[part.triangles[3 * t + i]])); if (have.get(key(ids)) !== 1) lost.push(ids); }
  return lost.length ? [{ check: 'source triangles preserved exactly once', expected: 0, observed: `${lost.length} missing or repeated`, witnessIds: lost[0] }] : [];
}
function parentage(snap) {
  const ids = new Set(snap.vertexIds), g = snap.parentage?.generated ?? [], bad = g.filter(([id, a, b]) => !ids.has(id) || !ids.has(a) || !ids.has(b) || a === b), known = new Set(g.map((r) => r[0])), out = [];
  if (!g.length) out.push({ check: 'refined vertices list their parents', expected: '[id, parentA, parentB] rows', observed: 'none' }); if (bad.length) out.push({ check: 'refined parents exist', expected: 0, observed: bad.length, witnessIds: bad[0] }); if (known.size !== g.length) out.push({ check: 'one parent row per refined vertex', expected: g.length, observed: known.size });
  return out;
}
/** Monotone both ways, plus extraordinary vertices recounted from the triangles. */
function correspondence(snap, F, m) {
  const out = [], c = snap.correspondence, mono = (list, k) => list.every((p, i) => !i || p[k] >= list[i - 1][k] - 1e-12);
  if (!c?.pairs?.length) return [{ check: 'correspondence published', expected: 'pairs', observed: null }];
  const back = c.pairs.map(([a, b]) => [1 - a, 1 - b]).reverse();
  if (!(mono(c.pairs, 0) && mono(c.pairs, 1) && mono(back, 0) && mono(back, 1))) { const i = c.pairs.findIndex((p, j) => j && (p[0] < c.pairs[j - 1][0] || p[1] < c.pairs[j - 1][1])); out.push({ check: 'correspondence is monotone in both directions', expected: 'non-decreasing', observed: c.pairs.slice(Math.max(0, i - 1), i + 1) }); }
  if (c.monotonic !== true || c.reverse?.monotonic !== true) out.push({ check: 'published monotone flags', expected: true, observed: { forward: c.monotonic, reverse: c.reverse } });
  if (!(c.pairs.every(([a, b]) => a >= -1e-12 && a <= 1 + 1e-12 && b >= -1e-12 && b <= 1 + 1e-12))) out.push({ check: 'correspondence covers one turn', expected: '0..1', observed: [c.pairs[0], c.pairs[c.pairs.length - 1]] });
  if (snap.request.sampling === 1) { // valence recount on the adapter, joints excluded
    const { topo, mesh } = m, val = new Map(), use = new Map(); for (let e = 0; e < topo.nE; e++) for (const v of [topo.eA[e], topo.eB[e]]) val.set(v, (val.get(v) ?? 0) + 1); for (let t = 0; t < mesh.nT; t++) for (let k = 0; k < 3; k++) { const v = mesh.T[3 * t + k]; if (!use.has(v)) use.set(v, new Set()); use.get(v).add(mesh.mats[t]); }
    const odd = [...val].filter(([v, n]) => n !== 6 && [...use.get(v)].every((x) => x >= 10 && x < 20)).map(([v]) => mesh.ids[v]), listed = new Set((snap.extraordinary ?? []).map((x) => x.id)), missing = odd.filter((id) => !listed.has(id));
    m.obs.extraordinary = { counted: odd.length, listed: listed.size }; if (missing.length) out.push({ check: 'extraordinary vertices are all listed', expected: `${odd.length} listed`, observed: `${missing.length} missing`, witnessIds: missing });
    const byId = new Map([...mesh.ids].map((id, i) => [id, i])), inFillet = odd.filter((id) => use.get(byId.get(id)).has(10)); if (inFillet.length) out.push({ check: 'extraordinary vertices stay out of the fillet', expected: 0, observed: inFillet.length, witnessIds: inFillet });
    // own discrete curvature: turn angle over the spacing of the two triangle centroids
    const turn = M.dihedrals(mesh, topo), cen = (t) => M.mul(M.tri(mesh, t).reduce(M.add), 1 / 3), k = new Map(); for (let e = 0; e < topo.nE; e++) { const f = topo.eTris[e]; if (f.length !== 2 || !f.every((t) => mesh.mats[t] >= 10 && mesh.mats[t] < 20)) continue; const x = turn[e] / M.DEG / M.dist(cen(f[0]), cen(f[1])); for (const v of [topo.eA[e], topo.eB[e]]) k.set(v, Math.max(k.get(v) ?? 0, x)); }
    const top = Math.max(...k.values()), oddTop = Math.max(0, ...odd.map((id) => k.get(byId.get(id)) ?? 0)); m.obs.extraordinary.curvature = oddTop; m.obs.extraordinary.tightest = top; if (odd.length && !(oddTop < top)) out.push({ check: 'extraordinary vertices avoid the tightest curvature', expected: `< ${top}`, observed: oddTop });
  }
  return out;
}
/** The same cuts on both samplings, at the route stations and half way between them, and lengthwise off-centre. */
function compareSamplings(a, b) {
  const R = a.obs.route ?? []; let maxAreaPct = 0, maxCentroid = 0, openMismatch = 0, cuts = 0, maxLengthPct = 0;
  const one = (m, p, n) => { const s = M.section(m.mesh, { point: p, normal: n }), l = s.loops.filter((x) => x.closed && M.windingNumber(x.points, p, n) !== 0); const w = l.filter((x) => x.triangles.some((t) => m.mesh.mats[t] >= 10)); /* a domed panel may add a ring of its own round the aperture */ return w.length === 1 ? M.loopMetrics(w[0].points) : null; };
  for (let i = 0; i < R.length; i++) for (const f of [0, 0.5]) { if (f && i + 1 >= R.length) continue; const p = f ? M.mul(M.add(R[i].point, R[i + 1].point), 0.5) : R[i].point, n = f ? M.unit(M.add(R[i].normal, R[i + 1].normal)) : R[i].normal, x = one(a, p, n), y = one(b, p, n); cuts++; if (!x || !y) { openMismatch++; continue; } maxAreaPct = Math.max(maxAreaPct, (100 * Math.abs(x.area - y.area)) / x.area); maxCentroid = Math.max(maxCentroid, M.dist(x.areaCentroid, y.areaCentroid)); }
  const total = (m, p, n) => M.section(m.mesh, { point: p, normal: n }).loops.reduce((s, l) => s + l.points.reduce((t, q, i) => t + (i ? M.dist(q, l.points[i - 1]) : l.closed ? M.dist(q, l.points[l.points.length - 1]) : 0), 0), 0);
  for (const axis of [a.frame.u, a.frame.v]) for (const o of [-10, -5.3, 0, 4.7, 10]) { const p = M.add(a.frame.origin, M.mul(axis, o)), x = total(a, p, axis), y = total(b, p, axis); cuts++; maxLengthPct = Math.max(maxLengthPct, (100 * Math.abs(x - y)) / x); }
  return { cuts, maxAreaPct, maxCentroid, maxLengthPct, openMismatch };
}
/** Reflect a part across the u-n plane, keeping loops counter-clockwise and triangles facing the same side. */
export function mirrorPart(part, { v, origin: o }) { const p = clone(part); for (let i = 0; i < p.vertexIds.length; i++) { const x = p.positions.slice(3 * i, 3 * i + 3), k = 2 * M.dot(M.sub(x, o), v); for (let c = 0; c < 3; c++) p.positions[3 * i + c] = x[c] - k * v[c]; } for (let t = 0; t < p.triangles.length; t += 3) [p.triangles[t + 1], p.triangles[t + 2]] = [p.triangles[t + 2], p.triangles[t + 1]]; for (const l of Object.values(p.loops)) l.vertexIds.reverse(); if (p.incomingTangent) { const a = p.incomingTangent.axis, k = 2 * M.dot(a, v); p.incomingTangent.axis = a.map((x, c) => x - k * v[c]); } return p;
}
/** Reversed input: reflect both parts across the u-n plane, so loops run the other way round, and rebuild. */
function mirror(log, src, fx, F, d) {
  const flip = (part) => mirrorPart(part, F.frame);
  const panel = flip(readPart(src.panel)), tube = flip(readPart(src.tube)), r = build(d, { panel: importPart(panel), tube: importPart(tube) }), how = { request: d, mirror: true }; log.edits++; log.status(r);
  if (!accepted(r)) { log.fail({ check: 'reversed input is accepted like the original', expected: 'ok', observed: `${r.status} ${codes(r)}`, witnessIds: r.reasons[0]?.witnessIds }, { mirror: true }, how); return { status: r.status }; }
  const snap = exported(r), m = check(snap, facts(panel, tube), { level: 'full' }); log.checked++; for (const f of [...m.fails, ...correspondence(snap, F, m)]) log.fail({ ...f, check: `reversed input: ${f.check}` }, { mirror: true }, how);
  const a = build(d, fx).model.correspondence.pairs, b = snap.correspondence.pairs, at = (pairs, t) => { for (let i = 1; i < pairs.length; i++) if (pairs[i][0] >= t && pairs[i][0] > pairs[i - 1][0]) { const [p, q] = [pairs[i - 1], pairs[i]]; return p[1] + ((q[1] - p[1]) * (t - p[0])) / (q[0] - p[0]); } return pairs[pairs.length - 1][1]; };
  let max = 0; for (let i = 0; i <= 200; i++) max = Math.max(max, Math.abs(at(a, i / 200) - (1 - at(b, 1 - i / 200)))); const oneSample = 1 / Math.min(F.aperture.length, F.mount.length);
  if (max > 1.5 * oneSample) log.fail({ check: 'reversed input gives the reversed correspondence', expected: `within 1.5 samples (${(1.5 * oneSample).toFixed(4)} turn)`, observed: max }, { mirror: true }, how);
  return { status: 'ok', maxCorrespondenceDifferenceTurns: max };
}
/** Session rules stated in the contract. */
function sessionRules(log, fx, d) {
  const s = openSession(fx, d), out = {}; if (!s.result) return out; const good = s.result, P = Float64Array.from(good.mesh.positions), bad = (check, expected, observed, patch) => log.fail({ check, expected, observed }, patch, { base: d, edit: patch });
  const r = s.edit({ length: 0.5 }); out.impossibleEdit = `${r.status} ${codes(r)}`; if (r.status !== 'infeasible' || r.mesh) bad('impossibly short adapter is infeasible', 'infeasible, mesh null', out.impossibleEdit, { length: 0.5 }); if (s.result !== good || maxDiff(P, s.result.mesh.positions) !== 0 || s.last !== r) bad('last valid result kept after a refused edit', 'session.result unchanged, session.last = attempt', 'changed', { length: 0.5 });
  const nan = s.edit({ width: NaN }); if (nan.status === 'ok') bad('NaN is refused', 'not ok', nan.status, { width: null }); out.nan = `${nan.status} ${codes(nan)}`;
  const reset = s.edit({ width: d.width, length: d.length }); if (reset.status !== 'ok' || maxDiff(P, reset.mesh.positions) > TARGETS.pathRepeat) bad('reset restores the first shape', 'identical', reset.status, { length: d.length });
  const locked = s.edit({ sampling: 2 }); out.bindFieldEdit = `${locked.status} ${codes(locked)}`; if (locked.status !== 'rejected' || !codes(locked).includes('REBIND_REQUIRED')) bad('bind field needs an explicit rebind', 'rejected REBIND_REQUIRED', out.bindFieldEdit, { sampling: 2 });
  const rev = s.result.model.bindRevision, re = s.rebind({ sampling: 2 }, 'verify: refine'); if (re.status !== 'ok' || re.model.bindRevision !== rev + 1) bad('rebind raises the revision', rev + 1, `${re.status} ${re.model?.bindRevision}`, { sampling: 2 }); out.rebind = `${re.status} revision ${re.model?.bindRevision}`;
  const fast = build(merge(d, { validation: 'fast' }), fx); out.fast = `${fast.status} ${codes(fast)}`; if (fast.status !== 'unverified' || !codes(fast).includes('CHECKS_SKIPPED')) bad('fast validation can only be unverified', 'unverified CHECKS_SKIPPED', out.fast, { validation: 'fast' });
  return out;
}

// ---------------------------------------------------------------- damaged inputs

export const negativeCases = () => readdirSync(fileUrl('fixtures/negative')).filter((f) => f.endsWith('.json')).sort().map((f) => f.replace('.json', ''));
export function negative({ name }) {
  const file = `fixtures/negative/${name}.json`, c = JSON.parse(readFileSync(fileUrl(file), 'utf8')), rel = (p) => (typeof p === 'string' ? path.relative(ROOT, path.resolve(ROOT, 'fixtures/negative', p)) : p), src = { case: name }, log = new Log(`negative/${name}`, src);
  const raw = { panel: rel(c.panel), tube: rel(c.tube) }, part = (p) => (typeof p === 'string' ? readPart(p) : p), exterior = outsideView(part(raw.panel), part(raw.tube));
  const run = (request) => { try { const fx = loadPair(raw); return build(request, fx); } catch (e) { if (!e.code) throw e; return { status: 'rejected', reasons: [{ code: e.code, message: e.message, witnessIds: e.witnessIds ?? [] }], repairs: [], mesh: null }; } };
  const good = (r, request, label, lidded) => { const F = facts(lidded ? part(raw.panel) : readPart(FIXTURES.round.panel), readPart(FIXTURES.round.tube)), m = check(exported(r), F, { level: 'full' }); log.checked++; for (const f of m.fails) log.fail({ ...f, check: `${label}: ${f.check}` }, request, { request }); return m; };
  const lid = part(raw.panel).regions?.lid != null, r = run(c.request); log.edits++; log.status(r); const got = `${r.status} ${codes(r)}`;
  if (r.status !== c.expect.status || (c.expect.code && !codes(r).includes(c.expect.code))) log.fail({ check: 'damaged input gets the documented answer', expected: `${c.expect.status} ${c.expect.code ?? ''}`.trim(), observed: got, witnessIds: r.reasons[0]?.witnessIds }, c.request, { request: c.request });
  if (r.status !== 'ok' && r.mesh) log.fail({ check: 'no mesh on a refused input', expected: null, observed: 'mesh' }, c.request, { request: c.request });
  if (r.status === 'ok') { good(r, c.request, 'result', lid); if (c.expect.lidRemoved) { const n = r.repairs.filter((x) => /LID/i.test(x.code)).length; if (n !== c.expect.lidRemoved) log.fail({ check: 'lid removal reported exactly once', expected: c.expect.lidRemoved, observed: n }, c.request, { request: c.request }); } }
  let repaired = null; if (c.repair) { const request = merge(c.request, c.repair.patch), q = run(request); log.edits++; log.status(q); repaired = `${q.status} ${codes(q)} repairs: ${q.repairs.map((x) => x.code).join() || 'none'}`; if (q.status !== c.repair.expect.status) log.fail({ check: 'explicit repair works', expected: c.repair.expect.status, observed: repaired, witnessIds: q.reasons[0]?.witnessIds }, request, { request }); else if (q.status === 'ok') { good(q, request, 'repaired', lid); if (c.repair.patch.repair && !q.repairs.length) log.fail({ check: 'repair is reported', expected: '>= 1 entry', observed: 0 }, request, { request }); } }
  return log.out({ name, description: c.description, expected: c.expect, got, message: r.reasons[0]?.message, witnessIds: (r.reasons[0]?.witnessIds ?? []).slice(0, 8), repaired, exterior });
}
/** What a check of the outside alone would say about the damaged tube, next to what the inside says. */
function outsideView(panel, tube) {
  const m = M.asMesh(tube), t = M.topology(m), ix = new Map(tube.vertexIds.map((id, i) => [id, i])), L = M.loopMetrics(tube.loops.mount.vertexIds.map((id) => M.at(m, ix.get(id)))), O = M.loopMetrics(tube.loops.outlet.vertexIds.map((id) => M.at(m, ix.get(id)))), k = tube.units === 'in' ? 1 / 25.4 : 1;
  const down = M.unit(M.sub(O.arcCentroid, L.arcCentroid)), dir = (n) => (M.dot(n, down) >= 0 ? n : M.mul(n, -1)), w = M.lumenWalk(m, t, { start: L.arcCentroid, startDir: dir(L.normal), end: O.arcCentroid, endDir: dir(O.normal), step: 2 * k, upstream: 0, strips: false });
  const outside = t.boundaryLoops.length === 2; return { boundaryLoops: t.boundaryLoops.length, facesPerEdge: t.maxFacesPerEdge, clashingEdges: t.inconsistentEdges.length, components: t.components.length, edgeTestsPass: outside && t.maxFacesPerEdge === 2 && !t.inconsistentEdges.length && !t.multiFan.length, outsideLooksRight: outside, passageOpen: w.open };
}

export const RUN = { sweep, pairs, mixed, statics, negative };
