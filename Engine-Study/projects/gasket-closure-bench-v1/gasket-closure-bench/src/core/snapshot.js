// Versioned mesh snapshot: creation, JSON round trip, validation, rigid/scale
// transforms and the default inspection policy. No DOM, no geometry building.

export const SNAPSHOT_SCHEMA = 'gasket-closure-snapshot';
export const SNAPSHOT_VERSION = '1.0.0';
export const RELATIVE_TOLERANCE = 1e-5; // measurement uncertainty, in units of D

export class SnapshotError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SnapshotError';
    this.code = code;
  }
}

const TYPES = { Float64Array, Uint32Array, Int32Array };
// name -> [type, itemSize, count basis, required]
const ARRAY_SPEC = {
  positions: ['Float64Array', 3, 'vertex', true],
  indices: ['Uint32Array', 3, 'triangle', true],
  materialIds: ['Uint32Array', 1, 'triangle', true],
  restCoordinates: ['Float64Array', 3, 'vertex', false],
  anchorIds: ['Uint32Array', 1, 'vertex', false],
  triangleIds: ['Uint32Array', 1, 'triangle', false],
  refinementParents: ['Int32Array', 1, 'triangle', false],
};
const LOOP_ROLES = new Set(['inside', 'outside', 'side', 'boundary']);

const fail = (code, message) => { throw new SnapshotError(code, message); };

function toTyped(name, data) {
  const [typeName] = ARRAY_SPEC[name];
  const Type = TYPES[typeName];
  if (data instanceof Type) return data;
  if (!Array.isArray(data) && !ArrayBuffer.isView(data)) fail('bad-array', `${name}.data must be an array`);
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('non-finite', `${name}[${i}] is not a finite number`);
    if (typeName === 'Uint32Array' && (!Number.isInteger(x) || x < 0 || x > 0xffffffff)) fail('bad-integer', `${name}[${i}] = ${x} is not a Uint32`);
    if (typeName === 'Int32Array' && x !== (x | 0)) fail('bad-integer', `${name}[${i}] = ${x} is not an Int32`);
  }
  return Type.from(data);
}

/**
 * Build an in-memory snapshot. `parts.arrays` maps array names to typed arrays,
 * ordinary arrays, or `{ type, itemSize, data }` records.
 */
export function createSnapshot(parts) {
  if (!parts || typeof parts !== 'object') fail('bad-snapshot', 'snapshot must be an object');
  const arrays = {};
  for (const [name, [type, itemSize, , required]] of Object.entries(ARRAY_SPEC)) {
    const src = parts.arrays?.[name];
    if (src === undefined || src === null) {
      if (required) fail('missing-array', `arrays.${name} is required`);
      continue;
    }
    const isRecord = !Array.isArray(src) && !ArrayBuffer.isView(src);
    if (isRecord && src.type !== type) fail('bad-type', `arrays.${name}.type must be ${type}, got ${src.type}`);
    if (isRecord && src.itemSize !== itemSize) fail('bad-item-size', `arrays.${name}.itemSize must be ${itemSize}, got ${src.itemSize}`);
    arrays[name] = { type, itemSize, data: toTyped(name, isRecord ? src.data : src) };
  }
  const snapshot = {
    schema: SNAPSHOT_SCHEMA,
    version: SNAPSHOT_VERSION,
    name: parts.name ?? 'untitled',
    units: parts.units ?? { length: 'du', angle: 'deg' },
    handedness: parts.handedness ?? 'right',
    referenceHalfWidth: parts.referenceHalfWidth ?? 0.5,
    arrays,
    materials: parts.materials ?? [],
    loops: parts.loops ?? [],
    allowedPairs: parts.allowedPairs ?? [],
    forbiddenPairs: parts.forbiddenPairs ?? [],
    seal: parts.seal ?? null,
    topology: parts.topology ?? { id: 'unspecified', rebind: null },
    provenance: parts.provenance ?? null,
  };
  validateSnapshot(snapshot);
  return snapshot;
}

