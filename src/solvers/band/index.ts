// A band pulled tight over several supports, in the order and on the sides that are asked for. It lies in one plane. How long it
// is comes out.
import type { Carrier, FineZone, Issue, Vec2, Vec3 } from '../../contract/types.ts';
import { combine, cross, dist, dot, len, mad, reject, sub, unit } from '../../math/vec.ts';
import { supportOf } from '../strip/surface.ts';
import type { Support } from '../strip/obstacle.ts';
import { BandCarrier } from './carrier.ts';
import { freeWay, type Passed } from './free.ts';
import { into, Loop, loopOf, outOf, type Plane } from './loop.ts';
import { ringOf, routeOf, type Side, type Stop } from './route.ts';
import { highFor, wave } from './slack.ts';
import { WoundBand } from './wound.ts';

export { BandCarrier };

/** How far the band keeps off the surfaces for the flat triangles of both, and how much of that its own may take, mm. */
const OFF = 0.012, SAG = 0.004;
/** How far the middle of a held end lies off what holds it, mm. */
export const bandOff = (thickness: number): number => thickness / 2 + OFF;
/** Most that a support may change across the band where that lies on it, and how far `to` may lie off the plane, mm. */
const SQUARE = 0.02, IN_PLANE = 1e-6;
/** Tightest bend of the middle, as a share of the thickness. */
const TIGHTEST = 0.75;
/** Least width, in thicknesses. */
const LEAST_WIDE = 1.25;
/** Places looked at along a stretch, and across it to either side. */
const ALONG = 48, ACROSS = 4;

/** How far off its set length a band may come out, mm, and how often the slack that fits is halved. */
const EXACT = 1e-6, FITS = 30;
/** Places at which a hanging stretch is held against everything else. */
const HANGS = 128;

/** How long the material is at rest, how much it may stretch, and where what is left over goes. */
export interface Material { length: number; stretch: number; slack?: { span: number; towards: Vec3 } }
export interface BandSpec { material?: Material; /** A belt without ends, in the plane through this place or the middle of its first support. Then `from` and `to` are not used. */ closed?: Vec3 | 'first'; part: string; from: Vec3; to: Vec3; across: Vec3; width: number; thickness: number; over: readonly { shape: Carrier; side: Side; /** How far relief stands out on it, mm. */ raised: number; /** On a free band: how far it goes round, degrees. */ around?: number; past?: Vec3 }[] }
export interface Banded { carrier: BandCarrier; notes: Issue[]; /** Where each support wants a finer mesh. */ touches: { part: string; zone: FineZone }[] }

