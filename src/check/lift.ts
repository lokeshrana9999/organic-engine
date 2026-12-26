// Can two parts in contact be pulled apart in one piece, by one short push?
//
// Where two ridges cross, as the rims of two leaves do, one flank of each looks the same way as a flank of
// the other. That is no fault as long as the whole overlap comes undone along one direction, and every
// face in it looks towards that way out. Both the still check and the motion check ask for that direction.
import type { Vec3 } from '../contract/types.ts';
import { add, cross, dot, length, scale, sub, unit } from './vec.ts';

export type Corners = readonly [Vec3, Vec3, Vec3];
export interface Lift {
  /** Unit vector that takes the second part away from the first. */
  direction: Vec3;
  /** Least clearance after the push, mm, as far as known. */
  clearance: number;
}

/** With more pairs than this, the contact is no crossing of ridges, and the search would only cost time. */
const MOST_PAIRS = 4000;
/** Directions tried as a start, besides the one the faces suggest. */
const STARTS = 12;
/** Pairs this near, mm, touch: they show the way out as well as pairs that overlap. */
const TOUCHING = 1e-6;
/** The search turns the direction by this much at first, in radians, and halves it this often. */
const TURN = 0.4;
const HALVINGS = 9;
/** Directions that are followed up, and the cosine below which two results count as different ways out. */
const FOLLOWED = 5;
const DIFFERENT = 0.9;

interface Axis { d: Vec3; overlap: number }

/** Directions along which two triangles may be told apart, with how far they overlap along each. */
function axesOf(a: Corners, b: Corners): Axis[] {
  const ea = [0, 1, 2].map((k) => sub(a[(k + 1) % 3], a[k])), eb = [0, 1, 2].map((k) => sub(b[(k + 1) % 3], b[k]));
  const na = cross(ea[0], ea[1]), nb = cross(eb[0], eb[1]);
  const raw = [na, nb, ...ea.flatMap((x) => eb.map((y) => cross(x, y))), ...ea.map((x) => cross(na, x)), ...eb.map((x) => cross(nb, x))];
  const out: Axis[] = [];
  for (const r of raw) {
    // Parallel edges have no common normal.
    if (!(length(r) > 1e-12)) continue;
    const d = unit(r), pa = a.map((p) => dot(p, d)), pb = b.map((p) => dot(p, d));
    out.push({ d, overlap: Math.max(...pa) - Math.min(...pb) }, { d: scale(d, -1), overlap: Math.max(...pb) - Math.min(...pa) });
  }
  return out;
}

/**
 * Looks for directions in which a push of the second triangles by `by` mm leaves room between all the pairs,
 * the most room first. There can be several: something pressed into the rim of a sheet comes out over either
 * face. Finding none proves nothing.
 */
export function liftsApart(pairs: readonly (readonly [Corners, Corners])[], by: number): Lift[] {
  if (!pairs.length || pairs.length > MOST_PAIRS) return [];
  const axes = pairs.map(([a, b]) => axesOf(a, b));
  const clearance = (v: Vec3): number => {
    let least = Infinity;
    for (const list of axes) {
      let most = -Infinity;
      for (const { d, overlap } of list) most = Math.max(most, by * dot(d, v) - overlap);
      least = Math.min(least, most);
    }
    return least;
  };

  // Set out from what the faces that meet suggest, and from the easiest ways out of single pairs.
  let mean: Vec3 = [0, 0, 0];
  const single: Axis[] = [];
  pairs.forEach(([a, b], i) => {
    const easiest = axes[i].reduce((x, y) => (y.overlap < x.overlap ? y : x));
    if (!(easiest.overlap > -TOUCHING)) return;
    single.push(easiest);
    mean = add(mean, sub(unit(cross(sub(a[1], a[0]), sub(a[2], a[0]))), unit(cross(sub(b[1], b[0]), sub(b[2], b[0])))));
  });
  single.sort((x, y) => y.overlap - x.overlap);
  const starts = [unit(mean), ...single.slice(0, STARTS).map((x) => x.d)].filter((d) => length(d) > 0.5);
  const from: Lift[] = [];
  for (const start of starts.map((direction) => ({ direction, clearance: clearance(direction) })).sort((x, y) => y.clearance - x.clearance)) {
    if (from.length < FOLLOWED && from.every((x) => dot(x.direction, start.direction) < DIFFERENT)) from.push(start);
  }
  const out: Lift[] = [];
  for (const lift of from.map((x) => improve(x, clearance)).sort((x, y) => y.clearance - x.clearance)) {
    if (lift.clearance > 0 && out.every((x) => dot(x.direction, lift.direction) < DIFFERENT)) out.push(lift);
  }
  return out;
}

/** Turns a direction step by step to where it leaves more room. */
function improve(start: Lift, clearance: (v: Vec3) => number): Lift {
  let best = start.direction, room = start.clearance;
  for (let i = 0, turn = TURN; i < HALVINGS; i++, turn /= 2) {
    const e = unit(cross(best, Math.abs(best[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])), f = cross(best, e), from = best;
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4, side = add(scale(e, Math.cos(angle)), scale(f, Math.sin(angle)));
      const d = unit(add(from, scale(side, turn))), c = clearance(d);
      if (c > room) [best, room] = [d, c];
    }
  }
  return { direction: best, clearance: room };
}
