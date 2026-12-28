// Relief that effects raise on a finished surface: each is a pattern, limited to a place, and laid over the ones before it.
import type { Carrier, DetailLayer, RestShape, Vec3 } from '../contract/types.ts';
import { IssueError, SOFT, type Change, type Move, type Push } from '../carriers/index.ts';
import { CompiledField, compiledUnder } from '../compiled/index.ts';
import { arc, band, constant, everywhere, face, larger, nearEdge, noise, offEnds, product, profile, reach, replace, ridges, side, skin, spotOn, strength, stretch, sum, turn, wave, type Field } from '../fields/index.ts';
import { makeNetwork, wholeNetworks, type Network } from '../networks/index.ts';
import { goesRound, inPlaces, zoneOf } from './zones.ts';
import { COUNT, REPEATS, type Displace, type MoveEnd, type Pattern, type Relief } from './effects.ts';

/** How much of a part's length its parent hides, as a share of the whole length. Everything written along it counts from there. */
export type Hidden = number;

const directionOf = ({ make, direction }: Pattern): number | [number, number][] => direction ?? REPEATS[make];
const levelWay = (direction: number | [number, number][]): boolean => typeof direction === 'number' && direction % 180 === 0;
/** Whether a pattern is the same all the way around, so that it can run over the ends of a closed shape. */
const level = ({ make, ...p }: Pattern): boolean => make === 'even' || make === 'network' || (make !== 'bumps' && make !== 'noise' && levelWay(directionOf({ make, ...p })));

/** An effect of a part whose start lies inside its parent, in shares of the whole length. Written like this on that length it raises the same relief. */
export function inWhole<E extends Relief>(e: E, on: RestShape, hidden: Hidden): E {
  const { field, where } = e, seen = 1 - hidden, at = (x: number): number => (x === 1 ? 1 : hidden + x * seen), { make } = field, given = directionOf(field), [direction, first] = typeof given === 'number' ? [given, given] : [given.map(([x, a]): [number, number] => [x === 0 ? 0 : at(x), a]), given[0][1]], c = Math.cos((first * Math.PI) / 180);
  if ((make === 'even' || make === 'network') && !hidden) return e;
  const shares = ([a, b]: readonly [number, number]): [number, number] => [a === 0 ? 0 : at(a), at(b)], zones = e.zones && inPlaces(e.zones, (p) => (p.along ? { ...p, along: shares(p.along) } : p));
  // Counts go by the length that shows, and crests by where that starts.
  const spacing = field.spacing ?? reach({ ...on, length: on.length * seen }, first) / (field.count ?? COUNT), round = 360 * (make === 'bumps' ? Math.SQRT2 : 1), phase = ((field.phase ?? 0) - (360 * c * hidden * on.length) / spacing) % round;
  const { count: _, ...rest } = field, own: Pattern = make === 'even' || make === 'network' ? field : { ...rest, direction, spacing, ...(make === 'noise' ? {} : { phase }) };
  if (!hidden) return { ...e, field: own };
  const [a, b] = where.along ?? [0, 1], ends = +(a > 0) + +(b < 1), room = (b - a) / Math.max(1, ends), asked = where.soft ?? Math.min(SOFT, room);
  const soft = Array.isArray(asked) ? [asked[0] * seen, asked[1] * seen] as const : (asked as number) * seen;
  return {
    ...e, field: own, ...(zones ? { zones } : {}), where: { ...where, along: [a === 0 ? 0 : at(a), at(b)], soft },
    ...(e.profile ? { profile: [[0, e.profile[0][1]], ...e.profile.map(([x, y]) => [at(x), y] as const)] } : {}),
  };
}

function patternOf(on: RestShape, { make, spacing, direction, phase = 0, share, stretch: long, of, uneven, layers, seed: its }: Pattern, whole: number, name: string, networks: (name: string) => Network): Field {
  const seed = its ?? whole, lines = uneven ? { uneven, seed, name } : {}, turned = (by: number): number | [number, number][] => (typeof direction === 'number' ? direction + by : direction!.map(([x, a]) => [x, a + by]));
  switch (make) {
    case 'even': return constant(1);
    case 'network': return networks(of!).field;
    case 'waves': return wave(on, { spacing, direction, phase, ...lines });
    // Where two sets of lines cross. Neither may become rings on a slim shape, or nothing would cross.
    case 'bumps': return product(...[-45, 45].map((by) => ridges(on, { spacing, direction: turned(by), phase: phase * Math.SQRT1_2, share: share ?? 0.9, least: 1, ...lines, ...(uneven ? { name: `${name}/${by}` } : {}) })));
    case 'noise': return noise(on, { seed, name, spacing: spacing!, stretch: long, direction, ...(layers ? { layers } : {}) });
    default: return ridges(on, { spacing, direction, phase: phase + (make === 'rings' ? 180 : 0), share, ...lines });
  }
}

