// Tube: stems, branches, and later limbs, necks and tails.
//
// The route carries the tube's body. Each end is closed by a rounded cap that reaches past the
// route's end point: part of a sphere (stretched to the oval) that meets the taper without a crease.
import { compiledTube } from '../compiled/index.ts';
import type { Vec3 } from '../contract/types.ts';
import { Route } from '../math/curve.ts';
import { between, monotone, type Fn, type Jet } from '../math/interpolate.ts';
import { ArcTable } from '../math/quadrature.ts';
import { DEG } from '../math/vec.ts';
import { Reader, type Hold, type Made, type Profile } from './input.ts';
import { SweepCarrier, type Outline, type Section } from './sweep.ts';

export interface TubeSpec {
  part: string;
  /** Centreline through these points, mm. */
  points: readonly Vec3[];
  /** Radius in mm, across the frame's side direction. */
  radius: Profile;
  /** Radius along the frame's other direction, as a multiple of `radius`. Default 1 (round). */
  oval?: Profile;
  /** Turn of the oval about the centreline, degrees. Default 0. */
  twist?: Profile;
  /** Direction that u = 0 faces at the start. Default: a world axis well away from the centreline. */
  up?: Vec3;
  /** What stays put at the start. Default: 2% of the length, fading over the next 10%. */
  hold?: Hold;
}

/** A turn of more than this between neighbouring stations is a mistake, not a twist. */
const TWIST_LIMIT = 3600;

/** Rescale a profile written over 0..1 to run over 0..length. */
const stretch = (fn: Fn, length: number, k = 1): Fn => (s) => {
  const [y, y1, y2] = fn(s / length);
  return [y * k, (y1 * k) / length, (y2 * k) / (length * length)];
};
const hold0 = (j: Jet): Jet => [j[0], 0, 0];

export function makeTube(spec: TubeSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'points', 'radius', 'oval', 'twist', 'up', 'hold'])) return read.failed();
  const points = read.points('points', spec.points);
  const radius = read.profile('radius', spec.radius, { above: 0, unit: 'mm' });
  const oval = read.profile('oval', spec.oval ?? 1, { min: 0.1, max: 10, unit: 'ratio' });
  const twist = read.profile('twist', spec.twist ?? 0, { min: -TWIST_LIMIT, max: TWIST_LIMIT, unit: 'deg' });
  const up = spec.up === undefined ? undefined : read.direction('up', spec.up);
  const givenHold = spec.hold === undefined ? undefined : read.hold(spec.hold, { length: 0, fade: 1 });
  if (read.issues.length) return read.failed();
  if (up) {
    read.notParallel('the start of the centreline', new Route(points).at(0).tangent, 'up', up);
    if (read.issues.length) return read.failed();
  }

  const route = new Route(points, up), L = route.length;
  if (!(route.slowest > 0.02)) {
    read.refuse('centreline-cusp', `The centreline of '${read.part}' almost stops and turns back on itself, so it has no usable direction there.`,
      { observed: route.slowest, limit: 0.02, unit: 'ratio', hint: 'Space the points more evenly, or move the one that doubles back.' });
    return read.failed('infeasible');
  }

  // Oval and twist are level at both ends, so the caps can continue them without a crease.
  const r = stretch(monotone(radius.x, radius.y, 'free'), L);
  const o = stretch(monotone(oval.x, oval.y, 'zero'), L);
  const roll = stretch(monotone(twist.x, twist.y, 'zero'), L, DEG);
  const section = (s: number, capped: boolean): Section => {
    const inside = Math.min(Math.max(s, 0), L), a = r(inside), k = o(inside), t = roll(inside);
    // At s = 0 and s = L themselves the body still tapers; only a cap holds the end's section.
    if (capped) return { a: hold0(a), b: [a[0] * k[0], 0, 0], roll: hold0(t) };
    return { a, b: [a[0] * k[0], a[1] * k[0] + a[0] * k[1], a[2] * k[0] + 2 * a[1] * k[1] + a[0] * k[2]], roll: t };
  };

  // The body is measured along its flank, not its axis, so v runs at one speed across the caps too.
  const stops = new Set<number>([0, 1]);
  for (const t of radius.x) stops.add(t);
  for (let i = 1; i < 64; i++) stops.add(i / 64);
  const flank = new ArcTable([...stops].sort((p, q) => p - q).map((t) => t * L), (s) => Math.hypot(1, r(s)[1]));

  const cap = (s: number, slopeOut: number) => {
    const ring = r(s)[0], sphere = ring * Math.hypot(1, slopeOut);
    return { ring, sphere, reach: Math.atan2(1, -slopeOut) * sphere, shift: ring * slopeOut };
  };
  // slopeOut: how fast the radius grows towards the outside of that end.
  const start = cap(0, -r(0)[1]), end = cap(L, r(L)[1]);
  const total = start.reach + flank.total + end.reach;

  const outline = (v: number): Outline => {
    const d = v * total;
    if (d < start.reach) {
      const g = d / start.sphere, c = Math.cos(g), n = Math.sin(g), R = start.sphere;
      return {
        s: [-start.shift - R * c, n * total, (c / R) * total * total],
        f: [(R * n) / start.ring, (c / start.ring) * total, (-n / (R * start.ring)) * total * total],
        ratio: (start.ring / R) * total, capped: true,
      };
    }
    const left = total - d;
    if (left < end.reach) {
      const g = left / end.sphere, c = Math.cos(g), n = Math.sin(g), R = end.sphere;
      return {
        s: [L + end.shift + R * c, n * total, (-c / R) * total * total],
        f: [(R * n) / end.ring, (-c / end.ring) * total, (-n / (R * end.ring)) * total * total],
        ratio: (end.ring / R) * total, capped: true,
      };
    }
    const s = flank.invert(Math.min(d - start.reach, flank.total)), [, r1, r2] = r(s), e = 1 / Math.hypot(1, r1);
    return { s: [s, e * total, -r1 * r2 * e ** 4 * total * total], f: [1, 0, 0], ratio: e * total };
  };

  const round = oval.y.every((k) => k === 1) && twist.y.every((t) => t === 0);
  const carrier = new SweepCarrier({
    part: read.part, kind: 'tube', route, section, outline, compiled: round ? compiledTube({ points, up: up ?? route.at(0).side, radius }) : undefined,
    breaks: [0, start.reach / total, 1 - end.reach / total, 1],
    stations: [...route.stations, ...[radius, oval, twist].flatMap((p) => between(p.x, 16).map((t) => t * L))]
      .map((s) => Math.min(1, (start.reach + flank.upTo(Math.min(s, L))) / total)),
    hold: givenHold ?? { length: 0.02 * L, fade: 0.1 * L },
  });
  const faults = carrier.faults();
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
