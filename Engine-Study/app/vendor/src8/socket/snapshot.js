// Versioned plain-JSON snapshot and its loader.
import { CoreError } from './errors.js';
import { VERSION } from './version.js';
export const SNAPSHOT_SCHEMA = 'socket-designer/snapshot@1';
const TYPES = { positions: 'Float64', restPositions: 'Float64', triangles: 'Uint32', vertexIds: 'Uint32', triangleMaterialIds: 'Uint32' }, ARRAYS = { Float64: Float64Array, Uint32: Uint32Array };
const SOLID_KEYS = ['positions', 'triangles', 'vertexIds', 'triangleMaterialIds'];

export function toSnapshot(result) {
  if (!result?.mesh) throw new CoreError('SCHEMA', 'Only a result that carries a mesh can be exported.');
  const { units, ...model } = result.model, plain = (o, keys) => Object.fromEntries(keys.map((k) => [k, Array.from(o[k])]));
  return structuredClone({ schema: SNAPSHOT_SCHEMA, coreVersion: VERSION, units, handedness: 'right', types: { ...TYPES }, status: result.status, reasons: result.reasons, request: result.request, repairs: result.repairs, surface: 'lining', ...plain(result.mesh, Object.keys(TYPES)), ...model, diagnostics: result.diagnostics, solid: result.solid ? { ...plain(result.solid, SOLID_KEYS), report: result.solid.report } : null });
}
export function loadSnapshot(input) {
  let j = input; if (typeof input === 'string') { try { j = JSON.parse(input); } catch (e) { throw new CoreError('SCHEMA', `Snapshot is not valid JSON: ${e.message}`); } }
  const need = (ok, what) => { if (!ok) throw new CoreError('SCHEMA', `Snapshot: ${what}`); }; need(j?.schema === SNAPSHOT_SCHEMA, `schema must be "${SNAPSHOT_SCHEMA}", got ${JSON.stringify(j?.schema)}`); need(j.handedness === 'right', 'handedness must be "right"');
  const typed = (o, k, type) => { need(Array.isArray(o[k]) && ARRAYS[type], `${k} must be an array with a declared type`); need(o[k].every((x) => (type === 'Uint32' ? Number.isInteger(x) && x >= 0 : Number.isFinite(x))), `${k} holds a value that is not ${type}`); return ARRAYS[type].from(o[k]); };
  const mesh = Object.fromEntries(Object.keys(TYPES).map((k) => [k, typed(j, k, j.types?.[k])])), n = mesh.positions.length / 3; need(mesh.positions.length % 3 === 0 && mesh.restPositions.length === mesh.positions.length && mesh.vertexIds.length === n, 'vertex arrays disagree in length'); need(mesh.triangles.length === 3 * mesh.triangleMaterialIds.length && mesh.triangles.every((i) => i < n), 'triangles do not index the vertices');
  const { schema, coreVersion, handedness, types, status, reasons, request, repairs, surface, diagnostics, solid, positions, restPositions, triangles, vertexIds, triangleMaterialIds, ...model } = j;
  return { status, reasons: reasons ?? [], repairs: repairs ?? [], request, mesh, model, diagnostics, solid: solid ? { ...Object.fromEntries(SOLID_KEYS.map((k) => [k, typed(solid, k, TYPES[k])])), report: solid.report } : null, coreVersion };
}
