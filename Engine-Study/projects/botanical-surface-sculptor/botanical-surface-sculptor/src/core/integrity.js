import { evaluateRest } from './restmap.js';
import { MATERIALS, NONE, REGIONS, finishTopology } from './topology.js';
import { activeLayers } from './layers.js';
import { evaluateRequest } from './build.js';
import { resolveRequest } from './schema.js';

// Is a stored result what it says it is? Everything that follows from other stored data is worked out
// again and compared; nothing is repaired.

const NEAR = 1e-9; // mm, or length of a unit normal: far above rounding, far below anything visible
const SAME = 1e-6; // the same for values evaluated again, perhaps by another JavaScript engine
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The status that a list of diagnostics stands for. */
export const statusOf = (diagnostics) => (diagnostics.some((d) => d.code === 'NONFINITE') ? 'numerical-failure' : diagnostics.some((d) => d.severity === 'error') ? 'infeasible' : diagnostics.some((d) => d.severity === 'warning') ? 'unverified' : 'valid');

/** Checks status, diagnostics, metrics, landmarks and networks of a stored result. `fail(why)` must throw. */
export function checkReport(s, fail) {
  if (!Array.isArray(s.diagnostics) || !s.diagnostics.every((d) => isObject(d) && typeof d.code === 'string' && ['error', 'warning', 'info'].includes(d.severity))) fail('diagnostics must be a list with codes and severities');
  const status = statusOf(s.diagnostics);
  if (status !== s.status) fail(`status is ${s.status}, but its diagnostics (${s.diagnostics.map((d) => d.code).join(', ') || 'none'}) mean ${status}`);
  if (!isObject(s.metrics) || !isObject(s.networks) || !Array.isArray(s.landmarks)) fail('metrics, networks or landmarks are missing');
}

