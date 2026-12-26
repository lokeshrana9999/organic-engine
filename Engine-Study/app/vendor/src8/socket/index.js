// Socket Designer core: public API. Plain ES module, no DOM and no renderer. See docs/CONTRACT.md.
import { CoreError, reason } from './errors.js';
import { importPart, prepareParts } from './parts.js';
import { bind, defaultRadius, readRest } from './bind.js';
import { matchLoops } from './correspondence.js';
import { curvatureAt, generate } from './generate.js';
import { validate, THRESHOLDS } from './validate.js';
import { solidWall } from './solid.js';
import { sectionMesh } from './section.js';
import { SNAPSHOT_SCHEMA, loadSnapshot, toSnapshot } from './snapshot.js';
import { at, dot, loopMetrics, loopPoints, mad, sub, unit } from './math.js';
import { columnPoint, columnTangent } from './shape.js';
import { VERSION } from './version.js';

export const REQUEST_SCHEMA = 'socket-designer/request@1';
export const BIND_FIELDS = ['correspondence', 'sampling', 'repair'];
const now = () => globalThis.performance.now(), clone = (x) => structuredClone(x), isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b ?? {})) if (v !== undefined) o[k] = isObject(v) && isObject(o[k]) ? merge(o[k], v) : v; return o; };
const FIXED = { response: 1, flex: { amplitude: 0, rockDeg: 0 }, correspondence: 'auto', sampling: 1, wall: { mode: 'lining', thickness: 1.5 }, repair: { winding: false, units: false, lid: false }, validation: 'full' };
const round = (x, d = 6) => Number(x.toFixed(d)) + 0;

function defaultsFrom(parts) {
  const rest = (parts.rest ??= readRest(parts)), r = rest.ring, map = matchLoops(rest.L.aP, rest.L.bP, parts.panel.frame, 'auto').pairs, top = parts.tube.stations.reduce((a, b) => Math.max(a, b), 0);
  return { schema: REQUEST_SCHEMA, units: parts.panel.units, width: r.width, length: r.length, sideBias: Math.abs(r.sideBias) < 1e-9 ? 0 : r.sideBias, tiltDeg: Math.abs(r.tiltDeg) < 1e-9 ? 0 : r.tiltDeg, adapterRadius: defaultRadius(rest.L, map, r.length), blendLength: Math.round(0.6 * top), heldStation: Math.round(0.72 * top), ...clone(FIXED) };
}
/** For measuring only: read the parts with every repair allowed, so that a damaged fixture still has a sensible request form. */
const readable = (fixture) => { const p = prepareParts(fixture, { winding: true, units: true, lid: true }); if (p.reasons.length) throw new CoreError(p.reasons[0].code, p.reasons[0].message, p.reasons[0]); return p; };

/** Request measured from the fixture's rest shape. */
export const defaultRequest = (fixture) => defaultsFrom(readable(fixture));

/** Ranges for a user interface. They reach into infeasible territory on purpose; the core refuses there, it does not clamp. */
export function parameterSpec(fixture) {
  const d = defaultRequest(fixture), top = Math.max(...fixture.tube.stations), S = (key, label, unit, min, max, step, group) => ({ key, label, unit, min: round(min, 3), max: round(max, 3), step, default: key.split('.').reduce((o, k) => o[k], d), group });
  return [S('width', 'Width', 'mm', 0.7 * d.width, 1.3 * d.width, 0.1, 'Socket'), S('length', 'Length', 'mm', 0.3 * d.length, 1.5 * d.length, 0.1, 'Socket'), S('sideBias', 'Side bias', 'mm', d.sideBias - 12, d.sideBias + 12, 0.1, 'Socket'), S('tiltDeg', 'Tilt', '°', d.tiltDeg - 25, d.tiltDeg + 25, 0.5, 'Socket'),
    S('adapterRadius', 'Adapter radius', 'mm', 1, 2.5 * d.adapterRadius, 0.1, 'Adapter'), S('blendLength', 'Blend length', 'mm', 0.1 * d.blendLength, top, 0.5, 'Adapter'), S('response', 'Response', '', 0.5, 2.5, 0.05, 'Adapter'), S('heldStation', 'Held station', 'mm', 0.5 * d.heldStation, 1.1 * top, 0.5, 'Adapter'), S('flex.amplitude', 'Panel displacement', 'mm', -4, 4, 0.1, 'Panel flex'), S('flex.rockDeg', 'Panel rock', '°', -6, 6, 0.1, 'Panel flex')];
}