export function makeBand({ part, from, to, across, width, thickness, over, material, closed }: BandSpec): Banded | Issue[] {
  const fault = (code: string, message: string, hint: string, more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts: [part], ...more }];
  if (!(len(across) > 0)) return fault('end-outside-plane', `'${part}' needs a direction in \`across\`.`, 'Give the way its width runs.');
  if (width < LEAST_WIDE * thickness) return fault('too-narrow', `'${part}' is ${width} mm wide and ${thickness} mm thick. Its edges are half round, so it has to be at least ${LEAST_WIDE} times as wide as it is thick.`, 'Make it wider or thinner.', { observed: width, limit: LEAST_WIDE * thickness, unit: 'mm' });
  const Y = unit(across);
  if (closed) {
    // From the first support to the second, so that the plane has a way ahead.
    const middles = over.map(({ shape }) => { const { positions: P } = shape.tessellate(Math.max(...shape.charts.flatMap((c) => c.restSize)) / 12), lo = [Infinity, Infinity, Infinity], hi = lo.map((x) => -x); for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); } return lo.map((x, k) => (x + hi[k]) / 2) as unknown as Vec3; });
    const on = closed === 'first' ? middles[0] : closed;
    [from, to] = middles.map((m) => mad(m, Y, dot(sub(on, m), Y)));
  }
  const off = dot(sub(to, from), Y);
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
  if (!closed) for (const [name, p] of [['from', from], ['to', to]] as const) for (const { shape } of over) if (known.get(shape)!.support.clearance(p) < thickness / 2) return fault('route-blocked', `'${name}' of '${part}' lies inside '${shape.part}' or too close to it.`, 'Move that end away from it.', { parts: [part, shape.part], at: p });
  const steps = Array.from({ length: ALONG + 1 }, (_, i) => i / ALONG);
  const route = closed ? ringOf(stops) : routeOf(a, stops, b);
  if ('blocked' in route) { const names = [...new Set(route.blocked.map((l) => l.part))]; return fault('route-blocked', `'${part}' cannot pass ${names.map((n) => `'${n}'`).join(' and ')} on the side asked for.`, 'Move them apart, or change `side` or the order.', { parts: [part, ...names] }); }
  if ('missed' in route) return fault('support-not-reached', `Pulled tight, '${part}' passes '${route.missed.part}' at ${route.by.toFixed(2)} mm without touching it.`, 'Move the support towards the band, change its `side`, or leave it out.', { parts: [part, route.missed.part], observed: route.by, limit: 0, unit: 'mm' });

  const { pieces } = route, tight = pieces.reduce((sum, p) => sum + p.length, 0), numbers: Record<string, number> = {};
  if (closed) {
    const turn = pieces.reduce((sum, p) => sum + p.turn, 0) / (2 * Math.PI);
    if (Math.abs(Math.abs(turn) - 1) > 1e-6) return fault('route-blocked', `'${part}' would cross itself on its way round.`, 'Give the outer supports of a closed band the same `side`.');
  }
  let stretched = 1;
  if (material) {
    const { length, stretch, slack } = material, reach = length * (1 + stretch), more = length - tight, say = (x: number): string => String(Number(x.toFixed(3)));
    stretched = Math.max(1, tight / length);
    if (tight > reach + EXACT) return fault('band-too-short', `'${part}' is ${say(length)} mm long at rest and reaches ${say(reach)} mm${stretch ? ` with ${say(100 * stretch)}% of stretch` : ''}. Its way is ${say(tight)} mm.`, `Make it at least ${say(tight / (1 + stretch) + 0.0005)} mm long, let it stretch more, or move a support or an end back.`, { observed: tight, limit: reach, unit: 'mm', numbers: { atRest: length, needed: tight, reach } });
    if (more > EXACT) {
      if (!slack) return fault('band-too-long', `'${part}' is ${say(length)} mm long at rest and its way ${say(tight)} mm, so ${say(more)} mm are left over.`, 'Say with `slack` which free stretch takes them, or make it shorter.', { observed: length, limit: tight, unit: 'mm', numbers: { atRest: length, needed: tight } });
      const line = route.lines[slack.span], at = pieces.findIndex((p, i) => !p.on && pieces.slice(0, i).filter((q) => !q.on).length === slack.span), straight = pieces[at], left = dot(combine(-Math.sin(line.angle), ahead, Math.cos(line.angle), plane.left, 0, Y), slack.towards);
      if (Math.abs(left) < 1e-9 * len(slack.towards) || !(len(slack.towards) > 0)) return fault('bad-slack', `'${part}' cannot hang towards slack.towards: that runs along the stretch or across the band.`, 'Give a way to one side of the stretch, in the plane of the band.');
      const side = Math.sign(left), rest = pieces.filter((_, i) => i !== at && !(Math.abs(i - at) === 1 || (closed && Math.abs(i - at) === pieces.length - 1))).flatMap((p) => steps.map((x) => p.at(x).p));
      /** What keeps it from hanging that far, if anything does. */
      const wrong = (high: number): { why: string; parts: string[]; at?: Vec3 } | undefined => {
        const got = wave(line, side * high);
        if (got.tightest < TIGHTEST * thickness) return { why: `it would bend with a radius of ${say(got.tightest)} mm, and ${say(TIGHTEST * thickness)} mm is the least`, parts: [part] };
        for (let i = 1; i < HANGS; i++) {
          const { p } = got.piece.at(i / HANGS), here = outOf(plane, p), met = over.find(({ shape }) => known.get(shape)!.support.clearance(here) < thickness / 2);
          if (met) return { why: `it would run into '${met.shape.part}'`, parts: [part, met.shape.part], at: here };
          if (rest.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < thickness + OFF)) return { why: 'it would run into itself', parts: [part], at: here };
        }
        return undefined;
      };
      const high = highFor(line, straight.length + more), stuck = wrong(high);
      if (stuck) {
        let [lo, hi] = [0, high];
        for (let i = 0; i < FITS; i++) { const m = (lo + hi) / 2; if (wrong(m)) hi = m; else lo = m; }
        const fits = tight - straight.length + wave(line, lo).length;
        return fault('band-too-long', `'${part}' has ${say(more)} mm left over, and hanging there ${stuck.why}. Up to ${say(fits)} mm of length fit.`, 'Make it shorter, or let another stretch or the other side take it.', { parts: stuck.parts, ...(stuck.at ? { at: stuck.at } : {}), observed: length, limit: fits, unit: 'mm', numbers: { atRest: length, needed: tight, fits } });
      }
      pieces[at] = wave(line, side * high).piece;
    } else if (slack) { const at = pieces.findIndex((p, i) => !p.on && pieces.slice(0, i).filter((q) => !q.on).length === slack.span); pieces[at] = { ...pieces[at], loose: true }; }
    Object.assign(numbers, { atRest: length, now: pieces.reduce((sum, p) => sum + p.length, 0), stretch: stretched - 1, slack: Math.max(0, more) });
  }
  const touches: Banded['touches'] = [], stretches: string[] = [];
  let stop = 0;
  for (const piece of pieces) {
    const own = piece.on && over[stop++];
    // Wherever it runs, it may not cut through what it lies on elsewhere.
    for (const s of steps) { const at = outOf(plane, piece.at(s).p); for (const { shape } of over) if (known.get(shape)!.support.clearance(at) < thickness / 2 - SQUARE) return fault('route-blocked', `On its way '${part}' runs into '${shape.part}'.`, 'Change `side` or the order, or move the support.', { parts: [part, shape.part], at }); }
    if (!own) continue;
    const { shape, raised } = own, { support } = known.get(shape)!;
    let bend = 0, worst = 0, where: Vec3 = from, sharpest: Vec2 = [0, 0];
    for (const s of steps) {
      const { p, bend: k } = piece.at(s), middle = support.clearance(outOf(plane, p));
      if (Math.abs(k) > bend) [bend, sharpest] = [Math.abs(k), p];
      // Over a hollow it touches nothing.
      if (middle > thickness / 2 + OFF + raised + SQUARE) continue;
      for (let i = -ACROSS; i <= ACROSS; i++) { const at = outOf(plane, p, ((i / ACROSS) * (width - thickness)) / 2), d = Math.abs(support.clearance(at) - middle); if (d > worst) [worst, where] = [d, at]; }
    }
    if (worst > SQUARE) return fault('support-not-square', `Across the width of '${part}' the surface of '${shape.part}' changes by ${worst.toFixed(3)} mm where it lies on it, and ${SQUARE} mm is the most.`, 'Turn the support so that it runs along `across`, or use one that keeps its thickness there and is wider than the band.', { parts: [part, shape.part], at: where, observed: worst, limit: SQUARE, unit: 'mm' });
    if (piece.length > 0 && 1 / bend < TIGHTEST * thickness) return fault('bends-too-tightly', `'${part}' bends round '${shape.part}' with a radius of ${(1 / bend).toFixed(3)} mm in its middle, and ${(TIGHTEST * thickness).toFixed(3)} mm is the least for its thickness.`, 'Make the band thinner, or the support rounder there.', { parts: [part, shape.part], at: outOf(plane, sharpest), observed: 1 / bend, limit: TIGHTEST * thickness, unit: 'mm' });
    const at = outOf(plane, piece.at(0.5).p), reach = Math.max(dist(at, outOf(plane, piece.at(0).p)), dist(at, outOf(plane, piece.at(1).p))) + width / 2;
    touches.push({ part: shape.part, zone: { at, reach, edge: Math.max(0.05 * width, Math.sqrt(8 * SAG / Math.max(bend, 1e-9))) } });
    stretches.push(`${piece.length.toFixed(3)} mm on '${shape.part}', over ${((Math.abs(piece.turn) * 180) / Math.PI).toFixed(1)} degrees`);
  }
  const carrier = new BandCarrier(part, plane, pieces, width, thickness, SAG, !!closed);
  const f3 = (x: number): string => x.toFixed(3), gives = material && `, ${f3(material.length)} mm at rest${stretched > 1 + EXACT / material.length ? `, stretched by ${(100 * numbers.stretch).toFixed(3)}%` : numbers.slack > EXACT ? `, ${f3(numbers.slack)} mm of it hanging in stretch ${material.slack!.span}` : ', taut'}`;
  return { carrier, touches, notes: [{ code: 'band-length', parts: [part, ...new Set(over.map((o) => o.shape.part))], observed: Number(f3(carrier.length)), unit: 'mm', message: `'${part}' is ${f3(carrier.length)} mm long in its middle${gives ?? ''}${stretches.length ? `: ${stretches.join('; ')}` : ''}.`, ...(material ? { numbers } : {}) }] };
}

