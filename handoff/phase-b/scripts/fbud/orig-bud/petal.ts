// A solved petal or leaf as a Carrier.
//
// The solver leaves a grid of nodes on the middle surface. The surface between them is defined here
// once and for all: a natural cubic spline through every crosswise row, and a cubic spline along the
// petal through the rows. So the shape does not depend on any mesh, and its derivatives are exact.
// Front and back lie half a thickness to either side; a half-round bead closes the edge, and turns
// about the four corners of the pattern on small spherical wedges.
//
// The attachment strip is a spline of its own. Joined into one with the rest, every opening would
// move it a little, and it is the part that others hold on to.
import type { Carrier, Chart, Issue, Mesh, SurfacePoint, Vec3 } from '../../contract/types.ts';
import { checkAddress, checkEdge, checkTriangles, noFacing, TRIANGLE_LIMIT } from '../../carriers/input.ts';
import { principal } from '../../math/curvature.ts';
import { falloff } from '../../math/interpolate.ts';
import { add, angle, combine, cross, dist, dot, len, mad, mul, reject, unit } from '../../math/vec.ts';
import { PartBuilder } from '../../mesh/builder.ts';
import { buildFacing } from '../../mesh/facing.ts';
import { placeStations } from '../../mesh/stations.ts';
import { BACK, FRONT, RIM, halfWidth, patternOf, type Pattern } from './pattern.ts';
import type { Petal, Ring } from './types.ts';

/** Share of the tightest inner radius that half the thickness may fill: at 1 the inner face turns over. */
const THICKNESS_FILL = 1;

/** Second derivatives of a natural cubic spline through n knots, as a matrix on the values; with `slope`, the first end is clamped to that combination of values. */
function secondDerivatives(x: readonly number[], slope?: { width: number; row: Float64Array }): Float64Array[] {
  const n = x.length, width = slope?.width ?? n, shift = width - n;
  const lower = new Float64Array(n), diag = new Float64Array(n).fill(1), upper = new Float64Array(n);
  const right = Array.from({ length: n }, () => new Float64Array(width));
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? x[i] - x[i - 1] : 0, after = i < n - 1 ? x[i + 1] - x[i] : 0, r = right[i], c = shift + i;
    if (i > 0 && i < n - 1) {
      lower[i] = before / 6; diag[i] = (before + after) / 3; upper[i] = after / 6;
      r[c - 1] += 1 / before; r[c] -= 1 / before + 1 / after; r[c + 1] += 1 / after;
    } else if (i === 0 && slope) {
      diag[i] = after / 3; upper[i] = after / 6;
      r[c] -= 1 / after; r[c + 1] += 1 / after;
      for (let k = 0; k < width; k++) r[k] -= slope.row[k];
    }
  }
  for (let i = 1; i < n; i++) {
    const f = lower[i] / diag[i - 1];
    diag[i] -= f * upper[i - 1];
    for (let k = 0; k < width; k++) right[i][k] -= f * right[i - 1][k];
  }
  for (let i = n - 1; i >= 0; i--) for (let k = 0; k < width; k++) right[i][k] = (right[i][k] - (i < n - 1 ? upper[i] * right[i + 1][k] : 0)) / diag[i];
  return right;
}

interface Weights { w: Float64Array; d: Float64Array; dd: Float64Array }

/** Spline along the petal: how much each row counts at arc length s, with first and second derivative. */
class Lengthwise {
  private readonly x: readonly number[];
  private readonly strip: number;
  private readonly low: Float64Array[];
  private readonly high: Float64Array[];
  private last = NaN;
  private kept: Weights = { w: new Float64Array(0), d: new Float64Array(0), dd: new Float64Array(0) };

  constructor(x: readonly number[], strip: number) {
    const n = x.length;
    this.x = x;
    this.strip = strip;
    this.low = secondDerivatives(x.slice(0, strip + 1)).map((r) => { const wide = new Float64Array(n); wide.set(r); return wide; });
    // The free part leaves the strip in the strip's own direction.
    const h = x[strip] - x[strip - 1], row = new Float64Array(n);
    row[strip] += 1 / h; row[strip - 1] -= 1 / h;
    for (let k = 0; k < n; k++) row[k] += (h / 6) * (this.low[strip - 1][k] + 2 * this.low[strip][k]);
    this.high = secondDerivatives(x.slice(strip), { width: n, row });
  }