function checkRequest(req, parts) {
  const out = [], bad = (parameter, message, observed, expected, code = 'VALUE_RANGE') => out.push(reason(code, message, { parameter, observed, expected })), get = (k) => k.split('.').reduce((o, p) => o?.[p], req);
  if (req.schema !== REQUEST_SCHEMA) bad('schema', 'Unknown request schema.', req.schema, REQUEST_SCHEMA, 'SCHEMA');
  for (const k of ['width', 'length', 'sideBias', 'tiltDeg', 'adapterRadius', 'blendLength', 'response', 'heldStation', 'flex.amplitude', 'flex.rockDeg', 'wall.thickness']) if (!Number.isFinite(get(k))) bad(k, `${k} must be a finite number.`, String(get(k)), 'finite number');
  if (!out.length) { for (const k of ['width', 'length', 'adapterRadius', 'blendLength', 'wall.thickness']) if (!(get(k) > 0)) bad(k, `${k} must be greater than zero.`, get(k), '> 0'); if (!(req.response >= 0.4 && req.response <= 4)) bad('response', 'The response exponent must lie between 0.4 and 4.', req.response, '0.4 to 4'); for (const k of ['tiltDeg', 'flex.rockDeg']) if (Math.abs(get(k)) >= 80) bad(k, `${k} must stay within ±80°.`, get(k), '< 80'); }
  if (!['auto', 'arc', 'monotone'].includes(req.correspondence)) bad('correspondence', 'Unknown correspondence method.', req.correspondence, 'auto, arc or monotone'); if (![1, 2].includes(req.sampling)) bad('sampling', 'Sampling must be 1 or 2.', req.sampling, '1 or 2'); if (!['lining', 'solid'].includes(req.wall?.mode)) bad('wall.mode', 'Unknown wall mode.', req.wall?.mode, 'lining or solid'); if (!['full', 'fast'].includes(req.validation)) bad('validation', 'Unknown validation level.', req.validation, 'full or fast');
  if (req.units !== parts.panel.units) bad('units', `The request is in ${req.units} but the panel is in ${parts.panel.units}.`, req.units, parts.panel.units, 'UNITS_MISMATCH'); if (out.length) return { status: 'rejected', reasons: out };
  const top = parts.tube.stations.reduce((a, b) => Math.max(a, b), 0), no = []; if (req.heldStation > top) no.push(reason('HELD_BEYOND_TUBE', 'There is no tube ring at or after the held station.', { parameter: 'heldStation', expected: `<= ${top}`, observed: req.heldStation, unit: 'mm' }));
  if (req.blendLength > req.heldStation) no.push(reason('BLEND_EXCEEDS_HELD', 'The blend would still be moving the tube at the ring that is declared held.', { parameter: 'blendLength', expected: `<= ${req.heldStation}`, observed: req.blendLength, unit: 'mm' })); return no.length ? { status: 'infeasible', reasons: no } : null;
}

const refusal = (status, reasons, request, more = {}) => ({ status, reasons, repairs: [], request, defaulted: [], mesh: null, solid: null, model: null, diagnostics: null, timings: { bindMs: 0, generateMs: 0, validateMs: 0, totalMs: 0 }, ...more });
const failureFrom = (e, request, more) => { if (!(e instanceof CoreError)) throw e; return refusal(e.status ?? 'rejected', [reason(e.code, e.message, { expected: e.expected, observed: e.observed, witnessIds: e.witnessIds })], request, more); };

