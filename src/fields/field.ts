// A field says how strong something is at each place of a surface. A region is a field from 0 to 1 that says where.
// Both come with exact slopes, because shapes, limits and normals are worked out from them.
//
// "Along" and "across" are places on the shape at rest, not v and u: see RestShape in src/contract/types.ts.
import type { Carrier, DetailLayer, Issue, Jet2, RestShape, RestPoint, SurfacePoint } from '../contract/types.ts';
import { IssueError } from '../carriers/input.ts';
import { plus, scaled, times } from '../math/jet.ts';

/** One address, with what a field may ask about it. Each is worked out when first asked for. */
export interface Spot {
  readonly chart: string;
  readonly u: number;
  readonly v: number;
  readonly rest: RestPoint;
  readonly surface: SurfacePoint;
}

export interface Field {
  at(spot: Spot): Jet2;
  /** Never less than its largest size anywhere. */
  bound: number;
  /** Smallest feature, mm. */
  feature: number;
  /**
   * Whether second derivatives are there and run on without a jump. Only then may the field bend or move a shape.
   * Any field may be used for relief.
   */
  smooth: boolean;
  /**
   * The same field as numbers, for the compiled library: the number of its kind in native/src/field.rs, then its settings, with
   * the lists of the fields it is made of among them. Without one, the field and all made of it stay in TypeScript.
   */
  list?: readonly number[];
}
/** The lists of several fields one after the other, behind `head`, if each has one. */
export const listOf = (head: readonly number[], fields: readonly Field[]): Pick<Field, 'list'> => (fields.every((f) => f.list) ? { list: head.concat(...fields.map((f) => f.list!)) } : {});

export const restOf = (carrier: Carrier): RestShape =>
  carrier.rest ?? refuse(carrier, 'no-rest-shape', `'${carrier.part}' is a shape that cannot say what lies along and across it, so it takes no fields yet.`);

export function spotOn(carrier: Carrier, chart: string, u: number, v: number): Spot {
  let rest: RestPoint | undefined, surface: SurfacePoint | undefined;
  return { chart, u, v, get rest() { return rest ??= restOf(carrier).at(chart, u, v); }, get surface() { return surface ??= carrier.evaluate(chart, u, v); } };
}

/** For settings that no field or region can have. */
export function refuse({ part }: { part: string }, code: string, message: string, more: Partial<Issue> = {}): never {
  throw new IssueError({ code, message, parts: [part], ...more });
}

// ---------------------------------------------------------------- stacking

const all = (fields: readonly Field[]): Pick<Field, 'feature' | 'smooth'> => ({ feature: Math.min(...fields.map((f) => f.feature)), smooth: fields.every((f) => f.smooth) });

export const sum = (...fields: readonly Field[]): Field => ({ ...all(fields), ...listOf([5, fields.length], fields), bound: fields.reduce((b, f) => b + f.bound, 0), at: (s) => fields.map((f) => f.at(s)).reduce(plus) });
/** Also how a field is limited to a region, and regions to each other. Where one factor is 0 with no slope, so is the product. */
export const product = (...fields: readonly Field[]): Field => ({ ...all(fields), ...listOf([6, fields.length], fields), bound: fields.reduce((b, f) => b * f.bound, 1), at: (s) => fields.map((f) => f.at(s)).reduce(times) });
export const strength = (field: Field, k: number): Field => ({ ...field, ...listOf([7, k], [field]), bound: field.bound * Math.abs(k), at: (s) => scaled(field.at(s), k) });

/** The larger of the two at each place. It has a kink where they are equal. */
export const larger = (a: Field, b: Field): Field => ({ ...all([a, b]), ...listOf([8], [a, b]), smooth: false, bound: Math.max(a.bound, b.bound), at: (s) => { const x = a.at(s), y = b.at(s); return y[0] > x[0] ? y : x; } });

/** `above` in place of `below` inside a region, and a soft change from one to the other at its edge. */
export const replace = (below: Field, above: Field, where: Field): Field => ({
  // Rounding may carry the mix a last digit past the larger of the two.
  ...all([below, above, where]), ...listOf([9], [below, above, where]), bound: Math.max(below.bound, above.bound) + 1e-15 * (below.bound + above.bound),
  at: (s) => { const x = below.at(s); return plus(x, times(where.at(s), plus(above.at(s), scaled(x, -1)))); },
});

// ---------------------------------------------------------------- relief

/** A field as relief on a finished surface, `height` mm where the field is 1. */
export function layerOf(carrier: Carrier, id: string, field: Field, height: number): DetailLayer {
  return {
    id, part: carrier.part, wavelength: field.feature, bound: () => Math.abs(height) * field.bound,
    height: (chart, u, v) => { const [h, hu, hv] = field.at(spotOn(carrier, chart, u, v)); return { h: height * h, slope: [height * hu, height * hv] }; },
  };
}