  at(s: number): Weights {
    if (s === this.last) return this.kept;
    const { x, strip } = this, n = x.length;
    let j = 0;
    while (j < n - 2 && s > x[j + 1]) j++;
    const inStrip = j < strip, M = inStrip ? this.low : this.high, o = inStrip ? j : j - strip;
    const h = x[j + 1] - x[j], b = (s - x[j]) / h, a = 1 - b, A = M[o], C = M[o + 1];
    const w = new Float64Array(n), d = new Float64Array(n), dd = new Float64Array(n);
    const p = ((a * a * a - a) * h * h) / 6, q = ((b * b * b - b) * h * h) / 6, p1 = (-(3 * a * a - 1) * h) / 6, q1 = ((3 * b * b - 1) * h) / 6;
    for (let k = 0; k < n; k++) {
      w[k] = p * A[k] + q * C[k];
      d[k] = p1 * A[k] + q1 * C[k];
      dd[k] = a * A[k] + b * C[k];
    }
    w[j] += a; w[j + 1] += b;
    d[j] -= 1 / h; d[j + 1] += 1 / h;
    this.last = s;
    return (this.kept = { w, d, dd });
  }
}

/** Middle surface at (f, s): f is the share of the half width, + counter-clockwise; n faces the axis. */
interface Middle { point: Vec3; f: Vec3; s: Vec3; ff: Vec3; fs: Vec3; ss: Vec3; n: Vec3; nf: Vec3; ns: Vec3 }

export class PetalCarrier implements Carrier {
  readonly part: string;
  readonly kind = 'sheet' as const;
  readonly charts: readonly Chart[];
  private readonly pattern: Pattern;
  private readonly rows: number;
  private readonly columns: number;
  /** Knots of each row, as shares of the half width. */
  private readonly share: Float64Array;
  private readonly nodes: Float64Array;
  /** Second derivatives across at the knots. */
  private readonly across: Float64Array;
  private readonly along: Lengthwise;
  private readonly strip: number;
  private readonly fade: number;

  constructor(rg: Ring, p: Petal) {
    const { NR, NC } = rg, from = p.i * NR * NC;
    this.part = p.id;
    this.pattern = patternOf(p);
    this.rows = NR;
    this.columns = NC;
    this.strip = rg.a;
    this.fade = 0.13 * rg.maxL;
    this.share = new Float64Array(NR * NC);
    this.nodes = new Float64Array(3 * NR * NC);
    this.across = new Float64Array(3 * NR * NC);
    const srow = Array.from(rg.srow.subarray(p.i * NR, (p.i + 1) * NR));
    srow[NR - 1] = this.pattern.length;
    for (let j = 0; j < NR; j++) {
      for (let m = 0; m < NC; m++) {
        const g = j * NC + m, w = rg.rest[from + g];
        this.share[g] = m === 0 ? -1 : m === NC - 1 ? 1 : w / halfWidth(p, rg.srow[p.i * NR + j], w);
        this.nodes[3 * g] = rg.x[from + g]; this.nodes[3 * g + 1] = rg.y[from + g]; this.nodes[3 * g + 2] = rg.z[from + g];
      }
      const M = secondDerivatives(Array.from(this.share.subarray(j * NC, (j + 1) * NC)));
      for (let m = 0; m < NC; m++) for (let d = 0; d < 3; d++) {
        let sum = 0;
        for (let k = 0; k < NC; k++) sum += M[m][k] * this.nodes[3 * (j * NC + k) + d];
        this.across[3 * (j * NC + m) + d] = sum;
      }
    }
    this.along = new Lengthwise(srow, rg.strip);
    const L = this.pattern.length, wide = (s: number) => halfWidth(p, s, 1) + halfWidth(p, s, -1);
    let around = wide(0) + wide(L);
    for (let i = 0; i < 256; i++) for (const side of [1, -1]) around += Math.hypot(L / 256, halfWidth(p, ((i + 1) * L) / 256, side) - halfWidth(p, (i * L) / 256, side));
    this.charts = [
      { id: FRONT, periodic: [false, false], restSize: [wide(L / 2), L] },
      { id: BACK, periodic: [false, false], restSize: [wide(L / 2), L] },
      { id: RIM, periodic: [true, false], restSize: [around, Math.PI * this.pattern.half] },
    ];
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const c = checkAddress(this, chart, u, v);
    return c === 2 ? this.rim(u, v) : this.face(c === 0 ? 1 : -1, 1 - 2 * u, this.pattern.length * v);
  }

