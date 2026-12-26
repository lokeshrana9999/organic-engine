// What a leaf is asked to do. Adapted from vendor/study/leaf/core/schema.js: the same fields, defaults
// and ranges, in the engine's frame. The support is no longer described here, it is an Obstacle, and
// the pose without a support is left out: a leaf that touches nothing is a sheet carrier.
// Out-of-range values are reported, never clamped.
import type { Refusal, Vec3 } from 'file:///E:/projects/personal/engine/src/contract/types.ts';
import { Reader, type Range } from 'file:///E:/projects/personal/engine/src/carriers/input.ts';
import { SECTION_STEPS } from './blade.ts';

export interface LeafSpec {
  part: string;
  /** Flat outline in mm. `pinned` is the length at the root that stays straight. */
  blade?: Partial<Blade>;
  /** Where the root sits. `direction` runs towards the tip; the front faces `facing`. */
  base: {
    position: Vec3;
    direction: Vec3;
    facing: Vec3;
    /** False lets the root turn to meet the support in a straight line. Default true. */
    locked?: boolean;
  };
  /** Degrees, except looseTip in mm. Bends and curls go towards the front. */
  controls?: Partial<Controls>;
  route?: Partial<RouteSpec>;
  response?: Partial<Response>;
  limits?: Partial<Limits>;
  sampling?: Partial<Sampling>;
}

export interface Blade {
  profile: 'leaf' | 'strip';
  length: number;
  maxWidth: number;
  rootWidth: number;
  tipWidth: number;
  widestAt: number;
  thickness: number;
  pinned: number;
}

export interface Controls {
  rootBend: number;
  middleBend: number;
  tipBend: number;
  roll: number;
  curlLeft: number;
  curlRight: number;
  cup: number;
  looseTip: number;
}

export interface RouteSpec {
  /** The side of the leaf that lies on the support. */
  face: 'back' | 'front';
  /** How far to go round the support, degrees. */
  wrap: number;
  minExit: number;
  approachWindow: number;
}

export interface Response {
  /** 'lift': the support pushes a margin clear. 'rigid': a margin that hits is a conflict. */
  margins: 'lift' | 'rigid';
  maxLift: number;
  /** 'relax': cup and curl open out where a bend would overstretch them. 'hold': keep them and report. */
  strain: 'relax' | 'hold';
}

export interface Limits {
  maxStretch: number;
  minBendRadius: number;
  penetration: number;
  contactGap: number;
}

/** Fineness of the solved shape itself, not of any mesh of it. */
export interface Sampling {
  stations: number;
  across: number;
}

/** A spec with every value filled in and checked. */
export interface Leaf {
  part: string;
  blade: Blade;
  base: { position: Vec3; direction: Vec3; facing: Vec3; locked: boolean };
  controls: Controls;
  route: RouteSpec;
  response: Response;
  limits: Limits;
  sampling: Sampling;
}

type Numbers<T> = { [K in keyof T as T[K] extends number ? K : never]: readonly [fallback: number, min: number, max: number, unit: Range['unit']] };

const BLADE: Numbers<Blade> = {
  length: [160, 40, 400, 'mm'], maxWidth: [24, 1, 60, 'mm'], rootWidth: [7, 0.5, 60, 'mm'], tipWidth: [1, 0.3, 60, 'mm'],
  widestAt: [0.42, 0.1, 0.9, 'ratio'], thickness: [0.6, 0.05, 3, 'mm'], pinned: [6, 1, 30, 'mm'],
};
const CONTROLS: Numbers<Controls> = {
  rootBend: [0, -180, 180, 'deg'], middleBend: [0, -270, 270, 'deg'], tipBend: [0, -270, 270, 'deg'], roll: [0, -180, 180, 'deg'],
  curlLeft: [0, -150, 150, 'deg'], curlRight: [0, -150, 150, 'deg'], cup: [14, -90, 90, 'deg'], looseTip: [30, 0, 90, 'mm'],
};
const ROUTE: Numbers<RouteSpec> = { wrap: [120, 0, 270, 'deg'], minExit: [0, 0, 100, 'mm'], approachWindow: [14, 4, 60, 'mm'] };
const RESPONSE: Numbers<Response> = { maxLift: [150, 0, 180, 'deg'] };
const LIMITS: Numbers<Limits> = {
  maxStretch: [0.12, 0, 1, 'ratio'], minBendRadius: [4, 0.5, 100, 'mm'], penetration: [0.02, 0, 1, 'mm'], contactGap: [0.05, 0, 1, 'mm'],
};
const SAMPLING: Numbers<Sampling> = { stations: [320, 20, 1000, 'count'], across: [12, 2, 12, 'count'] };

