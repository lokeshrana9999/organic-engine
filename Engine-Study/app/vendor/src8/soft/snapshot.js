// Versioned JSON exchange. Typed arrays become {type, data} with ordinary arrays; numbers keep full
// double precision, so a round trip is exact.

import { build } from './build.js';
import { validateRequest } from './request.js';
import { validateMesh } from './validate.js';

const ARRAY_TYPES = { Float64Array, Uint32Array, Uint16Array };

export function encode(value) {
  if (ArrayBuffer.isView(value)) return { type: value.constructor.name, data: Array.from(value) };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
  }
  return value;
}

export function decode(value) {
  if (ArrayBuffer.isView(value)) return value;
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    if (Array.isArray(value.data) && Object.hasOwn(ARRAY_TYPES, value.type)) {
      const Type = ARRAY_TYPES[value.type];
      const integer = Type !== Float64Array, max = Type === Uint16Array ? 0xffff : 0xffffffff;
      value.data.forEach((v, i) => {
        // Typed arrays would silently wrap or turn bad entries into zero.
        if (!Number.isFinite(v) || (integer && !(Number.isInteger(v) && v >= 0 && v <= max))) {
          throw new Error(`Entry ${i} of a ${value.type} is not valid: ${v}`);
        }
      });
      return Type.from(value.data);
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
  }
  return value;
}

function read(json, schema) {
  const value = typeof json === 'string' ? JSON.parse(json) : json;
  if (value?.schema !== schema) throw new Error(`Expected ${schema}, got ${value?.schema ?? 'no schema'}`);
  return decode(value);
}

/** JSON-ready fixture; loadFixture is the inverse. */
export function exportFixture(fixture) {
  return encode(fixture);
}

/** Structural checks only. Whether the surface is closed is for prepare() and build() to say. */
export function loadFixture(json) {
  const fixture = read(json, 'smcs.fixture/1');
  const { mesh } = fixture;
  const wanted = { positions: Float64Array, indices: Uint32Array, materialIds: Uint32Array, regionIds: Uint16Array };
  for (const [key, Type] of Object.entries(wanted)) {
    if (!(mesh?.[key] instanceof Type)) throw new Error(`mesh.${key} must be a ${Type.name}`);
  }
  if (fixture.units !== 'mm') throw new Error(`Units must be mm, got ${fixture.units}`);
  if (mesh.positions.length % 3 || mesh.indices.length % 3) throw new Error('Mesh arrays must have three entries per item');
  if (mesh.materialIds.length !== mesh.positions.length / 3) throw new Error('One material ID per vertex is needed');
  if (new Set(mesh.materialIds).size !== mesh.materialIds.length) throw new Error('Material IDs must be unique');
  if (mesh.regionIds.length !== mesh.indices.length / 3) throw new Error('One region ID per triangle is needed');
  for (const anchor of fixture.anchors ?? []) {
    if (!(anchor.triangle < mesh.regionIds.length)) throw new Error(`Anchor ${anchor.id} names a missing triangle`);
  }
  return { anchors: [], regions: [], ...fixture };
}

export function exportSnapshot({ request, fixture, result }) {
  return { schema: 'smcs.snapshot/1', units: 'mm', request: structuredClone(request), fixture: encode(fixture), result: encode(result) };
}

/** Returns {request, fixture, result} with typed arrays; throws on malformed input. */
export function loadSnapshot(json) {
  const snapshot = read(json, 'smcs.snapshot/1');
  const issues = validateRequest(snapshot.request);
  if (issues.length) throw new Error(`Snapshot request: ${issues[0].path}: ${issues[0].message}`);
  const fixture = loadFixture(snapshot.fixture);
  const { result } = snapshot;
  if (result?.schema !== 'smcs.result/1') throw new Error('Snapshot has no smcs.result/1');
  if (result.mesh) {
    if (result.mesh.positions.length !== fixture.mesh.positions.length) throw new Error('Result and fixture have different vertex counts');
    const indexCheck = validateMesh(result.mesh.positions, result.mesh.indices).checks.find((c) => c.id === 'index-range');
    if (indexCheck.status === 'fail') throw new Error('Result triangles name missing vertices');
  }
  return { request: snapshot.request, fixture, result };
}

