// Adapted from vendor/study/bud/core/params.js.
/** Request defaults, schema metadata, merging and validation. Angles are degrees, lengths millimetres. */

import type { PackedRequest, Easing, Schedule } from './types.ts';

interface Range { label: string; unit: string; min: number; max: number; default: number | null; step: number; help: string; type?: undefined }
interface Choice { label: string; type: 'enum' | 'boolean'; values?: readonly unknown[]; default: unknown; help?: string }
type Block = Record<string, Range | Choice>;
/** What a caller hands in is unknown until it has been validated. */
type Loose = any;

const f = (label: string, unit: string, min: number, max: number, def: number | null, step: number, help: string): Range => ({ label, unit, min, max, default: def, step, help });

export const schema = {
  version: 1,
  units: 'mm',
  opening: f('Opening', '%', 0, 1, 1, 0.001, '0 is closed, 1 open'),
  clearance: f('Clearance', 'mm', 0, 0.5, 0.06, 0.01, 'Smallest gap kept between two sheet surfaces'),
  base: {
    radiusX: f('Base radius X', 'mm', 3, 30, 7, 0.1, ''),
    radiusY: f('Base radius Y', 'mm', 3, 30, 7, 0.1, ''),
    height: f('Base height', 'mm', 1, 15, 4, 0.1, ''),
  },
  apexLean: {
    amount: f('Apex lean', 'mm', 0, 6, 2.7, 0.05, 'Sideways shift of the neck of the pack; moves the tip holes out of line. Fades out as it opens'),
    direction: f('Lean direction', 'deg', -360, 360, 0, 1, 'Which way the neck leans. Visible while the pack is closed or nearly closed'),
  },
  resolution: {
    along: f('Cells along', '', 8, 96, 28, 1, 'Cells along the spine'),
    across: f('Cells across', '', 4, 48, 12, 2, 'Cells across the width (even)'),
    rim: f('Rim segments', '', 2, 12, 4, 2, 'Segments of the rounded edge (even)'),
    strip: f('Strip cells', '', 1, 16, 2, 1, 'Cells along the fixed attachment strip'),
  },
  fit: {
    enabled: { label: 'Contact fit', type: 'boolean' as const, default: true },
    maxOffset: f('Displacement budget', 'mm', 0, 12, 5, 0.1, 'Largest displacement neighbours may impose on a sheet'),
    iterations: f('Fit passes', '', 1, 60, 12, 1, 'Upper bound on fit passes per ring'),
  },
  ring: {
    count: { ...f('Sheets', '', 1, 16, 5, 1, '') },
    radius: f('Ring radius', 'mm', 1, 30, 6.4, 0.1, 'Radius of the attachment ring on the base'),
    angularOffset: f('Angular offset', 'deg', -360, 360, 0, 1, ''),
    attachAngle: f('Attachment angle', 'deg', -20, 80, 35, 1, 'Pitch of the fixed strip away from vertical'),
    overlapDirection: { label: 'Overlap direction', type: 'enum' as const, values: [1, 0, -1], default: 1,
      help: '+1: each sheet lies over the next counter-clockwise one; -1: under it; 0: no overlap order (sheets may only meet edge to edge)' },
  },
  petal: {
    length: f('Length', 'mm', 8, 90, 42, 0.1, ''),
    width: f('Width', 'mm', 3, 60, 21, 0.1, ''),
    thickness: f('Thickness', 'mm', 0.2, 1, 0.5, 0.01, ''),
    baseWidth: f('Base width', 'mm', 0.8, 40, 7, 0.1, ''),
    attachLength: f('Attachment strip', 'mm', 0.5, 8, 2.5, 0.1, ''),
    taper: f('Tip taper', '', 0.5, 2, 1.2, 0.05, 'Below 1: broad blunt tip; above 1: pointed tip'),
  },
  closed: {
    bellyRadius: f('Packed belly radius', 'mm', 1.5, 40, 10, 0.1, ''),
    bellyPosition: f('Belly position', '', 0.15, 0.6, 0.36, 0.01, 'Fraction of the length'),
    tipRadius: f('Packed tip radius', 'mm', 0.2, 20, 0.6, 0.1, ''),
    cup: f('Closed cup', 'deg', -60, 60, 0, 1, ''),
    edgeRoll: f('Closed edge roll', 'deg', -60, 60, 0, 1, ''),
  },
  open: {
    angle: f('Open angle', 'deg', -10, 110, 70, 1, 'Pitch of the sheet away from vertical'),
    recurve: f('Recurve', 'deg', -60, 90, 40, 1, 'Additional pitch gained toward the tip'),
    recurveStart: f('Recurve start', '', 0.1, 0.9, 0.45, 0.01, 'Fraction of the length'),
    cup: f('Open cup', 'deg', -60, 60, 20, 1, ''),
    edgeRoll: f('Open edge roll', 'deg', -60, 60, 0, 1, ''),
  },
  schedule: {
    start: f('Start', '', 0, 0.95, 0, 0.01, 'Opening at which the ring starts to move'),
    duration: f('Duration', '', 0.05, 1, 0.7, 0.01, 'Share of the opening travel used by the ring'),
    easing: { label: 'Easing', type: 'enum' as const, values: ['linear', 'smooth', 'easeIn', 'easeOut'], default: 'smooth' },
  },
  petalOverride: {
    lengthScale: f('Length', '%', 0.7, 1.3, 1, 0.01, 'Share of the ring length'),
    widthScale: f('Width', '%', 0.7, 1.3, 1, 0.01, 'Share of the ring width'),
    thickness: f('Thickness', 'mm', 0.2, 1, null, 0.01, 'Defaults to the ring thickness'),
    sideBias: f('Side bias', '', -1, 1, 0, 0.05, '+ gives more width to the counter-clockwise side'),
    cup: f('Cup', 'deg', -35, 35, 0, 1, '+ margins turn toward the axis'),
    edgeRoll: f('Edge roll', 'deg', -45, 45, 0, 1, '+ margins roll outward'),
    tipCurl: f('Tip curl', 'deg', -60, 60, 0, 1, '+ tip curls toward the axis'),
    hold: f('Hold shape', '', 0, 1, 0, 0.05, '0: cup, roll and curl give way inside the closed pack; 1: the sheet keeps the requested shape and the neighbours must make room'),
    azimuthShift: f('Azimuth shift', 'deg', -60, 60, 0, 1, '+ counter-clockwise'),
  },
};