/** Checks a stored mesh against its own request and fixture. */
export function checkMesh(mesh, s, fail) {
  const { indices: T, addresses: A, positions: P, basePositions: S, normals: N, baseNormals: B, height: H, parentage } = mesh, n = H.length;
  if (mesh.units !== 'mm' || mesh.handedness !== 'right') fail(`the mesh is in ${JSON.stringify(mesh.units)}, ${JSON.stringify(mesh.handedness)}-handed; expected mm, right-handed`);
  if (gap(mesh.materials, MATERIALS) || gap(mesh.regions, REGIONS)) fail('the material or region table is missing or different');
  if (!T.length) fail('the mesh has no triangles');

  // Connectivity: every edge once in each direction at most, and everything that follows from it.
  const directed = new Set(), used = new Uint8Array(n);
  for (let i = 0; i < T.length; i++) {
    const a = T[i], b = T[i % 3 === 2 ? i - 2 : i + 1], key = a * n + b;
    if (a === b) fail(`triangle ${(i / 3) | 0} uses vertex ${a} twice`);
    if (directed.has(key)) fail(`triangle ${(i / 3) | 0} is flipped or doubled: the edge from ${a} to ${b} is already used in this direction`);
    directed.add(key); used[a] = 1;
  }
  if (used.includes(0)) fail(`vertex ${used.indexOf(0)} belongs to no triangle`);
  const again = finishTopology(s.fixture.kind, A, T, mesh.materialIds, parentage);
  const same = (key, what) => { const i = mesh[key].findIndex((v, k) => v !== again[key][k]); if (i >= 0) fail(`${what} ${i} is ${mesh[key][i]}, expected ${again[key][i]}`); };
  same('regionIds', 'region of vertex');
  if (new Set(mesh.anchorIds).size !== n) fail('two vertices share an anchor ID');
  same('anchorIds', 'anchor ID of vertex');
  if (again.topologyId !== mesh.topologyId) fail(`topology ID is ${JSON.stringify(mesh.topologyId)}, but the triangles and addresses give ${again.topologyId}`);
  if (gap(mesh.boundaryLoops, again.boundaryLoops)) fail('the boundary loops are not the open edges of the triangles');
  const blade = s.fixture.kind === 'blade';
  for (let t = 0; t < T.length / 3; t++) {
    const [a, b, c] = [T[3 * t], T[3 * t + 1], T[3 * t + 2]], v = A[2 * a + 1] + A[2 * b + 1] + A[2 * c + 1];
    const material = Math.min(A[2 * a], A[2 * b], A[2 * c]) < 0 ? 0 : v > 0 ? 1 : 2;
    if (mesh.materialIds[t] !== material) fail(`triangle ${t} has material ${mesh.materialIds[t]}, but it lies on ${MATERIALS[material].name}`);
  }
  for (let i = 0; i < n; i++) {
    const p = parentage[2 * i], q = parentage[2 * i + 1];
    if (p === NONE && q === NONE) continue;
    const vp = blade && A[2 * p] === 1 ? A[2 * q + 1] : A[2 * p + 1], vq = blade && A[2 * q] === 1 ? A[2 * p + 1] : A[2 * q + 1];
    if (!(p < i && q < i) || A[2 * i] !== (A[2 * p] + A[2 * q]) / 2 || A[2 * i + 1] !== (vp + vq) / 2) fail(`vertex ${i} is not the midpoint of its parents`);
  }

  // Geometry.
  const { map, layers } = resolveRequest(s.request, s.fixture), rest = evaluateRest(map, A), sum = new Float64Array(n);
  const solid = activeLayers(layers).filter((l) => l.carrier === 'geometry').map((l) => l.id);
  if (gap(Object.keys(mesh.layerHeights).sort(), [...solid].sort())) fail(`layer heights are stored for ${Object.keys(mesh.layerHeights).join(', ') || 'no layer'}, expected ${solid.join(', ') || 'none'}`);
  for (const h of Object.values(mesh.layerHeights)) for (let i = 0; i < n; i++) sum[i] += h[i];
  for (let i = 0; i < n; i++) {
    const j = 3 * i;
    for (const [name, a] of [['normal', N], ['base normal', B]]) if (!(Math.abs(Math.hypot(a[j], a[j + 1], a[j + 2]) - 1) < NEAR)) fail(`the ${name} of vertex ${i} is not a unit vector`);
    if (!(Math.hypot(mesh.rest[2 * i] - rest.x[i], mesh.rest[2 * i + 1] - rest.y[i]) < NEAR)) fail(`rest position of vertex ${i} does not belong to its address`);
    if (!(Math.abs(sum[i] - H[i]) < NEAR)) fail(`height of vertex ${i} is not the sum of its layer heights`);
    if (!(Math.hypot(P[j] - S[j] - H[i] * B[j], P[j + 1] - S[j + 1] - H[i] * B[j + 1], P[j + 2] - S[j + 2] - H[i] * B[j + 2]) < NEAR)) fail(`position of vertex ${i} is not its base position raised by its height`);
  }
  // A blocked mesh may be folded; an accepted one must have area everywhere and face its normals.
  if (s.ok) for (const [name, X, M] of [['', P, N], ['base ', S, B]]) for (let t = 0; t < T.length; t += 3) {
    const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2], ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const facing = (uy * vz - uz * vy) * (M[a] + M[b] + M[c]) + (uz * vx - ux * vz) * (M[a + 1] + M[b + 1] + M[c + 1]) + (ux * vy - uy * vx) * (M[a + 2] + M[b + 2] + M[c + 2]);
    if (!(facing > 0)) fail(`${name}triangle ${t / 3} has no area or faces away from its normals`);
  }
  if (mesh.undersampled.some((f) => f > 1)) fail('undersampled must hold 0 or 1');
  if (mesh.undersampled.includes(1) && !s.diagnostics.some((d) => d.code === 'UNDERSAMPLED')) fail('vertices are marked as undersampled, but no diagnostic says so');

  // Landmarks and networks.
  if (gap(s.landmarks.map((l) => [l?.id, l?.address]), s.fixture.landmarks.map((l) => [l.id, l.address]))) fail('the landmarks are not those of the fixture');
  for (const l of s.landmarks) for (const key of ['position', 'normal']) if (!Array.isArray(l[key]) || l[key].length !== 3 || !l[key].every(Number.isFinite)) fail(`landmark ${l.id} has no ${key}`);
  if (gap(Object.keys(s.networks).sort(), layers.filter((l) => l.type === 'veins').map((l) => l.id).sort())) fail('the vein networks are not those of the request');

  // Everything the request decides, evaluated again at the stored addresses.
  const { surface, landmarks, networks } = evaluateRequest(s.request, s.fixture, A);
  const agree = (name, a, b, size) => { for (let i = 0; i < a.length; i++) if (!(Math.abs(a[i] - b[i]) < SAME)) fail(`${name} of vertex ${(i / size) | 0} is not what the request gives`); };
  agree('base position', S, surface.basePositions, 3); agree('base normal', B, surface.baseNormals, 3);
  for (const id of solid) agree(`height in layer ${id}`, mesh.layerHeights[id], surface.layerHeights[id], 1);
  agree('position', P, surface.positions, 3); agree('normal', N, surface.normals, 3);
  s.landmarks.forEach((l, i) => { if (!(gap(l, landmarks[i]) < SAME)) fail(`landmark ${l.id} is not where the request puts it`); });
  for (const [id, { paths }] of Object.entries(networks)) {
    const stored = s.networks[id]?.paths;
    if (!Array.isArray(stored) || stored.length !== paths.length) fail(`the vein network of ${id} does not have the ${paths.length} veins of the request`);
    paths.forEach((p, i) => { if (!(gap(stored[i], p) < SAME)) fail(`vein ${p.id} is not the one the request draws`); });
  }
}