  held(chart: string, u: number, v: number): number {
    const c = checkAddress(this, chart, u, v);
    return falloff(c === 2 ? this.edgePlace(u).s : this.pattern.length * v, this.strip, this.fade);
  }

  private middle(f: number, s: number): Middle {
    const { share, nodes, across, columns: NC } = this, { w, d, dd } = this.along.at(s);
    const r = new Float64Array(18);
    let m = 0;
    for (let j = 0; j < this.rows; j++) {
      const o = j * NC;
      while (m < NC - 2 && f > share[o + m + 1]) m++;
      while (m > 0 && f < share[o + m]) m--;
      const h = share[o + m + 1] - share[o + m], b = (f - share[o + m]) / h, a = 1 - b;
      const p = ((a * a * a - a) * h * h) / 6, q = ((b * b * b - b) * h * h) / 6, p1 = (-(3 * a * a - 1) * h) / 6, q1 = ((3 * b * b - 1) * h) / 6;
      const g = 3 * (o + m), W = w[j], D = d[j], S = dd[j];
      for (let k = 0; k < 3; k++) {
        const x0 = nodes[g + k], x1 = nodes[g + 3 + k], m0 = across[g + k], m1 = across[g + 3 + k];
        const x = a * x0 + b * x1 + p * m0 + q * m1, x_f = (x1 - x0) / h + p1 * m0 + q1 * m1, x_ff = a * m0 + b * m1;
        r[k] += W * x; r[3 + k] += W * x_f; r[6 + k] += D * x;
        r[9 + k] += W * x_ff; r[12 + k] += D * x_f; r[15 + k] += S * x;
      }
    }
    const v = (k: number): Vec3 => [r[k], r[k + 1], r[k + 2]], F = v(3), T = v(6), ff = v(9), fs = v(12), ss = v(15);
    const area = cross(T, F), size = len(area), n = mul(area, 1 / size);
    const change = (e: Vec3) => mul(reject(e, n), 1 / size);
    return { point: v(0), f: F, s: T, ff, fs, ss, n, nf: change(add(cross(fs, F), cross(T, ff))), ns: change(add(cross(ss, F), cross(T, fs))) };
  }

  private face(sign: 1 | -1, f: number, s: number): SurfacePoint {
    const m = this.middle(f, s), h = sign * this.pattern.half;
    const [k1, k2] = principal(m.s, m.f, dot(m.ss, m.n), dot(m.fs, m.n), dot(m.ff, m.n));
    // Moving along the normal by h brings a centre of curvature closer: k becomes k / (1 - h k).
    const a = (sign * k1) / (1 - h * k1), b = (sign * k2) / (1 - h * k2);
    return {
      point: mad(m.point, m.n, h), normal: mul(m.n, sign),
      du: mul(mad(m.f, m.nf, h), -2), dv: mul(mad(m.s, m.ns, h), this.pattern.length),
      curvature: a >= b ? [a, b] : [b, a],
    };
  }

  // ---- the edge

  /** Which piece of the outline a rim address lies on, and how far along it, 0..1. */
  private edgePlace(u: number): { piece: string; t: number; f: number; s: number; span: number } {
    const L = this.pattern.length, r = this.pattern.rim.find((x) => u <= x.to)!, span = r.to - r.from, t = Math.min(1, Math.max(0, (u - r.from) / span));
    const [f, s] = {
      'base-out': [t, 0], 'corner-0': [1, 0], 'side-0': [1, L * t], 'corner-1': [1, L], tip: [1 - 2 * t, L],
      'corner-2': [-1, L], 'side-1': [-1, L * (1 - t)], 'corner-3': [-1, 0], 'base-in': [t - 1, 0],
    }[r.piece];
    return { piece: r.piece, t, f, s, span };
  }

  /** Directions in which the outline arrives at a corner and leaves it, and the turn between them. */
  private corner(m: Middle, piece: string): { t: Vec3; turn: number } {
    const f = unit(m.f), s = unit(m.s), [a, b] = {
      'corner-0': [f, s], 'corner-1': [s, mul(f, -1)], 'corner-2': [mul(f, -1), mul(s, -1)], 'corner-3': [mul(s, -1), f],
    }[piece] as [Vec3, Vec3];
    return { t: a, turn: Math.atan2(dot(cross(b, a), m.n), dot(a, b)) };
  }