/** The same press motion for two samples: equal travel in mm, so the compression ratio is rescaled. */
export function sharedMotionRequest(request, fixtureA, fixtureB) {
  const height = ({ mesh }) => mesh.positions.reduce((top, v, i) => (i % 3 === 2 && v > top ? v : top), 0);
  const travelMm = request.compression * height(fixtureA);
  const b = structuredClone(request);
  b.compression = travelMm / height(fixtureB);
  return { travelMm, a: structuredClone(request), b };
}

/** One flat row per pose for the measurement table. Units are part of the column names. */
export function measurementRow(result) {
  const { request, pose, requested, achieved, bulge, contact, capacity, anchors } = result;
  const largest = anchors ? anchors.magnitude.reduce((best, m, i) => (m > anchors.magnitude[best] ? i : best), 0) : null;
  const row = {
    fixture: result.fixtureId, model: request.model, status: result.status, verification: result.verification,
    failure: result.failure?.code ?? '',
    phase: request.phase, press: request.press.type, press_x_mm: request.press.x, press_y_mm: request.press.y,
    press_width_mm: request.press.width, softness_mm: request.press.softness,
    tilt_requested_deg: request.press.tiltDeg, tilt_achieved_deg: pose?.tiltDeg,
    spread: request.spread, base: request.base, volume_mode: request.volume.mode,
    travel_mm: pose?.travelMm,
    compression_requested: requested?.compression, compression_achieved: achieved?.compression,
    height_requested_mm: requested?.heightMm, height_achieved_mm: achieved?.heightMm, max_height_mm: achieved?.maxHeightMm,
    volume_requested_mm3: requested?.volumeMm3, volume_achieved_mm3: achieved?.volumeMm3, volume_error_pct: achieved?.volumeErrorPct,
    expansion_x: achieved?.expansionX, expansion_y: achieved?.expansionY, min_thickness_mm: achieved?.minThicknessMm,
    max_displacement_mm: achieved?.maxDisplacementMm,
    largest_anchor: anchors?.ids[largest], largest_anchor_mm: anchors?.magnitude[largest],
    enclosure_mm3: capacity?.enclosureMm3, press_only_mm3: capacity?.pressOnlyMm3,
  };
  for (const side of ['left', 'right', 'front', 'back']) {
    const stop = request.stops[side];
    row[`stop_${side}_gap_mm`] = stop.enabled ? stop.gap : null;
    row[`bulge_${side}_mm`] = bulge?.[side].max;
    row[`contact_${side}_mm2`] = contact?.[side].areaMm2;
  }
  row.contact_top_mm2 = contact?.top.areaMm2;
  row.contact_base_mm2 = contact?.base.areaMm2;
  for (const key of Object.keys(row)) row[key] ??= null;
  return row;
}

export function toCSV(rows) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]);
  const cell = (v) => {
    const text = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns.join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))].join('\n') + '\n';
}

/** Builds every sample at every phase of one motion: the poses of a comparison. */
export function runComparison({ motion, samples, phases, validation = 'full' }) {
  const [reference] = samples;
  const poses = [];
  for (const phase of phases) for (const fixture of samples) {
    const request = { ...sharedMotionRequest(motion, reference, fixture).b, phase };
    const result = build(request, fixture, { validation });
    poses.push({ fixtureId: fixture.id, phase, request, status: result.status, verification: result.verification, failure: result.failure, measurement: measurementRow(result) });
  }
  return poses;
}

/**
 * A comparison holds the motion, complete samples and one entry per pose. Replaying it means building
 * each pose request again on its sample; the stored measurements are there to compare with.
 */
export function exportComparison({ motion, samples, poses }) {
  return { schema: 'smcs.comparison/1', units: 'mm', motion: structuredClone(motion), samples: samples.map(encode), poses: encode(poses) };
}

export function loadComparison(json) {
  const { motion, samples, poses } = read(json, 'smcs.comparison/1');
  const loaded = samples.map(loadFixture);
  const known = new Set(loaded.map((s) => s.id));
  for (const { request, path = 'motion' } of [{ request: motion }, ...poses.map((p, i) => ({ request: p.request, path: `poses[${i}]` }))]) {
    const issues = validateRequest(request);
    if (issues.length) throw new Error(`${path}: ${issues[0].path}: ${issues[0].message}`);
  }
  for (const pose of poses) if (!known.has(pose.fixtureId)) throw new Error(`Pose names an unknown sample: ${pose.fixtureId}`);
  return { motion, samples: loaded, poses };
}
