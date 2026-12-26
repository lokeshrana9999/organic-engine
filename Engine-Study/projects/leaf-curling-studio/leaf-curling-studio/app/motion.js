// Poses between poses: mode switches and the recorded sequence.
import { build, blendPose } from '../core/index.js';

export function mixFixture(a, b, t) {
  const mix = (x, y) => (typeof x === 'number' && typeof y === 'number' ? x + (y - x) * t : Array.isArray(y) ? y.map((v, i) => mix(x?.[i], v)) : y && typeof y === 'object' ? Object.fromEntries(Object.keys(y).map((k) => [k, mix(x?.[k], y[k])])) : y);
  return mix(a, b);
}
/** Evenly sampled poses of a straight-line move, to show where along it the leaf cuts the branch. */
export function sampleMove(from, to, count = 24) {
  const at = []; let depth = 0, worst = 0;
  for (let i = 0; i <= count; i++) { const t = i / count, r = build(mixFixture(from.request, to.request, t), mixFixture(from.fixture, to.fixture, t), { selfCross: false }), d = r.clearance ? -r.clearance.minSampled : NaN; if (d > to.request.limits.penetration) { at.push(t); if (d > depth) { depth = d; worst = t; } } }
  return { from: at[0] ?? null, to: at.at(-1) ?? null, depth, worst, poses: count + 1 };
}
/** A built, checked shape part of the way from one result to another. */
export const between = (a, b, t, options) => (t <= 0 ? a : t >= 1 ? b : build(blendPose(a, b, t), mixFixture(a.fixture, b.fixture, t), options));
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Steps with their built results. A step that failed keeps the previous working shape under it. */
export class Sequence {
  steps = []; at = null; playing = false; name = 'sequence';
  get length() { return this.steps.length; }
  add(result, label, seconds = 1.2) { this.steps.push({ label, seconds, request: result.request, fixture: result.fixture, result }); }
  remove(i) { this.steps.splice(i, 1); }
  clear() { this.steps = []; this.at = null; this.playing = false; }
  #base(i) { for (let k = i; k >= 0; k--) if (this.steps[k].result.status === 'ok') return this.steps[k].result; return null; }
  /** { solid, ghost, step } or { solid, ghost: null, from, to, t } for a position in steps. */
  pose(x) {
    const i = Math.min(this.length - 1, Math.floor(x + 1e-6)), t = x - i;
    if (Math.abs(t) < 0.012 || i === this.length - 1) { const r = this.steps[i].result; return { solid: this.#base(i), ghost: r.status === 'ok' ? null : r, result: r, step: i }; }
    const a = this.#base(i), b = this.#base(i + 1); if (!a || !b) return { solid: a || b, ghost: null, result: a || b, step: i };
    const r = between(a, b, t); return { solid: r, ghost: null, result: r, from: i, to: i + 1, t };
  }
}
