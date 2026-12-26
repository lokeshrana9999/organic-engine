// The judge's own reading of a crease. The checker fits patches to vertices; this one cuts the mesh
// square to an edge and follows the direction of the triangles along the cut, so the two can only
// agree by both being right.
//
// Facets of a smooth surface turn too, so curvature has to come out first. On each side of the edge
// the direction is carried on to the edge from windows of several lengths, once with the curvature
// seen in the window and once without. That gives a range per side. The gap between the two ranges is
// the crease: the least jump that no reading of the curvature explains.
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, len, mul, sub, unit } from '../support.ts';
import { at, faceNormal } from './exact.ts';

/** An edge between two triangles; p to q runs forward in `from`. */
export interface Edge { from: number; to: number; p: Vec3; q: Vec3; a: number; b: number }

export class Surface {
  readonly mesh: Mesh;
  /** Point ids of each triangle's corners. */
  readonly ids: Uint32Array;
  readonly normals: Vec3[] = [];
  readonly edges: Edge[] = [];
  /** Across corner k to k + 1, the next triangle, or -1. */
  readonly next: Int32Array;
  /** Edges without exactly one triangle on each side. */
  openEdges = 0;
  /** Edges with more than two triangles. */
  crowdedEdges = 0;
  shells = 0;
  private readonly place = new Map<number, Vec3>();

  constructor(mesh: Mesh) {
    this.mesh = mesh;
    const n = mesh.indices.length;
    this.ids = Uint32Array.from(mesh.indices, (v) => mesh.pointId[v]);
    this.next = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) if (!this.place.has(this.ids[i])) this.place.set(this.ids[i], at(mesh.positions, mesh.indices[i]));
    const uses = new Map<string, number[]>();
    for (let t = 0; t < n / 3; t++) {
      this.normals.push(faceNormal(this.corner(t, 0), this.corner(t, 1), this.corner(t, 2)));
      for (let k = 0; k < 3; k++) {
        const [x, y] = this.ends(3 * t + k), key = x < y ? `${x}-${y}` : `${y}-${x}`, list = uses.get(key);
        if (list) list.push(3 * t + k);
        else uses.set(key, [3 * t + k]);
      }
    }
    const group = Int32Array.from({ length: n / 3 }, (_, i) => i), root = (t: number): number => {
      while (group[t] !== t) t = group[t] = group[group[t]];
      return t;
    };
    for (const list of uses.values()) {
      if (list.length > 2) this.crowdedEdges++;
      const [i, j] = list, [x, y] = this.ends(i);
      if (list.length !== 2 || this.ends(j)[0] !== y || x === y) {
        this.openEdges++;
        continue;
      }
      const from = Math.floor(i / 3), to = Math.floor(j / 3);
      this.next[i] = to;
      this.next[j] = from;
      group[root(from)] = root(to);
      this.edges.push({ from, to, a: x, b: y, p: this.place.get(x)!, q: this.place.get(y)! });
    }
    for (let t = 0; t < n / 3; t++) if (root(t) === t) this.shells++;
  }

  corner(t: number, k: number): Vec3 {
    return this.place.get(this.ids[3 * t + k])!;
  }

  private ends(i: number): [number, number] {
    return [this.ids[i], this.ids[i % 3 === 2 ? i - 2 : i + 1]];
  }
}

/** One triangle along the cut: from distance s0 to s1, facing `turn` radians away from the edge's own normal. */
interface Step { s0: number; s1: number; turn: number }

const MOST_STEPS = 40, FEWEST_STEPS = 5;

