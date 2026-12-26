// Versioned JSON snapshots, replayable sequences and a plain OBJ export.
// Typed arrays are written as ordinary arrays next to their type name.
import { build } from './index.js';
import { UNITS, VERSION } from './schema.js';

export const SNAPSHOT_FORMAT = 'leaf-curling-studio/snapshot';
export const SEQUENCE_FORMAT = 'leaf-curling-studio/sequence';
const TYPES = { Float64Array, Uint32Array, Uint8Array };
const pack = (a, itemSize, unit) => ({ type: a.constructor.name, itemSize, ...(unit ? { unit } : {}), data: Array.from(a) });
const unpack = (o, name) => {
  const T = TYPES[o?.type]; if (!T) throw new Error(`Snapshot array "${name}" has an unknown type ${o?.type}.`);
  if (!Array.isArray(o.data) || !o.data.every(Number.isFinite)) throw new Error(`Snapshot array "${name}" holds non-finite values.`);
  const top = { Uint32Array: 4294967295, Uint8Array: 255 }[o.type];
  if (top && !o.data.every((v) => Number.isInteger(v) && v >= 0 && v <= top)) throw new Error(`Snapshot array "${name}" holds values that do not fit ${o.type}.`);
  if (!Number.isInteger(o.itemSize) || o.itemSize < 1 || o.data.length % o.itemSize) throw new Error(`Snapshot array "${name}" does not divide into items of ${o.itemSize}.`);
  return new T(o.data);
};

export function saveSnapshot(result, { name = 'pose' } = {}) {
  if (!result.mesh) throw new Error('There is no shape to export.');
  const m = result.mesh, s = result.spine;
  return {
    format: SNAPSHOT_FORMAT, version: VERSION, name, units: UNITS,
    coordinates: { handedness: 'right', up: '+y', frame: 'T root to tip, B toward the left edge, N = T x B out of the front face' },
    status: result.status, issues: result.issues, request: result.request, fixture: result.fixture,
    mesh: {
      topology: m.topology, positions: pack(m.positions, 3, 'mm'), indices: pack(m.indices, 3), rest: { ...pack(m.rest, 3, 'mm'), components: ['s', 'w', 't'] },
      materialIds: pack(m.materialIds, 1), triangleRegions: pack(m.triangleRegions, 1), regionNames: m.regionNames,
      boundaryLoops: m.boundaryLoops, anchorIds: Array.from(m.anchors), refinementParents: m.parents,
      grid: { stations: m.stations, across: m.across, row: m.row, sheet: m.sheet, order: 'front sheet then back sheet; vertex = sheet*face + row*i + j; j = 0 is the right edge' },
    },
    spine: { points: pack(new Float64Array(s.frames.flatMap((f) => f.P)), 3, 'mm'), zones: s.zones, regions: s.regions },
    contact: result.contact, budget: result.budget, table: result.table, tip: result.tip,
    route: result.route && { contactStart: result.route.contactStart, contactEnd: result.route.contactEnd, startPoint: result.route.startPoint, endPoint: result.route.endPoint, exitDirection: result.route.exitDirection, face: result.route.face, requestedWrap: result.route.requestedWrap, achievedWrap: result.route.achievedWrap },
    stretch: { max: result.stretch.max, min: result.stretch.min, atMax: result.stretch.atMax, atMin: result.stretch.atMin },
    clearance: { minSampled: result.clearance.minSampled, method: result.clearance.method, guaranteedLowerBound: result.clearance.guaranteedLowerBound },
    digest: digest(result),
  };
}

