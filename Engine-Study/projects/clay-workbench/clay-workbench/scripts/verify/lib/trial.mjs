// Shared trial set-up: pick stroke anchors on exported triangles, make cameras, wrap component grids.
import { triGrid } from './proximity.mjs';
import { subset, at, sub, add, mul, cross, unit, len, topology } from './mesh.mjs';
import { restOf, locate, rootCoverage } from './measures.mjs';

export const clone = o => JSON.parse(JSON.stringify(o));
// Grid limited to chosen faces but answering with the mesh's own face numbers.
export function gridOn(mesh, keep = () => true) { const s = subset(restOf(mesh), keep), g = triGrid(s); return { ...g, closest: (p, m) => { const h = g.closest(p, m); return h && { ...h, face: s.sourceFace[h.face] }; } }; }
export const anchorsNear = (mesh, grid, pts) => pts.map(p => locate(mesh, grid, p));
export const regionId = (fx, name) => +Object.entries(fx.regions).find(([, r]) => r.name.toLowerCase().includes(name))?.[0];
export function strokeAlong(kind, located, o) { return { id: o.id ?? kind + '-trial', kind, points: located.map(l => l.anchor), ...o }; }
// Orthographic close-up looking along -normal at a point.
export const closeUp = (target, normal, height, up = [0, 1, 0], width = 1440, h = 1000) => ({ type: 'orthographic', position: add(target, mul(unit(normal), 3)), target, up, orthoHeight: height, fovY: 35, width, height: h });
export const labels = m => f => m.faceComponent[f] + 1;
// Topology of an exported mesh plus the exact tiling test; the counts are kept apart so nothing hides in one number.
export function inspectMesh(mesh, roots, expectLoops) {
  const t = topology(mesh), cov = rootCoverage(mesh, roots), extra = expectLoops === undefined ? 0 : Math.abs(t.boundaryLoops - expectLoops);
  return { triangles: t.F, vertices: t.V, components: t.components, euler: t.euler, boundaryLoops: t.boundaryLoops, nonManifoldEdges: t.nonManifoldEdges, nonManifoldVertices: t.nonManifoldVertices, inconsistentOrientation: t.inconsistentOrientation, degenerate: t.degenerateTriangles, duplicate: t.duplicateTriangles, tJunctions: t.tJunctions, nonFinite: t.nonFinite, rootCoverageFaults: cov.length, unexpectedBorderLoops: extra, failures: t.failures + cov.length + extra, witnesses: [...Object.values(t.witnesses).flat(), ...cov].slice(0, 5), duplicateCheck: t.duplicateCheck };
}
export const rootCount = m => m.faceRoot.reduce((a, b) => Math.max(a, b), 0) + 1;
export const triangles = m => m.indices.length / 3;
export function idMap(mesh) { const m = new Map(); for (let i = 0; i < mesh.anchorId.length; i++) m.set(mesh.anchorId[i], i); return m; }
export function onlyComponents(fx, faceKeep) { // sub-fixture made from raw JSON
  const faces = [], m = new Map(), keep = []; fx.faces.forEach((f, i) => { if (faceKeep(f, i)) keep.push(i); }); const v = x => { if (!m.has(x)) m.set(x, m.size); return m.get(x); };
  for (const i of keep) faces.push(fx.faces[i].map(v)); const vertices = [...m.keys()].map(x => fx.vertices[x]), pick = a => a && keep.map(i => a[i]);
  const o = { ...clone(fx), name: fx.name + ' (subset)', vertices, faces, material: pick(fx.material), region: pick(fx.region) };
  if (fx.faceId) o.faceId = pick(fx.faceId); if (fx.cornerUV) o.cornerUV = pick(fx.cornerUV);
  o.protectedLoops = (fx.protectedLoops ?? []).filter(l => l.vertices.every(x => m.has(x))).map(l => ({ ...l, vertices: l.vertices.map(x => m.get(x)) })); if (fx.corners) o.corners = fx.corners.filter(x => m.has(x)).map(x => m.get(x)); delete o.contactPairs; o.contactPairs = []; return o;
}
// Declared reach against own geodesic distance. The graph over-estimates by under 0.7 % on well-shaped triangles but by
// 3 % on the bend's slivers, so any vertex it places beyond the radius gets that path pulled tight before being judged.
import { geodesic, shortensTo } from './geodesic.mjs';
export const REACH_TOL = 0.005;
export function reach(mesh, keep, sources, radius, { missBelow = 0.9 } = {}) {
  const sub_ = subset(restOf(mesh), keep), G = geodesic(sub_, { steiner: 8 }), coarseGrid = triGrid(sub_), grid = triGrid(sub_, coarseGrid.cell / 4), seeds = sources.map(p => { const h = grid.closest(p); return { face: h.face, point: h.point }; }), d = G.run(seeds, 1.2 * radius);
  const used = new Set(sub_.indices);
  let changed = 0, worst = 0, wv = -1, tightened = 0, unresolved = 0; const missed = [], beyond = [];
  for (const v of used) {
    const c = [0, 1, 2].some(j => !Object.is(mesh.positions[3 * v + j], mesh.rest[3 * v + j])); let g = d.vertex(v); if (!c) { if (g < missBelow * radius) missed.push(v); continue; } changed++;
    if (g === Infinity) unresolved++;
    else if (g > radius * (1 + REACH_TOL)) { const raw = [at(mesh.rest, v)]; let n = v; while (n >= 0) { raw.push(d.pos(n)); n = d.prev.get(n); } raw.push(seeds[-1 - n].point); g = Math.min(g, shortensTo(raw, grid, radius * (1 + REACH_TOL / 2))); tightened++; }
    if (g > worst) { worst = g; wv = v; } if (g > radius * (1 + REACH_TOL)) beyond.push(v);
  }
  const wit = v => v < 0 || v === undefined ? null : { vertex: v, anchorId: mesh.anchorId[v], rest: at(mesh.rest, v), geodesic: d.vertex(v) };
  return { changed, worst, worstVertex: wit(wv), beyond: beyond.length, beyondWitness: wit(beyond[0]), missed: missed.length, missedWitness: wit(missed[0]), tightened, unresolved, distance: d };
}