export function readLeaf(spec: LeafSpec): { leaf: Leaf } | Refusal {
  const read = new Reader(spec?.part), failed = (): Refusal => ({ status: 'invalid-input', issues: read.issues });
  if (!read.fields(spec, ['part', 'blade', 'base', 'controls', 'route', 'response', 'limits', 'sampling'])) return failed();

  const group = <T extends object>(name: string, given: Partial<T> | undefined, numbers: Numbers<T>, words: Record<string, readonly string[]> = {}): T => {
    const out: Record<string, unknown> = {}, from = (given ?? {}) as Record<string, unknown>;
    if (!read.fields(from, [...Object.keys(numbers), ...Object.keys(words)], name)) return out as T;
    for (const [key, [fallback, min, max, unit]] of Object.entries(numbers as Record<string, readonly [number, number, number, Range['unit']]>)) {
      out[key] = read.number(`${name}.${key}`, from[key] ?? fallback, { min, max, unit });
    }
    for (const [key, list] of Object.entries(words)) {
      out[key] = from[key] ?? list[0];
      if (!list.includes(out[key] as string)) read.refuse('unknown-choice', `${name}.${key} must be one of ${list.join(', ')}.`);
    }
    return out as T;
  };
  const blade = group<Blade>('blade', spec.blade, BLADE, { profile: ['leaf', 'strip'] });
  const controls = group<Controls>('controls', spec.controls, CONTROLS);
  const route = group<RouteSpec>('route', spec.route, ROUTE, { face: ['back', 'front'] });
  const response = group<Response>('response', spec.response, RESPONSE, { margins: ['lift', 'rigid'], strain: ['relax', 'hold'] });
  const limits = group<Limits>('limits', spec.limits, LIMITS);
  const sampling = group<Sampling>('sampling', spec.sampling, SAMPLING);

  read.fields(spec.base, ['position', 'direction', 'facing', 'locked'], 'base');
  const position = read.vector('base.position', spec.base?.position);
  const direction = read.direction('base.direction', spec.base?.direction), facing = read.direction('base.facing', spec.base?.facing);
  const locked = spec.base?.locked ?? true;
  if (typeof locked !== 'boolean') read.refuse('unknown-choice', 'base.locked must be true or false.');
  if (!Number.isInteger(sampling.stations)) read.refuse('out-of-range', 'sampling.stations must be a whole number.', { observed: sampling.stations, unit: 'count' });
  // Each half of the blade takes its columns from SECTION_STEPS steps, so 10 would fall between them.
  if (!Number.isInteger(sampling.across / 2) || SECTION_STEPS % (sampling.across / 2)) read.refuse('out-of-range', 'sampling.across must be 2, 4, 6, 8 or 12.', { observed: sampling.across, unit: 'count' });
  if (!read.issues.length) read.notParallel('base.direction', direction, 'base.facing', facing);
  if (blade.pinned + controls.looseTip > blade.length) {
    read.refuse('out-of-range', 'Loose tip and pinned root are longer than the blade.', { observed: blade.pinned + controls.looseTip, limit: blade.length, unit: 'mm' });
  }
  if (read.issues.length) return failed();
  return { leaf: { part: read.part, blade, base: { position, direction, facing, locked }, controls, route, response, limits, sampling } };
}