/** Throws SnapshotError on the first violation. Never modifies the snapshot. */
export function validateSnapshot(s) {
  if (s.schema !== SNAPSHOT_SCHEMA) fail('bad-schema', `unknown schema ${s.schema}`);
  if (String(s.version).split('.')[0] !== SNAPSHOT_VERSION.split('.')[0]) fail('bad-version', `unsupported version ${s.version}`);
  if (s.handedness !== 'right') fail('bad-handedness', 'only right-handed coordinates are supported');
  if (!(s.referenceHalfWidth > 0) || !Number.isFinite(s.referenceHalfWidth)) fail('bad-reference', 'referenceHalfWidth must be positive');
  const nv = s.arrays.positions.data.length / 3;
  const nt = s.arrays.indices.data.length / 3;
  if (!Number.isInteger(nv) || nv === 0) fail('bad-length', 'positions length must be a positive multiple of 3');
  if (!Number.isInteger(nt) || nt === 0) fail('bad-length', 'indices length must be a positive multiple of 3');
  for (const [name, [, itemSize, basis]] of Object.entries(ARRAY_SPEC)) {
    const a = s.arrays[name];
    if (!a) continue;
    const want = (basis === 'vertex' ? nv : nt) * itemSize;
    if (a.data.length !== want) fail('bad-length', `${name} has ${a.data.length} values, expected ${want}`);
  }
  for (const name of ['positions', 'restCoordinates']) {
    const data = s.arrays[name]?.data ?? [];
    for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) fail('non-finite', `${name}[${i}] is not finite`);
  }
  const idx = s.arrays.indices.data;
  for (let i = 0; i < idx.length; i++) if (idx[i] >= nv) fail('index-range', `indices[${i}] = ${idx[i]} but there are ${nv} vertices`);
  const ids = new Set();
  for (const m of s.materials) {
    if (!Number.isInteger(m.id) || m.id < 0) fail('bad-material', `material id ${m.id} is not a Uint32`);
    if (ids.has(m.id)) fail('duplicate-material', `material id ${m.id} is declared twice`);
    ids.add(m.id);
  }
  const known = (id, where) => { if (!ids.has(id)) fail('unknown-material', `${where} refers to undeclared material ${id}`); };
  const mats = s.arrays.materialIds.data;
  for (let i = 0; i < mats.length; i++) if (!ids.has(mats[i])) known(mats[i], `materialIds[${i}]`);
  for (const key of ['allowedPairs', 'forbiddenPairs']) for (const p of s[key]) { known(p.a, key); known(p.b, key); }
  const loopIds = new Set();
  for (const l of s.loops) {
    if (loopIds.has(l.id)) fail('duplicate-loop', `loop ${l.id} is declared twice`);
    loopIds.add(l.id);
    if (!LOOP_ROLES.has(l.role)) fail('bad-loop', `loop ${l.id} has unknown role ${l.role}`);
    for (const v of l.vertices) if (!Number.isInteger(v) || v < 0 || v >= nv) fail('index-range', `loop ${l.id} refers to vertex ${v}`);
  }
  if (s.seal) {
    for (const key of ['surfaceA', 'surfaceB', 'contactA', 'contactB']) {
      if (!Array.isArray(s.seal[key]) || s.seal[key].length === 0) fail('bad-seal', `seal.${key} must list at least one material`);
      for (const id of s.seal[key]) known(id, `seal.${key}`);
    }
    for (const key of ['inside', 'outside']) {
      for (const id of s.seal[key]?.materials ?? []) known(id, `seal.${key}`);
      for (const id of s.seal[key]?.loops ?? []) if (!loopIds.has(id)) fail('unknown-loop', `seal.${key} refers to undeclared loop ${id}`);
    }
    if (!Array.isArray(s.seal.stations) || s.seal.stations.length < 2) fail('bad-seal', 'seal.stations needs at least two stations');
    for (const st of s.seal.stations) for (const key of ['p', 'across', 'normal']) {
      if (!Array.isArray(st[key]) || st[key].length !== 3 || !st[key].every(Number.isFinite)) fail('bad-seal', `station ${key} must be three finite numbers`);
    }
  }
  return true;
}

/** Plain JSON-ready object. Typed arrays become ordinary arrays with declared types. */
export function serializeSnapshot(snapshot) {
  const arrays = {};
  for (const [name, a] of Object.entries(snapshot.arrays)) arrays[name] = { type: a.type, itemSize: a.itemSize, data: Array.from(a.data) };
  const topology = snapshot.topology && structuredClone(snapshot.topology);
  const map = topology?.rebind?.vertexMap;
  if (map && ArrayBuffer.isView(map.data)) map.data = Array.from(map.data);
  return { ...structuredClone({ ...snapshot, arrays: null, topology: null }), arrays, topology };
}

