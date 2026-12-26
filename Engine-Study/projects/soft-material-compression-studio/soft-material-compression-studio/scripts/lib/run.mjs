// Builds one request through the public API, reads the result back as plain numbers and judges it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, createSample, damageFixture, defaultRequest, exportFixture, exportSnapshot, loadFixture, prepare } from '../../core/index.js';
import { audit, enclosure, pressGap, restOf, targetVolume } from './audit.mjs';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const loaded = new Map();

/** `{kind, level}` gives a loaded fixture with its rest data. Level 0 comes from the files in fixtures/. */
export function fixtureOf({ kind, level = 0, edit = null }) {
  const key = JSON.stringify([kind, level, edit]);
  if (!loaded.has(key)) {
    const json = level === 0
      ? JSON.parse(readFileSync(`${ROOT}fixtures/${kind}.json`, 'utf8'))
      : JSON.parse(JSON.stringify(exportFixture(createSample(kind, { level }))));
    if (edit) applyEdit(json, edit);
    const fixture = loadFixture(json);
    loaded.set(key, { fixture, rest: restOf(fixture), prepared: () => prepare(fixture) });
  }
  return loaded.get(key);
}

/** Damage recipes for negative fixtures, applied to the JSON before it is loaded. */
export function applyEdit(json, edit) {
  const { positions, indices, regionIds, materialIds } = json.mesh;
  if (edit.type === 'drop-triangle') { indices.data.splice(3 * edit.triangle, 3); regionIds.data.splice(edit.triangle, 1); }
  else if (edit.type === 'flip-triangle') [indices.data[3 * edit.triangle + 1], indices.data[3 * edit.triangle + 2]] = [indices.data[3 * edit.triangle + 2], indices.data[3 * edit.triangle + 1]];
  else if (edit.type === 'repeat-triangle') { indices.data.push(...indices.data.slice(3 * edit.triangle, 3 * edit.triangle + 3)); regionIds.data.push(regionIds.data[edit.triangle]); }
  else if (edit.type === 'inside-out') for (let i = 0; i < indices.data.length; i += 3) [indices.data[i + 1], indices.data[i + 2]] = [indices.data[i + 2], indices.data[i + 1]];
  else if (edit.type === 'collapse-triangle') {
    const [a, b] = [3 * indices.data[3 * edit.triangle], 3 * indices.data[3 * edit.triangle + 1]];
    for (let k = 0; k < 3; k++) positions.data[b + k] = positions.data[a + k];
  } else if (edit.type === 'second-shell') {
    const n = positions.data.length / 3, top = Math.max(...materialIds.data) + 1;
    positions.data.push(...positions.data.map((v, i) => (i % 3 === 2 ? v * edit.scale + edit.shift[2] : v * edit.scale + edit.shift[i % 3])));
    indices.data.push(...indices.data.map((v) => v + n));
    regionIds.data.push(...regionIds.data);
    materialIds.data.push(...materialIds.data.map((v) => v + top));
  } else if (edit.type === 'move-vertex') for (let k = 0; k < 3; k++) positions.data[3 * edit.vertex + k] += edit.by[k];
  else throw new Error(`Unknown edit ${edit.type}`);
  json.anchors = [];
}

/** Arrays as another program would get them. `full` goes through the snapshot file format. */
export function readBack(request, fixture, result, full) {
  if (!result.mesh) return null;
  if (full) {
    const { mesh, anchors } = JSON.parse(JSON.stringify(exportSnapshot({ request, fixture, result }))).result;
    return { positions: Float64Array.from(mesh.positions.data), indices: Uint32Array.from(mesh.indices.data), materialIds: mesh.materialIds.data, anchors: anchors.current.data };
  }
  return { positions: Float64Array.from(result.mesh.positions), indices: Uint32Array.from(result.mesh.indices), materialIds: Array.from(result.mesh.materialIds) };
}

/** Compares a reported infeasibility bound with one computed here. */
export function judgeBound(request, rest, failure) {
  const { code, bound } = failure;
  if (!bound || !Number.isFinite(bound.value)) return { ok: false, why: 'no numeric bound', own: null };
  if (code === 'thickness-bound') {
    const { gap } = pressGap(request, rest);
    return { own: gap, reported: bound.value, unit: 'mm', ok: Math.abs(gap - bound.value) < 0.3 && gap < request.minThickness + 0.3, kind: 'geometric' };
  }
  if (code === 'enclosure-bound') {
    const room = enclosure(request, rest), target = targetVolume(request, rest);
    return { own: room?.mm3 ?? null, reported: bound.value, target, unit: 'mm³', ok: room !== null && Math.abs(room.mm3 / bound.value - 1) < 1e-3 && target > room.mm3 * 0.9999, kind: 'geometric' };
  }
  return { ok: false, why: `unknown bound ${code}`, own: null };
}

export const idOf = (prefix, fixture, request) => `${prefix}-${createHash('sha1').update(JSON.stringify([fixture, request])).digest('hex').slice(0, 10)}`;

/** Only what differs from the defaults, to keep records readable. */
export function shortRequest(request) {
  const base = defaultRequest({ model: request.model, press: { type: request.press?.type } });
  const diff = (a, b) => Object.fromEntries(Object.entries(a).flatMap(([k, v]) => {
    if (v && typeof v === 'object') { const d = diff(v, b?.[k] ?? {}); return Object.keys(d).length ? [[k, d]] : []; }
    return v === b?.[k] && !(k === 'type' || k === 'compression') ? [] : [[k, v]];
  }));
  return diff(request, base);
}

