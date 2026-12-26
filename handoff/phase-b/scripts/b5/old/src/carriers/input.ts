// Reading a shape's input. Everything wrong is collected and reported at once; nothing is clamped
// or guessed, so an agent can fix all of it in one go.
import type { Carrier, Issue, Refusal, Vec3 } from '../contract/types.ts';
import { cross, dist, len } from '../math/vec.ts';

/** What a carrier builder returns: a shape, or every reason there is none. */
export type Made =
  | { status: 'ok'; carrier: Carrier; issues: Issue[] }
  | (Refusal & { carrier?: undefined });

/** Thrown where the contract leaves no room for a result value: evaluate, held and tessellate. */
export class IssueError extends Error {
  readonly issue: Issue;
  constructor(issue: Issue) {
    super(issue.message);
    this.name = 'IssueError';
    this.issue = issue;
  }
}

/** One value for the whole length, or [position 0..1, value] stations from 0 to 1. */
export type Profile = number | readonly (readonly [number, number])[];

/** Part of a shape that may not move, in mm from its start, and the distance over which that fades. */
export interface Hold {
  length: number;
  fade: number;
}

export interface Range {
  /** Allowed smallest and largest value. */
  min?: number;
  max?: number;
  /** The value must be strictly greater than this. */
  above?: number;
  unit?: Issue['unit'];
}

const show = (v: unknown): string => (typeof v === 'number' ? String(v) : JSON.stringify(v) ?? String(v));

export class Reader {
  readonly part: string;
  readonly issues: Issue[] = [];

  constructor(part: unknown) {
    this.part = typeof part === 'string' ? part : '';
    if (!this.part) this.refuse('bad-name', 'A part needs a non-empty name.');
  }

  refuse(code: string, message: string, more: Partial<Issue> = {}): void {
    this.issues.push({ code, message, parts: this.part ? [this.part] : [], ...more });
  }

  /**
   * Report misspelt or unsupported fields instead of silently ignoring them. False when the value has
   * no fields to read at all.
   */
  fields(spec: unknown, known: readonly string[], name = 'The input'): boolean {
    if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) {
      this.refuse('not-an-object', `${name} must be an object, got ${show(spec)}.`, { hint: `Its fields: ${known.join(', ')}.` });
      return false;
    }
    for (const key of Object.keys(spec)) {
      if (!known.includes(key)) {
        this.refuse('unknown-field', `'${key}' is not a field of this shape.`, { hint: `Known fields: ${known.join(', ')}.` });
      }
    }
    return true;
  }

  number(name: string, value: unknown, range: Range = {}): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.refuse('not-a-number', `${name} must be a finite number, got ${show(value)}.`);
      return NaN;
    }
    const unit = range.unit ? { unit: range.unit } : {};
    if (range.above !== undefined && !(value > range.above)) {
      this.refuse('out-of-range', `${name} must be greater than ${range.above}, got ${value}.`, { observed: value, limit: range.above, ...unit });
    } else if (range.min !== undefined && value < range.min) {
      this.refuse('out-of-range', `${name} must be at least ${range.min}, got ${value}.`, { observed: value, limit: range.min, ...unit });
    } else if (range.max !== undefined && value > range.max) {
      this.refuse('out-of-range', `${name} must be at most ${range.max}, got ${value}.`, { observed: value, limit: range.max, ...unit });
    }
    return value;
  }

  vector(name: string, value: unknown): Vec3 {
    if (!Array.isArray(value) || value.length !== 3 || !value.every((x) => typeof x === 'number' && Number.isFinite(x))) {
      this.refuse('not-a-vector', `${name} must be three finite numbers, got ${show(value)}.`);
      return [NaN, NaN, NaN];
    }
    return [value[0], value[1], value[2]];
  }

  direction(name: string, value: unknown): Vec3 {
    const v = this.vector(name, value);
    if (len(v) < 1e-9) this.refuse('zero-direction', `${name} has no length, so it names no direction.`);
    return v;
  }

  /** Two directions that together must fix a frame. */
  notParallel(nameA: string, a: Vec3, nameB: string, b: Vec3): void {
    const s = len(cross(a, b)) / (len(a) * len(b));
    if (s < 1e-3) {
      this.refuse('parallel-directions', `${nameB} runs along ${nameA}, so it cannot fix the turn around it.`,
        { observed: s, limit: 1e-3, unit: 'ratio' });
    }
  }

  /** Control points of a route: at least two, no two neighbours at the same place. */
  points(name: string, value: unknown): Vec3[] {
    if (!Array.isArray(value) || value.length < 2) {
      this.refuse('too-few-points', `${name} needs at least two points.`, { observed: Array.isArray(value) ? value.length : 0, limit: 2, unit: 'count' });
      return [];
    }
    const before = this.issues.length, out = value.map((p, i) => this.vector(`${name}[${i}]`, p));
    if (this.issues.length > before) return out;
    const span = out.slice(1).reduce((sum, p, i) => sum + dist(out[i], p), 0);
    for (let i = 1; i < out.length; i++) {
      const d = dist(out[i - 1], out[i]);
      if (!(d > 1e-6 * span)) {
        this.refuse('repeated-point', `${name}[${i - 1}] and ${name}[${i}] are at the same place.`, { at: out[i], observed: d, limit: 1e-6 * span, unit: 'mm' });
      }
    }
    return out;
  }

  /** Rows whose first number is a position. Positions must rise and stay within [0, 1]. */
  positions(name: string, at: readonly number[], ends: 'fixed' | 'inside'): void {
    at.forEach((t, i) => {
      const ok = ends === 'inside' ? t > 0 && t < 1 : t >= 0 && t <= 1;
      if (!ok) this.refuse('out-of-range', `${name}[${i}] is at ${t}; positions must lie ${ends === 'inside' ? 'between 0 and 1, ends excluded' : 'from 0 to 1'}.`, { observed: t, limit: t > 0.5 ? 1 : 0, unit: 'ratio' });
      if (i > 0 && !(t - at[i - 1] >= 1e-6)) this.refuse('not-increasing', `${name}[${i}] is at ${t}, not after the station before it (${at[i - 1]}).`, { observed: t, limit: at[i - 1], unit: 'ratio' });
    });
    if (ends === 'fixed' && at.length && (at[0] !== 0 || at[at.length - 1] !== 1)) {
      this.refuse('open-profile', `${name} must start at position 0 and end at position 1.`);
    }
  }

  profile(name: string, value: unknown, range: Range = {}): { x: number[]; y: number[] } {
    if (!Array.isArray(value)) return { x: [0], y: [this.number(name, value, range)] };
    if (value.length < 2 || !value.every((r) => Array.isArray(r) && r.length === 2)) {
      this.refuse('bad-profile', `${name} must be a number or at least two [position, value] stations.`);
      return { x: [0], y: [NaN] };
    }
    const before = this.issues.length;
    const x = value.map((r, i) => this.number(`${name}[${i}] position`, r[0]));
    const y = value.map((r, i) => this.number(`${name}[${i}]`, r[1], range));
    if (this.issues.length === before) this.positions(name, x, 'fixed');
    return { x, y };
  }

  hold(value: unknown, fallback: Hold): Hold {
    if (value === undefined) return fallback;
    if (!this.fields(value, ['length', 'fade'], 'hold')) return fallback;
    const h = value as Partial<Hold>;
    return { length: this.number('hold.length', h.length, { min: 0, unit: 'mm' }), fade: this.number('hold.fade', h.fade, { above: 0, unit: 'mm' }) };
  }

  failed(status: 'invalid-input' | 'infeasible' = 'invalid-input'): Made {
    return { status, issues: this.issues };
  }
}

