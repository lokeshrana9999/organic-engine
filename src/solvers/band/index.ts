// A band pulled tight over several supports, in the order and on the sides that are asked for. It lies in one plane. How long it
// is comes out.
import type { Carrier, FineZone, Issue, Vec2, Vec3 } from '../../contract/types.ts';
import { cross, dist, dot, len, mad, reject, sub, unit } from '../../math/vec.ts';
import { supportOf } from '../strip/surface.ts';
import type { Support } from '../strip/obstacle.ts';
import { BandCarrier } from './carrier.ts';
import { into, Loop, loopOf, outOf, type Plane } from './loop.ts';
import { routeOf, type Side, type Stop } from './route.ts';

export { BandCarrier };

/** How far the band keeps off the surfaces for the flat triangles of both, and how much of that its own may take, mm. */
const OFF = 0.012, SAG = 0.004;
/** Most that a support may change across the band where that lies on it, and how far `to` may lie off the plane, mm. */
const SQUARE = 0.02, IN_PLANE = 1e-6;
/** Tightest bend of the middle, as a share of the thickness. */
const TIGHTEST = 0.75;
/** Least width, in thicknesses. */
const LEAST_WIDE = 1.25;
/** Places looked at along a stretch, and across it to either side. */
const ALONG = 48, ACROSS = 4;

export interface BandSpec { part: string; from: Vec3; to: Vec3; across: Vec3; width: number; thickness: number; over: readonly { shape: Carrier; side: Side; /** How far relief stands out on it, mm. */ raised: number }[] }
export interface Banded { carrier: BandCarrier; notes: Issue[]; /** Where each support wants a finer mesh. */ touches: { part: string; zone: FineZone }[] }

