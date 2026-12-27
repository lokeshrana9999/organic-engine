// A hole that stops inside a part: how much of the part is left behind its floor, and whether its wall has room for what is
// rounded at both ends of it.
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Carrier, Issue, Mesh, Vec3 } from '../contract/types.ts';
import { cross, dist, dot, mad, mul, sub } from '../math/vec.ts';

/** What the shape of a pocket says about itself, so that another depth can be tried. */
export interface Pocket {
  /** Where its axis meets the surface, and the way in. Unit. */
  at: Vec3;
  way: Vec3;
  depth: number;
  /** Least distance from its middle to its outline, mm. */
  narrow: number;
  /** Radius between wall and floor that comes with a depth, mm. */
  floor(depth: number): number;
  made(depth: number): Carrier | undefined;
}

/** What has to be left behind the floor: this share of the thickness there, and this many mm. */
const LEFT = 0.1, LEAST = 0.05;
/** Straight wall there has to be above the lower rounding, for the upper one to lie on: shares of that rounding and of the least half width. A tighter rim than that takes triangles without end. */
const WALL = 0.2, RIM = 0.03;
/** How close the greatest depth is found, mm. */
const CLOSE = 0.001;
const AROUND = 32, OVER = 6;

export interface Depths { least(wall: number): number; greatest(): number; /** Whether it may be this deep. */ fits(depth: number): boolean; /** How far the edge of the pocket lies under its middle, mm. */ sag: number }

export function depthsOf(p: Pocket, mesh: Mesh): Depths {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float64Array.from(mesh.positions), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(mesh.indices), 1));
  const bvh = new MeshBVH(geometry);
  const corner = (v: number): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
  /** Way to the surface from a place inside; nothing from outside. */
  const out = (from: Vec3, way: Vec3): number | undefined => {
    const hit = bvh.raycastFirst(new Ray(new Vector3(...from), new Vector3(...way)), 2);
    if (!hit?.face) return undefined;
    const [a, b, c] = [hit.face.a, hit.face.b, hit.face.c].map(corner);
    return dot(cross(sub(b, a), sub(c, a)), way) > 0 ? hit.distance : undefined;
  };
  const back = mul(p.way, -1);
  let sag = 0;
  const wall = p.made(p.depth);
  if (wall) for (let i = 0; i < AROUND; i++) {
    const { id, floor = 0 } = wall.charts[0], from = wall.evaluate(id, i / AROUND, (1 + floor) / 2).point, foot = mad(from, p.way, -2 * p.depth - dist(from, p.at)), hit = bvh.raycastFirst(new Ray(new Vector3(...foot), new Vector3(...p.way)), 2);
    if (hit) sag = Math.max(sag, dot(sub([hit.point.x, hit.point.y, hit.point.z], p.at), p.way));
  }
  const fits = (depth: number): boolean => {
    const c = p.made(depth);
    if (!c) return false;
    const { id, floor = 0 } = c.charts[0];
    for (let j = 0; j <= OVER; j++) for (let i = 0; i < (j ? AROUND : 1); i++) {
      const s = c.evaluate(id, i / AROUND, (floor * j) / OVER), behind = out(s.point, p.way), over = out(s.point, back), beside = out(s.point, mul(s.normal, -1));
      if (behind === undefined || over === undefined || beside === undefined || beside < LEAST || behind < Math.max(LEAST, LEFT * (behind + over))) return false;
    }
    return true;
  };
  const least = (straight: number): number => {
    let low = sag, high = sag + straight + p.floor(Infinity) + CLOSE;
    while (high - low > CLOSE / 100) { const d = (low + high) / 2; if (d - p.floor(d) - sag >= straight) high = d; else low = d; }
    return Number((Math.ceil(high / CLOSE - 0.05) * CLOSE).toFixed(6));
  };
  const greatest = (): number => {
    // Where it runs out of the part on its way in, it is too deep whatever comes behind that.
    let low = 0, high = Math.max(p.depth, (out(mad(p.at, p.way, LEAST), p.way) ?? 0) + LEAST);
    const from = least(0);
    if (fits(from)) low = from;
    while (high - low > CLOSE / 4) { const d = (low + high) / 2; if (fits(d)) low = d; else high = d; }
    return Number((Math.floor(low / CLOSE) * CLOSE).toFixed(6));
  };
  return { least, greatest, fits, sag };
}

/** Straight wall between the two roundings of a pocket of this depth, where it is shortest. */
export const wallOf = (p: Pocket, { sag }: Depths): number => p.depth - p.floor(p.depth) - sag;

export const tooShallow = (p: Pocket, name: string, on: string, least: number): Issue => ({
  code: 'pocket-too-shallow', message: `A depth of ${p.depth} mm has no room for both roundings of the pocket '${name}' in '${on}', at its rim and at its floor: it takes at least ${least.toFixed(3)} mm.`,
  parts: [name, on], at: p.at, observed: p.depth, limit: least, unit: 'mm', hint: 'Make it deeper, or ask for less with `round`, for the rim, or `floor`.',
});

/** Why a pocket of this depth cannot be, by itself. */
export function pocketIssue(p: Pocket, d: Depths, name: string, on: string): Issue | undefined {
  const floor = p.floor(p.depth), straight = Math.max(LEAST, WALL * floor, RIM * p.narrow);
  if (wallOf(p, d) < straight - CLOSE / 10) return tooShallow(p, name, on, d.least(straight));
  if (d.fits(p.depth)) return undefined;
  const most = d.greatest();
  return {
    code: 'pocket-too-deep', message: `A depth of ${p.depth} mm is too much: too little of '${on}' would be left behind the floor of the pocket '${name}'. ${most > 0 ? `It can be ${most.toFixed(3)} mm deep at most` : 'No depth fits here'}, so that a tenth of the thickness is left there and at least ${LEAST} mm.`,
    parts: [name, on], at: p.at, observed: p.depth, limit: most, unit: 'mm', hint: 'Make it less deep, or leave out `depth` to go through.',
  };
}