/** Where an effect holds, with a fade at every limit that is not the part's own end. */
export function placeOf(on: RestShape, { field, where, profile: rows, zones }: Relief, /** Whether it grows all the way from where `fromEdge` begins to the edge. */ grows = false): Field {
  const { along: [from, to] = [0, 1], soft, side: half, across, around, face: which, fromEdge, softAcross } = where, out: Field[] = [];
  if (from > 0 || to < 1) {
    const [near, far] = Array.isArray(soft) ? soft as readonly [number, number] : [soft as number | undefined, soft as number | undefined], room = (to - from) / (+(from > 0) + +(to < 1));
    const first = near ?? Math.min(SOFT, room), last = far ?? Math.min(SOFT, room);
    out.push(...(first === last ? [stretch(on, [from, to], first)] : [stretch(on, [from, 1], first), stretch(on, [0, to], last)]));
  }
  const fits = (room: number): number => softAcross ?? Math.min(SOFT, room);
  // What grows towards the edge starts as gently on one side; a short fade there would only ask for a finer mesh.
  if (half) out.push(side(on, half, softAcross ?? Math.min(1, grows && fromEdge ? fromEdge : SOFT)));
  if (across) out.push(band(on, across, fits((across[1] - across[0]) / Math.max(1, +(across[0] > -1) + +(across[1] < 1)))));
  if (around) out.push(turn(on, around, fits((around[1] - around[0]) / 720)));
  if (which === 'outer' || which === 'inner' || on.open) out.push(skin(on, which as 'outer' | 'inner' | undefined ?? 'outer', Math.min(on.wide / (2 * Math.PI), on.length / 4)));
  else if (which || on.sharp) out.push(face(on, which ?? 'both', fits(1)));
  if (fromEdge !== undefined) out.push(nearEdge(on, fromEdge, softAcross ?? (grows ? fromEdge : Math.min(SOFT, fromEdge))));
  // Where every way around meets in one point there is no saying what lies around it.
  if (!on.sheet && (around || !level(field) || (zones && goesRound(zones)))) out.push(offEnds(on, Math.min(on.wide / (2 * Math.PI), on.length / 4)));
  if (rows) out.push(profile(on, 'along', rows));
  if (zones) {
    const { only } = zones, own = Array.isArray(soft) ? Math.min(...soft) : soft as number | undefined;
    if (only?.along && on.round) out.push(arc(on, only.along, own ?? Math.min(SOFT, (only.along[1] - only.along[0]) / 2)));
    if (only) out.push(placeOf(on, { name: '', amount: 1, mode: 'add', field: { make: 'even' }, where: { ...(only.along && !on.round ? { along: only.along, ...(own === undefined ? {} : { soft: own }) } : {}), ...(only.across ? { across: only.across } : {}), ...(only.around ? { around: only.around } : {}), ...(only.face ? { face: only.face } : {}), ...(softAcross === undefined ? {} : { softAcross }) } }));
    out.push(zoneOf(on, zones, { along: own, across: softAcross }));
  }
  return out.length ? product(...out) : everywhere;
}

/** The pattern of an effect in its place, on a shape that is neither hidden nor has networks. */
export function patternOn(on: RestShape, given: Relief, seed: number, name: string): Field {
  const e = inWhole(given, on, 0);
  return product(patternOf(on, e.field, seed, `${name}/${e.name}`, () => { throw new Error('There are no networks here.'); }), placeOf(on, e, true));
}

/** What of a part has to stay where it is, as shares of the whole length: where it comes out of its parent or stands fast, and how far around that. */
export interface Kept { hidden: Hidden; start: number; end: number }

