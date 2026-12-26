// Connectivity of the frame, independent of the pose.
//
// The solid is a ring around the slit (genus 1), so its surface is a torus and one cyclic
// grid covers it: "ring" stations run along A from the -s crease to the +s crease and back
// along B; "columns" run around the cross-section. The two crease stations are shared by A
// and B, which is what fuses the ends. Everywhere else A and B own separate vertices.
// Segment counts may differ per side because each side only has to meet the crease stations.
import { D, JOIN, BODY_HEIGHT, RIM_DEPTH, JOIN_CELLS, OPEN_GAP, sectionColumns } from './profile.js';

export const MATERIALS = Object.freeze([
  { id: 1, name: 'A.band', side: 'A', role: 'band' },
  { id: 2, name: 'A.border', side: 'A', role: 'border' },
  { id: 3, name: 'A.join', side: 'A', role: 'join' },
  { id: 4, name: 'A.inside', side: 'A', role: 'inside' },
  { id: 5, name: 'A.outside', side: 'A', role: 'outside' },
  { id: 6, name: 'A.back', side: 'A', role: 'back' },
  { id: 11, name: 'B.band', side: 'B', role: 'band' },
  { id: 12, name: 'B.border', side: 'B', role: 'border' },
  { id: 13, name: 'B.join', side: 'B', role: 'join' },
  { id: 14, name: 'B.inside', side: 'B', role: 'inside' },
  { id: 15, name: 'B.outside', side: 'B', role: 'outside' },
  { id: 16, name: 'B.back', side: 'B', role: 'back' },
  { id: 21, name: 'post', side: 'AB', role: 'post' },
].map(Object.freeze));
const M = Object.fromEntries(MATERIALS.map((m) => [m.name, m.id]));
export const MATERIAL_IDS = Object.freeze(M);

export const ALLOWED_PAIRS = Object.freeze([
  { a: M['A.band'], b: M['B.band'], hinge: false },
  // The fused crease folds shut: join faces share the crease vertices and lie on each other.
  { a: M['A.join'], b: M['B.join'], hinge: true },
  // Band and join meet at the span end planes s = +-D. In a closed pose the last band cell of one
  // side touches the first join cell of the other along that line (zero area up to roundoff).
  { a: M['A.band'], b: M['B.join'], hinge: false },
  { a: M['A.join'], b: M['B.band'], hinge: false },
]);
export const FORBIDDEN_PAIRS = Object.freeze([
  ['A.border', 'B.border'], ['A.band', 'B.border'], ['A.border', 'B.band'],
  ['A.join', 'B.border'], ['A.border', 'B.join'],
  ['A.band', 'A.band'], ['B.band', 'B.band'], ['A.band', 'A.border'], ['B.band', 'B.border'],
  ['A.inside', 'B.inside'], ['A.outside', 'B.outside'], ['A.inside', 'B.outside'], ['A.outside', 'B.inside'],
  ['A.back', 'B.back'], ['A.band', 'post'], ['B.band', 'post'],
].map(([a, b]) => Object.freeze({ a: M[a], b: M[b] })));

export const topologyId = (r, kind) => `split-gasket/${kind}/a${r.segmentsA}-b${r.segmentsB}-w${r.bandSegments}-x${r.sampling}`;

// Persistent IDs encode the place in the grid (side, station counted along +s, column), so side A
// keeps its IDs when only side B is re-segmented. IDs are scoped by the topology ID.
const anchorCode = (side, station, column) => (((side << 10) | station) << 9) | column;
const triangleCode = (side, cell, column, half) => (((((side << 10) | cell) << 9) | column) << 1) | half;

function sideStations(segments, sampling) {
  const n = segments * sampling, K = JOIN_CELLS * sampling, list = [];
  const join = (k, sign) => { // k = 0 at the span end, K at the crease
    const u = k / K, a = (Math.PI / 2) * u, last = k === K;
    return { s: sign * (D + JOIN * u), clamped: sign, blend: last ? 0 : Math.cos(a), sweep: last ? 1 : Math.sin(a), sign, crease: last };
  };
  for (let k = K; k > 0; k--) list.push(join(k, -1));
  for (let i = 0; i <= n; i++) { const x = (2 * i - n) / n; list.push({ s: D * x, clamped: x, blend: 1, sweep: 0, sign: 0, crease: false }); }
  for (let k = 1; k <= K; k++) list.push(join(k, 1));
  return list;
}

