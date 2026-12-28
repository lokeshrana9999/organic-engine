// A part made of patches: its shape from what the recipe says, and the relief on single patches.
import type { DetailLayer, Issue } from '../contract/types.ts';
import { makePatches, type Made, type PatchesCarrier } from '../carriers/index.ts';
import { strength, sum } from '../fields/index.ts';
import { displacesOf, effectsOf, reliefsOf, type Relief } from './effects.ts';
import { drawnOnPatches, fitting, strokesOf } from './strokes.ts';
import { layerOfEffects, patternOn } from './surface.ts';
import type { Filled } from './types.ts';

const patchOf = (f: Filled['f'], effect: string): string => f.effects[effect].where.patch;

export function patches({ name, f }: Filled, seed: number): { carrier: PatchesCarrier; issues?: undefined } | { carrier?: undefined; issues: Issue[] } {
  const strokes = strokesOf(f), pushed = displacesOf(f.effects), on = [...new Set(pushed.map((d) => patchOf(f, d.name)))];
  const make = (strokes: readonly ReturnType<typeof strokesOf>[number][]): Made => makePatches({
    part: name, points: f.points, curves: f.curves, patches: f.patches, thickness: f.thickness, axis: f.axis, effects: effectsOf(f.effects), cuts: f.cuts, ...(strokes.length ? { strokes: (at: PatchesCarrier) => drawnOnPatches(at, strokes) } : {}),
    pushes: Object.fromEntries(on.map((patch) => [patch, (rest) => pushed.filter((d) => patchOf(f, d.name) === patch).map((d) => strength(patternOn(rest, d, seed, `${name}/${patch}`), d.amount)).reduce((a, b) => sum(a, b))])),
  });
  const got = fitting(make(strokes), strokes, make);
  return got.status === 'ok' ? { carrier: got.carrier as PatchesCarrier } : { issues: got.issues };
}

/** What relief effects raise on the patches of a part, as one layer. */
export function reliefOnPatches(on: PatchesCarrier, f: Filled['f'], seed: number): DetailLayer | undefined {
  const reliefs = reliefsOf(f.effects), by = new Map<string, Relief[]>();
  if (!reliefs.length) return undefined;
  for (const r of reliefs) { const patch = patchOf(f, r.name); by.set(patch, [...(by.get(patch) ?? []), r]); }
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