/** Refuse an address the part does not have, by name and by range. Returns the chart's index. */
export function checkAddress(carrier: Pick<Carrier, 'part' | 'charts'>, chart: string, u: number, v: number): number {
  const i = carrier.charts.findIndex((c) => c.id === chart);
  if (i < 0) {
    throw new IssueError({
      code: 'unknown-chart', parts: [carrier.part],
      message: `Part '${carrier.part}' has no chart '${chart}'.`,
      hint: `Its charts: ${carrier.charts.map((c) => c.id).join(', ')}.`,
    });
  }
  for (const [name, x] of [['u', u], ['v', v]] as const) {
    if (!(x >= 0 && x <= 1)) {
      throw new IssueError({
        code: 'address-out-of-range', parts: [carrier.part], observed: x, limit: x > 1 ? 1 : 0, unit: 'ratio',
        message: `${name} = ${x} on chart '${chart}' of '${carrier.part}' is outside 0..1.`,
      });
    }
  }
  return i;
}

/** More triangles than any working mesh needs; past this a mistyped edge would exhaust memory. */
export const TRIANGLE_LIMIT = 4_000_000;

export function checkEdge(part: string, edge: number): void {
  if (!(edge > 0 && Number.isFinite(edge))) {
    throw new IssueError({
      code: 'bad-edge', parts: [part], observed: edge, limit: 0, unit: 'mm',
      message: `Edge length must be a positive number of mm, got ${edge}.`,
    });
  }
}

/** For a mesher that could not lay triangles along the surface even after refining. */
export function noFacing(part: string, edge: number): never {
  throw new IssueError({
    code: 'mesh-folds', parts: [part], observed: edge, unit: 'mm',
    message: `No mesh of '${part}' at an edge of ${edge} mm lies along its surface: somewhere it curls too tightly, or its outline is too pointed, for that length.`,
    hint: 'Use a shorter edge, or let the outline change over more length.',
  });
}

export function checkTriangles(part: string, edge: number, estimate: number): void {
  if (!(estimate <= TRIANGLE_LIMIT)) {
    throw new IssueError({
      code: 'edge-too-fine', parts: [part], observed: Math.round(estimate), limit: TRIANGLE_LIMIT, unit: 'count',
      message: `An edge of ${edge} mm needs about ${Math.round(estimate)} triangles on '${part}'.`,
      hint: 'Use a longer edge.',
    });
  }
}
