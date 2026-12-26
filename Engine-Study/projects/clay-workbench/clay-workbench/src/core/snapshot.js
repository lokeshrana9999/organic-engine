import { importFixture } from './topology.js';
import { normalizeRequest } from './request.js';
import { hashJSON, hashMesh, MESH_ARRAYS } from './hash.js';
import { CoreError, failure, okStatus } from './status.js';
import { D } from './anchors.js';

export const SNAPSHOT_SCHEMA = 'clay-snapshot/1';
const TYPES = { Float64Array, Uint32Array, Uint16Array, Int32Array, Uint8Array };
const REQUIRED = ['positions', 'rest', 'restNormals', 'normals', 'height', 'anchorFace', 'anchorBary', 'anchorId', 'indices', 'cornerBary', 'faceId', 'faceParent', 'faceRoot', 'faceDepth', 'faceMaterial', 'faceRegion', 'faceComponent', 'protectedEdges'];
const VERTEX = new Set(['positions', 'rest', 'restNormals', 'normals', 'height', 'anchorFace', 'anchorBary', 'anchorId']);
const TYPE_OF = { indices: 'Uint32Array', anchorFace: 'Uint32Array', anchorBary: 'Uint32Array', cornerBary: 'Uint32Array', faceRoot: 'Uint32Array', faceDepth: 'Uint16Array', faceMaterial: 'Uint32Array', faceRegion: 'Uint32Array', faceComponent: 'Uint32Array', protectedEdges: 'Uint32Array' };

const plain = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x, (k, v) => (ArrayBuffer.isView(v) ? { type: v.constructor.name, itemSize: 1, data: Array.from(v) } : v))));

// Everything but the arrays is covered by hashing the canonical JSON; arrays by their exact bits.
function contentHash(s) {
  const { hash: _, meshes, ...rest } = s;
  return hashJSON({ rest, meshes: Object.fromEntries(Object.entries(meshes).map(([k, m]) => [k, { kind: m.kind, level: m.level ?? null, hash: m.hash }])) });
}

/** JSON-able record of a result. Typed arrays become { type, itemSize, data }. meshes: any of eval, work, A, B. */
export function exportSnapshot(result, fixture, { meshes = ['work'] } = {}) {
  if (!result?.meshes) throw new TypeError('exportSnapshot needs a build result');
  const out = {
    schema: SNAPSHOT_SCHEMA, units: 'du', coordinates: { handedness: 'right', up: '+Y', viewer: '+Z', front: 'counter-clockwise' }, anchorDenominator: D,
    status: { status: result.status, code: result.code, message: result.message, stage: result.stage, witnesses: plain(result.witnesses) },
    request: plain(result.request), fixture: plain(fixture),
    strokes: plain(result.strokes), checks: plain(result.checks), displays: plain(result.displays), contact: plain(result.contact),
    binding: plain(result.binding && { ...result.binding, map: result.binding.map && { faces: result.binding.map.faces.counts, vertices: result.binding.map.vertices.counts } }), meshes: {},
  };
  for (const name of meshes) {
    const m = result.meshes[name];
    if (!m) throw new RangeError(`the result has no mesh "${name}"`);
    const arrays = {};
    for (const [k, itemSize] of Object.entries(MESH_ARRAYS)) if (m[k]) arrays[k] = { type: m[k].constructor.name, itemSize, data: Array.from(m[k]) };
    out.meshes[name] = { kind: m.kind, ...(m.level === undefined ? {} : { level: m.level }), arrays, boundaryLoops: plain(m.boundaryLoops), hash: hashMesh(m) };
  }
  out.hash = contentHash(out);
  return out;
}

/** Validates a snapshot and restores its typed arrays. Never repairs: any mismatch is invalid-input. */
export function loadSnapshot(obj) {
  const bad = (code, message, witnesses = []) => ({ ...failure('invalid-input', code, message, 'snapshot', witnesses), request: null, fixture: null, meshes: null, hash: null });
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return bad('not-an-object', 'snapshot must be an object');
  if (obj.schema !== SNAPSHOT_SCHEMA) return bad('schema-version', `expected ${SNAPSHOT_SCHEMA}, got ${JSON.stringify(obj.schema)}`);
  if (obj.units !== 'du' || obj.anchorDenominator !== D) return bad('units', 'units or anchor denominator differ from this version');
  const imported = importFixture(obj.fixture);
  if (imported.status !== 'ok') return bad('fixture', `embedded fixture rejected: ${imported.message}`, imported.witnesses);
  let request;
  try { request = normalizeRequest(obj.request, imported.topology, obj.fixture).request; } catch (e) { if (!(e instanceof CoreError)) throw e; return bad('request', `embedded request rejected: ${e.message}`, e.info.witnesses); }
  if (obj.meshes === null || typeof obj.meshes !== 'object') return bad('meshes', 'meshes must be an object');
  const meshes = {};
  for (const [name, m] of Object.entries(obj.meshes)) {
    const mesh = { kind: m?.kind, ...(m?.level === undefined ? {} : { level: m.level }) };
    for (const k of REQUIRED) if (!m?.arrays?.[k]) return bad('missing-array', `mesh ${name} lacks ${k}`, [{ mesh: name, array: k }]);
    const nV = m.arrays.anchorId.data?.length, nF = m.arrays.faceId.data?.length;
    for (const [k, a] of Object.entries(m.arrays)) {
      const w = MESH_ARRAYS[k], want = TYPE_OF[k] ?? 'Float64Array';
      if (!w) return bad('unknown-array', `mesh ${name} has an unknown array ${k}`, [{ mesh: name, array: k }]);
      if (a.type !== want || a.itemSize !== w || !Array.isArray(a.data) || a.data.length % w) return bad('bad-array', `mesh ${name}: ${k} must be ${want} with item size ${w}`, [{ mesh: name, array: k }]);
      if (k !== 'protectedEdges' && a.data.length !== w * (VERTEX.has(k) ? nV : nF)) return bad('bad-array', `mesh ${name}: ${k} has the wrong length`, [{ mesh: name, array: k, length: a.data.length }]);
      const i = a.data.findIndex((x) => typeof x !== 'number' || !Number.isFinite(x));
      if (i >= 0) return bad('non-finite', `mesh ${name}: ${k}[${i}] is not a finite number`, [{ mesh: name, array: k, index: i }]);
      mesh[k] = TYPES[want].from(a.data);
    }
    for (const k of ['indices', 'protectedEdges']) { const i = mesh[k].findIndex((v) => v >= nV); if (i >= 0) return bad('index-range', `mesh ${name}: ${k}[${i}] is out of range`, [{ mesh: name, array: k, index: i }]); }
    mesh.boundaryLoops = m.boundaryLoops ?? [];
    mesh.cornerUV ??= null;
    const h = hashMesh(mesh);
    if (h !== m.hash) return bad('hash-mismatch', `mesh ${name} does not match its stored hash`, [{ mesh: name, stored: m.hash, computed: h }]);
    meshes[name] = mesh;
  }
  const h = contentHash(obj);
  if (h !== obj.hash) return bad('hash-mismatch', 'snapshot content does not match its stored hash', [{ stored: obj.hash ?? null, computed: h }]);
  return { ...okStatus('snapshot loaded', 'snapshot'), request, fixture: obj.fixture, meshes, hash: h, warnings: imported.warnings };
}