/** Bind once for a fixture and a set of bind fields. */
function makeBinding(parts, request) {
  const defaults = defaultsFrom(parts), B = bind(parts, request, defaults); B.apertureRest = loopMetrics(parts.rest.ap.map((v) => at(parts.panel.P, v)), parts.panel.frame.n);
  B.panelTris = parts.panel.T; B.tubeTris = parts.tube.T.map((v) => v + B.np); B.liningVerts = [...new Set(B.triZone.lining.flatMap((t) => [B.triangles[3 * t], B.triangles[3 * t + 1], B.triangles[3 * t + 2]]))];
  const rest = generate(B, { ...defaults, blendLength: 1 }); if (!rest.ok) throw new CoreError(rest.reasons[0].code, rest.reasons[0].message, { ...rest.reasons[0], status: 'infeasible' }); B.restPositions = rest.positions; return B;
}
function run(B, request, extra) {
  const bad = checkRequest(request, B.parts); if (bad) return refusal(bad.status, bad.reasons, request, extra);
  const t0 = now(), G = generate(B, request), t1 = now(); if (!G.ok) return refusal('infeasible', G.reasons, request, { ...extra, timings: { bindMs: 0, generateMs: t1 - t0, validateMs: 0, totalMs: t1 - t0 } });
  const mesh = { positions: G.positions, restPositions: B.restPositions, triangles: B.triangles, vertexIds: B.vertexIds, triangleMaterialIds: B.materialIds }, v = validate(B, request, G); let { status, reasons } = v, solid = null;
  if (request.wall.mode === 'solid' && request.validation === 'full' && status === 'ok') { solid = solidWall(mesh, request.wall.thickness); if (solid.report.status !== 'ok') { status = 'infeasible'; reasons = solid.report.reasons; } }
  const t2 = now(), timings = { bindMs: 0, generateMs: t1 - t0, validateMs: t2 - t1, totalMs: t2 - t0 }; if (!['ok', 'unverified'].includes(status)) return refusal(status, reasons, request, { ...extra, diagnostics: v.diagnostics, candidate: mesh, timings });
  return { status, reasons, repairs: [], defaulted: [], request, mesh, solid, model: describeModel(B, G, v, extra.bindRevision ?? 1), diagnostics: v.diagnostics, timings, ...extra };
}
function describeModel(B, G, v, bindRevision) {
  const ids = (list) => Array.from(list, (i) => B.vertexIds[i]), loop = (name, role, boundary) => { let l = B.loops[name]; if (loopMetrics(loopPoints(G.positions, l), G.motion.frame.n).signedArea < 0) l = [...l].reverse(); return { vertexIds: ids(l), indices: [...l], role, boundary, seamId: name === 'aperture' ? B.vertexIds[B.rest.ap[0]] : name === 'mount' ? B.vertexIds[B.np + B.rest.mo[0]] : null }; };
  const model = { units: B.parts.panel.units, frame: G.motion.frame, restFrame: B.frame, materials: { 1: 'panel', 2: 'panel.dimple', 10: 'adapter.fillet', 11: 'adapter.wall', 12: 'adapter.transition', 20: 'tube', 30: 'solid.back', 31: 'solid.rim' }, regions: B.dimple ? { dimple: { materialId: 2, centerId: B.parts.panel.dimple.centerId } } : {},
    loops: { perimeter: loop('perimeter', 'pinned', true), outlet: loop('outlet', 'fixed', true), aperture: loop('aperture', 'joint', false), mount: loop('mount', 'joint', false) }, anchorIds: { pinned: ids(B.loops.perimeter), held: ids(v.held) }, installation: B.parts.panel.installation,
    rings: B.rings.map((r) => ({ indices: r.indices, count: r.count, zone: r.kind })), transition: v.transition, extraordinary: v.extraordinary.map(({ id, index, valence, ring, curvature }) => ({ id, index, valence, ring, curvature })), centerline: v.centerline, correspondence: B.match, columns: B.columnLines,
    tangents: { aperture: B.rest.ap.map((i, k) => ({ index: i, direction: G.live.aT[k] })), mount: B.rest.mo.map((i, k) => ({ index: i + B.np, direction: unit(G.live.bT[k]) })) }, parentage: { idMap: B.idMap, generated: B.generated, adapter: B.adapterParent }, bindRevision, connectivityKey: B.connectivityKey };
  Object.defineProperty(model, '_columns', { value: { B, cols: G.cols }, enumerable: false }); return model;
}