export function defaultRequest(): PackedRequest {
  return {
    version: 1, units: 'mm', name: 'default-flower',
    base: { radiusX: 7, radiusY: 7, height: 4 },
    clearance: 0.06,
    resolution: { along: 28, across: 12, rim: 4, strip: 2 },
    apexLean: { amount: 2.7, direction: 0 },
    rings: [
      { id: 'R0', count: 5, radius: 6.4, angularOffset: 0, attachAngle: 35, overlapDirection: 1,
        petal: { length: 42, width: 21, thickness: 0.5, baseWidth: 8.6, attachLength: 2.5, taper: 1.2 },
        closed: { bellyRadius: 10.4, bellyPosition: 0.34, tipRadius: 0.6, cup: 0, edgeRoll: 0 },
        open: { angle: 74, recurve: 42, recurveStart: 0.42, cup: 20, edgeRoll: 8 },
        schedule: { start: 0, duration: 0.75, easing: 'smooth' } },
      { id: 'R1', count: 7, radius: 4.7, angularOffset: 26, attachAngle: 20, overlapDirection: 1,
        petal: { length: 29, width: 16.5, thickness: 0.5, baseWidth: 5.2, attachLength: 2.5, taper: 1.2 },
        closed: { bellyRadius: 8.1, bellyPosition: 0.36, tipRadius: 0.6, cup: 0, edgeRoll: 0 },
        open: { angle: 50, recurve: 38, recurveStart: 0.45, cup: 20, edgeRoll: 6 },
        schedule: { start: 0.1, duration: 0.8, easing: 'smooth' } },
      { id: 'R2', count: 9, radius: 2.8, angularOffset: 10, attachAngle: 8, overlapDirection: 1,
        petal: { length: 22.5, width: 12, thickness: 0.5, baseWidth: 3, attachLength: 2.5, taper: 1.2 },
        closed: { bellyRadius: 5.7, bellyPosition: 0.38, tipRadius: 0.7, cup: 0, edgeRoll: 0 },
        open: { angle: 24, recurve: 30, recurveStart: 0.5, cup: 16, edgeRoll: 4 },
        schedule: { start: 0.2, duration: 0.8, easing: 'smooth' } },
    ],
    petals: {},
    orderExceptions: [],
    fit: { enabled: true, maxOffset: 5, iterations: 12 },
    opening: 1,
  };
}

