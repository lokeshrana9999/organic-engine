// Where parts sit: the frame a part grows in, and a carrier moved, turned and resized as a whole.
import type { Carrier, Chart, FineZone, Mesh, RestShape, SurfacePoint, Vec2, Vec3 } from '../contract/types.ts';
import { IssueError } from '../carriers/index.ts';
import { scaled } from '../math/jet.ts';
import { DEG, add, combine, cross, dist, dot, leastAligned, len, mad, mul, reject, sub, unit } from '../math/vec.ts';

/** A right-handed frame on a parent: `along` is the way it grows, `out` points away from its middle. */
export interface Frame {
  /** On the parent's middle line. */
  origin: Vec3;
  along: Vec3;
  out: Vec3;
  side: Vec3;
  /** From the middle line to the surface, along `out`. 0 at the tip and without a parent. */
  depth: number;
  /** Rough radius of the parent there, also at its tip. Infinity without a parent. */
  girth: number;
}

export function frameAt(position: Vec3, direction: Vec3): Frame {
  const along = unit(direction), out = unit(reject(leastAligned(along), along));
  return { origin: position, along, out, side: cross(along, out), depth: 0, girth: Infinity };
}

const middle = (c: Carrier, v: number): Vec3 => {
  const id = c.charts[0].id, p = [0, 0.25, 0.5, 0.75].map((u) => c.evaluate(id, u, v).point);
  return mul(p.reduce(add), 1 / 4);
};

/** The frame at a place on a swept part. At the tip the frame points straight on. */
export function frameOn(parent: Carrier, at: number, around: number, aside = 0): Frame {
  const u = ((around / 360) % 1 + 1) % 1, id = parent.charts[0].id, tip = at > 1 - 1e-6, foot = at < 1e-6;
  // Close to an end the rings shrink to a point, so the direction is read a little further in.
  const v = Math.min(0.97, Math.max(0.03, at)), a = middle(parent, v - 0.01), b = middle(parent, v + 0.01);
  const along = unit(sub(b, a)), here = tip || foot ? parent.evaluate(id, 0, tip ? 1 : 0).point : middle(parent, at);
  const spoke = reject(sub(parent.evaluate(id, u, v).point, middle(parent, v)), along), out = unit(spoke);
  const way = foot ? mul(along, -1) : along;
  const frame: Frame = { origin: here, along: way, out, side: cross(way, out), depth: tip || foot ? 0 : len(reject(sub(parent.evaluate(id, u, at).point, here), along)), girth: len(reject(sub(parent.evaluate(id, u, Math.min(0.9, Math.max(0.1, at))).point, middle(parent, Math.min(0.9, Math.max(0.1, at)))), along)) };
  if (!aside || tip || foot) return frame;
  // Moved to the side, the way out is the far crossing of a straight line with the section there.
  const ring = Array.from({ length: 129 }, (_, i) => { const p = reject(sub(parent.evaluate(id, (i % 128) / 128, at).point, here), along); return { out: dot(p, out), side: dot(p, frame.side) - aside }; });
  let depth = -Infinity, reach = 0;
  for (let i = 0; i < 128; i++) {
    const [a1, b1] = [ring[i], ring[i + 1]];
    reach = Math.max(reach, Math.sign(aside) * (a1.side + aside));
    if ((a1.side > 0) !== (b1.side > 0)) depth = Math.max(depth, a1.out + ((b1.out - a1.out) * a1.side) / (a1.side - b1.side));
  }
  if (!(depth > 0)) throw new IssueError({ code: 'beside-the-part', message: `A shift of ${aside} mm to the side misses '${parent.part}', which reaches ${reach.toFixed(1)} mm there.`, parts: [parent.part], observed: Math.abs(aside), limit: reach, unit: 'mm' });
  return { ...frame, origin: mad(here, frame.side, aside), depth };
}

