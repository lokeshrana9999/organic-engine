// What a part was before anything pulled at it: what `material` has the checker compare the finished shape with.
import type { Carrier, Issue, MaterialDeclaration, Mesh } from '../contract/types.ts';
import { NO_CHART } from '../contract/types.ts';
import { facesAcross } from './walls.ts';
import type { Field } from './schema.ts';
import type { Filled } from './types.ts';

export const MATERIAL: Field = {
  is: 'group', optional: true, help: "How much its material may give, from the shape at rest to the finished one: describe('material').", fields: {
    stretch: { is: 'number', min: 0, max: 10, unit: 'ratio', optional: true, help: 'Most that any place may get longer, or its wall thicker, such as 0.02.' },
    squeeze: { is: 'number', min: 0, max: 1, unit: 'ratio', optional: true, help: 'Most that any place may get shorter, or its wall thinner.' },
    keepArea: { is: 'number', min: 0, max: 1, unit: 'ratio', optional: true, help: 'Most that its whole area may drift, such as 0.03.' },
    keepVolume: { is: 'number', min: 0, max: 1, unit: 'ratio', optional: true, help: 'Most that its whole volume may drift, such as 0.03.' },
  },
};

/** Effects that push or pull at a part of any kind. What only turns it is undone for sheets and patches alone, which are flat, or as their curves say, at rest. */
const PULLS = ['displace', 'move'];

/** The part as it is at rest: a sheet lies flat, a tube or solid runs as it was drawn with nothing pressing or pushing at it, and patches fill their curves. */
export function atRest(p: Filled): Filled {
  const { press: _p, soft: _s, strokes: _d, layers: _l, material: _m, keepWall: _k, leastRadius: _r, effects, ...f } = p.f, flat = p.type === 'sheet' || p.type === 'patches';
  return { ...p, f: { ...f, ...(p.type === 'sheet' ? { bend: 0, sway: 0, twist: 0, cup: 0 } : {}), effects: Object.fromEntries(Object.entries((effects ?? {}) as Record<string, { do: string }>).filter(([, e]) => e.do === 'relief' || (!flat && !PULLS.includes(e.do)))) } };
}

/** Stations of the middle line, and places round it at each. */
const STATIONS = 200, ROUND = 16;

export function materialOf({ name, f }: Filled, rest: Carrier, m: Mesh): MaterialDeclaration {
  const part = m.parts.findIndex((p) => p.name === name), ids = m.parts[part].charts.map((c) => c.id), own = new Set(rest.charts.map((c) => c.id)), faces = facesAcross(rest, ids), across = new Map([...faces].map(([a, b]) => [ids.indexOf(a), ids.indexOf(b)]));
  const at: number[] = [], places: number[] = [], normals: number[] = [], over: number[] = [];
  for (let v = 0; v < m.pointId.length; v++) {
    const chart = m.vertexChart[v];
    if (m.vertexPart[v] !== part || chart === NO_CHART || !own.has(ids[chart])) continue;
    at.push(v);
    const got = rest.evaluate(ids[chart], m.uv[2 * v], m.uv[2 * v + 1]);
    places.push(...got.point);
    normals.push(...got.normal);
    over.push(across.get(chart) ?? chart);
  }
  const sheet = rest.kind === 'sheet' && ids.includes('front') && ids.includes('back'), main = ids.indexOf(rest.charts[0].id), { stretch, squeeze, keepArea, keepVolume } = f.material;
  const line = rest.rest && !rest.rest.round ? Array.from({ length: STATIONS + 1 }, (_, i) => {
    const v = i / STATIONS;
    return sheet ? ['front', 'back'].map((id) => ({ chart: ids.indexOf(id), u: 0.5, v })) : Array.from({ length: ROUND }, (_, k) => ({ chart: main, u: k / ROUND, v }));
  }) : [];
  return {
    part: name, ...Object.fromEntries(Object.entries({ stretch, squeeze, area: keepArea, volume: keepVolume }).filter(([, x]) => x !== undefined)),
    at: Uint32Array.from(at), places: Float64Array.from(places), normals: Float64Array.from(normals), across: Uint16Array.from(over), line,
  };
}

/** What is wrong with it as it is written. */
export function materialSpecIssues(name: string, f: Record<string, any>): Issue[] {
  return f.material && !Object.values(f.material).some((x) => x !== undefined) ? [{ code: 'missing', message: `parts.${name}.material says nothing that may not change.`, parts: [name], hint: 'Give stretch, squeeze, keepArea or keepVolume.' }] : [];
}
