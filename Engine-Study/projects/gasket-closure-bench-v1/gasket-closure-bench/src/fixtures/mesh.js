// Small mesh helpers for the analytic fault library. Deliberately independent
// of src/build: a shared bug in the generator must not be able to hide here.
//
// Local coordinates are (s, y, t): s along the seam from -0.5 to 0.5, y the
// closing axis, t from inside (-) to outside (+). They map to world (x, y, z).

import { createSnapshot } from '../core/snapshot.js';

export const D = 0.5;
const ARC = (20 * Math.PI) / 180;
export const RC = (2 * D) / ARC; // seam radius of the 20 degree fixture

export const straight = (s, y, t) => [s, y, t];
/** Bends the seam about an axis parallel to y. y is untouched, so the plane y = 0 stays exact. */
export const curved20 = (s, y, t) => [(RC + t) * Math.sin(s / RC), y, (RC + t) * Math.cos(s / RC) - RC];

// Persistent material IDs of the fault library. B is A + 10.
export const M = {
  A: { band: 1, border: 2, inside: 3, outside: 4, back: 5, cap: 6, join: 7 },
  B: { band: 11, border: 12, inside: 13, outside: 14, back: 15, cap: 16, join: 17 },
  debris: 30, ring: 31,
};
const ROLES = { band: 'band', border: 'border', inside: 'inside', outside: 'outside', back: 'back', cap: 'body', join: 'join' };

/**
 * n + 1 evenly spaced values whose two ends are exactly a and b. The weighted
 * form also makes the middle of a symmetric range exactly 0. A stray 1e-17
 * there would turn an exact touch into an unintended gap.
 */
export function linspace(a, b, n) {
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? a : i === n ? b : (a * (n - i) + b * i) / n));
}
/** Sorted union of values; entries closer than 1e-9 are merged, keeping the first given. */
export function nodes(...lists) {
  const out = [];
  for (const x of lists.flat()) if (!out.some((y) => Math.abs(x - y) < 1e-9)) out.push(x);
  return out.sort((a, b) => a - b);
}

export class Mesh {
  constructor() { this.positions = []; this.indices = []; this.materials = []; }
  get vertexCount() { return this.positions.length / 3; }
  get triangleCount() { return this.materials.length; }
  vertex(p) { this.positions.push(p[0], p[1], p[2]); return this.vertexCount - 1; }
  point(v) { return this.positions.slice(3 * v, 3 * v + 3); }
  tri(a, b, c, material, flip = false) { this.indices.push(a, ...(flip ? [c, b] : [b, c])); this.materials.push(material); }

  /** Axis-aligned closed box with outward normals. */
  box([x0, x1], [y0, y1], [z0, z1], material) {
    const v = [];
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) v.push(this.vertex([x, y, z]));
    // Corner index = 4 * ix + 2 * iy + iz.
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      this.tri(a + v[0], b + v[0], c + v[0], material);
      this.tri(a + v[0], c + v[0], d + v[0], material);
    }
  }

  /**
   * Skin consecutive rows of vertices. With row direction r and column direction
   * c the normal is r x c, or the opposite with `flip`. `diagonal(i, j)` picks
   * the split of quad (i,j)-(i+1,j+1): 0 joins those two corners, 1 the others.
   */
  skin(rows, { closed = false, material, flip = false, diagonal = () => 0 }) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const m = rows[i].length;
      for (let j = 0; j < (closed ? m : m - 1); j++) {
        const k = (j + 1) % m;
        const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][k], d = rows[i][k];
        const id = material(i, j);
        if (diagonal(i, j)) { this.tri(a, b, d, id, flip); this.tri(b, c, d, id, flip); }
        else { this.tri(a, b, c, id, flip); this.tri(a, c, d, id, flip); }
      }
    }
  }

  /** Fan from an interior point. The boundary keeps its given order. */
  cap(ring, centre, material, flip = false) {
    const c = this.vertex(centre);
    for (let j = 0; j < ring.length; j++) this.tri(ring[j], ring[(j + 1) % ring.length], c, material, flip);
  }
}