export function loadSnapshot(input) {
  const o = typeof input === 'string' ? JSON.parse(input) : input;
  if (o?.format !== SNAPSHOT_FORMAT) throw new Error(`Not a leaf snapshot: format is ${JSON.stringify(o?.format)}.`);
  if (o.version !== VERSION) throw new Error(`Snapshot version ${o.version} is not supported; this build reads version ${VERSION}.`);
  if (!o.mesh?.positions || !o.mesh.indices) throw new Error('The snapshot has no mesh.');
  const m = o.mesh, mesh = { ...m, positions: unpack(m.positions, 'positions'), indices: unpack(m.indices, 'indices'), rest: unpack(m.rest, 'rest'), materialIds: unpack(m.materialIds, 'materialIds'), triangleRegions: unpack(m.triangleRegions, 'triangleRegions') };
  const n = mesh.positions.length / 3;
  if (m.positions.type !== 'Float64Array' || m.indices.type !== 'Uint32Array' || m.positions.itemSize !== 3 || m.indices.itemSize !== 3) throw new Error('Snapshot positions must be Float64 xyz and indices Uint32 triangles.');
  if (!mesh.indices.length || mesh.triangleRegions.length !== mesh.indices.length / 3) throw new Error('Snapshot needs one region per triangle.');
  if (mesh.materialIds.length !== n || mesh.rest.length !== 3 * n || mesh.indices.some((i) => i >= n)) throw new Error('Snapshot arrays do not agree on the vertex count.');
  if (new Set(mesh.materialIds).size !== n) throw new Error('Snapshot material ids are not unique.');
  return { ...o, mesh };
}

// Order-sensitive 53-bit hash of positions rounded to 1e-6 mm.
export function digest(result) {
  const p = result.mesh?.positions; if (!p) return null;
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < p.length; i++) { const v = Math.round(p[i] * 1e6), lo = v | 0, hi = Math.floor(v / 4294967296) | 0; a = Math.imul(a ^ lo, 2654435761); b = Math.imul(b ^ (lo + hi), 1597334677); a ^= a >>> 15; b ^= b >>> 13; }
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16);
}

export function exportSequence(steps, { name = 'sequence' } = {}) {
  return {
    format: SEQUENCE_FORMAT, version: VERSION, name, units: UNITS,
    steps: steps.map((q, i) => { const r = q.result || build(q.request, q.fixture); return { index: i, label: q.label || `Step ${i + 1}`, seconds: q.seconds ?? 1, request: structuredClone(r.request), fixture: structuredClone(r.fixture), expected: { status: r.status, digest: digest(r), tip: r.tip?.position ?? null } }; }),
  };
}
export function loadSequence(input) {
  const o = typeof input === 'string' ? JSON.parse(input) : input;
  if (o?.format !== SEQUENCE_FORMAT) throw new Error(`Not a leaf sequence: format is ${JSON.stringify(o?.format)}.`);
  if (o.version !== VERSION) throw new Error(`Sequence version ${o.version} is not supported.`);
  if (!Array.isArray(o.steps) || !o.steps.length) throw new Error('The sequence has no steps.');
  return o;
}
export function replaySequence(input) {
  return loadSequence(input).steps.map((q) => {
    const result = build(q.request, q.fixture), d = digest(result), tip = result.tip?.position, e = q.expected || {};
    const tipError = tip && e.tip ? Math.hypot(...tip.map((v, i) => v - e.tip[i])) : tip || e.tip ? Infinity : 0;
    return { label: q.label, seconds: q.seconds, result, matches: result.status === e.status && tipError < 1e-6, sameDigest: d === e.digest, tipError };
  });
}

export function exportOBJ(result) {
  const { positions: p, indices: t, triangleRegions: g, regionNames } = result.mesh, o = ['# Leaf Curling Studio, millimetres, +y up'];
  for (let i = 0; i < p.length; i += 3) o.push(`v ${p[i]} ${p[i + 1]} ${p[i + 2]}`);
  regionNames.forEach((name, r) => { o.push(`g ${name}`); for (let i = 0; i < g.length; i++) if (g[i] === r) o.push(`f ${t[3 * i] + 1} ${t[3 * i + 1] + 1} ${t[3 * i + 2] + 1}`); });
  return o.join('\n') + '\n';
}