/** Validate the fixture, bind, generate and check. */
export function build(request, fixture) { return openWith(fixture, request).last; }
/** Interactive use: connectivity stays frozen between edits, and the last valid result is kept when an edit fails. */
export function openSession(fixture, request = {}) { return openWith(fixture, request); }

function openWith(fixture, request) {
  const input = { panel: fixture.panel, tube: fixture.tube }, S = { result: null, last: null, history: [] }; let B = null, current = null, revision = 0, repairs = [];
  const attempt = (next, defaulted, reasonText) => {
    const t0 = now(); let parts, fresh;
    try { parts = prepareParts(input, next.repair ?? FIXED.repair); if (parts.reasons.length) return refusal('rejected', parts.reasons, next, { defaulted }); if (!defaulted) defaulted = []; const full = merge(defaultsFrom(parts), next), missing = missingKeys(next, full); const bad = checkRequest(full, parts); next = full; if (bad) return refusal(bad.status, bad.reasons, full, { defaulted: missing, repairs: parts.repairs }); fresh = makeBinding(parts, full); defaulted = missing; }
    catch (e) { return failureFrom(e, next, { repairs: parts?.repairs ?? [] }); }
    const bindMs = now() - t0, r = run(fresh, next, { repairs: parts.repairs, defaulted, bindRevision: revision + 1 }); r.timings.bindMs = bindMs; r.timings.totalMs += bindMs;
    S.history.push({ revision: revision + 1, reason: reasonText, status: r.status, connectivityKey: fresh.connectivityKey }); if (r.mesh) { B = fresh; revision++; repairs = parts.repairs; current = next; } else if (!B) { B = fresh; revision++; repairs = parts.repairs; current = next; } return r;
  };
  const keep = (r) => { S.last = r; if (r.mesh) S.result = r; return r; };
  S.edit = (patch) => {
    if (!B) return keep(refusal('rejected', [reason('REBIND_REQUIRED', 'Nothing is bound yet: the fixture was refused.', {})], merge(S.last?.request ?? {}, patch)));
    const next = merge(current, patch), locked = BIND_FIELDS.filter((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k])); if (locked.length) return keep(refusal('rejected', [reason('REBIND_REQUIRED', `${locked.join(', ')} can only change through an explicit rebind, because the mesh connectivity depends on it.`, { parameter: locked[0] })], next));
    current = next; return keep(run(B, next, { repairs, defaulted: [], bindRevision: revision }));
  };
  S.rebind = (patch, why = 'rebind') => keep(attempt(merge(current ?? S.last?.request ?? {}, patch), null, why));
  Object.defineProperty(S, 'bindRevision', { get: () => revision }); Object.defineProperty(S, 'request', { get: () => clone(current) });
  keep(attempt(clone(request ?? {}), null, 'open')); return S;
}
const missingKeys = (given, full, prefix = '') => Object.keys(full).flatMap((k) => (given?.[k] === undefined ? [prefix + k] : isObject(full[k]) ? missingKeys(given[k], full[k], `${prefix}${k}.`) : []));

/** Meridional curvature combs, drawn on the centre-of-curvature-free side. curvature is 1/mm, tips are offset by scale × curvature. */
export function curvatureCombs(result, { columns = 8, scale = 1 } = {}) {
  const hidden = result.model?._columns; if (!hidden) return []; const { B, cols } = hidden, n = B.rest.ap.length, first = B.rings[0].cols;
  return Array.from({ length: Math.min(columns, n) }, (_, k) => { const c = cols[first[Math.round((k * n) / columns) % n]], points = [], tips = [], curvature = [], stops = [...Array.from({ length: 13 }, (_, i) => [0, i / 12]), ...Array.from({ length: 24 }, (_, i) => [1, (i + 1) / 24])];
    for (const [z, x] of stops) { const p = columnPoint(c, z, x), t = columnTangent(c, z, x), out = unit(mad(c.e, t, -dot(c.e, t))), q = curvatureAt(c, z, x); points.push(p); curvature.push(q); tips.push(mad(p, sub([0, 0, 0], out), scale * q)); } return { points, tips, curvature }; });
}
export { importPart, sectionMesh, toSnapshot, loadSnapshot, SNAPSHOT_SCHEMA, THRESHOLDS, VERSION, CoreError };