  private rim(u: number, v: number): SurfacePoint {
    const h = this.pattern.half, L = this.pattern.length, e = this.edgePlace(u), m = this.middle(e.f, e.s);
    const c = Math.cos(Math.PI * v), n = Math.sin(Math.PI * v), round = -1 / h;
    if (e.piece.startsWith('corner')) {
      const { t, turn } = this.corner(m, e.piece), a = e.t * turn, side = cross(m.n, t);
      const out = combine(Math.cos(a), side, Math.sin(a), t, 0, t), swing = combine(-Math.sin(a), side, Math.cos(a), t, 0, t);
      const normal = combine(c, m.n, n, out, 0, t);
      return {
        point: mad(m.point, normal, h), normal,
        du: mul(swing, (h * n * turn) / e.span), dv: combine(-Math.PI * h * n, m.n, Math.PI * h * c, out, 0, t), curvature: [round, round],
      };
    }
    // Every side runs along a line of the pattern, so the outline's derivatives are the surface's.
    const lengthwise = e.piece.startsWith('side'), rate = lengthwise ? (e.piece === 'side-0' ? L : -L) : e.piece === 'tip' ? -2 : 1;
    const d1 = mul(lengthwise ? m.s : m.f, rate), d2 = mul(lengthwise ? m.ss : m.ff, rate * rate), n1 = mul(lengthwise ? m.ns : m.nf, rate);
    const speed = len(d1), t = mul(d1, 1 / speed), bend = mul(reject(d2, t), 1 / (speed * speed));
    const out = cross(m.n, t), out1 = add(cross(n1, t), mul(cross(m.n, bend), speed));
    const normal = combine(c, m.n, n, out, 0, t), k = dot(bend, normal), along = k / (1 - h * k);
    return {
      point: mad(m.point, normal, h), normal,
      du: mul(add(d1, combine(h * c, n1, h * n, out1, 0, t)), 1 / e.span), dv: combine(-Math.PI * h * n, m.n, Math.PI * h * c, out, 0, t),
      curvature: along >= round ? [along, round] : [round, along],
    };
  }

  // ---- limits

  /** Where the solved shape is bent more tightly than its thickness allows, or its outline has an inward corner. */
  faults(): Issue[] {
    const h = this.pattern.half, L = this.pattern.length, found: Issue[] = [];
    let fill = 0, at: Vec3 = [0, 0, 0];
    for (let j = 0; j <= 3 * this.rows; j++) for (let i = -16; i <= 16; i++) {
      const m = this.middle(i / 16, (L * j) / (3 * this.rows));
      const [a, b] = principal(m.s, m.f, dot(m.ss, m.n), dot(m.fs, m.n), dot(m.ff, m.n)), k = h * Math.max(Math.abs(a), Math.abs(b));
      if (!(k <= fill)) { fill = k; at = m.point; }
    }
    if (!(fill < THICKNESS_FILL)) {
      found.push({
        code: 'too-thick-for-bend', parts: [this.part], at, observed: fill, limit: THICKNESS_FILL, unit: 'ratio',
        message: `'${this.part}' is too thick for its tightest curve: half its thickness fills ${fill.toFixed(2)} of the radius.`,
        hint: 'Make it thinner, curl it less, or give the closed bud a larger tip radius.',
      });
    }
    for (const [piece, f, s] of [['corner-0', 1, 0], ['corner-1', 1, L], ['corner-2', -1, L], ['corner-3', -1, 0]] as const) {
      const m = this.middle(f, s), { turn } = this.corner(m, piece);
      if (turn > 0) continue;
      found.push({ code: 'inward-corner', parts: [this.part], at: m.point, observed: (turn * 180) / Math.PI, limit: 0, unit: 'deg', message: `The outline of '${this.part}' turns inwards at a corner, where its edge cannot be closed.` });
    }
    return found;
  }

  // ---- mesh

  tessellate(edge: number): Mesh {
    checkEdge(this.part, edge);
    const [wide, long] = this.charts[0].restSize, count = (e: number): number => (4 * wide * long) / (e * e);
    checkTriangles(this.part, edge, count(edge));
    return buildFacing(edge, (e, turn) => this.mesh(e, turn), (e) => count(e) <= TRIANGLE_LIMIT) ?? noFacing(this.part, edge);
  }