/** The direction at an angle away from the way the parent grows, and the one square to it, on the side of growth. */
export function heading(f: Frame, angle: number): { ahead: Vec3; above: Vec3 } {
  const c = Math.cos(angle * DEG), s = Math.sin(angle * DEG);
  return { ahead: combine(c, f.along, s, f.out, 0, f.side), above: combine(s, f.along, -c, f.out, 0, f.side) };
}

export interface Placement { origin: Vec3; x: Vec3; y: Vec3; z: Vec3; scale: number }

/** A shape at rest under a new name and resized evenly. */
export const restScaled = (inner: RestShape, part: string, k: number): RestShape => ({
  ...inner, part, length: inner.length * k, wide: inner.wide * k, at: (chart, u, v) => {
    const p = inner.at(chart, u, v);
    return { get along() { return p.along; }, get across() { return inner.sheet ? scaled(p.across, k) : p.across; }, get edge() { return scaled(p.edge, k); } };
  },
});

/** A carrier under a new name, moved as a rigid whole and resized evenly. Addresses stay the same. */
export class Placed implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: readonly Chart[];
  private readonly inner: Carrier;
  private readonly at: Placement;

  constructor(part: string, inner: Carrier, at: Placement) {
    this.part = part;
    this.kind = inner.kind;
    this.inner = inner;
    this.at = at;
    this.charts = inner.charts.map((c) => ({ ...c, restSize: [c.restSize[0] * at.scale, c.restSize[1] * at.scale] as const }));
  }

  private turn(d: Vec3): Vec3 { return combine(d[0], this.at.x, d[1], this.at.y, d[2], this.at.z); }
  private move(p: Vec3): Vec3 { return mad(this.at.origin, this.turn(p), this.at.scale); }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const s = this.inner.evaluate(chart, u, v), k = this.at.scale;
    return { point: this.move(s.point), normal: this.turn(s.normal), du: mul(this.turn(s.du), k), dv: mul(this.turn(s.dv), k), curvature: [s.curvature[0] / k, s.curvature[1] / k] as Vec2 };
  }

  held(chart: string, u: number, v: number): number { return this.inner.held(chart, u, v); }

  get rest(): RestShape | undefined { return this.inner.rest && restScaled(this.inner.rest, this.part, this.at.scale); }

  private back(p: Vec3): Vec3 {
    const d = mul(sub(p, this.at.origin), 1 / this.at.scale);
    return [dot(d, this.at.x), dot(d, this.at.y), dot(d, this.at.z)];
  }

  tessellate(edge: number, fine: readonly FineZone[] = []): Mesh {
    const k = this.at.scale, m = this.inner.tessellate(edge / k, fine.map((z) => ({ at: this.back(z.at), reach: z.reach / k, edge: z.edge / k }))), positions = new Float64Array(m.positions.length), surfaceNormals = new Float64Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      positions.set(this.move([m.positions[i], m.positions[i + 1], m.positions[i + 2]]), i);
      surfaceNormals.set(this.turn([m.surfaceNormals[i], m.surfaceNormals[i + 1], m.surfaceNormals[i + 2]]), i);
    }
    return { ...m, parts: m.parts.map((p) => ({ ...p, name: this.part, charts: this.charts })), positions, surfaceNormals, bend: m.bend.map((b) => b / this.at.scale) };
  }
}

/** Mean distance of a closed line from its middle: the local radius of a join, as the checker reads it (deferred file, row 4). */
export function meanRadius(loop: readonly Vec3[]): number {
  let total = 0, centre: Vec3 = [0, 0, 0];
  const step = loop.map((p, i) => dist(p, loop[(i + 1) % loop.length]));
  loop.forEach((p, i) => { centre = mad(centre, add(p, loop[(i + 1) % loop.length]), step[i] / 2); total += step[i]; });
  centre = mul(centre, 1 / total);
  return loop.reduce((s, p, i) => s + (step[i] * (dist(p, centre) + dist(loop[(i + 1) % loop.length], centre))) / 2, 0) / total;
}
