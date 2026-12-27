// A solved pose taken along: kept as it is, added to, or blended with another. Adapted from vendor/study/leaf/core
// (toFree, blendPose, freeChain and carryPose). A pose is a list of turning rates along the spine, so whatever is
// mixed or added, the spine keeps its length exactly.
import { DEG } from '../../math/vec.ts';
import type { Margins } from './blade.ts';
import type { Controls, Strip } from './spec.ts';
import { bumpIntegral, controlRates, regionsOf, type Adjust, type Segment } from './spine.ts';

/** Everything that says how a strip lies, apart from where its root is. */
export interface HeldPose {
  chain: Segment[];
  adjust: Adjust;
  /** Cup and curls: their bends are in the chain already. */
  sides: Pick<Controls, 'cup' | 'curlLeft' | 'curlRight'>;
  margins: Margins;
}

const lerp = (a: number, b: number, t: number): number => (t === 0 ? a : t === 1 ? b : a + (b - a) * t);

/** The pose with a share of its own turns, and what `strip.controls` say on top. With all of it and no controls it is the same pose. */
export function carried(strip: Strip, { chain, adjust, sides, margins }: HeldPose, keep: number): HeldPose {
  const more = controlRates(strip, true), c = strip.controls;
  return {
    chain: chain.map(([a, b, bend, twist]) => { const add = (a + b) / 2 < strip.blade.pinned ? [0, 0] : more((a + b) / 2); return [a, b, keep * bend + add[0], keep * twist + add[1]] as const; }),
    adjust, sides: { cup: sides.cup + c.cup, curlLeft: sides.curlLeft + c.curlLeft, curlRight: sides.curlRight + c.curlRight }, margins,
  };
}

/** The pose at share t of the way from a to b, of strips of one length. */
export function blended(a: HeldPose, b: HeldPose, t: number): HeldPose {
  const places = [...a.chain, ...b.chain].map((q) => q[1]).sort((x, y) => x - y).filter((s, i, all) => !i || s - all[i - 1] > 1e-9), chain: Segment[] = [];
  let from = 0, i = 0, j = 0;
  for (const to of places) {
    const m = (from + to) / 2;
    while (i + 1 < a.chain.length && a.chain[i][1] <= m) i++;
    while (j + 1 < b.chain.length && b.chain[j][1] <= m) j++;
    chain.push([from, to, lerp(a.chain[i][2], b.chain[j][2], t), lerp(a.chain[i][3], b.chain[j][3], t)]);
    from = to;
  }
  const mix = (x: Float64Array, y: Float64Array): Float64Array => x.map((v, k) => lerp(v, y[k], t));
  return {
    chain, adjust: { pitch: lerp(a.adjust.pitch, b.adjust.pitch, t), roll: lerp(a.adjust.roll, b.adjust.roll, t) },
    sides: { cup: lerp(a.sides.cup, b.sides.cup, t), curlLeft: lerp(a.sides.curlLeft, b.sides.curlLeft, t), curlRight: lerp(a.sides.curlRight, b.sides.curlRight, t) },
    margins: { liftLeft: mix(a.margins.liftLeft, b.margins.liftLeft), liftRight: mix(a.margins.liftRight, b.margins.liftRight), openLeft: mix(a.margins.openLeft, b.margins.openLeft), openRight: mix(a.margins.openRight, b.margins.openRight) },
  };
}

/** How much each bend and the roll come to, degrees: where the strip lies on its support, the support alone sets its bend. */
export function achieved(strip: Strip, contact: { start: number; end: number }): Record<'rootBend' | 'middleBend' | 'tipBend' | 'roll', { asked: number; got: number }> {
  const L = strip.blade.length, regions = regionsOf(strip), part = (name: keyof typeof regions) => {
    const [a, b] = regions[name], asked = strip.controls[name], upTo = (s: number): number => bumpIntegral(Math.min(s, L), a, b);
    return { asked, got: asked * ((name === 'roll' ? 0 : upTo(contact.start)) + 1 - upTo(contact.end)) };
  };
  return { rootBend: part('rootBend'), middleBend: part('middleBend'), tipBend: part('tipBend'), roll: part('roll') };
}
/** Turn of the root back in degrees. */
export const degrees = (a: Adjust): Adjust => ({ pitch: a.pitch / DEG, roll: a.roll / DEG });
