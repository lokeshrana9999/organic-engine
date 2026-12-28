// A part made of patches: its shape from what the recipe says, and the relief on single patches.
import type { DetailLayer, Issue } from '../contract/types.ts';
import { makePatches, type Made, type PatchesCarrier } from '../carriers/index.ts';
import { strength, sum } from '../fields/index.ts';
import { displacesOf, effectsOf, reliefsOf, type Relief } from './effects.ts';
import { drawnOnPatches, fitting, strokesOf } from './strokes.ts';
import { layerOfEffects, patternOn } from './surface.ts';
import type { PlaceSpec } from './touch.ts';
import type { Filled } from './types.ts';
import { inPlaces } from './zones.ts';

/** The windows that pieces of patches cut in two lie in, in shares of their patch. */
type Windows = ReadonlyMap<string, { patch: string; u: readonly [number, number]; v: readonly [number, number] }>;
function windowsOf({ patches, cuts = {} }: Filled['f']): Windows {
  const all = new Map(Object.keys(patches).map((patch): [string, { patch: string; u: [number, number]; v: [number, number] }] => [patch, { patch, u: [0, 1], v: [0, 1] }])), left = Object.values(cuts as Record<string, { patch: string; by: 'along' | 'across'; at: number; into: [string, string] }>);
  // A piece can be cut again, so each cut waits for the one it goes on from.
  for (let some = true; some && left.length;) { some = false; for (let i = left.length; i--;) { const { patch, by, at, into } = left[i], p = all.get(patch); if (!p) continue; const key = by === 'along' ? 'u' : 'v', [a, b] = p[key], x = a + at * (b - a); all.set(into[0], { ...p, [key]: [a, x] }); all.set(into[1], { ...p, [key]: [x, b] }); left.splice(i, 1); some = true; } }
  return all;
}
/** An effect on a patch with the places it names in shares of that patch. Those on other patches say nothing here. */
function onPatch<E extends Relief>(e: E, patch: string, windows: Windows): E {
  if (!e.zones) return e;
  const zones = inPlaces(e.zones, (p): PlaceSpec | undefined => {
    if (p.patch === undefined) return p;
    const w = windows.get(p.patch);
    if (w?.patch !== patch) return undefined;
    const { patch: _, along = [0, 1], across = [-1, 1], ...rest } = p, u = along.map((x) => w.u[0] + x * (w.u[1] - w.u[0])), v = across.map((x) => 1 - 2 * (w.v[0] + ((1 - x) / 2) * (w.v[1] - w.v[0])));
    return { ...rest, along: [u[0], u[1]], across: [v[0], v[1]] };
  });
  // Kept to a place on another patch, it is nowhere on this one.
  return zones ? { ...e, zones } : { ...e, amount: 0, zones: undefined };
}

const patchOf = (f: Filled['f'], effect: string): string => f.effects[effect].where.patch;

export function patches({ name, f }: Filled, seed: number): { carrier: PatchesCarrier; issues?: undefined } | { carrier?: undefined; issues: Issue[] } {
  const strokes = strokesOf(f), windows = windowsOf(f), pushed = displacesOf(f.effects), on = [...new Set(pushed.map((d) => patchOf(f, d.name)))];
  const make = (strokes: readonly ReturnType<typeof strokesOf>[number][]): Made => makePatches({
    part: name, points: f.points, curves: f.curves, patches: f.patches, thickness: f.thickness, axis: f.axis, effects: effectsOf(f.effects), cuts: f.cuts, ...(strokes.length ? { strokes: (at: PatchesCarrier) => drawnOnPatches(at, strokes) } : {}),
    pushes: Object.fromEntries(on.map((patch) => [patch, (rest) => pushed.filter((d) => patchOf(f, d.name) === patch).map((given) => onPatch(given, patch, windows)).map((d) => strength(patternOn(rest, d, seed, `${name}/${patch}`), d.amount)).reduce((a, b) => sum(a, b))])),
  });
  const got = fitting(make(strokes), strokes, make);
  return got.status === 'ok' ? { carrier: got.carrier as PatchesCarrier } : { issues: got.issues };
}

/** What relief effects raise on the patches of a part, as one layer. */
export function reliefOnPatches(on: PatchesCarrier, f: Filled['f'], seed: number): DetailLayer | undefined {
  const windows = windowsOf(f), reliefs = reliefsOf(f.effects), by = new Map<string, Relief[]>();
  if (!reliefs.length) return undefined;
  for (const r of reliefs) { const patch = patchOf(f, r.name); by.set(patch, [...(by.get(patch) ?? []), onPatch(r, patch, windows)]); }
  const layers = new Map([...by].map(([patch, list]) => [patch, layerOfEffects(on.restOf(on.patchNamed(patch)), list, { seed })!])), all = [...layers.values()];
  return {
    id: `${on.part}:effects`, part: on.part, wavelength: Math.min(...all.map((l) => l.wavelength)), names: all.flatMap((l) => l.names!),
    height(chart, u, v) {
      const at = on.placeIn(chart, u, v), layer = at && layers.get(at.patch);
      if (!layer) return { h: 0, slope: [0, 0] };
      const { h, slope: [a, b] } = layer.height(at.face, at.u, at.v);
      return { h, slope: at.folded ? [-b, -a] : [a, b] };
    },
    bound({ chart, ...region }) { const at = on.placeIn(chart, 0, 0), layer = at && layers.get(at.patch); return layer ? layer.bound({ ...region, chart: at.face }) : 0; },
    most(chart, u, v) { const at = on.placeIn(chart, u, v), layer = at && layers.get(at.patch); return layer ? layer.most!(at.face, at.u, at.v) : reliefs[0].name; },
  };
}
