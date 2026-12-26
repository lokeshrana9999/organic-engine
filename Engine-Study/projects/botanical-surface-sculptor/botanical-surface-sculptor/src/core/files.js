import { checkMesh, checkReport } from './integrity.js';
import { validateRequest } from './schema.js';

// Versioned JSON: snapshots (evaluated mesh), recipes (layers only) and OBJ export.

const pack = (array, itemSize) => ({ type: array.constructor.name, itemSize, data: Array.from(array) });
const MESH_ARRAYS = {
  positions: ['Float64Array', 3], basePositions: ['Float64Array', 3], normals: ['Float64Array', 3], baseNormals: ['Float64Array', 3],
  indices: ['Uint32Array', 3], materialIds: ['Uint32Array', 1], addresses: ['Float64Array', 2], regionIds: ['Uint32Array', 1],
  rest: ['Float64Array', 2], height: ['Float64Array', 1], undersampled: ['Uint8Array', 1], anchorIds: ['Float64Array', 1], parentage: ['Uint32Array', 2],
};
const TYPES = { Float64Array, Uint32Array, Uint8Array };

function packMesh(mesh) {
  const out = { units: mesh.units, handedness: mesh.handedness, topologyId: mesh.topologyId, materials: mesh.materials, regions: mesh.regions };
  for (const [key, [, size]] of Object.entries(MESH_ARRAYS)) out[key] = pack(mesh[key], size);
  out.layerHeights = Object.fromEntries(Object.entries(mesh.layerHeights).map(([id, h]) => [id, pack(h, 1)]));
  out.boundaryLoops = mesh.boundaryLoops.map((l) => ({ ...l, vertices: pack(l.vertices, 1) }));
  return out;
}

/** Plain JSON value of a result with the request and fixture that made it. */
export function toSnapshot(result, request, fixture) {
  return structuredClone({
    schema: 'bss/snapshot@1', units: 'mm', handedness: 'right', status: result.status, ok: result.ok,
    request, fixture, metrics: result.metrics, diagnostics: result.diagnostics, networks: result.networks, landmarks: result.landmarks,
    rebinds: result.rebinds, timings: result.timings,
    mesh: result.mesh && packMesh(result.mesh), rejected: result.rejected && packMesh(result.rejected),
  });
}

/**
 * Checks a snapshot and restores its typed arrays. The returned object has the shape of a build
 * result plus `request` and `fixture`, and can be passed to build as `previous`.
 * Throws an Error that names the first problem found. Shapes and types are checked first, then the
 * content, including that the surface, landmarks and veins are those the request describes: see
 * integrity.js. Metrics, diagnostics and undersampling marks take a rebuild; see `compareResults`.
 */
export function loadSnapshot(json) {
  const fail = (why) => { throw new Error(`Snapshot refused: ${why}`); };
  let s = json;
  if (typeof json === 'string') try { s = JSON.parse(json); } catch (e) { fail(`not JSON (${e.message})`); }
  if (s?.schema !== 'bss/snapshot@1') fail(`schema is ${JSON.stringify(s?.schema)}, expected "bss/snapshot@1"`);
  if (s.units !== 'mm' || s.handedness !== 'right') fail('units must be mm and handedness right');
  if (!['valid', 'unverified', 'infeasible', 'numerical-failure'].includes(s.status)) fail(`unknown status ${JSON.stringify(s.status)}`);
  if (s.ok !== (s.status === 'valid' || s.status === 'unverified') || Boolean(s.mesh) !== s.ok) fail('status, ok and mesh disagree');
  if (!s.request || !s.fixture) fail('request or fixture is missing');
  checkReport(s, fail);
  if (s.mesh || s.rejected) {
    const check = validateRequest(s.request, s.fixture);
    if (!check.ok) fail(check.diagnostics.find((d) => d.severity === 'error').message);
  }
  const unpack = (a, name, type, size, count) => {
    if (a?.type !== type || a.itemSize !== size || !Array.isArray(a.data)) fail(`${name} must be a ${type} with itemSize ${size}`);
    if (count !== undefined ? a.data.length !== count * size : a.data.length % size) fail(`${name} has ${a.data.length} values, expected ${count === undefined ? `a multiple of ${size}` : count * size}`);
    const whole = type !== 'Float64Array', top = type === 'Uint8Array' ? 255 : 0xffffffff;
    for (const v of a.data) if (typeof v !== 'number' || !Number.isFinite(v) || (whole && (!Number.isInteger(v) || v < 0 || v > top))) fail(`${name} holds ${JSON.stringify(v)}, which is not a ${type} value`);
    return TYPES[type].from(a.data);
  };
  const unpackMesh = (m) => {
    if (!m) return null;
    if (!Array.isArray(m.boundaryLoops) || !m.layerHeights || typeof m.layerHeights !== 'object') fail('boundary loops or layer heights are missing');
    const n = m.addresses?.data?.length / 2, t = m.indices?.data?.length / 3, out = { units: m.units, handedness: m.handedness, topologyId: m.topologyId, materials: m.materials, regions: m.regions };
    for (const [key, [type, size]] of Object.entries(MESH_ARRAYS)) out[key] = unpack(m[key], key, type, size, key === 'indices' ? undefined : key === 'materialIds' ? t : n);
    const inside = (a, name) => { for (const v of a) if (v >= n) fail(`${name} refers to vertex ${v} of ${n}`); };
    inside(out.indices, 'indices');
    for (const p of out.parentage) if (p !== 0xffffffff && p >= n) fail(`parentage refers to vertex ${p} of ${n}`);
    out.layerHeights = Object.fromEntries(Object.entries(m.layerHeights).map(([id, h]) => [id, unpack(h, `layerHeights.${id}`, 'Float64Array', 1, n)]));
    out.boundaryLoops = m.boundaryLoops.map((l) => { const vertices = unpack(l?.vertices, `boundary loop ${l?.id}`, 'Uint32Array', 1); inside(vertices, `boundary loop ${l.id}`); return { ...l, vertices }; });
    checkMesh(out, s, fail);
    return out;
  };
  const { schema, units, handedness, mesh, rejected, ...rest } = s;
  return { ...structuredClone(rest), mesh: unpackMesh(mesh), rejected: unpackMesh(rejected) };
}

/** Wavefront OBJ of the displaced surface, in mm, with (u, v) texture coordinates and one group per material. */
export function toOBJ(mesh) {
  const { positions: P, normals: N, addresses: A, indices: T, materialIds: M } = mesh, f = (x) => String(+x.toFixed(7));
  const lines = ['# Botanical Surface Sculptor. Units: millimetres, right-handed, +Z upper face.', '# vt holds the leaf address: u along the midrib, v across the half (negative = right).', 'o leaf'];
  for (let i = 0; i < P.length; i += 3) lines.push(`v ${f(P[i])} ${f(P[i + 1])} ${f(P[i + 2])}`);
  for (let i = 0; i < A.length; i += 2) lines.push(`vt ${f(A[i])} ${f(A[i + 1])}`);
  for (let i = 0; i < N.length; i += 3) lines.push(`vn ${f(N[i])} ${f(N[i + 1])} ${f(N[i + 2])}`);
  for (const { id, name } of mesh.materials) {
    if (!M.includes(id)) continue;
    lines.push(`g ${name}`, `usemtl ${name}`);
    for (let t = 0; t < M.length; t++) if (M[t] === id) lines.push(`f ${[0, 1, 2].map((k) => { const q = T[3 * t + k] + 1; return `${q}/${q}/${q}`; }).join(' ')}`);
  }
  return `${lines.join('\n')}\n`;
}