export function makeBand({ part, from, to, across, width, thickness, over }: BandSpec): Banded | Issue[] {
  const fault = (code: string, message: string, hint: string, more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts: [part], ...more }];
  if (!(len(across) > 0)) return fault('end-outside-plane', `'${part}' needs a direction in \`across\`.`, 'Give the way its width runs.');
  if (width < LEAST_WIDE * thickness) return fault('too-narrow', `'${part}' is ${width} mm wide and ${thickness} mm thick. Its edges are half round, so it has to be at least ${LEAST_WIDE} times as wide as it is thick.`, 'Make it wider or thinner.', { observed: width, limit: LEAST_WIDE * thickness, unit: 'mm' });
  const Y = unit(across), off = dot(sub(to, from), Y);
  if (Math.abs(off) > IN_PLANE) return fault('end-outside-plane', `'to' of '${part}' lies ${Math.abs(off).toFixed(3)} mm off the plane through 'from' and square to \`across\`, in which all of the band runs.`, `Move it to ${mad(to, Y, -off).map((x) => Number(x.toFixed(4))).join(', ')}, or turn \`across\`.`, { at: to, observed: Math.abs(off), limit: 0, unit: 'mm' });
  const way = reject(sub(to, from), Y);
  if (!(len(way) > 0)) return fault('route-blocked', `'from' and 'to' of '${part}' are the same place.`, 'Move one of them.', { at: from });
  const ahead = unit(way), plane: Plane = { origin: from, ahead, across: Y, left: cross(ahead, Y) };

  const known = new Map<Carrier, { support: Support; loop?: Loop }>(), stops: Stop[] = [];
  for (const { shape, side, raised } of over) {
    if (!known.has(shape)) { const support = supportOf(shape); known.set(shape, { support, loop: loopOf(shape, support, plane, thickness / 2 + OFF + raised) }); }
    const { loop } = known.get(shape)!;
    if (!loop) { const mesh = shape.tessellate(Math.max(...shape.charts.flatMap((c) => c.restSize)) / 24).positions; let far = Infinity; for (let i = 0; i < mesh.length; i += 3) far = Math.min(far, Math.abs(dot(sub([mesh[i], mesh[i + 1], mesh[i + 2]], from), Y))); return fault('support-not-reached', `The plane that '${part}' runs in passes '${shape.part}' at ${far.toFixed(2)} mm.`, 'Move the support, or the ends of the band.', { parts: [part, shape.part], observed: far, limit: 0, unit: 'mm' }); }
    stops.push({ loop, side });
  }
  const [a, b] = [into(plane, from), into(plane, to)];
  for (const [name, p] of [['from', from], ['to', to]] as const) for (const { shape } of over) if (known.get(shape)!.support.clearance(p) < thickness / 2) return fault('route-blocked', `'${name}' of '${part}' lies inside '${shape.part}' or too close to it.`, 'Move that end away from it.', { parts: [part, shape.part], at: p });
  const route = routeOf(a, stops, b);
  if ('blocked' in route) { const names = [...new Set(route.blocked.map((l) => l.part))]; return fault('route-blocked', `'${part}' cannot pass ${names.map((n) => `'${n}'`).join(' and ')} on the side asked for.`, 'Move them apart, or change `side` or the order.', { parts: [part, ...names] }); }
  if ('missed' in route) return fault('support-not-reached', `Pulled tight, '${part}' passes '${route.missed.part}' at ${route.by.toFixed(2)} mm without touching it.`, 'Move the support towards the band, change its `side`, or leave it out.', { parts: [part, route.missed.part], observed: route.by, limit: 0, unit: 'mm' });

  const { pieces } = route, touches: Banded['touches'] = [], stretches: string[] = [], steps = Array.from({ length: ALONG + 1 }, (_, i) => i / ALONG);
  let stop = 0;
  for (const piece of pieces) {
    const own = piece.on && over[stop++];
    // Wherever it runs, it may not cut through what it lies on elsewhere.
    for (const s of steps) { const at = outOf(plane, piece.at(s).p); for (const { shape } of over) if (known.get(shape)!.support.clearance(at) < thickness / 2 - SQUARE) return fault('route-blocked', `On its way '${part}' runs into '${shape.part}'.`, 'Change `side` or the order, or move the support.', { parts: [part, shape.part], at }); }
    if (!own) continue;
    const { shape, raised } = own, { support } = known.get(shape)!;
    let bend = 0, worst = 0, where: Vec3 = from, tight: Vec2 = [0, 0];
    for (const s of steps) {
      const { p, bend: k } = piece.at(s), middle = support.clearance(outOf(plane, p));
      if (Math.abs(k) > bend) [bend, tight] = [Math.abs(k), p];
      // Over a hollow it touches nothing.
      if (middle > thickness / 2 + OFF + raised + SQUARE) continue;
      for (let i = -ACROSS; i <= ACROSS; i++) { const at = outOf(plane, p, ((i / ACROSS) * (width - thickness)) / 2), d = Math.abs(support.clearance(at) - middle); if (d > worst) [worst, where] = [d, at]; }
    }
    if (worst > SQUARE) return fault('support-not-square', `Across the width of '${part}' the surface of '${shape.part}' changes by ${worst.toFixed(3)} mm where it lies on it, and ${SQUARE} mm is the most.`, 'Turn the support so that it runs along `across`, or use one that keeps its thickness there and is wider than the band.', { parts: [part, shape.part], at: where, observed: worst, limit: SQUARE, unit: 'mm' });
    if (piece.length > 0 && 1 / bend < TIGHTEST * thickness) return fault('bends-too-tightly', `'${part}' bends round '${shape.part}' with a radius of ${(1 / bend).toFixed(3)} mm in its middle, and ${(TIGHTEST * thickness).toFixed(3)} mm is the least for its thickness.`, 'Make the band thinner, or the support rounder there.', { parts: [part, shape.part], at: outOf(plane, tight), observed: 1 / bend, limit: TIGHTEST * thickness, unit: 'mm' });
    const at = outOf(plane, piece.at(0.5).p), reach = Math.max(dist(at, outOf(plane, piece.at(0).p)), dist(at, outOf(plane, piece.at(1).p))) + width / 2;
    touches.push({ part: shape.part, zone: { at, reach, edge: Math.max(0.05 * width, Math.sqrt(8 * SAG / Math.max(bend, 1e-9))) } });
    stretches.push(`${piece.length.toFixed(3)} mm on '${shape.part}', over ${((Math.abs(piece.turn) * 180) / Math.PI).toFixed(1)} degrees`);
  }
  const carrier = new BandCarrier(part, plane, pieces, width, thickness, SAG);
  return { carrier, touches, notes: [{ code: 'band-length', parts: [part, ...new Set(over.map((o) => o.shape.part))], observed: Number(carrier.length.toFixed(3)), unit: 'mm', message: `'${part}' is ${carrier.length.toFixed(3)} mm long in its middle: ${stretches.join('; ')}.` }] };
}
