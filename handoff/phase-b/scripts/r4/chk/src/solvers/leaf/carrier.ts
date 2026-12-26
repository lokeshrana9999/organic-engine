// The solved leaf as a carrier: a closed thin shell with addresses.
//
// The middle surface is a smooth patchwork through the solver's lattice, matching its places, its
// directions and so its normals at every lattice point. Front and back lie half a thickness to
// either side, and four narrow strips close the shell. The lattice belongs to the solved shape, so
// evaluation does not depend on the mesh that is asked for.
//
// u runs from the left edge to the right one and v from root to tip on both faces, as on a sheet.
// On 'left' and 'right' u runs from front to back and v from root to tip; on 'root' and 'tip' u runs
// from left to right and v from front to back.
import type { Carrier, Chart, Mesh, SurfacePoint, Vec3 } from '../../contract/types.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT, type Hold } from '../../carriers/input.ts';
import { principal } from '../../math/curvature.ts';
import { falloff } from '../../math/interpolate.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, reject, unit } from '../../math/vec.ts';
import { PartBuilder } from '../../mesh/builder.ts';
import { buildFacing } from '../../mesh/facing.ts';
import { placeStations } from '../../mesh/stations.ts';
import type { Lattice } from './blade.ts';

const CHARTS = ['front', 'back', 'left', 'right', 'root', 'tip'] as const;
/** Step in lattice cells for the change of a strip's normal along its edge. */
const NUDGE = 1e-4;

/** The middle surface by station i and column j, both counted in lattice cells. */
interface Middle {
  point: Vec3;
  i: Vec3;
  j: Vec3;
  ii: Vec3;
  ij: Vec3;
  jj: Vec3;
  n: Vec3;
  ni: Vec3;
  nj: Vec3;
}

/** The four cubic blending functions at t and their first two derivatives. */
const blend = (t: number): readonly number[][] => [
  [1 - t * t * (3 - 2 * t), t * (1 - t) * (1 - t), t * t * (3 - 2 * t), t * t * (t - 1)],
  [6 * t * (t - 1), (1 - t) * (1 - 3 * t), 6 * t * (1 - t), t * (3 * t - 2)],
  [12 * t - 6, 6 * t - 4, 6 - 12 * t, 6 * t - 2],
];

export class LeafCarrier implements Carrier {
  readonly part: string;
  readonly kind = 'sheet' as const;
  readonly charts: readonly Chart[];
  /** The solved shape this carrier is a view of. */
  readonly lattice: Lattice;
  private readonly hold: Hold;
  /** Places along the leaf where its bend may jump, v. */
  private readonly marks: readonly number[];
  /** Change of the crosswise step from one station to the next, at each lattice point. */
  private readonly crosswise: Float64Array;

  constructor(part: string, lattice: Lattice, hold: Hold, marks: readonly number[]) {
    this.part = part;
    this.lattice = lattice;
    this.hold = hold;
    this.marks = marks.filter((v) => v > 0 && v < 1);
    const { stations: S, across: A, widths, acrossway } = lattice, row = 3 * (A + 1);
    this.crosswise = new Float64Array(acrossway.length);
    for (let i = 0; i <= S; i++) {
      const lo = Math.max(0, i - 1), hi = Math.min(S, i + 1);
      for (let k = 0; k < row; k++) this.crosswise[i * row + k] = (acrossway[hi * row + k] * widths[hi] - acrossway[lo * row + k] * widths[lo]) / (A * (hi - lo));
    }
    const face = [widths[S / 2] ?? widths[Math.floor(S / 2)], lattice.length] as const, thick = 2 * lattice.half;
    const sizes = [face, face, [thick, lattice.length], [thick, lattice.length], [widths[0], thick], [widths[S], thick]] as const;
    this.charts = CHARTS.map((id, i) => ({ id, periodic: [false, false], restSize: sizes[i] }));
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    return this.on(checkAddress(this, chart, u, v), u, v);
  }

  held(chart: string, u: number, v: number): number {
    const c = checkAddress(this, chart, u, v);
    return falloff((c < 4 ? v : c - 4) * this.lattice.length, this.hold.length, this.hold.fade);
  }

  private on(c: number, u: number, v: number): SurfacePoint {
    return c < 2 ? this.face(c === 0 ? 1 : -1, u, v) : this.strip(c, u, v);
  }