/**
 * Rounded section in (t, y), y = 0 on the flat land, going from the inside wall
 * over the front to the outside wall and back. `tags[j]` names segment j -> j+1.
 * The band reaches one arc segment past the land. The rim of a full land
 * contact therefore lies strictly inside the band, and the protected border
 * touches nothing in a good closure.
 */
export function section({ landT = linspace(-0.1, 0.1, 6), radius = 0.14, height = 0.35, arcs = 5, borderFrom = null } = {}) {
  const b0 = landT[0], b1 = landT[landT.length - 1];
  const arc = Array.from({ length: arcs }, (_, k) => {
    const a = ((k + 1) / arcs) * (Math.PI / 2);
    return [radius * Math.sin(a), radius * (1 - Math.cos(a))];
  });
  const front = [
    ...arc.map(([dt, y]) => [b0 - dt, y]).reverse(),
    ...landT.map((t) => [t, 0]),
    ...arc.map(([dt, y]) => [b1 + dt, y]),
  ];
  const tags = [];
  for (let j = 0; j + 1 < front.length; j++) {
    const onArc = j < arcs - 1 || j >= front.length - arcs;
    const mid = Math.abs(front[j][0] + front[j + 1][0]) / 2;
    tags.push(onArc || (borderFrom !== null && mid > borderFrom) ? 'border' : 'band');
  }
  const w0 = b0 - radius, w1 = b1 + radius, c = 0.04;
  const rear = [[w1, height - c], [w1 - c, height], [(w0 + w1) / 2, height], [w0 + c, height], [w0, height - c]];
  tags.push('outside', 'back', 'back', 'back', 'back', 'inside');
  return { front, points: [...front, ...rear], tags, height };
}

const wholeSpan = linspace(-D, D, 16);

/** One side of the seam: a closed rounded solid, or only its front as an open sheet. Returns vertex rows. */
export function addSide(mesh, side, options = {}) {
  const { sNodes = wholeSpan, lift = () => 0, offset = [0, 0, 0], sheet = false, bend = straight, alternate = false, flip = false } = options;
  const sec = section(options);
  const pts = sheet ? sec.front : sec.points;
  const sign = side === 'A' ? 1 : -1;
  // The lift fades out towards the back, so a local defect stays local to the front.
  const raise = (s, [t, y]) => lift(s, t) * (1 - y / sec.height);
  const rows = sNodes.map((s) => pts.map(([t, y]) => mesh.vertex(
    bend(s + offset[0], sign * (y + raise(s, [t, y])) + offset[1], t + offset[2]))));
  const lifted = (i, j) => raise(sNodes[i], pts[j % pts.length]) !== 0;
  const diagonal = (i, j) => {
    // A cell with one lifted corner must be cut through that corner. The other
    // cut would leave a flat triangle and extend the contact beyond its rows.
    const [a, b, c, d] = [lifted(i, j), lifted(i + 1, j), lifted(i + 1, j + 1), lifted(i, j + 1)];
    const raised = a + b + c + d;
    if (raised === 1 || (raised === 2 && a === c)) return a || c ? 0 : 1;
    return alternate ? (i + j) % 2 : 0;
  };
  const turned = (side === 'B') !== flip;
  mesh.skin(rows, { closed: !sheet, flip: turned, diagonal, material: (i, j) => M[side][sec.tags[j]] });
  if (!sheet) {
    for (const [row, s, turn] of [[rows[0], sNodes[0], false], [rows[rows.length - 1], sNodes[sNodes.length - 1], true]]) {
      const centre = bend(s + offset[0], sign * sec.height * 0.55 + offset[1], (pts[0][0] + pts[sec.front.length - 1][0]) / 2 + offset[2]);
      // Rows run r x c = outward, so the cap at the start uses the column order as is.
      mesh.cap(row, centre, M[side].cap, turn !== turned);
    }
  }
  return { rows, frontCount: sec.front.length };
}