/** The effects that move a finished shape, in shares of the whole length. One that runs to a kept end stops before it, with its usual fade. */
export const changesInWhole = (displaces: readonly Displace[], moves: readonly MoveEnd[], on: RestShape, { hidden, start, end }: Kept): { displaces: Displace[]; moves: MoveEnd[] } => ({
  displaces: displaces.map((d) => {
    const e = inWhole(d, on, hidden), [a, b] = e.where.along ?? [0, 1], from = Math.max(a, start), to = Math.min(b, 1 - end);
    if (from === a && to === b) return e;
    // Its own fades stay as they were asked for. What stops it before a kept place takes the usual one, or what is left.
    const { soft } = e.where, [near, far] = Array.isArray(soft) ? soft as readonly [number, number] : [soft as number | undefined, soft as number | undefined];
    const wide = to - from, ends = +(from > 0) + +(to < 1), usual = Math.min(SOFT, wide / ends), own = [from > a || from === 0 ? 0 : near ?? usual, to < b || to === 1 ? 0 : far ?? usual], left = wide - own[0] - own[1];
    const kept = Math.min(SOFT, left / (+(from > a) + +(to < b))), shown = (x: number): number => +((x - hidden) / (1 - hidden)).toFixed(3);
    if (!(kept > LEAST_FADE)) {
      const held = [...(from > a ? [`up to ${shown(from)} at its start`] : []), ...(to < b ? [`from ${shown(to)} on at its end`] : [])].join(' and ');
      throw new IssueError({ code: 'bad-region', parts: [on.part], message: `Effect '${d.name}': '${on.part}' is held where it is joined or fixed, ${held} (shares of its length), so there is no room for this stretch and its soft edge.`, hint: 'Let the stretch reach further from there, or make soft smaller.' });
    }
    return { ...e, where: { ...e.where, along: [from, to] as const, soft: [from > a ? kept : own[0] || kept, to < b ? kept : own[1] || kept] as const } };
  }),
  moves: moves.map(({ along: [a, b], soft, ...m }) => {
    const from = a === 0 ? 0 : hidden + a * (1 - hidden), to = b === 1 ? 1 : hidden + b * (1 - hidden), held = b === 1 ? Math.max(from, start) : from;
    return { ...m, along: [held, to] as const, soft: Math.max(LEAST_FADE, soft * (1 - hidden) - (held - from)) };
  }),
});
const LEAST_FADE = 0.002;

/** The change that these effects, given in shares of the whole length, make to a finished shape. */
export function changeOf(on: Carrier, { displaces, moves }: { displaces: readonly Displace[]; moves: readonly MoveEnd[] }, { seed, networks, hidden, turned }: { seed: number; networks?: Readonly<Record<string, unknown>>; hidden: Hidden; /** From the axes that a move is written in to those of the world. */ turned: (v: Vec3) => Vec3 }): Change {
  const rest = on.rest!, written = wholeNetworks(networks, hidden), named = <T>(name: string, make: () => T): T => {
    try { return make(); } catch (error) {
      if (!(error instanceof IssueError)) throw error;
      throw new IssueError({ ...error.issue, message: `Effect '${name}': ${error.issue.message}` });
    }
  };
  return {
    pushes: displaces.map((e) => named(e.name, (): Push => {
      const { along: [from, to] = [0, 1], side: half } = e.where, net = (name: string): Network => {
        const made = makeNetwork(rest, name, written[name], seed, on);
        if (made.strands.some((s) => s.face)) throw new IssueError({ code: 'one-face', parts: [on.part], message: `network '${name}' runs from one face to the other, and a displace moves both at once.`, hint: 'Leave out onward, or use relief.' });
        return made;
      };
      const pattern = patternOf(rest, e.field, seed, `${rest.part}/${e.name}`, net), place = placeOf(rest, e, true);
      return { name: e.name, amount: e.amount, field: product(pattern, place), ...(e.longer === undefined ? {} : { longer: { times: e.longer, along: [from, to], ...(half ? { side: half } : {}) } }) };
    })),
    moves: moves.map(({ along: [a, b], soft, shift, turn: angles, ...m }): Move => ({ ...m, shift: turned(shift), turn: turned(angles), ...(b === 1 ? { held: a, free: soft >= b - a ? b : a + soft } : { held: b, free: soft >= b - a ? a : b - soft }) })),
  };
}