  private mesh(edge: number, maxTurn: number): Mesh {
    const L = this.pattern.length, a = this.strip, half = this.pattern.half;
    const apart = (p: SurfacePoint, q: SurfacePoint) => Math.max(dist(p.point, q.point) / edge, angle(p.normal, q.normal) / maxTurn);
    const across = [-1, -0.5, 0, 0.5, 1], lengthwise = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.85, 0.93, 1];
    const rows = placeStations([0, a, L], 1, (p, q) => Math.max(...across.map((f) => apart(this.face(1, f, p), this.face(1, f, q)))));
    const cols = placeStations([-1, 0, 1], 2, (p, q) => Math.max(...lengthwise.map((t) => apart(this.face(1, p, L * t), this.face(1, q, L * t)))));
    const nr = rows.length, nc = cols.length, out = new PartBuilder(this.part, this.kind, this.charts);
    const faces = ([1, -1] as const).map((sign, chart) => rows.map((s) => cols.map((f) => out.vertex(chart, (1 - f) / 2, s === L ? 1 : s / L, this.face(sign, f, s)))));
    faces.forEach((g, back) => {
      const place = (p: number, q: number, r: number) => (back ? out.triangle(p, r, q) : out.triangle(p, q, r));
      for (let j = 0; j < nr - 1; j++) for (let m = 0; m < nc - 1; m++) {
        const p = g[j][m], q = g[j][m + 1], r = g[j + 1][m], s = g[j + 1][m + 1];
        // Diagonals lean towards the spine at the tip, so none lies along the outline there.
        if (cols[m] < 0) { place(p, r, s); place(p, s, q); } else { place(p, r, q); place(q, r, s); }
      }
    });

    // Once around the outline: rim address, and the grid place each stop stands on.
    const stops: { u: number; j: number; m: number }[] = [], turns = Math.max(2, Math.ceil(Math.PI / 2 / maxTurn));
    const middle = cols.indexOf(0), [baseOut, c0, side0, c1, tip, c2, side1, c3, baseIn] = this.pattern.rim;
    const run = (r: { from: number; to: number }, n: number, t: (i: number) => number, at: (i: number) => [number, number]) => {
      for (let i = 0; i < n; i++) { const [j, m] = at(i); stops.push({ u: i ? r.from + (r.to - r.from) * t(i) : r.from, j, m }); }
    };
    run(baseOut, nc - 1 - middle, (i) => cols[middle + i], (i) => [0, middle + i]);
    run(c0, turns, (i) => i / turns, () => [0, nc - 1]);
    run(side0, nr - 1, (i) => rows[i] / L, (i) => [i, nc - 1]);
    run(c1, turns, (i) => i / turns, () => [nr - 1, nc - 1]);
    run(tip, nc - 1, (i) => (1 - cols[nc - 1 - i]) / 2, (i) => [nr - 1, nc - 1 - i]);
    run(c2, turns, (i) => i / turns, () => [nr - 1, 0]);
    run(side1, nr - 1, (i) => 1 - rows[nr - 1 - i] / L, (i) => [nr - 1 - i, 0]);
    run(c3, turns, (i) => i / turns, () => [0, 0]);
    run(baseIn, middle, (i) => 1 + cols[i], (i) => [0, i]);
    stops.push({ u: 1, j: 0, m: middle });

    const last = stops.length - 1, high = Math.max(2, Math.ceil((Math.PI * half) / edge - 1e-6));
    let above: number[] = [];
    for (let i = 0; i <= high; i++) {
      const row: number[] = [], v = i / high;
      stops.forEach(({ u, j, m }, k) => {
        const weld = i === 0 ? faces[0][j][m] : i === high ? faces[1][j][m] : k === last ? row[0] : -1;
        row.push(out.vertex(2, u, v, this.rim(u, v), weld));
      });
      for (let k = 0; i > 0 && k < last; k++) {
        // Around a corner the bead starts and ends in one point.
        const pivot = stops[k].j === stops[k + 1].j && stops[k].m === stops[k + 1].m;
        if (!(pivot && i === 1)) out.triangle(above[k], above[k + 1], row[k + 1]);
        if (!(pivot && i === high)) out.triangle(above[k], row[k + 1], row[k]);
      }
      above = row;
    }
    return out.finish();
  }
}
