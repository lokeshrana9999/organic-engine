// A shape as the parts that press it leave it. The grid says roughly where each place goes. What then still stands inside a rigid
// part, or closer to it than it may, is laid against its surface, over so short a way that nothing turns inside out.
import { PressedCarrier } from '../press/carrier.ts';
import type { SweepCarrier } from '../../carriers/sweep.ts';
import type { Vec3 } from '../../contract/types.ts';
import { add, combine, dot, mad, mul, sub } from '../../math/vec.ts';
import type { Support } from '../strip/obstacle.ts';
import type { ControlGrid } from './grid.ts';

/** From this close on a surface is laid against what presses it, mm. In contact between 0 and a third of it is left over. */
export const LAID = 0.018;
/** Steps to see how a rigid part turns, and how the whole map bends, mm. */
const TURN = 0.05, BEND = 0.02;
/** Within this distance a rigid part is looked at closely, mm. */
const REACH = LAID + 0.1;

/** How far off a place ends up that stood `t` off, both less what is kept, and how that changes. It goes on smoothly at LAID. */
function laid(t: number): [number, number] {
  if (t >= LAID) return [t, 1];
  const s = (LAID - t) / LAID, d = 1 + s + s * s;
  return [LAID / d, (1 + 2 * s) / (d * d)];
}

/** A rigid part with how far off its surface the soft one is kept, mm. */
export interface Rigid { support: Support; off: number }

export function yielding(grid: ControlGrid, rigid: readonly Rigid[]) {
  /** Where a place goes, and where a few directions at it go. */
  const go = (p: Vec3, ways: readonly Vec3[], near: readonly Rigid[]): { point: Vec3; ways: Vec3[] } => {
    const { point: q, by } = grid.map(p);
    let point = q, out = ways.map((d): Vec3 => [by[0] * d[0] + by[1] * d[1] + by[2] * d[2], by[3] * d[0] + by[4] * d[1] + by[5] * d[2], by[6] * d[0] + by[7] * d[1] + by[8] * d[2]]);
    for (const { support, off } of near) {
      const t = support.clearance(point) - off;
      if (t >= LAID) continue;
      const [to, slope] = laid(t), at = point, n = support.foot(at).normal;
      out = out.map((d) => {
        const along = dot(d, n), size = Math.hypot(...d), e = size > 0 ? TURN / size : 0;
        // How the way out turns on the way along.
        const turn = e ? mul(sub(support.foot(mad(at, d, e)).normal, support.foot(mad(at, d, -e)).normal), 0.5 / e) : d;
        return add(d, combine((slope - 1) * along, n, to - t, turn, 0, n));
      });
      point = mad(at, n, to - t);
    }
    return { point, ways: out };
  };
  return (p: Vec3): { point: Vec3; carry(d: Vec3): Vec3; bent(d: Vec3, e: Vec3): Vec3 } => {
    // What is further off than this has no say here, nor a step to the side.
    let point: Vec3 | undefined;
    const from = grid.map(p).point, near = rigid.filter(({ support, off }) => support.clearance(from) - off < REACH);
    return {
      get point() { return (point ??= go(p, [], near).point); },
      carry: (d) => go(p, [d], near).ways[0],
      bent: (d, e) => { const size = Math.hypot(...e), h = size > 0 ? BEND / size : 0; return h ? mul(sub(go(mad(p, e, h), [d], near).ways[0], go(mad(p, e, -h), [d], near).ways[0]), 0.5 / h) : [0, 0, 0]; },
    };
  };
}

export class SoftCarrier extends PressedCarrier {
  constructor(plain: SweepCarrier, grid: ControlGrid, rigid: readonly Rigid[], /** How much longer the surface gets anywhere, as a share. */ wider: number) { super(plain, yielding(grid, rigid), wider); }
}
