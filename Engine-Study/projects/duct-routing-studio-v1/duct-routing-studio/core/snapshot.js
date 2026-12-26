// Versioned JSON snapshot. Typed arrays become { type, itemSize, data } with plain number arrays.
import { build } from './build.js';

export const SNAPSHOT_SCHEMA = 'duct-snapshot/1';
const TYPES = { Float64Array, Uint32Array, Int32Array };
const pack = (a, itemSize) => ({ type: a.constructor.name, itemSize, data: Array.from(a) });

export function toSnapshot(result, fixture, meta = {}) {
  if (!result.mesh) throw new Error(`A ${result.status} result has no mesh to export.`);
  const { mesh } = result, { topology: top, frames } = mesh, F = (get) => pack(Float64Array.from(frames.flatMap(get)), 3);
  return {
    schema: SNAPSHOT_SCHEMA, units: 'du', handedness: 'right', status: result.status, meta,
    request: result.requested, fixture,
    mesh: {
      connectivity: top.key, stations: top.nS, around: top.nM,
      positions: pack(mesh.positions, 3), indices: pack(mesh.indices, 3), triangleRegions: pack(mesh.triangleRegions, 1),
      materialIds: pack(mesh.materialIds, 1), rest: { ...pack(mesh.rest, 2), meaning: 'wall: [normalized station, material coordinate]; cover rings: [1 + collar/dome fraction, material coordinate]; crown grid: [3 + u, v]' },
      regions: Object.fromEntries(top.patches.map((p) => [p.region, { id: mesh.triangleRegions[p.firstTriangle], firstTriangle: p.firstTriangle, triangleCount: p.triangleCount }])),
      boundaryLoops: top.boundaryLoops.map((b) => ({ name: b.name, component: b.component, orientation: 'surface on the left, outward normal up', vertices: pack(b.vertices, 1) })),
      declared: top.declared, anchors: result.anchors,
      refinement: result.refinement ? { level: result.refinement.level, parentConnectivity: result.refinement.parentTopology, parents: pack(result.refinement.parents, 4), weights: pack(result.refinement.weights, 4), parentTriangle: pack(result.refinement.parentTriangle, 1) } : { level: 0, parentConnectivity: null },
    },
    path: { positions: F((f) => f.position), tangents: F((f) => f.tangent), normals: F((f) => f.normal), binormals: F((f) => f.binormal) },
    adaptersApplied: result.adaptersApplied, relabel: result.relabel,
    measured: { smooth: { length: result.achieved.length.smooth }, tessellated: { length: result.achieved.length.tessellated }, stations: result.achieved.stations },
    checks: result.checks, goals: result.goals, issues: result.issues,
  };
}

const fail = (m) => { throw new Error(`Snapshot rejected: ${m}`); };
const unpack = (a, name, type, itemSize) => {
  if (!a || a.type !== type || a.itemSize !== itemSize || !Array.isArray(a.data)) fail(`${name} must be a ${type} with itemSize ${itemSize}`);
  if (a.data.length % itemSize) fail(`${name} length is not a multiple of ${itemSize}`);
  if (!a.data.every(Number.isFinite)) fail(`${name} holds a non-finite value`);
  const out = TYPES[type].from(a.data);
  if (type !== 'Float64Array' && out.some((v, i) => v !== a.data[i])) fail(`${name} holds a value outside ${type}`);
  return out;
};

/** Validates structure and restores typed arrays. rebuild() reruns the core for the callable evaluator. */
export function loadSnapshot(json) {
  const s = typeof json === 'string' ? JSON.parse(json) : json;
  if (s?.schema !== SNAPSHOT_SCHEMA) fail(`expected ${SNAPSHOT_SCHEMA}, got ${s?.schema}`);
  if (s.units !== 'du' || s.handedness !== 'right') fail('units must be du and coordinates right-handed');
  const m = s.mesh, positions = unpack(m.positions, 'positions', 'Float64Array', 3), indices = unpack(m.indices, 'indices', 'Uint32Array', 3), n = positions.length / 3;
  if (indices.some((i) => i >= n)) fail('an index points past the last vertex');
  const triangleRegions = unpack(m.triangleRegions, 'triangleRegions', 'Uint32Array', 1), materialIds = unpack(m.materialIds, 'materialIds', 'Uint32Array', 1), rest = unpack(m.rest, 'rest', 'Float64Array', 2);
  if (triangleRegions.length !== indices.length / 3) fail('triangleRegions does not match the triangle count');
  if (materialIds.length !== n || new Set(materialIds).size !== n) fail('materialIds must be unique, one per vertex');
  if (rest.length !== 2 * n) fail('rest does not match the vertex count');
  const boundaryLoops = m.boundaryLoops.map((b) => ({ ...b, vertices: unpack(b.vertices, `loop ${b.name}`, 'Uint32Array', 1) }));
  if (boundaryLoops.length !== m.declared.boundaryLoops) fail('boundary loop count differs from the declared count');
  // Declared loops must be exactly the directed edges that no neighbouring triangle shares.
  const edge = (a, b) => a * n + b, edges = new Set();
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) edges.add(edge(indices[t + k], indices[t + ((k + 1) % 3)]));
  let open = 0, declared = 0;
  for (const e of edges) if (!edges.has(edge(e % n, Math.floor(e / n)))) open++;
  for (const { name, vertices: v } of boundaryLoops) {
    declared += v.length;
    v.forEach((a, i) => { const b = v[(i + 1) % v.length]; if (a >= n || !edges.has(edge(a, b)) || edges.has(edge(b, a))) fail(`loop ${name} is not a boundary of the mesh`); });
  }
  if (open !== declared) fail('the mesh has open edges that no boundary loop declares');
  const f = m.refinement, refinement = f?.level ? { ...f, parents: unpack(f.parents, 'parents', 'Int32Array', 4), weights: unpack(f.weights, 'weights', 'Float64Array', 4), parentTriangle: unpack(f.parentTriangle, 'parentTriangle', 'Uint32Array', 1) } : f;
  if (f?.level) {
    const { parents, weights, parentTriangle } = refinement;
    if (parents.length !== 4 * n || weights.length !== 4 * n || parentTriangle.length !== indices.length / 3) fail('refinement arrays do not match the mesh');
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = 4 * i; k < 4 * i + 4; k++) { if (parents[k] < -1 || parents[k] >= n || (parents[k] < 0 && weights[k] !== 0)) fail('a refinement parent is out of range'); sum += weights[k]; }
      if (Math.abs(sum - 1) > 1e-9) fail('refinement weights must sum to 1');
    }
    if (parentTriangle.some((t) => t >= indices.length / 3)) fail('a parent triangle is out of range');
  }
  return { ...s, mesh: { ...m, positions, indices, triangleRegions, materialIds, rest, boundaryLoops, refinement }, rebuild: () => build(s.request, s.fixture) };
}