  private middle(i: number, j: number): Middle {
    const { stations: S, across: A, middle, alongway, acrossway, widths } = this.lattice, row = A + 1;
    const a = Math.min(S - 1, Math.floor(i)), b = Math.min(A - 1, Math.floor(j)), p = blend(i - a), q = blend(j - b);
    const sum = (d: number, e: number): Vec3 => {
      const out = [0, 0, 0];
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
        const k = 3 * ((a + r) * row + b + c), P = p[d][2 * r], Pi = p[d][2 * r + 1], Q = q[e][2 * c], Qj = q[e][2 * c + 1], w = widths[a + r] / A;
        for (let x = 0; x < 3; x++) out[x] += P * (Q * middle[k + x] + Qj * w * acrossway[k + x]) + Pi * (Q * alongway[k + x] + Qj * this.crosswise[k + x]);
      }
      return out as unknown as Vec3;
    };
    const Mi = sum(1, 0), Mj = sum(0, 1), Mii = sum(2, 0), Mij = sum(1, 1), Mjj = sum(0, 2);
    const area = cross(Mi, Mj), size = len(area), n = mul(area, 1 / size), change = (d: Vec3) => mul(reject(d, n), 1 / size);
    return {
      point: sum(0, 0), i: Mi, j: Mj, ii: Mii, ij: Mij, jj: Mjj, n,
      ni: change(add(cross(Mii, Mj), cross(Mi, Mij))), nj: change(add(cross(Mij, Mj), cross(Mi, Mjj))),
    };
  }

  private face(sign: 1 | -1, u: number, v: number): SurfacePoint {
    const { stations: S, across: A } = this.lattice, m = this.middle(v * S, (1 - u) * A), h = sign * this.lattice.half;
    const [k1, k2] = principal(m.i, m.j, dot(m.ii, m.n), dot(m.ij, m.n), dot(m.jj, m.n));
    // Moving along the normal by h brings a centre of curvature closer: k becomes k / (1 - h k).
    const a = (sign * k1) / (1 - h * k1), b = (sign * k2) / (1 - h * k2);
    return {
      point: mad(m.point, m.n, h), normal: mul(m.n, sign),
      du: mul(mad(m.j, m.nj, h), -A), dv: mul(mad(m.i, m.ni, h), S),
      curvature: a >= b ? [a, b] : [b, a],
    };
  }

  /** A strip between the two faces: straight through the thickness, along one side of the middle surface. */
  private strip(c: number, u: number, v: number): SurfacePoint {
    const { stations: S, across: A, half } = this.lattice, side = c < 4, along = side ? v : u, through = side ? u : v, h = half * (1 - 2 * through);
    const top = side ? S : A, at = (x: number) => {
      const m = side ? this.middle(x, c === 2 ? A : 0) : this.middle(c === 4 ? 0 : S, x), P = side ? mad(m.i, m.ni, h) : mad(m.j, m.nj, h);
      return { m, P, out: mul(unit(cross(m.n, P)), c === 2 || c === 4 ? 1 : -1) };
    };
    const x = side ? along * top : (1 - along) * top, here = at(x), lo = at(Math.max(0, x - NUDGE)), hi = at(Math.min(top, x + NUDGE));
    const turn = mul(add(hi.out, mul(lo.out, -1)), 1 / (Math.min(top, x + NUDGE) - Math.max(0, x - NUDGE)));
    const da = mul(here.P, side ? top : -top), dt = mul(here.m.n, -2 * half);
    return {
      point: mad(here.m.point, here.m.n, h), normal: here.out, du: side ? dt : da, dv: side ? da : dt,
      curvature: principal(here.P, here.m.n, -dot(turn, here.P), -dot(turn, here.m.n), 0),
    };
  }

  tessellate(edge: number): Mesh {
    checkEdge(this.part, edge);
    const wide = Math.max(...this.lattice.widths), count = (e: number): number => (4 * wide * this.lattice.length) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn) => this.mesh(e, turn), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number): Mesh {
    const PROBES = [0, 0.25, 0.5, 0.75, 1], { half, widths, stations: S } = this.lattice;
    const apart = (a: SurfacePoint, b: SurfacePoint) => Math.max(dist(a.point, b.point) / edge, angle(a.normal, b.normal) / maxTurn);
    const rows = placeStations([0, ...this.marks, 1], 1, (a, b) => Math.max(...PROBES.map((u) => apart(this.face(1, u, a), this.face(1, u, b)))));
    // An even number, so the midrib is always a line of vertices.
    const columns = rows.map((v) => {
      let turn = 0;
      for (let k = 1; k <= 8; k++) turn += angle(this.face(1, (k - 1) / 8, v).normal, this.face(1, k / 8, v).normal);
      return 2 * Math.max(1, Math.ceil(widths[Math.round(v * S)] / edge / 2 - 1e-6), Math.ceil(turn / maxTurn / 2 - 1e-6));
    });
    const layers = Math.max(1, Math.ceil((2 * half) / edge - 1e-6)), last = rows.length - 1, out = new PartBuilder(this.part, this.kind, this.charts);
    const put = (c: number, u: number, v: number, weldTo = -1): number => out.vertex(c, u, v, this.on(c, u, v), weldTo);

    const faces = [0, 1].map((c) => rows.map((v, i) => Array.from({ length: columns[i] + 1 }, (_, k) => put(c, k / columns[i], v))));
    faces.forEach((ids, c) => {
      // Seen from the front, u runs to the right and v up the leaf; the back is seen from behind.
      const place = (a: number, b: number, d: number) => (c === 0 ? out.triangle(a, b, d) : out.triangle(a, d, b));
      for (let i = 0; i < last; i++) {
        const low = ids[i], high = ids[i + 1], n = columns[i], m = columns[i + 1];
        for (let j = 0, k = 0; j < n || k < m;) {
          // Always the step that lags behind, mirrored about the midrib so that both halves match.
          const lowFirst = 2 * j < n ? (j + 1) * m <= (k + 1) * n : (j + 1) * m < (k + 1) * n;
          if (k === m || (j < n && lowFirst)) { place(low[j], high[k], low[j + 1]); j++; } else { place(low[j], high[k], high[k + 1]); k++; }
        }
      }
    });

    /** Closes the shell along one side. `front` and `back` hold the faces' vertices there. */
    const close = (c: number, front: readonly number[], back: readonly number[], spot: (k: number, t: number) => readonly [number, number], flip: boolean): void => {
      let above: number[] = [];
      for (let r = 0; r <= layers; r++) {
        const line = front.map((id, k) => put(c, ...spot(k, r / layers), r === 0 ? id : r === layers ? back[k] : -1));
        for (let k = 0; r > 0 && k + 1 < line.length; k++) {
          const quad = [above[k], above[k + 1], line[k + 1], line[k]];
          if (flip) quad.reverse();
          out.triangle(quad[0], quad[1], quad[2]);
          out.triangle(quad[0], quad[2], quad[3]);
        }
        above = line;
      }
    };
    const [front, back] = faces, left = (ids: number[][]) => ids.map((r) => r[0]), right = (ids: number[][]) => ids.map((r) => r[r.length - 1]);
    // Welded at the four corners too: there a strip's ends take over the faces' vertices, layer by layer.
    const corner = new Map<string, number>();
    const spotOf = (c: number) => (k: number, t: number): readonly [number, number] => (c < 4 ? [t, rows[k]] : [k / columns[c === 4 ? 0 : last], t]);
    if (layers === 1) {
      close(2, left(front), left(back), spotOf(2), false);
      close(3, right(front), right(back), spotOf(3), true);
      close(4, front[0], back[0], spotOf(4), true);
      close(5, front[last], back[last], spotOf(5), false);
      return out.finish();
    }
    for (const [c, f, b, flip] of [[2, left(front), left(back), false], [3, right(front), right(back), true], [4, front[0], back[0], true], [5, front[last], back[last], false]] as const) {
      let above: number[] = [];
      for (let r = 0; r <= layers; r++) {
        const line = f.map((id, k) => {
          const at = spotOf(c)(k, r / layers), end = k === 0 || k === f.length - 1, name = `${id}/${r}`;
          const weld = r === 0 ? id : r === layers ? b[k] : end ? corner.get(name) ?? -1 : -1, made = put(c, at[0], at[1], weld);
          if (end && !corner.has(name)) corner.set(name, made);
          return made;
        });
        for (let k = 0; r > 0 && k + 1 < line.length; k++) {
          const quad = [above[k], above[k + 1], line[k + 1], line[k]];
          if (flip) quad.reverse();
          out.triangle(quad[0], quad[1], quad[2]);
          out.triangle(quad[0], quad[2], quad[3]);
        }
        above = line;
      }
    }
    return out.finish();
  }
}

/** One mesh spacing for both parts of a contact: sizes that a combined mesh of leaf and support would use. */
export const span = (a: SurfacePoint, b: SurfacePoint): number => len(combine(1, a.point, -1, b.point, 0, a.point));
