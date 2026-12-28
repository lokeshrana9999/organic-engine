// A hole that stops inside a part: how much of the part is left behind its floor, and whether its wall has room for what is
// rounded at both ends of it.
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Carrier, Issue, Mesh, Vec3 } from '../contract/types.ts';
import { cross, dist, dot, mad, mul, sub, unit } from '../math/vec.ts';

/** What the shape of a pocket says about itself, so that another depth can be tried. */
export interface Pocket {
  /** Where its axis meets the surface, and the way in. Unit. */
  at: Vec3;
  way: Vec3;
  depth: number;
  /** Least distance from its middle to its outline, mm. */
  narrow: number;
  /** Height of its end below the straight or shaped wall, for a depth: the radius between wall and floor, or a cone, mm. */
  floor(depth: number): number;
  made(depth: number): Carrier | undefined;
  /** Its middle: from just above the surface to just before its deepest place. The first stretch lies above its edge. */
  line: readonly Vec3[];
  /** One that widens, bends or keeps a wall of its own size. */
  shaped?: Shaped;
}
export interface Shaped {
  /** The address along it where its middle meets the surface, and the way in at its floor. */
  mouth: number;
  inwards: Vec3;
  /** Wall that has to be left everywhere, mm, and the sine of the angle at which it goes in. */
  least: number;
  steep: number;
  /** How far in along its middle an address on its wall lies, mm. */
  inAt(v: number): number;
}

/** What has to be left behind the floor: this share of the thickness there, and this many mm. */
const LEFT = 0.1;
export const LEAST = 0.05;
/** Straight wall there has to be above the lower rounding, for the upper one to lie on: shares of that rounding and of the least half width. A tighter rim than that takes triangles without end. */
const WALL = 0.2, RIM = 0.03;
/** How close the greatest depth is found, mm. */
const CLOSE = 0.001;
const AROUND = 32, OVER = 6, ALONG = 32;
/** Less wall than this share of the way to the rim is thin, however near that is. */
const WEDGE = 0.25;
/** mm. */
const HAIR = 1e-5;

export interface Depths { least(wall: number): number; greatest(): number; /** Whether it may be this deep. */ fits(depth: number): boolean; /** The least wall beside it, and where. Nothing is said about places near the surface, which the mouth itself is close to. */ beside(): { mm: number; at: Vec3 } | undefined; /** How far the edge of the pocket lies under its middle, mm. */ sag: number }

export function depthsOf(p: Pocket, mesh: Mesh): Depths {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float64Array.from(mesh.positions), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(mesh.indices), 1));
  const bvh = new MeshBVH(geometry);
  const corner = (v: number): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
  const ahead = (from: Vec3, way: Vec3): number | undefined => {
    const hit = bvh.raycastFirst(new Ray(new Vector3(...from), new Vector3(...way)), 2);
    if (!hit?.face) return undefined;
    const [a, b, c] = [hit.face.a, hit.face.b, hit.face.c].map(corner);
    return dot(cross(sub(b, a), sub(c, a)), way) > 0 ? hit.distance : undefined;
  };
  /** Way to the surface from a place inside; nothing from outside. A ray that runs exactly along an edge may slip through between two triangles, so it is tried again a hair beside. */
  const out = (from: Vec3, way: Vec3): number | undefined => { const aside = unit(cross(way, Math.abs(way[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0])); return ahead(from, way) ?? ahead(mad(from, aside, HAIR), way) ?? ahead(mad(from, aside, -HAIR), way); };
  const back = mul(p.way, -1);
  let sag = 0;
  const wall = p.made(p.depth);
  if (wall) for (let i = 0; i < AROUND; i++) {
    const { id, floor = 0 } = wall.charts[0], from = wall.evaluate(id, i / AROUND, p.shaped?.mouth ?? (1 + floor) / 2).point, foot = mad(from, p.way, -2 * p.depth - dist(from, p.at)), hit = bvh.raycastFirst(new Ray(new Vector3(...foot), new Vector3(...p.way)), 2);
    if (hit) sag = Math.max(sag, dot(sub([hit.point.x, hit.point.y, hit.point.z], p.at), p.way));
  }
  const least0 = p.shaped?.least ?? LEAST;
  const fits = (depth: number): boolean => {
    const c = p.made(depth), way = p.shaped?.inwards ?? p.way;
    if (!c) return false;
    const { id, floor = 0 } = c.charts[0];
    for (let j = 0; j <= OVER; j++) for (let i = 0; i < (j ? AROUND : 1); i++) {
      const s = c.evaluate(id, i / AROUND, (floor * j) / OVER), behind = out(s.point, way), over = out(s.point, back), beside = out(s.point, mul(s.normal, -1));
      if (behind === undefined || over === undefined || beside === undefined || (!p.shaped && beside < LEAST) || behind < Math.max(least0, LEFT * (behind + over))) return false;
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
  const beside = (): { mm: number; at: Vec3 } | undefined => {
    const { shaped } = p, c = shaped && wall;
    if (!c || !shaped) return undefined;
    const { id } = c.charts[0], best = { mm: Infinity, at: p.at };
    for (let j = 0; j <= ALONG; j++) for (let i = 0; i < AROUND; i++) {
      const v = (shaped.mouth * j) / ALONG;
      const s = c.evaluate(id, i / AROUND, v), inside = out(s.point, mul(s.normal, -1)) !== undefined, near = inside ? bvh.closestPointToPoint(new Vector3(...s.point))?.distance ?? 0 : 0;
      // Close to its rim any wall runs out to nothing between two faces that meet there. That is no wall that is too thin.
      const rim = Math.max(out(s.point, back) ?? 0, shaped.inAt(v) - sag) * shaped.steep;
      if (inside ? rim < 2 * shaped.least && near > WEDGE * rim : shaped.inAt(v) <= sag + 0.02 * p.depth) continue;
      if (near < best.mm) Object.assign(best, { mm: near, at: s.point });
    }
    return best.mm < Infinity ? best : undefined;
  };
  return { least, greatest, fits, beside, sag };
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
  if (d.fits(p.depth)) {
    const near = d.beside(), least0 = p.shaped?.least ?? 0;
    return !near || near.mm >= least0 ? undefined : {
      code: 'pocket-near-side', message: `${near.mm > 0 ? `Only ${Number(near.mm.toPrecision(3))} mm of '${on}' would be left beside the pocket '${name}'` : `The pocket '${name}' comes out of '${on}' at its side`}, and ${p.shaped?.least === LEAST ? 'at least' : '`least` asks for'} ${least0} mm.`,
      parts: [name, on], at: near.at, observed: near.mm, limit: least0, unit: 'mm', hint: 'Make it narrower or less deep there, bend it away, or move it further in.',
    };
  }
  const most = d.greatest();
  return {
    code: 'pocket-too-deep', message: `A depth of ${p.depth} mm is too much: too little of '${on}' would be left behind the floor of the pocket '${name}'. ${most > 0 ? `It can be ${most.toFixed(3)} mm deep at most` : 'No depth fits here'}, so that a tenth of the thickness is left there and at least ${p.shaped?.least ?? LEAST} mm.`,
    parts: [name, on], at: p.at, observed: p.depth, limit: most, unit: 'mm', hint: 'Make it less deep, or leave out `depth` to go through.',
  };
}