function createTopology(r) {
  const { sampling } = r;
  const section = sectionColumns(r.bandSegments, sampling);
  const { columns, cells, frontCells: F, count: J } = section;
  const K = JOIN_CELLS * sampling;
  const A = sideStations(r.segmentsA, sampling), B = sideStations(r.segmentsB, sampling);
  const cellsA = A.length - 1, cellsB = B.length - 1;
  // Ring order: A along +s (creases included), then the interior of B along -s.
  const ring = [
    ...A.map((st, i) => ({ ...st, side: 0, index: i })),
    ...B.slice(1, -1).map((st, i) => ({ ...st, side: 1, index: i + 1 })).reverse(),
  ];
  const R = ring.length, nv = R * J, nt = 2 * R * J;
  const vertex = (i, j) => (i % R) * J + (j % J);

  // Pose-independent vertex data. y = blend * (g/2 + depth) on the front, base + blend * g/2 behind it.
  const baseS = new Float64Array(nv), baseZ = new Float64Array(nv), baseY = new Float64Array(nv);
  const anchorIds = new Uint32Array(nv);
  ring.forEach((st, i) => {
    const rimS = st.s, rimY = st.blend * RIM_DEPTH;
    // The back sweeps a quarter ellipse around the span end: the filleted outer corner of the frame.
    const outS = st.sign ? st.sign * (D + (JOIN + BODY_HEIGHT) * st.sweep) : st.s, outY = BODY_HEIGHT * st.blend;
    columns.forEach((c, j) => {
      const v = vertex(i, j);
      const e = j <= F ? 0 : (c.depth - RIM_DEPTH) / (BODY_HEIGHT - RIM_DEPTH);
      baseS[v] = j <= F ? st.s : rimS + e * (outS - rimS);
      baseY[v] = j <= F ? c.depth : rimY + e * (outY - rimY);
      baseZ[v] = c.z;
      anchorIds[v] = anchorCode(st.side, st.index, j);
    });
  });

  const indices = new Uint32Array(3 * nt), materialIds = new Uint32Array(nt), triangleIds = new Uint32Array(nt);
  const refinementParents = new Int32Array(nt).fill(-1);
  let t = 0;
  for (let i = 0; i < R; i++) {
    const side = i < cellsA ? 0 : 1, count = side ? cellsB : cellsA, local = side ? i - cellsA : i; // cell number along the ring
    const along = side ? count - 1 - local : local;                                                  // cell number along +s
    const inSpan = along >= K && along < count - K, name = side ? 'B' : 'A';
    for (let j = 0; j < J; j++) {
      const cell = cells[j];
      const material = cell.front ? M[`${name}.${inSpan ? cell.role : 'join'}`] : inSpan ? M[`${name}.${cell.role}`] : M.post;
      // Diagonals mirror about s = 0, z' = 0 and y = 0, and are constant within a sampling-1 cell so that children nest.
      const flip = (local < count / 2) !== cell.negativeZ;
      const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i + 1, j + 1), d = vertex(i, j + 1);
      const halves = flip ? [a, b, d, b, c, d] : [a, b, c, a, c, d];
      const p = local & 1, q = j & 1;
      for (let half = 0; half < 2; half++, t++) {
        indices.set(halves.slice(3 * half, 3 * half + 3), 3 * t);
        materialIds[t] = material;
        triangleIds[t] = triangleCode(side, along, j, half);
        if (sampling === 2) {
          const onDiagonal = flip ? p !== q : p === q;
          const parentHalf = onDiagonal ? half : flip ? p : 1 - p;
          refinementParents[t] = triangleCode(side, along >> 1, j >> 1, parentHalf);
        }
      }
    }
  }

  // Loops. "Material on the left" is the flank for the slit rims, the seal surface for its outline
  // and side A for the creases.
  const range = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const outline = (r0, r1, j0, j1) => [
    ...range(r1 - r0, (k) => vertex(r0 + k, j0)), ...range(j1 - j0, (k) => vertex(r1, j0 + k)),
    ...range(r1 - r0, (k) => vertex(r1 - k, j1)), ...range(j1 - j0, (k) => vertex(r0, j1 - k)),
  ];
  const spanA = [K, cellsA - K], spanB = [cellsA + K, cellsA + cellsB - K];
  const { bandStart, bandEnd } = section;
  const loops = [
    { id: 'rim-inside', role: 'inside', closed: true, vertices: range(R, (k) => vertex(R - 1 - k, 0)) },
    { id: 'rim-outside', role: 'outside', closed: true, vertices: range(R, (k) => vertex(k, F)) },
    { id: 'seal-outline-A', role: 'boundary', closed: true, vertices: outline(...spanA, 0, F) },
    { id: 'seal-outline-B', role: 'boundary', closed: true, vertices: outline(...spanB, 0, F) },
    { id: 'band-outline-A', role: 'boundary', closed: true, vertices: outline(...spanA, bandStart, bandEnd) },
    { id: 'band-outline-B', role: 'boundary', closed: true, vertices: outline(...spanB, bandStart, bandEnd) },
    { id: 'crease-start', role: 'side', closed: false, vertices: range(F + 1, (k) => vertex(0, F - k)) },
    { id: 'crease-end', role: 'side', closed: false, vertices: range(F + 1, (k) => vertex(cellsA, k)) },
  ];

  const topo = {
    sampling, ring, columns, section, R, J, F, K, cellsA, cellsB, vertexCount: nv, triangleCount: nt,
    baseS, baseY, baseZ, anchorIds, indices, materialIds, triangleIds, refinementParents, loops,
    /** Vertex on side 0|1, station counted along +s from the span start, column j. */
    spanVertex: (side, station, j) => vertex(side ? R - K - station : K + station, j),
  };
  topo.rest = restCoordinates(topo);
  return topo;
}

/** Undeformed open pose of the uncurved part, at scale 1. */
function restCoordinates({ ring, F, J, vertexCount, baseS, baseY, baseZ }) {
  const out = new Float64Array(3 * vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const st = ring[Math.floor(v / J)], front = v % J <= F, half = OPEN_GAP / 2;
    const y = st.crease ? 0 : front ? st.blend * (half + baseY[v]) : baseY[v] + st.blend * half;
    out[3 * v] = baseS[v]; out[3 * v + 1] = st.side && y ? -y : y; out[3 * v + 2] = baseZ[v];
  }
  return out;
}

// Edits only move vertices, so the last few topologies are kept. Callers receive copies of the arrays.
const cache = new Map(), CACHE_SIZE = 6;
export function getTopology(request) {
  const key = topologyId(request, '');
  let topo = cache.get(key);
  if (topo) cache.delete(key); else topo = createTopology(request);
  cache.set(key, topo);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return topo;
}
export const clearTopologyCache = () => cache.clear();