/** A band that may leave its plane: it turns about its middle between supports, and lies on each along the straightest line there. */
export function makeFreeBand({ part, from, to, across, width, thickness, over, material, most }: Omit<BandSpec, 'closed'> & { /** How much its edges may stretch, as a share. */ most?: number }): Banded | Issue[] {
  const fault = (code: string, message: string, hint: string, more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts: [part], ...more }], say = (x: number): string => String(Number(x.toFixed(3))), h = thickness / 2, flat = width / 2 - h;
  if (width < LEAST_WIDE * thickness) return fault('too-narrow', `'${part}' is ${width} mm wide and ${thickness} mm thick. Its edges are half round, so it has to be at least ${LEAST_WIDE} times as wide as it is thick.`, 'Make it wider or thinner.', { observed: width, limit: LEAST_WIDE * thickness, unit: 'mm' });
  const known = new Map<Carrier, Support>(), passed: Passed[] = over.map(({ shape, side, raised, around, past }) => { if (!known.has(shape)) known.set(shape, supportOf(shape)); return { shape, support: known.get(shape)!, side, gap: h + OFF + raised, ...(around === undefined ? {} : { around }), ...(past === undefined ? {} : { past }) }; });
  const twice = over.find((o, i) => over.findIndex((q) => q.shape === o.shape) < i);
  if (twice) return fault('route-blocked', `'${part}' is to lie on '${twice.shape.part}' twice, and a free band lies on each part once.`, 'Name it once, with `around` for whole turns.', { parts: [part, twice.shape.part] });
  for (const [name, p] of [['from', from], ['to', to]] as const) for (const { shape, support } of passed) if (support.clearance(p) < h) return fault('route-blocked', `'${name}' of '${part}' lies inside '${shape.part}' or too close to it.`, 'Move that end away from it.', { parts: [part, shape.part], at: p });
  const first = unit(sub(to, from));
  if (!(len(sub(to, from)) > 0) && !over.length) return fault('route-blocked', `'from' and 'to' of '${part}' are the same place.`, 'Move one of them.', { at: from });
  if (!(len(across) > 0) || (!over.length && !(len(reject(across, first)) > 1e-3 * len(across)))) return fault('end-outside-plane', `'${part}' needs a direction in \`across\` that does not run along it.`, 'Give the way its width runs at the start.');
  const got = freeWay(from, to, unit(across), passed, flat);
  if ('along' in got) return fault('end-outside-plane', `'${part}' needs a direction in \`across\` that does not run along it, and this one runs the way it sets off.`, 'Give the way its width runs at the start.');
  if ('unclear' in got) { const { shape } = passed[got.unclear]; return fault('side-unclear', `Which side of '${shape.part}' is the left one cannot be told: it runs square to the width of '${part}' as that comes to it.`, `Say where the band passes it: \`past\` beside its \`side\`, the way out of '${shape.part}' there, such as [0, 1, 0].`, { parts: [part, shape.part] }); }
  if ('slipped' in got) { const { shape, side } = passed[got.slipped]; return fault('slips-round', `Pulled tight, '${part}' slips off the ${side} side of '${shape.part}' and round to the other.`, 'Change its `side`, or move the ends so that it is pulled against the side you want.', { parts: [part, shape.part] }); }
  if ('winds' in got) { const { shape, around } = passed[got.winds]; return fault('winds-otherwise', `Pulled tight, '${part}' goes ${got.by.toFixed(0)} degrees round '${shape.part}'${around === undefined ? '' : `, and ${around} were asked for`}.`, 'Set `around` to what it can go, or leave it more room along the support.', { parts: [part, shape.part], observed: got.by, ...(around === undefined ? {} : { limit: around }), unit: 'deg' }); }
  if ('missed' in got) { const { shape } = passed[got.missed]; return fault('support-not-reached', `Pulled tight, '${part}' passes '${shape.part}' ${got.by > 0 ? `at ${got.by.toFixed(2)} mm ` : ''}without lying on it.`, 'Move the support towards the band, change its `side`, set `around`, or leave it out.', { parts: [part, shape.part], observed: got.by, limit: 0, unit: 'mm' }); }
  if ('stuck' in got) return fault('route-blocked', `No way that is tight was found for '${part}' over ${over.map((o) => `'${o.shape.part}'`).join(', ')} in that order.`, 'Change `side` or the order, set `around`, or move the supports further apart.', { parts: [part, ...new Set(over.map((o) => o.shape.part))] });
  const { runs } = got, tight = runs.reduce((sum, r) => sum + r.length, 0), numbers: Record<string, number> = {};
  let pulled = 1;
  if (material) {
    const { length, stretch } = material, reach = length * (1 + stretch);
    pulled = Math.max(1, tight / length);
    if (tight > reach + EXACT) return fault('band-too-short', `'${part}' is ${say(length)} mm long at rest and reaches ${say(reach)} mm${stretch ? ` with ${say(100 * stretch)}% of stretch` : ''}. Its way is ${say(tight)} mm.`, `Make it at least ${say(tight / (1 + stretch) + 0.0005)} mm long, let it stretch more, or move a support or an end back.`, { observed: tight, limit: reach, unit: 'mm', numbers: { atRest: length, needed: tight, reach } });
    if (length > tight + EXACT) return fault('band-too-long', `'${part}' is ${say(length)} mm long at rest and its way ${say(tight)} mm, so ${say(length - tight)} mm are left over, and a free band has nowhere to hang.`, 'Make it shorter, or move an end or a support away.', { observed: length, limit: tight, unit: 'mm', numbers: { atRest: length, needed: tight } });
    Object.assign(numbers, { atRest: length, now: tight, stretch: pulled - 1 });
  }
  // Turning about the middle makes the edges longer than it, between supports and on one that it crosses at a slant.
  const slants = runs.map(({ turned, at }) => (turned ? 0 : Math.max(...Array.from({ length: ALONG + 1 }, (_, i) => Math.abs(at(i / ALONG).twist))))), edge = Math.max(0, ...runs.map(({ turned }, i) => Math.hypot(1, (turned ? turned.by / turned.over : slants[i]) * (width / 2)) - 1));
  if (most !== undefined) for (const [i, { turned, length, at }] of runs.entries()) if (turned) {
    const room = (1 + most) / pulled, now = Math.hypot(1, (turned.by / turned.over) * (width / 2)), least = room > 1 ? (Math.abs(turned.by) * (width / 2)) / Math.sqrt(room * room - 1) + length - turned.over : Infinity;
    if (now > room) return fault('turns-too-suddenly', `'${part}' turns ${say(Math.abs(turned.by) / (Math.PI / 180))} degrees about its middle on ${say(turned.over)} mm of free stretch ${i / 2}, which stretches its edges by ${say(100 * (now * pulled - 1))}%, and ${say(100 * most)}% is allowed.`, Number.isFinite(least) ? `That stretch needs ${say(least + 0.0005)} mm. Or make the band narrower, let it stretch more, or turn the support.` : 'Its own length already takes all of that. Make it longer.', { at: at(0.5).point, observed: now * pulled - 1, limit: most, unit: 'ratio', ...(Number.isFinite(least) ? { numbers: { free: length, needed: least } } : {}) });
  }
  if (most !== undefined) for (const [i, { on, at }] of runs.entries()) {
    const now = Math.hypot(1, slants[i] * (width / 2)) * pulled - 1;
    if (on !== undefined && now > most) return fault('lies-at-a-slant', `'${part}' crosses '${passed[on].shape.part}' at a slant and winds along it, which stretches its edges by ${say(100 * now)}%, and ${say(100 * most)}% is allowed.`, 'Turn the support square to the band, or make the band narrower or let it stretch more.', { parts: [part, passed[on].shape.part], at: at(0.5).point, observed: now, limit: most, unit: 'ratio' });
  }
  const touches: Banded['touches'] = [], stretches: string[] = [];
  let highest = 0;
  for (const run of runs) {
    const own = run.on === undefined ? undefined : passed[run.on];
    let bend = 0, sharpest = from, low = 0, where = from;
    for (let i = 0; i <= ALONG; i++) {
      const { point, across: wide, bend: k, twist } = run.at(i / ALONG);
      if (Math.abs(k) > bend) [bend, sharpest] = [Math.abs(k), point];
      bend = Math.max(bend, Math.abs(twist));
      for (let j = -ACROSS; j <= ACROSS; j++) {
        const at = mad(point, wide, (j / ACROSS) * flat);
        for (const o of passed) {
          const clear = o.support.clearance(at) - o.gap;
          if (o === own) { if (clear < low) [low, where] = [clear, at]; if (clear > highest) highest = clear; }
          else if (clear < -SQUARE) return fault('route-blocked', `On its way '${part}' runs into '${o.shape.part}'.`, 'Change `side` or the order, or move the support.', { parts: [part, o.shape.part], at });
        }
      }
    }
    if (!own) continue;
    const { shape } = own;
    if (low < -SQUARE) return fault('support-not-square', `Across the width of '${part}' the surface of '${shape.part}' stands ${(-low).toFixed(3)} mm higher than under its middle, and ${SQUARE} mm is the most.`, 'Make the band narrower, or lead it where the support does not curve up beside it.', { parts: [part, shape.part], at: where, observed: -low, limit: SQUARE, unit: 'mm' });
    if (1 / bend < TIGHTEST * thickness) return fault('bends-too-tightly', `'${part}' bends round '${shape.part}' with a radius of ${(1 / bend).toFixed(3)} mm in its middle, and ${(TIGHTEST * thickness).toFixed(3)} mm is the least for its thickness.`, 'Make the band thinner, or the support rounder there.', { parts: [part, shape.part], at: sharpest, observed: 1 / bend, limit: TIGHTEST * thickness, unit: 'mm' });
    const at = run.at(0.5).point, reach = Math.max(dist(at, run.at(0).point), dist(at, run.at(1).point)) + width / 2;
    touches.push({ part: shape.part, zone: { at, reach, edge: Math.max(0.05 * width, Math.sqrt(8 * SAG / Math.max(bend, 1e-9))) } });
    let turn = 0; for (let i = 0; i < ALONG; i++) turn += (run.at((i + 0.5) / ALONG).bend * run.length) / ALONG;
    stretches.push(`${run.length.toFixed(3)} mm on '${shape.part}', over ${Math.abs(turn / (Math.PI / 180)).toFixed(1)} degrees`);
  }
  const carrier = new WoundBand(part, runs, width, thickness, SAG);
  Object.assign(numbers, { edgesStretch: (1 + edge) * pulled - 1, edgesOff: highest });
  return { carrier, touches, notes: [{ code: 'band-length', parts: [part, ...new Set(over.map((o) => o.shape.part))], observed: Number(tight.toFixed(3)), unit: 'mm', numbers, message: `'${part}' is ${tight.toFixed(3)} mm long in its middle${material ? `, ${material.length.toFixed(3)} mm at rest` : ''}${stretches.length ? `: ${stretches.join('; ')}` : ''}. Its edges stretch by up to ${(100 * numbers.edgesStretch).toFixed(2)}% and stand off what it lies on by up to ${highest.toFixed(3)} mm.` }] };
}
