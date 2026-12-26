// Generator entry point: build(request, fixture) -> snapshot of a split gasket, or a reasoned refusal.
import { createSnapshot, SnapshotError } from '../core/snapshot.js';
import { D } from './profile.js';
import { LIMITS, resolveRequest } from './limits.js';
import { getTopology, topologyId, MATERIALS, ALLOWED_PAIRS, FORBIDDEN_PAIRS, MATERIAL_IDS } from './topology.js';
import { infeasibility, placeVertices, selfCheck } from './pose.js';
import { bend, acrossAt } from './bend.js';
import { measure } from './measure.js';

export { DEFAULT_REQUEST, DEFAULT_FIXTURE, LIMITS, FIXTURE_LIMITS, FIXTURE_KINDS, DERIVED_LIMITS, CONNECTIVITY_KEYS } from './limits.js';
export { MATERIALS, ALLOWED_PAIRS, FORBIDDEN_PAIRS, topologyId, clearTopologyCache } from './topology.js';
export { motionKeyframes } from './motion.js';

export const GENERATOR = 'gasket-closure-bench/build@1.0.0';
const plain = (list) => list.map((x) => ({ ...x }));

function echo(request, scale) {
  const out = {};
  for (const [key, value] of Object.entries(request)) {
    const lim = LIMITS[key];
    out[key] = { label: lim?.label ?? key, value, unit: lim?.unit ?? '' };
    if (lim?.unit === 'du') out[key].scaledValue = value * scale; // lengths are requested at scale 1
  }
  return out;
}

function sealDeclaration(topo, { kind, scale }) {
  const id = MATERIAL_IDS, { K, cellsA, cellsB } = topo;
  const span = cellsA >= cellsB ? topo.ring.slice(K, cellsA - K + 1) : topo.ring.slice(cellsA + K, cellsA + cellsB - K + 1).reverse();
  return {
    surfaceA: [id['A.band'], id['A.border']], surfaceB: [id['B.band'], id['B.border']],
    contactA: [id['A.band']], contactB: [id['B.band']],
    inside: { materials: [id['A.inside'], id['B.inside']], loops: ['rim-inside'] },
    outside: { materials: [id['A.outside'], id['B.outside']], loops: ['rim-outside'] },
    // One station per vertex row of the finer side, first and last exactly at s = -D and +D.
    stations: span.map(({ s }) => {
      const [x, z] = bend(kind, s, 0);
      return { p: [scale * x, 0, scale * z], across: acrossAt(kind, s), normal: [0, 1, 0] };
    }),
  };
}

/**
 * Shared by build(), the edit session and the keyframe builder.
 * `rebind` is stored in the snapshot topology; `snap` is documented in pose.js.
 */
export function buildPose(requestInput, fixtureInput, { rebind = null, snap = 0 } = {}) {
  const t0 = performance.now();
  const { request, fixture, problems } = resolveRequest(requestInput, fixtureInput);
  const requested = echo(request, fixture.scale);
  const refuse = (list) => {
    const first = list.find((p) => p.status === 'numerical-failure') ?? list[0];
    return { ok: false, status: first.status, code: first.code, message: list.map((p) => p.message).join('; '), violations: list,
      snapshot: null, requested, achieved: null, request, fixture, timing: { totalMs: performance.now() - t0 } };
  };
  if (problems.length) return refuse(problems);
  const conflict = infeasibility(request);
  if (conflict) return refuse([conflict]);

  const numerical = (message) => refuse([{ status: 'numerical-failure', code: 'self-check', parameter: null, message }]);
  try {
    const topo = getTopology(request);
    const positions = placeVertices(topo, request, fixture, snap);
    const fault = selfCheck(topo, positions);
    if (fault) return numerical(fault);
    const achieved = measure(topo, positions, fixture);
    const { scale, kind } = fixture;
    const snapshot = createSnapshot({
      name: `split gasket, ${kind}`,
      referenceHalfWidth: D * scale,
      arrays: {
        positions, restCoordinates: topo.rest.map((x) => x * scale),
        // Copies: a caller may edit a snapshot to plant a defect without touching the next build.
        indices: topo.indices.slice(), materialIds: topo.materialIds.slice(), anchorIds: topo.anchorIds.slice(),
        triangleIds: topo.triangleIds.slice(), refinementParents: topo.refinementParents.slice(),
      },
      materials: plain(MATERIALS), allowedPairs: plain(ALLOWED_PAIRS), forbiddenPairs: plain(FORBIDDEN_PAIRS),
      loops: topo.loops.map((l) => ({ ...l, vertices: l.vertices.slice() })),
      seal: sealDeclaration(topo, fixture),
      topology: { id: topologyId(request, kind), rebind },
      provenance: { generator: GENERATOR, request: { ...request }, fixture: { ...fixture }, achieved },
    });
    return { ok: true, status: 'ok', code: 'ok', message: 'built', violations: [], snapshot, requested, achieved, request, fixture, timing: { totalMs: performance.now() - t0 } };
  } catch (error) {
    if (error instanceof SnapshotError) return numerical(`${error.code}: ${error.message}`);
    throw error; // a programming error must stay visible
  }
}

/** Build a gasket. Missing parameters take their defaults. Values are never clamped. */
export const build = (request = {}, fixture = {}) => buildPose(request, fixture);