/** Largest numeric difference between two plain values; Infinity when they differ in any other way. */
function gap(a, b) {
  if (Object.is(a, b)) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : Math.abs(a - b) || Infinity;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return Infinity;
  if (ArrayBuffer.isView(a) || Array.isArray(a)) {
    if (a.constructor !== b.constructor || a.length !== b.length) return Infinity;
    let most = 0;
    for (let i = 0; i < a.length; i++) { const d = gap(a[i], b[i]); if (d > most) most = d; }
    return most;
  }
  let most = 0;
  // A field that is undefined is the same as a missing one, as in JSON.
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) most = Math.max(most, gap(a[key], b[key]));
  return most;
}

/**
 * Compares two results field by field: status, every mesh array and table, landmarks, networks, metrics
 * and diagnostic codes. To check a stored snapshot, rebuild it on its own connectivity first:
 *   compareResults(stored, build(stored.request, stored.fixture, { previous: stored, freeze: true }))
 * @returns {{same:boolean, differences:{field:string, count:number, largest:number}[]}} `count` values
 *   differ by more than `tolerance`, by at most `largest`; Infinity stands for another shape or kind.
 */
export function compareResults(a, b, { tolerance = 0 } = {}) {
  const differences = [];
  const whole = (field, x, y) => { const d = gap(x, y); if (d > tolerance) differences.push({ field, count: 1, largest: d }); };
  const array = (field, x, y) => {
    if (!ArrayBuffer.isView(x) || !ArrayBuffer.isView(y) || x.length !== y.length) return whole(field, x, y);
    let count = 0, largest = 0;
    for (let i = 0; i < x.length; i++) { const d = x[i] === y[i] ? 0 : Math.abs(x[i] - y[i]); if (!(d <= tolerance)) { count++; largest = Math.max(largest, d >= 0 ? d : Infinity); } }
    if (count) differences.push({ field, count, largest });
  };
  whole('status', a.status, b.status);
  const M = a.mesh ?? a.rejected, Q = b.mesh ?? b.rejected;
  if (!M || !Q) whole('mesh', M ?? null, Q ?? null);
  else for (const key of new Set([...Object.keys(M), ...Object.keys(Q)])) {
    if (key === 'layerHeights') for (const id of new Set([...Object.keys(M[key]), ...Object.keys(Q[key])])) array(`mesh.${key}.${id}`, M[key][id], Q[key][id]);
    else array(`mesh.${key}`, M[key], Q[key]);
  }
  whole('landmarks', a.landmarks, b.landmarks); whole('networks', a.networks, b.networks);
  const values = (metrics) => Object.fromEntries(Object.entries(metrics ?? {}).map(([k, { note, ...m }]) => [k, m])); // the notes are only words
  whole('metrics', values(a.metrics), values(b.metrics));
  whole('diagnostics', a.diagnostics.map((d) => d.code), b.diagnostics.map((d) => d.code));
  return { same: !differences.length, differences };
}
