// Small hand-made meshes for the inspector tests. Deliberately unrelated to src/build.
import { createSnapshot } from '../../src/core/snapshot.js';

export const D = 0.5;
export const MATERIALS = [
  [1, 'A.band', 'A', 'band'], [2, 'A.border', 'A', 'border'], [3, 'A.in', 'A', 'inside'], [4, 'A.out', 'A', 'outside'],
  [11, 'B.band', 'B', 'band'], [12, 'B.border', 'B', 'border'], [13, 'B.in', 'B', 'inside'], [14, 'B.out', 'B', 'outside'],
  [5, 'A.join', 'A', 'join'], [15, 'B.join', 'B', 'join'], [99, 'debris', 'none', 'debris'],
].map(([id, name, side, role]) => ({ id, name, side, role }));

export const ALLOWED = [[1, 11], [1, 12], [2, 11], [2, 12]].map(([a, b]) => ({ a, b, hinge: false }));
const RING = [-0.3, -0.2, -0.1, 0.1, 0.2, 0.3];
/** Strips continuing the sheets beyond the span ends. */
export const JOIN_PAIRS = [[5, 15], [5, 11], [5, 12], [1, 15], [2, 15]].map(([a, b]) => ({ a, b, hinge: false }));
/** Standard profile: flat band, then lifting away. */
export const lift = (t) => Math.max(0, Math.abs(t) - 0.1) * 0.5;

export const range = (n, lo = -D, hi = D) => Array.from({ length: n + 1 }, (_, i) => (i === n ? hi : lo + ((hi - lo) * i) / n));

/** Collects vertices and triangles. */
export class Soup {
  constructor() { this.p = []; this.tri = []; this.mat = []; }
  v(x, y, z) { this.p.push(x, y, z); return this.p.length / 3 - 1; }
  t(a, b, c, m) { this.tri.push(a, b, c); this.mat.push(m); }
  /** quad a b c d counter-clockwise */
  q(a, b, c, d, m, flipDiagonal = false) {
    if (flipDiagonal) { this.t(a, b, d, m); this.t(b, c, d, m); } else { this.t(a, b, c, m); this.t(a, c, d, m); }
  }
  /** Closed box with outward normals. */
  box([x0, y0, z0], [x1, y1, z1], m) {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map((c) => this.v(...c));
    for (const f of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]]) this.q(...f.map((i) => v[i]), m);
  }
}

/**
 * A sheet over the (x, z) plane. Side A faces down (normal -y), side B up.
 * height(x, z) is the y of the surface.
 */
export function addSheet(soup, side, { xs = range(8), zs = RING, height, flipDiagonal = false, flipWinding = false, place = (x, y, z) => [x, y, z], material } = {}) {
  const h = height ?? ((x, z) => (side === 'A' ? lift(z) : -lift(z)));
  const base = side === 'A' ? 0 : 10;
  const grid = xs.map((x) => zs.map((z) => soup.v(...place(x, h(x, z), z))));
  const pick = material ?? ((x, z) => (z < -0.2 ? 3 : z > 0.2 ? 4 : Math.abs(z) < 0.1 ? 1 : 2));
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < zs.length; k++) {
    const m = base + pick((xs[i] + xs[i + 1]) / 2, (zs[k] + zs[k + 1]) / 2);
    const [a, b, c, d] = [grid[i][k], grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]]; // counter-clockwise seen from +y
    const up = (side === 'B') !== flipWinding;
    if (up) soup.q(a, b, c, d, m, flipDiagonal); else soup.q(d, c, b, a, m, !flipDiagonal); // same diagonal as side B by default
  }
  return grid;
}

export const seal = (stations = [-D, D].map((x) => ({ p: [x, 0, 0], across: [0, 0, 1], normal: [0, 1, 0] }))) => ({
  surfaceA: [1, 2], surfaceB: [11, 12], contactA: [1], contactB: [11],
  inside: { materials: [3, 13], loops: [] }, outside: { materials: [4, 14], loops: [] }, stations,
});

export function snapshot(soup, extra = {}) {
  return createSnapshot({
    name: 'hand-made', arrays: { positions: soup.p, indices: soup.tri, materialIds: soup.mat },
    materials: MATERIALS, allowedPairs: ALLOWED, seal: seal(), ...extra,
  });
}

/** Two facing sheets, the usual starting point. */
export function sheets({ a = {}, b = {}, extra = {}, also } = {}) {
  const soup = new Soup();
  addSheet(soup, 'A', a);
  addSheet(soup, 'B', b);
  also?.(soup);
  return snapshot(soup, extra);
}
export const raised = (g) => ({ height: (x, z) => lift(z) + (typeof g === 'function' ? g(x, z) : g) });
/** Bend about an axis parallel to y, as an annular sector. */
export const bend = (deg) => { const R = (2 * D) / ((deg * Math.PI) / 180); return (x, y, z) => [(R + z) * Math.sin(x / R), y, (R + z) * Math.cos(x / R) - R]; };
export const bentStations = (deg, n = 9) => {
  const R = (2 * D) / ((deg * Math.PI) / 180);
  return range(n - 1).map((x) => ({ p: [R * Math.sin(x / R), 0, R * Math.cos(x / R) - R], across: [Math.sin(x / R), 0, Math.cos(x / R)], normal: [0, 1, 0] }));
};
export const codes = (r) => new Set(r.reasons.map((x) => x.code));