/** Everything the relief effects of a part raise on it, as one layer, or nothing when it has none. `rest` is the shape it is described on. */
export function layerOfEffects(rest: RestShape, effects: readonly Relief[], { seed, hidden = 0, off = [], networks }: { seed: number; /** The networks of the part, as its recipe has them. */ networks?: Readonly<Record<string, unknown>>; hidden?: Hidden; /** Further regions that keep it off places such as joins, on a carrier. */ off?: readonly Field[] }, on?: Carrier): DetailLayer | undefined {
  if (!effects.length) return undefined;
  const written = wholeNetworks(networks, hidden), made = new Map<string, Network>(), network = (name: string, face?: string): Network => {
    // Lines are laid on a carrier's first chart, so for the inner face that one comes first.
    const key = `${face === 'inner' ? 'inner' : ''} ${name}`, inside = on && face === 'inner' ? (Object.create(on, { charts: { value: on.charts.toSorted((a, b) => +(b.id === face) - +(a.id === face)) } }) as Carrier) : on;
    if (!made.has(key)) made.set(key, makeNetwork(rest, name, written[name], seed, inside));
    return made.get(key)!;
  };
  const all = effects.map((given) => {
    try {
      const e = inWhole(given, rest, hidden), its = (net: string): Network => network(net, e.where.face), pattern = strength(patternOf(rest, e.field, seed, `${rest.part}/${e.name}`, its), e.amount), place = placeOf(rest, e);
      return { name: e.name, mode: e.mode, of: e.field.make === 'network' ? its(e.field.of!) : undefined, face: rest.open ? (e.where.face === 'inner' ? 'inner' : 'side') : e.where.face, pattern, place, alone: product(pattern, place) };
    } catch (error) {
      if (!(error instanceof IssueError)) throw error;
      throw new IssueError({ ...error.issue, message: `Effect '${given.name}': ${error.issue.message}` });
    }
  });
  let field: Field = constant(0);
  for (const { mode, pattern, place, alone } of all) field = mode === 'add' ? sum(field, alone) : replace(field, mode === 'larger' ? larger(field, pattern) : pattern, place);
  // The compiled library works a field out where the shape has a twin there and every part of the field has its numbers.
  const under = on && compiledUnder(on), index = new Map(on?.charts.map((c, i) => [c.id, i])), quick = (list?: readonly number[]) => {
    if (!under || !list) return undefined;
    const made = new CompiledField(list);
    return (chart: string, u: number, v: number) => made.on(under, index.get(chart)!, u, v);
  };
  const height = (f: Field) => {
    const at = quick(f.list) ?? ((chart: string, u: number, v: number) => f.at(spot(chart, u, v)));
    return (chart: string, u: number, v: number) => { const [h, hu, hv] = at(chart, u, v); return { h, slope: [hu, hv] as [number, number] }; };
  };
  const whole = off.length ? product(field, ...off) : field;
  const spot = (chart: string, u: number, v: number) => (on ? spotOn(on, chart, u, v) : { chart, u, v, rest: rest.at(chart, u, v), get surface(): never { throw new Error('A shape at rest has no surface.'); } });
  const drawn = all.filter((e) => e.of?.edges && e.of.strands.length), slim = drawn.map(({ of }) => ({ ...of!.narrowest!, name: `${of!.name}.${of!.narrowest!.name}`, edges: of!.edges })).sort((a, b) => a.width / a.edges - b.width / b.edges)[0];
  const wish = drawn.length ? quick([...drawn, ...off].every((x) => ('place' in x ? x.place : x).list) ? [17, drawn.length].concat(...drawn.map((e) => [...e.of!.list, ...e.place.list!]), off.length, ...off.map((f) => [...f.list!])) : undefined) : undefined;
  return {
    ...(drawn.length ? { finer: {
      narrowest: slim, probe: slim.width,
      edgeAt: wish ? (chart: string, u: number, v: number) => wish(chart, u, v)[0] : (chart: string, u: number, v: number) => { const at = spot(chart, u, v); return drawn.reduce((least, e) => { const edge = e.of!.edgeAt(at); return edge < least && e.place.at(at)[0] > 0 && off.every((f) => f.at(at)[0] > 0) ? edge : least; }, Infinity); },
    } } : {}),
    id: `${rest.part}:effects`, part: rest.part, wavelength: Math.min(...all.map((e) => e.pattern.feature)),
    height: height(whole), ...(off.length ? { asked: height(field) } : {}),
    // What lies on one face raises nothing on the other, nor on the rim. A hair more, as rounding may carry a mix past its parts.
    bound: ({ chart }) => all.reduce((most, e) => most + (e.face && e.face !== chart ? 0 : e.pattern.bound), 0) * (1 + 1e-12),
    names: all.map((e) => e.name),
    most: (chart, u, v) => { const at = spot(chart, u, v); return all.reduce((best, e) => { const size = Math.abs(e.alone.at(at)[0]); return size > best.size ? { name: e.name, size } : best; }, { name: all[0].name, size: 0 }).name; },
  };
}
