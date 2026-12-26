// The exact shapes a joint is made from, as the judge's second opinion sees them: the closest point on
// a part, whether a place is inside it, and the curve where two parts cross. Uses the carriers'
// evaluate() and none of the checker's code, so a slip there cannot repeat itself here.
import type { Carrier, Mesh, SurfacePoint, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, len, mul, sub, unit } from '../support.ts';

export interface Foot { point: Vec3; normal: Vec3; distance: number; signed: number }

export const at = (a: ArrayLike<number>, i: number): Vec3 => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];

/** Buckets things by the cells their boxes touch, for looking things up by place. */
export class Grid {
  private readonly cells = new Map<string, number[]>();
  readonly size: number;
  readonly lo: [number, number, number] = [Infinity, Infinity, Infinity];
  readonly hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];

  constructor(size: number) {
    this.size = size;
  }

  add(id: number, points: readonly Vec3[]): void {
    const cell = (x: number): number => Math.floor(x / this.size);
    const lo = [0, 1, 2].map((d) => Math.min(...points.map((p) => p[d]))), hi = [0, 1, 2].map((d) => Math.max(...points.map((p) => p[d])));
    for (let d = 0; d < 3; d++) {
      this.lo[d] = Math.min(this.lo[d], lo[d]);
      this.hi[d] = Math.max(this.hi[d], hi[d]);
    }
    for (let x = cell(lo[0]); x <= cell(hi[0]); x++) for (let y = cell(lo[1]); y <= cell(hi[1]); y++) for (let z = cell(lo[2]); z <= cell(hi[2]); z++) {
      const key = `${x},${y},${z}`, list = this.cells.get(key);
      if (list) list.push(id);
      else this.cells.set(key, [id]);
    }
  }

  /** Everything that may lie within `far` of p. */
  near(p: Vec3, far: number): Set<number> {
    const from = p.map((x) => Math.floor((x - far) / this.size)), to = p.map((x) => Math.floor((x + far) / this.size)), out = new Set<number>();
    for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
      for (const id of this.cells.get(`${x},${y},${z}`) ?? []) out.add(id);
    }
    return out;
  }

  /** How far p lies outside the box around everything. */
  outside(p: Vec3): number {
    return Math.hypot(...[0, 1, 2].map((d) => Math.max(0, this.lo[d] - p[d], p[d] - this.hi[d])));
  }
}

export class Exact {
  readonly carrier: Carrier;
  /** Finer than what is judged. Only a start for the exact search, and the list of places to sample. */
  readonly fine: Mesh;
  private readonly grid: Grid;

  readonly edge: number;

  constructor(carrier: Carrier, edge: number) {
    this.carrier = carrier;
    this.edge = edge;
    this.fine = carrier.tessellate(edge);
    this.grid = new Grid(2 * edge);
    for (let i = 0; i < this.fine.pointId.length; i++) this.grid.add(i, [at(this.fine.positions, i)]);
  }

  at(chart: number, u: number, v: number): SurfacePoint {
    return this.carrier.evaluate(this.carrier.charts[chart].id, u, v);
  }

  /** How far p lies outside the box around the part. */
  outside(p: Vec3): number {
    return this.grid.outside(p);
  }

  /** The closest point of the exact surface, or undefined when p is more than `far` from the part. */
  foot(p: Vec3, far = Infinity): Foot | undefined {
    const { fine, grid } = this;
    if (grid.outside(p) > far) return undefined;
    let best: Foot | undefined;
    let radius = grid.size, found: number[] = [];
    const reach = grid.outside(p) + 2 * Math.hypot(...[0, 1, 2].map((d) => grid.hi[d] - grid.lo[d]));
    for (; !found.length && radius <= Math.min(far, reach) + 2 * grid.size; radius *= 2) found = [...grid.near(p, radius)];
    if (!found.length) return undefined;
    // The cube searched so far may miss a vertex that is nearer than the ones in its corners.
    const away = (i: number): number => len(sub(at(fine.positions, i), p));
    const least = Math.min(...found.map(away));
    found = [...grid.near(p, least)].sort((a, b) => away(a) - away(b) || a - b);
    // The nearest vertex may be on the wrong chart, or on the other face of a thin leaf: start from several.
    const starts: number[] = [];
    for (const i of found) {
      if (starts.length === 6 || (starts.length && away(i) > least + grid.size)) break;
      if (starts.filter((s) => fine.vertexChart[s] === fine.vertexChart[i]).length < 2) starts.push(i);
    }
    for (const i of starts) {
      const foot = this.search(p, fine.vertexChart[i], fine.uv[2 * i], fine.uv[2 * i + 1]);
      if (!best || foot.distance < best.distance) best = foot;
    }
    return best && best.distance <= far ? best : undefined;
  }

