// Mesh variants that must not change the verdict, written on the snapshot format alone.
import { createSnapshot } from '../../src/core/snapshot.js';
import { overlapArea } from './section.mjs';

export function randomSource(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const parts = (s) => ({ ...structuredClone({ ...s, arrays: null }), arrays: Object.fromEntries(Object.entries(s.arrays).map(([k, a]) => [k, a.data.slice()])) });

/** Give every material a new number, in the opposite order, and list pairs and materials backwards with a and b exchanged. */
export function renumberMaterials(snapshot) {
  const p = parts(snapshot), ids = snapshot.materials.map((m) => m.id).sort((a, b) => a - b);
  const map = new Map(ids.map((id, i) => [id, 7 + 3 * (ids.length - 1 - i)])), to = (id) => map.get(id);
  p.arrays.materialIds = p.arrays.materialIds.map(to);
  p.materials = p.materials.map((m) => ({ ...m, id: to(m.id) })).reverse();
  for (const key of ['allowedPairs', 'forbiddenPairs']) p[key] = p[key].map((q) => ({ ...q, a: to(q.b), b: to(q.a) })).reverse();
  for (const key of ['surfaceA', 'surfaceB', 'contactA', 'contactB']) p.seal[key] = p.seal[key].map(to).reverse();
  for (const key of ['inside', 'outside']) p.seal[key].materials = (p.seal[key].materials ?? []).map(to);
  return createSnapshot(p);
}

/** Name the sides the other way round. The declared closing axis turns with them. */
export function exchangeSides(snapshot) {
  const p = parts(snapshot), { seal } = p;
  [seal.surfaceA, seal.surfaceB] = [seal.surfaceB, seal.surfaceA];
  [seal.contactA, seal.contactB] = [seal.contactB, seal.contactA];
  seal.stations = seal.stations.map((st) => ({ ...st, normal: st.normal.map((x) => 0 - x) }));
  p.materials = p.materials.map((m) => ({ ...m, side: m.side === 'A' ? 'B' : m.side === 'B' ? 'A' : m.side }));
  return createSnapshot(p);
}

/**
 * Move mesh cuts without moving the surface: a vertex slides in x and z when all triangles around it
 * have one material and one bitwise equal y. Regions, rims and heights stay exactly as they were.
 */
export function perturbCuts(snapshot, seed = 1, reach = 0.18) {
  const p = parts(snapshot), P = p.arrays.positions, idx = p.arrays.indices, mat = p.arrays.materialIds;
  const n = P.length / 3, around = Array.from({ length: n }, () => []);
  for (let i = 0; i < mat.length; i++) for (let k = 0; k < 3; k++) around[idx[3 * i + k]].push(i);
  const edges = new Map();
  for (let i = 0; i < mat.length; i++) for (let k = 0; k < 3; k++) {
    const a = idx[3 * i + k], b = idx[3 * i + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  const rim = new Set();
  for (const [key, count] of edges) if (count !== 2) key.split(',').forEach((v) => rim.add(Number(v)));
  const old = P.slice(), random = randomSource(seed);
  let moved = 0;
  for (let v = 0; v < n; v++) {
    const list = around[v], u = random(), w = random();
    if (!list.length || rim.has(v)) continue;
    const y = old[3 * v + 1];
    if (!list.every((i) => mat[i] === mat[list[0]] && [0, 1, 2].every((k) => old[3 * idx[3 * i + k] + 1] === y))) continue;
    // Stay well inside the ring of neighbours: a fraction of the smallest triangle height at v.
    let height = Infinity;
    for (const i of list) {
      const [a, b] = [0, 1, 2].map((k) => idx[3 * i + k]).filter((q) => q !== v);
      const e = [old[3 * b] - old[3 * a], old[3 * b + 2] - old[3 * a + 2]], f = [old[3 * v] - old[3 * a], old[3 * v + 2] - old[3 * a + 2]];
      height = Math.min(height, Math.abs(e[0] * f[1] - e[1] * f[0]) / Math.hypot(...e));
    }
    const angle = 2 * Math.PI * u, r = reach * height * (0.3 + 0.7 * w);
    P[3 * v] += r * Math.cos(angle); P[3 * v + 2] += r * Math.sin(angle);
    moved++;
  }
  return { snapshot: createSnapshot(p), moved };
}

/**
 * Cut the triangles of side B in four, wherever the new vertices keep the surface exactly in place: an edge is
 * halved only when its midpoint needs no rounding, or when all faces around it have one material and lie in one
 * plane y = const, so that rounding in x and z stays inside that face. Neighbours follow along shared edges.
 */
export function splitSideB(snapshot) {
  const p = parts(snapshot), idx = p.arrays.indices, mat = p.arrays.materialIds;
  const isB = new Set(p.materials.filter((m) => m.side === 'B').map((m) => m.id));
  const P = Array.from(p.arrays.positions), mid = new Map(), key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`), around = new Map();
  const level = (i) => { const y = P[3 * idx[3 * i] + 1]; return P[3 * idx[3 * i + 1] + 1] === y && P[3 * idx[3 * i + 2] + 1] === y; };
  for (let i = 0; i < mat.length; i++) for (let k = 0; k < 3; k++) { const q = key(idx[3 * i + k], idx[3 * i + (k + 1) % 3]); if (!around.has(q)) around.set(q, []); around.get(q).push(i); }
  // Error-free sum test: u + v rounds to s without loss, and halving is exact.
  const exactSum = (u, v) => { const s = u + v, w = s - u; return (u - (s - w)) + (v - w) === 0; };
  for (let i = 0; i < mat.length; i++) if (isB.has(mat[i])) for (let k = 0; k < 3; k++) {
    const a = idx[3 * i + k], b = idx[3 * i + (k + 1) % 3], q = key(a, b), faces = around.get(q);
    if (mid.has(q)) continue;
    const inFace = faces.length === 2 && faces.every((f) => mat[f] === mat[i] && level(f));
    if (!inFace && ![0, 1, 2].every((c) => exactSum(P[3 * a + c], P[3 * b + c]))) continue;
    mid.set(q, P.length / 3);
    for (let c = 0; c < 3; c++) { const u = P[3 * a + c], v = P[3 * b + c]; P.push(u === v ? u : (u + v) / 2); }
  }
  const tris = [], mats = [], add = (m, ...v) => { tris.push(...v); mats.push(m); };
  for (let i = 0; i < mat.length; i++) {
    let v = [idx[3 * i], idx[3 * i + 1], idx[3 * i + 2]];
    let e = [0, 1, 2].map((k) => mid.get(key(v[k], v[(k + 1) % 3])));
    const count = e.filter((x) => x !== undefined).length, m = mat[i];
    if (count === 0) { add(m, ...v); continue; }
    if (count === 3) { add(m, v[0], e[0], e[2]); add(m, e[0], v[1], e[1]); add(m, e[2], e[1], v[2]); add(m, e[0], e[1], e[2]); continue; }
    // Rotate so that edge 0 is cut, and with two cuts edge 2 is the whole one.
    while (e[0] === undefined || (count === 2 && e[1] === undefined)) { v = [v[1], v[2], v[0]]; e = [e[1], e[2], e[0]]; }
    if (count === 1) { add(m, v[0], e[0], v[2]); add(m, e[0], v[1], v[2]); } else { add(m, e[0], v[1], e[1]); add(m, v[0], e[0], e[1]); add(m, v[0], e[1], v[2]); }
  }
  const loops = p.loops.map((l) => ({ ...l, vertices: l.vertices.flatMap((a, i) => {
    const b = l.vertices[i + 1] ?? (l.closed ? l.vertices[0] : undefined), m = b === undefined ? undefined : mid.get(key(a, b));
    return m === undefined ? [a] : [a, m];
  }) }));
  const out = createSnapshot({ ...p, loops, arrays: { positions: Float64Array.from(P), indices: Uint32Array.from(tris), materialIds: Uint32Array.from(mats) } });
  return { snapshot: out, added: mid.size };
}

/** True when every pair of coplanar faces that overlap in a plane y = const has the same three corner positions. */
export function coplanarFacesArePartners(snapshot) {
  const P = snapshot.arrays.positions.data, idx = snapshot.arrays.indices.data, levels = new Map();
  for (let i = 0; i < idx.length / 3; i++) {
    const pts = [0, 1, 2].map((k) => { const v = 3 * idx[3 * i + k]; return [P[v], P[v + 1], P[v + 2]]; }), y = pts[0][1];
    if (pts[1][1] !== y || pts[2][1] !== y) continue;
    const q = pts.map((r) => [r[0], r[2]]), xs = q.map((r) => r[0]), zs = q.map((r) => r[1]);
    if (!levels.has(y)) levels.set(y, []);
    levels.get(y).push({ q, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), id: q.map((r) => r.join()).sort().join(';') });
  }
  const tiny = 1e-12 * snapshot.referenceHalfWidth ** 2;
  let overlaps = 0;
  for (const list of levels.values()) {
    list.sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].x0 < list[i].x1; j++) {
      const a = list[i], b = list[j];
      if (a.z1 <= b.z0 || b.z1 <= a.z0 || overlapArea(a.q, b.q) <= tiny) continue;
      if (a.id !== b.id) return { partners: false, overlaps };
      overlaps++;
    }
  }
  return { partners: true, overlaps };
}

/** Move chosen vertices along y. `pick(p, materialIds of the vertex)` returns the change in height. */
export function displace(snapshot, pick) {
  const p = parts(snapshot), P = p.arrays.positions, idx = p.arrays.indices, mats = new Map();
  p.arrays.materialIds.forEach((m, i) => { for (let k = 0; k < 3; k++) { const v = idx[3 * i + k]; if (!mats.has(v)) mats.set(v, new Set()); mats.get(v).add(m); } });
  let moved = 0;
  for (const [v, set] of mats) { const dy = pick([P[3 * v], P[3 * v + 1], P[3 * v + 2]], set, v); if (dy) { P[3 * v + 1] += dy; moved++; } }
  if (!moved) throw new Error('the planted defect moved no vertex');
  p.provenance = null; // the builder's record no longer describes this mesh
  return createSnapshot(p);
}
