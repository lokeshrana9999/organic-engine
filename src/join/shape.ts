// One side of a join as the join sees it: its exact shape, asked by place instead of by address.
import type { Carrier, Mesh, SurfacePoint, Vec3 } from '../contract/types.ts';
import { dist, dot, len, mad, reject, sub, unit } from '../math/vec.ts';

/** A place on the exact surface with its address. */
export interface Spot {
  chart: number;
  u: number;
  v: number;
  s: SurfacePoint;
}

/** Newton steps for one closest point, and how small the last one is, in mm. */
const STEPS = 30, SETTLED = 1e-9;
/** A closest point is square under its place to within this, in mm, or the search ended on a chart's border. */
const SQUARE = 1e-7;
/** Vertices of each chart a search may start from. */
const STARTS = 3;
/** The same on a shape of many small charts, each of which has one closest place. */
const STARTS_EACH = 1;

export class Shape {
  readonly carrier: Carrier;
  private readonly mesh: Mesh;
  private readonly cells = new Map<string, number[]>();
  private readonly cell: number;
  private readonly most: number;

  /** `part` is the index of the carrier's part in the mesh; its vertices are where a search starts. */
  constructor(carrier: Carrier, mesh: Mesh, part: number, edge: number, /** The only chart it goes by. */ only?: string) {
    this.carrier = carrier;
    this.mesh = mesh;
    this.cell = 2 * edge;
    this.most = carrier.even && carrier.charts.length > 3 ? STARTS_EACH : STARTS;
    for (let i = 0; i < mesh.vertexPart.length; i++) {
      if (mesh.vertexPart[i] !== part || !carrier.charts[mesh.vertexChart[i]] || (only !== undefined && carrier.charts[mesh.vertexChart[i]].id !== only)) continue;
      const key = this.key([mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]], 0, 0, 0), list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    }
  }

  private key(p: Vec3, x: number, y: number, z: number): string {
    return `${Math.floor(p[0] / this.cell) + x},${Math.floor(p[1] / this.cell) + y},${Math.floor(p[2] / this.cell) + z}`;
  }

  /** The closest place. `near` is a place close by, which saves looking everywhere. Undefined when p is far from the shape. */
  foot(p: Vec3, near?: Spot): Spot | undefined {
    if (near) {
      const found = this.search(p, near.chart, near.u, near.v), gap = sub(p, found.s.point);
      // On the border of a chart the closest point may be on the next one.
      if (len(reject(gap, found.s.normal)) < SQUARE && !this.onBorder(found)) return found;
    }
    let best: Spot | undefined, least = Infinity;
    for (const i of this.starts(p)) {
      const found = this.search(p, this.mesh.vertexChart[i], this.mesh.uv[2 * i], this.mesh.uv[2 * i + 1]), d = dist(p, found.s.point);
      if (d < least - 1e-12) [best, least] = [found, d];
    }
    return best;
  }

  /** The nearest vertices of every chart. */
  private starts(p: Vec3): number[] {
    const { positions, vertexChart } = this.mesh, away = (i: number): number => dist(p, [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]);
    for (let r = 1; r <= 4; r *= 2) {
      const found: { i: number; d: number }[] = [];
      for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (const i of this.cells.get(this.key(p, x, y, z)) ?? []) found.push({ i, d: away(i) });
      if (!found.length) continue;
      found.sort((a, b) => a.d - b.d || a.i - b.i);
      const used = new Map<number, number>(), out: number[] = [];
      for (const { i, d } of found) {
        const n = used.get(vertexChart[i]) ?? 0;
        if (n === this.most || d > found[0].d + this.cell) continue;
        used.set(vertexChart[i], n + 1);
        out.push(i);
      }
      return out;
    }
    return [];
  }

  private onBorder({ chart, u, v }: Spot): boolean {
    const { periodic } = this.carrier.charts[chart];
    return (!periodic[0] && (u <= 0 || u >= 1)) || (!periodic[1] && (v <= 0 || v >= 1));
  }

  private search(p: Vec3, chart: number, u: number, v: number): Spot {
    const { id, periodic } = this.carrier.charts[chart];
    const bring = (x: number, wraps: boolean): number => (wraps ? x - Math.floor(x) : Math.min(1, Math.max(0, x)));
    let s = this.carrier.evaluate(id, u, v), d = dist(p, s.point);
    for (let i = 0; i < STEPS; i++) {
      const gap = sub(p, s.point), a = dot(s.du, s.du), b = dot(s.du, s.dv), c = dot(s.dv, s.dv), x = dot(s.du, gap), y = dot(s.dv, gap);
      const soft = 1e-12 * (a + c), det = (a + soft) * (c + soft) - b * b;
      let su = ((c + soft) * x - b * y) / det, sv = ((a + soft) * y - b * x) / det;
      // Pushed against a border: slide along it.
      const stuckU = !periodic[0] && ((u <= 0 && su < 0) || (u >= 1 && su > 0)), stuckV = !periodic[1] && ((v <= 0 && sv < 0) || (v >= 1 && sv > 0));
      if (stuckU) [su, sv] = [0, stuckV ? 0 : y / (c + soft)];
      else if (stuckV) [su, sv] = [x / (a + soft), 0];
      if (Math.sqrt(su * su * a + 2 * su * sv * b + sv * sv * c) < SETTLED) break;
      let k = 1, better = false;
      for (; k > 1e-3 && !better; k /= 2) {
        const nu = bring(u + k * su, periodic[0]), nv = bring(v + k * sv, periodic[1]), next = this.carrier.evaluate(id, nu, nv), nd = dist(p, next.point);
        // Near the end rounding decides which of two places is closer, so equally close is good enough once.
        if (!(nd < d) && !(k === 1 && i < 4 && nd <= d + 1e-13)) continue;
        better = true;
        [u, v, s, d] = [nu, nv, next, nd];
      }
      if (!better) break;
    }
    return { chart, u, v, s };
  }

  /** Can the straight way between two addresses be read off the chart they share? */
  sameSheet(a: { chart: number; u: number; v: number }, b: { chart: number; u: number; v: number }): boolean {
    if (a.chart !== b.chart) return false;
    // An even round has a chart past those of the part, which goes once round the seam.
    const periodic = this.carrier.charts[a.chart]?.periodic ?? [true, false];
    return !(periodic[0] && Math.abs(a.u - b.u) > 0.5) && !(periodic[1] && Math.abs(a.v - b.v) > 0.5);
  }

  /**
   * Where the way from a to b leaves the sheet of a: the last place still on it and the first one off it, less than
   * 1e-9 mm apart. `at` gives the place at a share of the way.
   */
  leaving(a: Spot, b: Spot, at: (share: number) => Spot | undefined, tries: number): { share: number; before: Spot; after: Spot } | undefined {
    let lo = 0, hi = 1, before = a, after = b;
    for (let i = 0; i < tries && dist(before.s.point, after.s.point) > 1e-10; i++) {
      const share = (lo + hi) / 2, m = at(share);
      if (!m) return undefined;
      if (this.sameSheet(before, m)) [lo, before] = [share, m];
      else [hi, after] = [share, m];
    }
    return { share: (lo + hi) / 2, before, after };
  }

  /** The same for two places so close together that the straight line between them will do. */
  border(a: Spot, b: Spot): { before: Spot; after: Spot } | undefined {
    const found = this.leaving(a, b, (k) => this.foot(mad(a.s.point, sub(b.s.point, a.s.point), k)), 60);
    return found && dist(found.before.s.point, found.after.s.point) < 1e-7 ? found : undefined;
  }

  /**
   * Walks over the surface as straight as it goes, starting towards `way`, and returns the places at the given
   * distances, nearest first, with the direction of travel there.
   */
  walk(from: Spot, way: Vec3, stops: readonly number[], step: number): { spot: Spot; way: Vec3 }[] | undefined {
    const out: { spot: Spot; way: Vec3 }[] = [];
    let spot = from, ahead = unit(reject(way, from.s.normal)), gone = 0;
    for (const stop of stops) {
      const n = Math.max(1, Math.ceil((stop - gone) / step - 1e-9)), l = (stop - gone) / n;
      for (let i = 0; i < n; i++) {
        const next = this.foot(mad(spot.s.point, ahead, l), spot);
        if (!next) return undefined;
        ahead = unit(reject(ahead, next.s.normal));
        spot = next;
      }
      gone = stop;
      out.push({ spot, way: ahead });
    }
    return out;
  }
}