/** Station planes across the seam, matching the end planes of the solids. */
export function stationsFor(bend = straight, count = 16) {
  if (bend === straight) return [-D, D].map((s) => ({ p: [s, 0, 0], across: [0, 0, 1], normal: [0, 1, 0] }));
  return linspace(-D, D, count).map((s) => ({ p: bend(s, 0, 0), across: [Math.sin(s / RC), 0, Math.cos(s / RC)], normal: [0, 1, 0] }));
}

/** Directed so that the seal surface lies on the left, seen from outside the material. */
function rimLoops(side, { rows, frontCount }) {
  const inner = rows.map((r) => r[0]);
  const outer = rows.map((r) => r[frontCount - 1]).reverse();
  const turn = (v) => (side === 'A' ? v : v.reverse());
  return [
    { id: `${side}.rim-inside`, role: 'inside', closed: false, vertices: turn(inner) },
    { id: `${side}.rim-outside`, role: 'outside', closed: false, vertices: turn(outer) },
  ];
}

/** Wrap a mesh as a snapshot with the library's materials, pairs and seal declaration. */
export function finish(mesh, { name, bend = straight, sides = null, sheet = false, hinge = false, stations = null }) {
  const used = new Set(mesh.materials);
  const materials = [];
  for (const side of ['A', 'B']) for (const [tag, id] of Object.entries(M[side])) {
    if (used.has(id) || tag === 'band') materials.push({ id, name: `${side}.${tag}`, side, role: ROLES[tag] });
  }
  if (used.has(M.debris)) materials.push({ id: M.debris, name: 'foreign.debris', side: null, role: 'debris' });
  if (used.has(M.ring)) materials.push({ id: M.ring, name: 'A.loose-ring', side: 'A', role: 'body' });
  const declared = new Set(materials.map((m) => m.id));
  const only = (ids) => ids.filter((id) => declared.has(id));

  // End caps and joins meet the opposite side along the end line of the strip.
  // That zero-area touch is intended, so these pairs are declared next to the bands.
  const touching = (side) => only([M[side].band, M[side].cap, M[side].join]);
  const allowedPairs = touching('A').flatMap((a) => touching('B').map((b) => (
    { a, b, hinge: hinge && a === M.A.join && b === M.B.join })));
  const forbiddenPairs = [[M.A.border, M.B.border], [M.A.border, M.B.band], [M.A.band, M.B.border], [M.A.band, M.debris], [M.B.band, M.debris]]
    .filter((p) => p.every((id) => declared.has(id))).map(([a, b]) => ({ a, b }));

  const loops = sides ? [...rimLoops('A', sides.A), ...rimLoops('B', sides.B)] : [];
  const rim = (role) => (sheet ? { materials: [], loops: loops.filter((l) => l.role === role).map((l) => l.id) }
    : { materials: only([M.A[role], M.B[role]]), loops: [] });
  return createSnapshot({
    name,
    arrays: { positions: Float64Array.from(mesh.positions), indices: Uint32Array.from(mesh.indices), materialIds: Uint32Array.from(mesh.materials) },
    materials, loops, allowedPairs, forbiddenPairs,
    seal: {
      surfaceA: only([M.A.band, M.A.border]), surfaceB: only([M.B.band, M.B.border]),
      contactA: [M.A.band], contactB: [M.B.band],
      inside: rim('inside'), outside: rim('outside'),
      stations: stations ?? stationsFor(bend),
    },
    topology: { id: `fixture:${name}`, rebind: null },
    provenance: { generator: 'fault-library', request: null, fixture: name, achieved: null },
  });
}

/** Two facing sides, plus whatever `extra(mesh, sides)` adds. */
export function facing({ name, A = {}, B = {}, bend = straight, sheet = false, extra = null }) {
  const mesh = new Mesh();
  const sides = { A: addSide(mesh, 'A', { bend, sheet, ...A }), B: addSide(mesh, 'B', { bend, sheet, ...B }) };
  extra?.(mesh, sides);
  return finish(mesh, { name, bend, sides, sheet });
}