function follow(s: Surface, start: number, e: Edge, middle: Vec3, along: Vec3, across: Vec3, up: Vec3, far: number, sign: number): Step[] {
  const steps: Step[] = [], side = (p: Vec3): number => dot(sub(p, middle), along);
  let t = start, here = middle, gone = 0, x = e.a, y = e.b;
  while (steps.length < MOST_STEPS && (gone < far || steps.length < FEWEST_STEPS)) {
    const k = [0, 1, 2].find((i) => s.ids[3 * t + i] !== x && s.ids[3 * t + i] !== y);
    if (k === undefined) break;
    // The cut leaves through whichever of the two other edges has its ends on both sides of it.
    const apex = s.ids[3 * t + k], c = s.corner(t, k), sc = side(c);
    const exits = [(k + 2) % 3, k].map((i) => ({ i, id: s.ids[3 * t + (i === k ? (k + 1) % 3 : i)], p: s.corner(t, i === k ? (k + 1) % 3 : i) }));
    const exit = exits.find((o) => side(o.p) >= 0 !== sc >= 0) ?? exits[0];
    const so = side(exit.p), there = add(c, mul(sub(exit.p, c), so === sc ? 0 : sc / (sc - so))), l = len(sub(there, here));
    const n = s.normals[t], last = steps.at(-1)?.turn ?? 0;
    let turn = Math.atan2(dot(n, across), dot(n, up));
    turn -= 2 * Math.PI * Math.round((turn - last) / (2 * Math.PI));
    if (l > 0 && Number.isFinite(turn)) steps.push({ s0: sign * gone, s1: sign * (gone + l), turn });
    gone += l;
    here = there;
    const beyond = s.next[3 * t + exit.i];
    if (beyond < 0) break;
    [x, y] = [apex, exit.id];
    t = beyond;
  }
  return steps;
}

/** Directions the surface may have at the edge itself, going by one side: lowest and highest. */
function reach(steps: readonly Step[], least: number): [number, number] {
  let lo = Infinity, hi = -Infinity, l = 0, m1 = 0, m2 = 0, f = 0, fs = 0, windows = 0;
  const take = (x: number): void => {
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  };
  for (const { s0, s1, turn } of steps) {
    const w = Math.abs(s1 - s0);
    l += w;
    m1 += (w * (s0 + s1)) / 2;
    m2 += (w * (s0 * s0 + s0 * s1 + s1 * s1)) / 3;
    f += w * turn;
    fs += (w * turn * (s0 + s1)) / 2;
    if (l < least) continue;
    if (!windows++) take(f / l);
    const det = l * m2 - m1 * m1;
    if (det > 1e-9 * l * m2) take((f * m2 - fs * m1) / det);
  }
  return lo <= hi ? [lo, hi] : [f / l, f / l];
}

export interface Reading {
  /** Least jump of direction that curvature does not explain, degrees. */
  crease: number;
  /** How much of that may come from coarse facets, degrees: a crease is certain only for what is left over. */
  noise: number;
  /** Plain angle between the two triangles, degrees. */
  turn: number;
}

/**
 * Share of the largest turn between neighbouring facets that can end up in the reading of a smooth surface.
 * Set from the smooth surfaces in known.ts; joint.test.ts holds it to them.
 */
const NOISE = 0.6;
const largestTurn = (steps: readonly Step[]): number => steps.reduce((m, s, i) => (i ? Math.max(m, Math.abs(s.turn - steps[i - 1].turn)) : m), 0);

/** `radius` is the local radius of the join. Steps within 2% of it count as one, as a rounding that small is a crease. */
export function creaseAt(s: Surface, e: Edge, radius: number): Reading {
  const na = s.normals[e.from], nb = s.normals[e.to], turn = (Math.atan2(len(cross(na, nb)), dot(na, nb)) * 180) / Math.PI;
  // A triangle without area faces nowhere, so nothing can be read beside it.
  if (!(len(na) > 0.5 && len(nb) > 0.5)) return { crease: NaN, noise: NaN, turn: NaN };
  if (turn <= 1) return { crease: turn, noise: 0, turn };
  const along = unit(sub(e.q, e.p)), middle = mul(add(e.p, e.q), 0.5), sum = add(na, nb);
  // Folded right back: there is no direction between the two.
  if (len(sum) < 1e-6) return { crease: 180, noise: 0, turn };
  const up = unit(sum), across = unit(cross(along, up)); // out of `from`, into `to`
  const back = follow(s, e.from, e, middle, along, across, up, radius / 2, -1), ahead = follow(s, e.to, e, middle, along, across, up, radius / 2, 1);
  if (!back.length || !ahead.length) return { crease: turn, noise: 0, turn };
  const [a0, a1] = reach(back, radius / 50), [b0, b1] = reach(ahead, radius / 50), deg = 180 / Math.PI;
  return { crease: Math.max(0, b0 - a1, a0 - b1) * deg, noise: NOISE * Math.max(largestTurn(back), largestTurn(ahead)) * deg, turn };
}
