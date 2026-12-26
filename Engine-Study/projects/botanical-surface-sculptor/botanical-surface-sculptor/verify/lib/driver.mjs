// The only file of the verification that touches the core, and only through its public entry point.
// Everything measured afterwards comes from the exported snapshot text, parsed again here.
import { decode, topology, degenerateTriangles, flippedTriangles, invertedInPlane, selfIntersections, nonFinite } from './mesh.mjs';

export const core = await import('../../src/core/index.js');

export const FLAT = { cupping: 0, tipCurl: 0, waviness: 0, arch: 0, bend: 0 };
export const NONE = 0xffffffff;

/** Build, export, serialise, parse and decode. `mesh` holds only what came back out of the JSON text. */
export function exported(request, fixture, options) {
  const result = core.build(request, fixture, options);
  const json = JSON.stringify(core.toSnapshot(result, request, fixture));
  const snap = decode(JSON.parse(json));
  return { result, json, snap, mesh: snap.mesh ?? null, status: snap.status };
}

export const base = (mesh) => ({ positions: mesh.basePositions, indices: mesh.indices });
export const req = (layers = [], form = {}, more = {}) => ({ schema: 'bss/request@1', form, layers, ...more });

export function layer(type, id, over = {}) {
  const d = structuredClone(core.defaultLayer(type, id));
  return { ...d, ...over, id, mask: { ...d.mask, ...over.mask }, params: { ...d.params, ...over.params } };
}

/** A vein layer holding explicit paths, with no mask fading in the way of the measurement. */
export const network = (id, paths, over = {}) => layer('veins', id, { ...over, mask: { feather: 0, marginFade: 0, ...over.mask }, params: { ...over.params, network: { paths } } });
export const path = (id, points, width, height, more = {}) => ({
  id, parent: null, side: 'L', points, width0: [].concat(width)[0], width1: [].concat(width).at(-1), height0: [].concat(height)[0], height1: [].concat(height).at(-1), reachesMargin: false, ...more,
});

export const codes = (r) => [...new Set((r.diagnostics || []).map((d) => d.code))];
export const errors = (r) => (r.diagnostics || []).filter((d) => d.severity === 'error');
export const brief = (r) => ({ status: r.status, codes: codes(r) });

/** Checks any mesh must meet, measured from the exported arrays alone. Returns a list of problems. */
export function meshProblems(mesh, { cross = true } = {}) {
  const out = [], n = mesh.positions.length / 3;
  const add = (what, witness) => out.push({ what, witness });
  for (const k of ['positions', 'basePositions', 'normals', 'rest', 'height']) { const i = nonFinite(mesh[k]); if (i >= 0) add(`${k} not finite`, i); }
  const t = topology(mesh.indices, n);
  if (!t.ok) for (const k of ['outOfRange', 'repeated', 'duplicateTriangles', 'inconsistent', 'nonManifoldEdges', 'nonManifoldVertices']) if (t[k].length) add(k, t[k].slice(0, 3));
  if (t.components !== 1) add('components', t.components);
  if (t.euler !== 1) add('Euler characteristic', t.euler);
  if (t.loops.length !== 1 || !t.loops[0]?.closed) add('boundary loops', t.loops.length);
  if (t.unused.length) add('unused vertices', t.unused.slice(0, 3));
  const d = degenerateTriangles(mesh.positions, mesh.indices); if (d.bad.length) add('degenerate triangles', d.bad.slice(0, 3));
  const i = invertedInPlane(mesh.rest, mesh.indices); if (i.length) add('inverted in the rest layout', i.slice(0, 3));
  const f = flippedTriangles(mesh.positions, mesh.basePositions, mesh.indices); if (f.bad.length) add('turned against the base', f.bad.slice(0, 3));
  if (cross) { const s = selfIntersections(mesh.positions, mesh.indices); if (s.pairs.length) add('self-intersection', s.pairs.slice(0, 3)); }
  return out;
}

/** Contract rules on status, ok, mesh, rejected and diagnostics. Returns a list of broken rules. */
export function statusProblems(r) {
  const out = [];
  if (!['valid', 'unverified', 'infeasible', 'numerical-failure'].includes(r.status)) out.push(`status ${r.status}`);
  const good = r.status === 'valid' || r.status === 'unverified';
  if (r.ok !== good) out.push(`ok is ${r.ok} with status ${r.status}`);
  if (good && !r.mesh) out.push('no mesh although ok');
  if (!good && r.mesh) out.push('mesh present although blocked');
  if (!good && !errors(r).length) out.push('blocked without an error diagnostic');
  if (good && errors(r).length) out.push(`ok with error ${errors(r)[0].code}`);
  if (r.status === 'valid' && codes(r).some((c) => c === 'UNDERSAMPLED' || c === 'CHECK_SKIPPED')) out.push('valid although undersampled or unchecked');
  return out;
}

/** Deterministic random numbers for the mixed requests. */
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