/**
 * One strip folded back on itself. The section is swept along leg A towards
 * s = -0.5, around a turn, and back along leg B, giving one connected solid.
 * `collapsed` shuts the turn to a flat crease in which the two adjacent faces
 * lie on each other. Otherwise the turn is an open rounded bulb.
 */
export function hairpin({ name, collapsed = false, hinge = false }) {
  const mesh = new Mesh();
  const sec = section();
  const H = sec.height;
  const turnRows = 16, crease = 0.12, bulb = 0.22, bulbHalf = 0.1;
  const legS = [...wholeSpan].reverse();
  const rows = [], zones = [];
  // "+ 0" turns -0 into 0, so opposing contact positions are bitwise equal.
  const leg = (s, sign) => rows.push(sec.points.map(([t, y]) => mesh.vertex([s, sign * y + 0, t])));
  for (const s of legS) { leg(s, 1); zones.push('A'); }
  for (let k = 1; k < turnRows; k++) {
    // Mirror the second half from the first so both halves get identical bits.
    const m = Math.min(k, turnRows - k), sign = Math.sign(turnRows / 2 - k);
    const half = (Math.PI * m) / turnRows;
    const reach = Math.sin(half);
    const inner = collapsed ? [-D - (crease * m) / (turnRows / 2), 0]
      : [-D - bulb * reach ** 2, sign * bulbHalf * Math.sin(2 * half) * reach ** 2];
    const outer = [-D - 0.5 * reach, sign * H * Math.cos(half)];
    rows.push(sec.points.map(([t, y]) => {
      const f = y / H;
      return mesh.vertex([inner[0] + (outer[0] - inner[0]) * f, inner[1] + (outer[1] - inner[1]) * f, t]);
    }));
    zones.push('turn');
  }
  for (const s of wholeSpan) { leg(s, -1); zones.push('B'); }
  const middle = legS.length - 1 + turnRows / 2;
  mesh.skin(rows, {
    closed: true, flip: true,
    material: (i, j) => {
      if (zones[i] === zones[i + 1] && zones[i] !== 'turn') return M[zones[i]][sec.tags[j]];
      return i < middle ? M.A.join : M.B.join;
    },
  });
  const centre = (row, sign) => mesh.cap(row, [D, sign * H * 0.55, 0], sign > 0 ? M.A.cap : M.B.cap, sign > 0);
  centre(rows[0], 1);
  centre(rows[rows.length - 1], -1);
  return finish(mesh, { name, hinge });
}

/**
 * A separate elliptical ring with a flat annular underside at y = 0, lying on
 * side B. Returns the outer and inner outline of the contact annulus as [s, t].
 */
export const RING = { a: 0.32, c: 0.11, half: 0.03, steps: 32 };
export function ringOutline(rho) {
  return Array.from({ length: RING.steps }, (_, i) => {
    const th = (-2 * Math.PI * i) / RING.steps;
    // Exact extreme points on the seam axis make the covered length exact.
    if (i === 0) return [RING.a + rho, 0];
    if (2 * i === RING.steps) return [-(RING.a + rho), 0];
    return [(RING.a + rho) * Math.cos(th), (RING.c + rho) * Math.sin(th)];
  });
}
export function addRing(mesh) {
  const profile = [[-0.045, 0.035], [-0.04, 0.012], [-RING.half, 0], [0, 0], [RING.half, 0], [0.04, 0.012], [0.045, 0.035], [0.03, 0.05], [-0.03, 0.05]];
  const outlines = profile.map(([rho, y]) => ringOutline(rho).map(([s, t]) => mesh.vertex([s, y, t])));
  const rows = Array.from({ length: RING.steps + 1 }, (_, i) => outlines.map((o) => o[i % RING.steps]));
  // The band wraps up the first chamfer for the same reason as in section().
  mesh.skin(rows, { closed: true, material: (i, j) => (j >= 1 && j <= 4 ? M.A.band : M.ring) });
}
