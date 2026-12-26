/** Versioned JSON snapshot. Typed arrays are ordinary arrays with declared types; doubles survive the round trip. */

export const SNAPSHOT_FORMAT = 'flower-bud-snapshot';
export const SNAPSHOT_VERSION = 1;

export class SnapshotError extends Error {
  constructor(code, path, text) { super(`${path}: ${text}`); this.name = 'SnapshotError'; this.code = code; this.path = path; }
}

const pack = (a) => ({ type: a.constructor.name, length: a.length, data: Array.from(a) });

export function toSnapshot(result) {
  if (!result || !result.mesh) throw new SnapshotError('NO_MESH', 'result', 'only a result with a mesh can be saved');
  const m = result.mesh;
  return {
    format: SNAPSHOT_FORMAT, version: SNAPSHOT_VERSION, units: 'mm', angleUnits: 'deg', handedness: 'right', up: 'z',
    status: result.status, messages: result.messages, opening: result.opening, request: result.request,
    requested: result.requested, achieved: result.achieved,
    materials: result.materials, petals: result.petals, base: result.base,
    mesh: { positions: pack(m.positions), restPositions: pack(m.restPositions), indices: pack(m.indices), triangleMaterial: pack(m.triangleMaterial), connectivityHash: m.connectivityHash },
  };
}

const TYPES = { Float64Array, Uint32Array, Uint16Array };

function unpack(o, path, type, integer) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.data)) throw new SnapshotError('BAD_ARRAY', path, 'must be {type, data}');
  if (o.type !== type) throw new SnapshotError('BAD_TYPE', path, `declared type ${o.type}, expected ${type}`);
  if (o.length !== undefined && o.length !== o.data.length) throw new SnapshotError('BAD_LENGTH', path, `declares ${o.length} values but holds ${o.data.length}`);
  const max = type === 'Uint32Array' ? 0xffffffff : 0xffff;
  for (let i = 0; i < o.data.length; i++) {
    const v = o.data[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new SnapshotError('BAD_NUMBER', `${path}[${i}]`, 'is not a finite number');
    if (integer && (!Number.isInteger(v) || v < 0 || v > max)) throw new SnapshotError('BAD_INDEX', `${path}[${i}]`, `${v} is not a valid ${type} value`);
  }
  return TYPES[type].from(o.data);
}

/** Validate and load a snapshot (object or JSON text). Throws SnapshotError with `code` and `path`. */
export function loadSnapshot(json) {
  let s = json;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch (e) { throw new SnapshotError('BAD_JSON', 'snapshot', e.message); } }
  if (!s || typeof s !== 'object' || s.format !== SNAPSHOT_FORMAT) throw new SnapshotError('BAD_FORMAT', 'format', `expected "${SNAPSHOT_FORMAT}"`);
  if (s.version !== SNAPSHOT_VERSION) throw new SnapshotError('BAD_VERSION', 'version', `version ${s.version} is not supported (expected ${SNAPSHOT_VERSION})`);
  if (s.units !== 'mm' || s.handedness !== 'right' || s.up !== 'z') throw new SnapshotError('BAD_FRAME', 'units', 'expected mm, right-handed, z up');
  if (!s.mesh) throw new SnapshotError('BAD_ARRAY', 'mesh', 'missing');
  const positions = unpack(s.mesh.positions, 'mesh.positions', 'Float64Array');
  const restPositions = unpack(s.mesh.restPositions, 'mesh.restPositions', 'Float64Array');
  const indices = unpack(s.mesh.indices, 'mesh.indices', 'Uint32Array', true);
  const triangleMaterial = unpack(s.mesh.triangleMaterial, 'mesh.triangleMaterial', 'Uint16Array', true);
  if (positions.length % 3) throw new SnapshotError('BAD_LENGTH', 'mesh.positions', 'length is not a multiple of 3');
  if (restPositions.length !== positions.length) throw new SnapshotError('BAD_LENGTH', 'mesh.restPositions', 'length differs from positions');
  if (indices.length % 3) throw new SnapshotError('BAD_LENGTH', 'mesh.indices', 'length is not a multiple of 3');
  if (triangleMaterial.length * 3 !== indices.length) throw new SnapshotError('BAD_LENGTH', 'mesh.triangleMaterial', 'needs one value per triangle');
  const nv = positions.length / 3;
  for (let i = 0; i < indices.length; i++) if (indices[i] >= nv) throw new SnapshotError('INDEX_RANGE', `mesh.indices[${i}]`, `${indices[i]} is not below the vertex count ${nv}`);
  if (!Array.isArray(s.materials)) throw new SnapshotError('BAD_ARRAY', 'materials', 'must be a list');
  const known = new Set(s.materials.map((m) => m.id));
  for (let i = 0; i < triangleMaterial.length; i++) if (!known.has(triangleMaterial[i])) throw new SnapshotError('UNKNOWN_MATERIAL', `mesh.triangleMaterial[${i}]`, `material ${triangleMaterial[i]} is not declared`);
  if (!Array.isArray(s.petals)) throw new SnapshotError('BAD_ARRAY', 'petals', 'must be a list');
  const ids = new Set();
  const block = (p, path) => {
    for (const k of ['vertexStart', 'vertexCount', 'indexStart', 'indexCount']) if (!Number.isInteger(p[k]) || p[k] < 0) throw new SnapshotError('BAD_BLOCK', `${path}.${k}`, 'must be a non-negative integer');
    if (p.vertexStart + p.vertexCount > nv || p.indexStart + p.indexCount > indices.length) throw new SnapshotError('BAD_BLOCK', path, 'block exceeds the mesh');
    for (let i = p.indexStart; i < p.indexStart + p.indexCount; i++) if (indices[i] < p.vertexStart || indices[i] >= p.vertexStart + p.vertexCount) throw new SnapshotError('BAD_BLOCK', path, `triangle index ${i} leaves the vertex block`);
  };
  s.petals.forEach((p, i) => {
    const path = `petals[${i}]`;
    if (!p || typeof p.id !== 'string') throw new SnapshotError('BAD_BLOCK', path, 'needs an id');
    if (ids.has(p.id)) throw new SnapshotError('DUPLICATE_ID', path, `${p.id} appears twice`);
    ids.add(p.id); block(p, path);
    for (const k of ['anchorVertices', 'tipVertices', 'leftMargin', 'rightMargin']) {
      if (!Array.isArray(p[k])) throw new SnapshotError('BAD_ARRAY', `${path}.${k}`, 'must be a list');
      for (const v of p[k]) if (!Number.isInteger(v) || v < 0 || v >= nv) throw new SnapshotError('INDEX_RANGE', `${path}.${k}`, `${v} is not a vertex`);
    }
  });
  if (s.base) block(s.base, 'base');
  return {
    loaded: true, status: s.status, messages: s.messages || [], opening: s.opening, request: s.request, requested: s.requested, achieved: s.achieved,
    materials: s.materials, petals: s.petals, base: s.base, minGap: null, crossings: null,
    mesh: { positions, restPositions, indices, triangleMaterial, connectivityHash: s.mesh.connectivityHash }, timings: null,
  };
}