export function twoSheetRequest(): PackedRequest {
  return {
    version: 1, units: 'mm', name: 'two-petal',
    base: { radiusX: 4, radiusY: 4, height: 3 },
    clearance: 0.06,
    resolution: { along: 28, across: 12, rim: 4, strip: 2 },
    apexLean: { amount: 0, direction: 0 },
    rings: [
      { id: 'R0', count: 2, radius: 3.2, angularOffset: 0, attachAngle: 30, overlapDirection: 1,
        petal: { length: 34, width: 20, thickness: 0.5, baseWidth: 6, attachLength: 2.5, taper: 1.2 },
        closed: { bellyRadius: 6.2, bellyPosition: 0.34, tipRadius: 0.6, cup: 0, edgeRoll: 0 },
        open: { angle: 55, recurve: 35, recurveStart: 0.45, cup: 14, edgeRoll: 0 },
        schedule: { start: 0, duration: 1, easing: 'smooth' } },
    ],
    petals: {},
    orderExceptions: [],
    fit: { enabled: true, maxOffset: 5, iterations: 12 },
    opening: 1,
  };
}

const isObj = (x: Loose): boolean => x !== null && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x);

export function clone<T>(x: T): T;
export function clone(x: Loose): Loose {
  if (Array.isArray(x)) return x.map(clone);
  if (isObj(x)) { const o: Loose = {}; for (const k of Object.keys(x)) o[k] = clone(x[k]); return o; }
  return x;
}

/** Deep merge: objects merge, arrays replace, `petals` merges by id. */
export function mergeRequest(a: Loose, b: Loose): Loose {
  if (b === undefined) return clone(a);
  if (!isObj(a) || !isObj(b)) return clone(b);
  const o: Loose = {};
  for (const k of Object.keys(a)) o[k] = clone(a[k]);
  for (const k of Object.keys(b)) {
    if (k === '__proto__') continue;
    o[k] = isObj(o[k]) && isObj(b[k]) ? mergeRequest(o[k], b[k]) : clone(b[k]);
  }
  return o;
}

/** Fill optional blocks with documented defaults. Never touches a value that is present. */
function fillDefaults(req: Loose): Loose {
  const r = clone(req);
  const def = (o: Loose, block: Block): Loose => {
    for (const k of Object.keys(block)) if (o[k] === undefined && block[k] && block[k].default !== undefined) o[k] = block[k].default;
    return o;
  };
  if (r.name === undefined) r.name = 'untitled';
  if (r.opening === undefined) r.opening = 1;
  if (r.clearance === undefined) r.clearance = schema.clearance.default;
  for (const k of ['resolution', 'fit'] as const) { if (r[k] === undefined) r[k] = {}; if (isObj(r[k])) def(r[k], schema[k]); }
  if (r.apexLean === undefined) r.apexLean = { amount: 0, direction: 0 };
  if (isObj(r.apexLean)) { if (r.apexLean.amount === undefined) r.apexLean.amount = 0; if (r.apexLean.direction === undefined) r.apexLean.direction = 0; }
  if (r.petals === undefined) r.petals = {};
  if (r.orderExceptions === undefined) r.orderExceptions = [];
  if (Array.isArray(r.rings)) r.rings.forEach((g: Loose, i: number) => {
    if (!isObj(g)) return;
    if (g.id === undefined) g.id = `R${i}`;
    if (g.angularOffset === undefined) g.angularOffset = 0;
    if (g.overlapDirection === undefined) g.overlapDirection = 1;
    for (const k of ['closed', 'open', 'schedule'] as const) { if (g[k] === undefined) g[k] = {}; if (isObj(g[k])) def(g[k], schema[k]); }
    if (isObj(g.petal) && g.petal.taper === undefined) g.petal.taper = 1;
  });
  return r;
}

/**
 * Validate and normalise. Out-of-range values are errors, never clamped.
 */
export interface RequestError { path: string; code: string; text: string; expected?: unknown; observed?: unknown }

