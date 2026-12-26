// Typed access to the vendored continuous triangle-pair test (vendor/study/gasket/inspect).
// Its certificates are exact signs of polynomials in time, with a rounding bound and a
// BigInt fallback, so 'clear' is a proof for every instant and not a sample. Only its pair
// solver and moving bounding volumes are used: inspectInterval's own policy is for seals,
// where a declared pair may touch but never overlap, which is stricter than D31.

import { MovingBvh as VendorBvh, commonDirections as vendorDirections } from '../../vendor/study/gasket/inspect/ccd-bvh.js';
import { MotionKernel } from '../../vendor/study/gasket/inspect/ccd-kernel.js';
import { PairSolver as VendorSolver } from '../../vendor/study/gasket/inspect/ccd-pair.js';
import type { Point } from './interval-body.ts';

export interface Segment {
  a: number;
  b: number;
  state: 'crossing' | 'invalid-coincidence' | 'unresolved' | 'allowed-contact';
  code: string;
  first: number | null;
  last: number | null;
  feature: number | null;
}
interface Solved { segments: Segment[]; vertices: number[] }

interface Solver {
  i: number;
  j: number;
  budget: number;
  guesses: number;
  pieces: unknown[];
  setup(i: number, j: number): boolean;
  constantPair(): Solved;
  clearOver(a: number, b: number): boolean;
  refine(a: number, b: number, cert: null): void;
  assemble(): Solved | null;
  at(u: number): { s: string };
  gapAt(u: number): { gap: number };
  witness(s: Segment, vertices: number[]): { point: Point };
}
type Direction = [number, number, number];
interface Bvh { forEachPair(margin: number, visit: (i: number, j: number) => void): number }

export const commonDirections = vendorDirections as unknown as (p0: Float64Array, p1: Float64Array, indices: Uint32Array) => Direction[];
export const MovingBvh = VendorBvh as unknown as new (p0: Float64Array, p1: Float64Array, indices: Uint32Array, directions: Direction[]) => Bvh;
const PairSolver = VendorSolver as unknown as new (context: object) => Solver;

/** Splits one pair may use before the vendored solver gives up and answers 'unresolved'. */
const PAIR_BUDGET = 4000;
/** Times handed to the solver lie on this grid, well inside its 40 fractional bits. */
const TIME_GRID = 2 ** 20;

/** The smallest grid time later than u, at most 1. */
export const after = (u: number): number => Math.min(1, (Math.floor(u * TIME_GRID) + 1) / TIME_GRID);
/** The latest grid time not later than u. */
export const before = (u: number): number => Math.floor(u * TIME_GRID) / TIME_GRID;
export const onGrid = (u: number): number => Math.round(u * TIME_GRID) / TIME_GRID;

/** Below this distance (mm) the solver does not tell apart from touching. */
export function floorOf(p0: Float64Array, p1: Float64Array): number {
  let extent = 0;
  for (const p of [p0, p1]) for (let i = 0; i < p.length; i++) extent = Math.max(extent, Math.abs(p[i]));
  return 64 * 2 ** -52 * extent;
}

export class PairTimeline {
  readonly solver: Solver;
  /** Time pieces examined, a measure of work that does not depend on the machine. */
  pieces = 0;

  constructor(p0: Float64Array, p1: Float64Array, indices: Uint32Array, directions: Direction[], edgeTriangles: (v: number, w: number) => number[]) {
    const kernel = new MotionKernel();
    let extent = 0, tiny = Infinity;
    for (const p of [p0, p1]) for (let i = 0; i < p.length; i++) {
      const x = Math.abs(p[i]);
      if (x > extent) extent = x;
      if (x !== 0 && x < tiny) tiny = x;
    }
    kernel.filterSafe = tiny > 1e-60 && extent < 1e60; // else products could underflow and every sign goes exact
    this.solver = new PairSolver({
      kernel, positions0: p0, positions1: p1, indices, directions, floor: floorOf(p0, p1), band: 0, bandCode: 'none',
      rule: () => ({ allowed: false, hinge: false }), edgeTriangles,
    });
  }

  /** Everything on [0, end] that is not certified clear, or null when all of it is. */
  solve(i: number, j: number, end: number): Solved | null {
    const s = this.solver;
    this.pieces++;
    if (!s.setup(i, j)) return s.constantPair();
    if (s.clearOver(0, end)) return null;
    s.budget = PAIR_BUDGET;
    s.guesses = 6;
    s.refine(0, end, null);
    this.pieces += s.pieces.length;
    return s.assemble();
  }

  /** How far the pair must be moved apart at time u, mm. 0 unless the crossing is certain. */
  depthAt(i: number, j: number, u: number): number {
    const s = this.solver;
    if (!s.setup(i, j) || s.at(u).s !== 'cross') return 0;
    return Math.max(0, -s.gapAt(u).gap);
  }

  pointOf(i: number, j: number, segment: Segment, vertices: number[]): Point {
    this.solver.i = i; this.solver.j = j;
    return this.solver.witness(segment, vertices).point;
  }
}