/** Load from a JSON string or a plain object. Validates and never repairs. */
export function loadSnapshot(source) {
  let raw = source;
  if (typeof source === 'string') {
    try { raw = JSON.parse(source); } catch (e) { fail('bad-json', e.message); }
  }
  if (!raw || typeof raw !== 'object') fail('bad-snapshot', 'snapshot must be an object');
  if (raw.schema !== SNAPSHOT_SCHEMA) fail('bad-schema', `unknown schema ${raw.schema}`);
  if (String(raw.version).split('.')[0] !== SNAPSHOT_VERSION.split('.')[0]) fail('bad-version', `unsupported version ${raw.version}`);
  for (const name of Object.keys(ARRAY_SPEC)) {
    const a = raw.arrays?.[name];
    if (a !== undefined && a !== null && (typeof a !== 'object' || !('type' in a) || !('data' in a))) fail('undeclared-type', `arrays.${name} must declare its type`);
  }
  const copy = structuredClone({ ...raw, arrays: null });
  return createSnapshot({ ...copy, arrays: raw.arrays });
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Scale first, then rotate about a unit axis through the origin, then translate. Returns a new snapshot. */
export function transformSnapshot(snapshot, { scale = 1, rotate = null, translate = [0, 0, 0] } = {}) {
  if (!(scale > 0)) fail('bad-transform', 'scale must be positive');
  let turn = (v) => v;
  if (rotate) {
    const [axis, deg] = rotate;
    const n = Math.hypot(...axis);
    if (!(n > 0)) fail('bad-transform', 'rotation axis must be non-zero');
    const k = axis.map((x) => x / n);
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    turn = (v) => {
      const kv = cross(k, v), d = (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]) * (1 - c);
      return [0, 1, 2].map((i) => v[i] * c + kv[i] * s + k[i] * d);
    };
  }
  const point = (v) => turn([v[0] * scale, v[1] * scale, v[2] * scale]).map((x, i) => x + translate[i]);
  const mapPoints = (src) => {
    const out = new Float64Array(src.length);
    for (let i = 0; i < src.length; i += 3) out.set(point([src[i], src[i + 1], src[i + 2]]), i);
    return out;
  };
  const arrays = {};
  for (const [name, a] of Object.entries(snapshot.arrays)) {
    arrays[name] = name === 'positions' || name === 'restCoordinates' ? mapPoints(a.data) : a.data.slice();
  }
  const rest = structuredClone({ ...snapshot, arrays: null });
  if (rest.seal) rest.seal.stations = rest.seal.stations.map((st) => ({ p: point(st.p), across: turn(st.across), normal: turn(st.normal) }));
  return createSnapshot({ ...rest, referenceHalfWidth: snapshot.referenceHalfWidth * scale, arrays });
}

/** Reverse triangle order (and per-triangle data), keeping every triangle's winding. */
export function reverseEnumeration(snapshot) {
  const arrays = {};
  for (const [name, a] of Object.entries(snapshot.arrays)) {
    const [, itemSize, basis] = ARRAY_SPEC[name];
    const out = a.data.slice();
    if (basis === 'triangle') {
      const n = a.data.length / itemSize;
      for (let i = 0; i < n; i++) for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = a.data[(n - 1 - i) * itemSize + k];
    }
    arrays[name] = out;
  }
  return createSnapshot({ ...structuredClone({ ...snapshot, arrays: null }), arrays });
}

/** Inspection policy from the snapshot's own declarations. Overrides win key by key. */
export function defaultPolicy(snapshot, overrides = {}) {
  const D = overrides.D ?? snapshot.referenceHalfWidth;
  return {
    mode: 'exact',
    D,
    tolerance: RELATIVE_TOLERANCE * D,
    normalDotMax: -0.95,
    allowedPairs: snapshot.allowedPairs,
    seal: snapshot.seal,
    maxSeparatedEvents: 2000,
    ...overrides,
    path: { maxDepth: 6, ...(overrides.path ?? {}) },
  };
}