/**
 * One pose, start to finish. outcome: ok | infeasible | numerical-failure | invalid-input | violation
 * (accepted, but an independent check failed) | disputed-bound | crash.
 */
export function evaluate({ fixture: spec, request }, { check = true, full = false, auditOptions } = {}) {
  const out = { fixture: spec, request, outcome: null };
  let result, set;
  try {
    set = fixtureOf(spec);
    result = build(request, set.fixture, { validation: 'full' });
  } catch (error) {
    return { ...out, outcome: 'crash', observed: String(error.stack ?? error).split('\n').slice(0, 3).join(' | '), expected: 'a classified result', witnesses: [] };
  }
  Object.assign(out, { status: result.status, verification: result.verification, code: result.failure?.code ?? null, flowScale: result.solver?.flowScale ?? null });
  if (result.status !== 'ok') {
    Object.assign(out, { observed: result.failure.message, bound: result.failure.bound, witnesses: result.failure.witnesses.slice(0, 8) });
    if (result.mesh) return { ...out, outcome: 'violation', failed: ['mesh-on-failure'], expected: 'no mesh with a failed result' };
    if (result.status === 'infeasible') {
      out.boundCheck = judgeBound(request, set.rest, result.failure);
      out.outcome = out.boundCheck.ok ? 'infeasible' : 'disputed-bound';
      out.expected = 'a numeric bound that an independent computation confirms';
    } else {
      out.outcome = result.status;
      out.expected = result.status === 'invalid-input' ? 'a valid request and mesh to be accepted' : 'a verified shape, or an infeasible result with a bound';
    }
    return out;
  }
  out.mesh = readBack(request, set.fixture, result, full);
  out.core = { achieved: result.achieved, bulge: Object.fromEntries(Object.entries(result.bulge).map(([k, v]) => [k, v.max])), checks: result.checks.map((c) => [c.id, c.status, c.observed]) };
  out.rest = set.rest;
  if (!check) { out.outcome = 'ok'; return out; }
  const { checks, measured, failed } = audit(out.mesh, request, set.rest, auditOptions);
  if (result.verification !== 'verified') failed.push('verification-label');
  Object.assign(out, { checks, measured, failed, outcome: failed.length ? 'violation' : 'ok' });
  if (failed.length) {
    const bad = checks.filter((c) => !c.ok);
    out.expected = bad.map((c) => `${c.id}: ${c.limit} ${c.unit}`).join('; ');
    out.observed = bad.map((c) => `${c.id}: ${c.observed}`).join('; ');
    out.witnesses = bad.flatMap((c) => c.witnesses.map((w) => ({ check: c.id, witness: w })));
  }
  return out;
}

const PREFIX = { 'numerical-failure': 'nf', violation: 'vi', 'disputed-bound': 'db', crash: 'cr', 'invalid-input': 'in', history: 'hi' };

/** Self-contained record from which `--repro` can rebuild the case. */
export function failureRecord(run, source) {
  const id = idOf(PREFIX[run.outcome] ?? 'xx', run.fixture, run.request);
  return {
    id, source, kind: run.outcome, code: run.code ?? run.failed?.join('+') ?? null, fixture: run.fixture, parameters: shortRequest(run.request), request: run.request,
    witnesses: run.witnesses ?? [], expected: run.expected, observed: run.observed, reproduce: `node scripts/verify.mjs --repro ${id}`,
  };
}

/** Accepted shapes that deserve a second look although every check passed. */
export function suspicions({ measured: m, request, flowScale, rest }) {
  const list = [];
  const add = (kind, value, unit) => list.push({ kind, value, unit });
  const biggest = Math.max(...[0, 1].flatMap((k) => [rest.box.min[k] - m.box.min[k], m.box.max[k] - rest.box.max[k]]));
  if (biggest > 20) add('outline reaches more than 20 mm past the rest sample', biggest, 'mm');
  if (m.largestMoveMm > 30) add('a point moves more than 30 mm', m.largestMoveMm, 'mm');
  if (m.thinnestInsideMm < Math.max(2, request.minThickness)) add('thinner than 2 mm inside the outline', m.thinnestInsideMm, 'mm');
  if (m.foldedEdges) add('surface folds back by more than 170°', m.foldedEdges, 'edges');
  if (m.smallestAltitudeMm < 0.02) add('sliver triangle under 0.02 mm', m.smallestAltitudeMm, 'mm');
  if (m.box.max[2] > rest.height + 6) add('material rises more than 6 mm above rest', m.box.max[2] - rest.height, 'mm');
  if (flowScale > 3) add('flow scale above 3 (crowded pose)', flowScale, '');
  if (m.pressCentreOverBase && m.heightAtPressMm !== null && m.restHeightAtPressMm > m.requestedHeightMm + 0.05 && Math.abs(m.heightAtPressMm - m.requestedHeightMm) > 0.05) add('surface under the press centre hangs clear of the press that indents it', m.heightAtPressMm - m.requestedHeightMm, 'mm');
  if (m.heightAtPressMm === null && m.restHeightAtPressMm !== null) add('no material left under the press centre', 0, 'mm');
  return list;
}

export { defaultRequest, damageFixture };