export function validateRequest(input: unknown): { ok: true; request: PackedRequest; errors: RequestError[] } | { ok: false; request: null; errors: RequestError[] } {
  const errors: RequestError[] = [];
  const err = (path: string, code: string, text: string, expected?: unknown, observed?: unknown): unknown => errors.push({ path, code, text: `${path}: ${text}`, expected, observed });
  if (!isObj(input)) { err('request', 'NOT_AN_OBJECT', 'must be an object'); return { ok: false, request: null, errors }; }
  const r = fillDefaults(input);
  const num = (o: Loose, k: string, meta: { min: number; max: number; unit: string }, path: string): unknown => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return err(`${path}.${k}`, 'NOT_A_NUMBER', 'must be a finite number', 'finite number', v === undefined ? 'missing' : String(v));
    if (v < meta.min || v > meta.max) err(`${path}.${k}`, 'OUT_OF_RANGE', `${v} ${meta.unit} is outside ${meta.min}..${meta.max} ${meta.unit}`.trim(), [meta.min, meta.max], v);
  };
  const block = (o: Loose, meta: Block, path: string): unknown => {
    if (!isObj(o)) return err(path, 'NOT_AN_OBJECT', 'must be an object');
    for (const k of Object.keys(meta)) {
      const m = meta[k];
      if (m.type === 'boolean') { if (typeof o[k] !== 'boolean') err(`${path}.${k}`, 'NOT_A_BOOLEAN', 'must be true or false', 'boolean', o[k]); }
      else if (m.type === 'enum') { if (!m.values!.includes(o[k])) err(`${path}.${k}`, 'NOT_ALLOWED', `must be one of ${m.values!.join(', ')}`, m.values, o[k]); }
      else num(o, k, m as Range, path);
    }
    for (const k of Object.keys(o)) if (!(k in meta)) err(`${path}.${k}`, 'UNKNOWN_FIELD', 'is not a known field');
  };
  if (r.version !== 1) err('version', 'UNSUPPORTED_VERSION', 'only version 1 is supported', 1, r.version);
  if (r.units !== 'mm') err('units', 'UNSUPPORTED_UNITS', 'units must be "mm"', 'mm', r.units);
  num(r, 'opening', schema.opening, 'request');
  num(r, 'clearance', schema.clearance, 'request');
  block(r.base, schema.base, 'base');
  block(r.resolution, schema.resolution, 'resolution');
  if (isObj(r.resolution)) {
    for (const k of ['along', 'across', 'rim', 'strip']) if (Number.isFinite(r.resolution[k]) && !Number.isInteger(r.resolution[k])) err(`resolution.${k}`, 'NOT_AN_INTEGER', 'must be an integer', 'integer', r.resolution[k]);
    if (r.resolution.across % 2 === 1) err('resolution.across', 'NOT_EVEN', 'must be even so that a spine column exists', 'even', r.resolution.across);
    if (r.resolution.rim % 2 === 1) err('resolution.rim', 'NOT_EVEN', 'must be even so that the outline has a middle vertex', 'even', r.resolution.rim);
    if (r.resolution.along < r.resolution.strip + 5) err('resolution.along', 'TOO_COARSE', 'needs at least five cells beyond the strip', r.resolution.strip + 5, r.resolution.along);
  }
  block(r.apexLean, schema.apexLean, 'apexLean');
  block(r.fit, schema.fit, 'fit');
  const ids = new Map<string, number>();
  if (!Array.isArray(r.rings) || r.rings.length < 1 || r.rings.length > 6) err('rings', 'NOT_A_LIST', 'must be a list of 1 to 6 rings');
  else {
    const seen = new Set<string>();
    r.rings.forEach((g: Loose, i: number) => {
      const p = `rings[${i}]`;
      if (!isObj(g)) return err(p, 'NOT_AN_OBJECT', 'must be an object');
      if (typeof g.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(g.id)) err(`${p}.id`, 'BAD_ID', 'must be a short identifier');
      else if (seen.has(g.id)) err(`${p}.id`, 'DUPLICATE_ID', `${g.id} is used twice`);
      seen.add(g.id);
      const { id, petal, closed, open, schedule, ...rest } = g;
      block(rest, schema.ring, p);
      if (Number.isFinite(g.count) && !Number.isInteger(g.count)) err(`${p}.count`, 'NOT_AN_INTEGER', 'must be an integer', 'integer', g.count);
      const { widths, ...sizes } = isObj(petal) ? petal : { ...petal };
      block(isObj(petal) ? sizes : petal, schema.petal, `${p}.petal`);
      if (widths !== undefined && !(Array.isArray(widths) && widths.length >= 2 && widths.every((w: unknown) => typeof w === 'number' && w > 0 && w <= 1) && Math.max(...widths) === 1)) err(`${p}.petal.widths`, 'BAD_OUTLINE', 'must be shares above 0 of the largest width, which is 1');
      block(closed, schema.closed, `${p}.closed`);
      block(open, schema.open, `${p}.open`);
      block(schedule, schema.schedule, `${p}.schedule`);
      if (isObj(schedule) && schedule.start + schedule.duration > 1 + 1e-9) err(`${p}.schedule`, 'SCHEDULE_OVERRUN', 'start + duration must not exceed 1', 1, schedule.start + schedule.duration);
      if (isObj(petal)) {
        if (petal.baseWidth > petal.width) err(`${p}.petal.baseWidth`, 'OUT_OF_RANGE', 'must not exceed the sheet width', petal.width, petal.baseWidth);
        if (petal.attachLength > 0.25 * petal.length) err(`${p}.petal.attachLength`, 'OUT_OF_RANGE', 'must not exceed a quarter of the length', 0.25 * petal.length, petal.attachLength);
      }
      if (isObj(r.base) && g.radius > 0.97 * Math.min(r.base.radiusX, r.base.radiusY) * Math.sqrt(Math.max(r.base.radiusX, r.base.radiusY) / Math.min(r.base.radiusX, r.base.radiusY)))
        err(`${p}.radius`, 'OUT_OF_RANGE', 'ring does not sit on the base', 0.97 * Math.sqrt(r.base.radiusX * r.base.radiusY), g.radius);
      if (Number.isInteger(g.count) && g.count > 0 && g.count <= 16) for (let j = 0; j < g.count; j++) ids.set(`${g.id}P${j}`, i);
    });
  }
  if (!isObj(r.petals)) err('petals', 'NOT_AN_OBJECT', 'must be an object keyed by sheet id');
  else for (const id of Object.keys(r.petals)) {
    if (!ids.has(id)) { err(`petals.${id}`, 'UNKNOWN_PETAL', 'no such sheet in this layout'); continue; }
    const o = r.petals[id];
    if (!isObj(o)) { err(`petals.${id}`, 'NOT_AN_OBJECT', 'must be an object'); continue; }
    for (const k of Object.keys(o)) {
      if (!(k in schema.petalOverride)) err(`petals.${id}.${k}`, 'UNKNOWN_FIELD', 'is not a known field');
      else num(o, k, (schema.petalOverride as Record<string, Range>)[k], `petals.${id}`);
    }
  }
  if (!Array.isArray(r.orderExceptions)) err('orderExceptions', 'NOT_A_LIST', 'must be a list');
  else r.orderExceptions.forEach((e: Loose, i: number) => {
    const p = `orderExceptions[${i}]`;
    if (!isObj(e)) return err(p, 'NOT_AN_OBJECT', 'must be an object');
    if (e.sMin === undefined) e.sMin = 0;
    if (e.sMax === undefined) e.sMax = 1;
    for (const k of ['above', 'below']) if (!ids.has(e[k])) err(`${p}.${k}`, 'UNKNOWN_PETAL', `no such sheet: ${e[k]}`);
    if (e.above === e.below) err(p, 'SAME_PETAL', 'a sheet cannot lie over itself');
    const u = { min: 0, max: 1, unit: '' };
    num(e, 'sMin', u, p); num(e, 'sMax', u, p);
    if (e.sMin >= e.sMax) err(p, 'EMPTY_INTERVAL', 'sMin must be below sMax');
  });
  return errors.length ? { ok: false, request: null, errors } : { ok: true, request: r, errors };
}

export function ease(kind: Easing, u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  switch (kind) {
    case 'linear': return u;
    case 'easeIn': return u * u;
    case 'easeOut': return u * (2 - u);
    default: return u * u * (3 - 2 * u);
  }
}

export const ringProgress = (schedule: Schedule, opening: number): number => ease(schedule.easing, (opening - schedule.start) / schedule.duration);