  private search(p: Vec3, chart: number, u: number, v: number): Foot {
    const { periodic } = this.carrier.charts[chart];
    const bring = (x: number, wraps: boolean): number => (wraps ? x - Math.floor(x) : Math.min(1, Math.max(0, x)));
    let s = this.at(chart, u, v), d = len(sub(p, s.point));
    for (let i = 0; i < 20; i++) {
      const gap = sub(p, s.point), a = dot(s.du, s.du), b = dot(s.du, s.dv), c = dot(s.dv, s.dv), x = dot(s.du, gap), y = dot(s.dv, gap);
      const soft = 1e-12 * (a + c), det = (a + soft) * (c + soft) - b * b;
      const su = ((c + soft) * x - b * y) / det, sv = ((a + soft) * y - b * x) / det;
      let k = 1, moved = false;
      for (; k > 1e-3 && !moved; k /= 2) {
        const nu = bring(u + k * su, periodic[0]), nv = bring(v + k * sv, periodic[1]), next = this.at(chart, nu, nv), nd = len(sub(p, next.point));
        if (nd >= d) continue;
        moved = d - nd > 1e-12;
        [u, v, s, d] = [nu, nv, next, nd];
      }
      if (!moved) break;
    }
    return { point: s.point, normal: s.normal, distance: d, signed: dot(sub(p, s.point), s.normal) < 0 ? -d : d };
  }
}

export interface Crossing {
  segments: readonly { p: Vec3; q: Vec3 }[];
  /** Separate closed curves. A joint is expected to have one. */
  loops: number;
  length: number;
  /** Mean distance of the curve from its middle: the local radius, measured on the exact shapes. */
  radius: number;
  /** Largest angle between the two exact surfaces along the curve, degrees. */
  sharpestDeg: number;
}

/** Where the exact surfaces of a and b cross: the line a perfect union without smoothing would crease along. */
export function crossingOf(a: Exact, b: Exact): Crossing {
  const m = b.fine, side = new Map<number, number>(), spots = new Map<string, { p: Vec3; deg: number }>();
  const signed = (v: number): number => {
    const id = m.pointId[v];
    let s = side.get(id);
    if (s === undefined) side.set(id, s = a.foot(at(m.positions, v))!.signed);
    return s;
  };
  const spot = (i: number, j: number): string => {
    const [x, y] = m.pointId[i] < m.pointId[j] ? [i, j] : [j, i], key = `${m.pointId[x]}-${m.pointId[y]}`;
    if (!spots.has(key)) {
      const sx = signed(x), sy = signed(y);
      let p = add(at(m.positions, x), mul(sub(at(m.positions, y), at(m.positions, x)), sx / (sx - sy))), deg = 0;
      // Step to the nearest point on both tangent planes until it lies on both surfaces.
      for (let k = 0; k < 8; k++) {
        const fa = a.foot(p)!, fb = b.foot(p)!, c = dot(fa.normal, fb.normal);
        const da = dot(sub(fa.point, p), fa.normal), db = dot(sub(fb.point, p), fb.normal), w = 1 - c * c;
        deg = (Math.atan2(len(cross(fa.normal, fb.normal)), c) * 180) / Math.PI;
        if (Math.max(Math.abs(da), Math.abs(db)) < 1e-10 || w < 1e-6) break;
        p = add(p, add(mul(fa.normal, (da - c * db) / w), mul(fb.normal, (db - c * da) / w)));
      }
      spots.set(key, { p, deg });
    }
    return key;
  };
  const segments: { p: Vec3; q: Vec3 }[] = [], links = new Map<string, string[]>();
  for (let t = 0; t < m.indices.length; t += 3) {
    const v = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    if (v.every((i) => a.outside(at(m.positions, i)) > b.edge)) continue;
    const ends = [0, 1, 2].filter((k) => signed(v[k]) < 0 !== signed(v[(k + 1) % 3]) < 0).map((k) => spot(v[k], v[(k + 1) % 3]));
    if (ends.length !== 2) continue;
    segments.push({ p: spots.get(ends[0])!.p, q: spots.get(ends[1])!.p });
    for (const [x, y] of [ends, [ends[1], ends[0]]]) links.set(x, [...(links.get(x) ?? []), y]);
  }
  let loops = 0;
  const seen = new Set<string>();
  for (const key of links.keys()) {
    if (seen.has(key)) continue;
    loops++;
    const open = [key];
    for (let k = open.pop(); k !== undefined; k = open.pop()) {
      if (seen.has(k)) continue;
      seen.add(k);
      open.push(...(links.get(k) ?? []));
    }
  }
  let length = 0, middle: Vec3 = [0, 0, 0], sum = 0;
  for (const { p, q } of segments) {
    const l = len(sub(q, p));
    length += l;
    middle = add(middle, mul(add(p, q), l / 2));
  }
  middle = mul(middle, 1 / length);
  for (const { p, q } of segments) sum += (len(sub(q, p)) * (len(sub(p, middle)) + len(sub(q, middle)))) / 2;
  return { segments, loops, length, radius: sum / length, sharpestDeg: Math.max(...[...spots.values()].map((s) => s.deg)) };
}

export function toSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a), l = dot(ab, ab), t = l > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l)) : 0;
  return len(sub(p, add(a, mul(ab, t))));
}

export const toCurve = (p: Vec3, curve: Crossing): number => curve.segments.reduce((d, s) => Math.min(d, toSegment(p, s.p, s.q)), Infinity);

/** Closest point of a triangle, as shares of its corners (after Ericson, Real-Time Collision Detection 5.1.5). */
export function onTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [1 - d1 / (d1 - d3), d1 / (d1 - d3), 0];
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [1 - d2 / (d2 - d6), 0, d2 / (d2 - d6)];
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const k = 1 / (va + vb + vc);
  return [va * k, vb * k, vc * k];
}

export const faceNormal = (a: Vec3, b: Vec3, c: Vec3): Vec3 => unit(cross(sub(b, a), sub(c, a)));
