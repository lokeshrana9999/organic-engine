// Which places lie across a wall from each other, and how thick it was asked to be there: what `keepWall` has the checker measure.
import { HollowCarrier } from '../carriers/hollow.ts';
import { PatchesCarrier } from '../carriers/index.ts';
import type { Carrier, CheckSubject, Mesh, Vec3, WallDeclaration } from '../contract/types.ts';
import { add, dist, mul } from '../math/vec.ts';
import { PiercedCarrier } from '../join/fuse.ts';
import type { Filled, FilledRecipe } from './types.ts';

/** The share of its wall that a part has to keep, if it says so. */
const keepOf = ({ f }: Filled): number | undefined => f.keepWall ?? f.hollow?.keepWall;

/** The walls that the recipe wants kept, on a mesh of it. */
export function wallsIn(recipe: FilledRecipe, carriers: ReadonlyMap<string, Carrier>, mesh: Mesh): Pick<CheckSubject, 'walls'> {
  const walls = recipe.parts.flatMap((p): WallDeclaration[] => {
    const keep = keepOf(p), whole = carriers.get(p.name), c = whole instanceof PiercedCarrier ? whole.own : whole;
    return keep === undefined || !c ? [] : [wallOf(p, keep, c, mesh)];
  });
  return walls.length ? { walls } : {};
}

/** For each chart the one across the wall from it, where there is one. */
export function facesAcross(c: Carrier, ids: readonly string[] = c.charts.map((x) => x.id)): Map<string, string> {
  const one = c instanceof HollowCarrier ? c.charts[0].id : 'front', two = c instanceof HollowCarrier ? 'inner' : 'back';
  return new Map(ids.flatMap((id): [string, string][] => { const to = id === one ? two : id === two ? one : id.endsWith('.front') ? id.replace(/front$/, 'back') : id.endsWith('.back') ? id.replace(/back$/, 'front') : undefined; return to !== undefined && ids.includes(to) ? [[id, to]] : []; }));
}

function wallOf({ name, f }: Filled, keep: number, c: Carrier, m: Mesh): WallDeclaration {
  const index = m.parts.findIndex((p) => p.name === name), ids = m.parts[index].charts.map((x) => x.id);
  const across = new Map([...facesAcross(c, ids)].map(([from, to]) => [ids.indexOf(from), ids.indexOf(to)]));
  // Patches are thinner than they were asked to be beside a crease, so what they were asked for counts.
  const asked = (chart: number, u: number, v: number): number => (c instanceof PatchesCarrier ? f.thickness : dist(c.evaluate(ids[chart], u, v).point, c.evaluate(ids[across.get(chart)!], u, v).point));
  // Rims run along the outline by u and over it by v, but for the edges of a band.
  const rims = new Map(ids.flatMap((id, i): [number, boolean][] => (id === 'rim' || id === 'rim-start' || id.startsWith('rim.') ? [[i, false]] : c.kind === 'sheet' && (id === 'left' || id === 'right') ? [[i, true]] : [])));
  const at: number[] = [], over: number[] = [], uv: number[] = [], mm: number[] = [], beads: { v: number; key: string; place: [string, number, number] }[] = [], ends = new Map<string, number>(), rim: number[] = [], radius: number[] = [];
  for (let v = 0; v < m.pointId.length; v++) {
    if (m.vertexPart[v] !== index) continue;
    const chart = m.vertexChart[v], [x, y] = [m.uv[2 * v], m.uv[2 * v + 1]], turned = rims.get(chart), to = across.get(chart);
    if (to !== undefined) {
      const thick = asked(chart, x, y);
      if (thick > 0) { at.push(v); over.push(to); uv.push(x, y); mm.push(thick); }
    } else if (turned !== undefined) {
      const [along, bead] = turned ? [y, x] : [x, y], key = `${chart} ${along}`;
      if (bead === 0 || bead === 1) ends.set(`${key} ${bead}`, v); else beads.push({ v, key, place: [ids[chart], x, y] });
    }
  }
  for (const { v, key, place: [id, x, y] } of beads) {
    const [a, b] = [ends.get(`${key} 0`), ends.get(`${key} 1`)];
    if (a === undefined || b === undefined) continue;
    const [p, q] = [a, b].map((e): Vec3 => c.evaluate(id, m.uv[2 * e], m.uv[2 * e + 1]).point), r = dist(c.evaluate(id, x, y).point, mul(add(p, q), 0.5));
    if (r > 0) { rim.push(v, a, b); radius.push(r); }
  }
  return { part: name, keep, at: Uint32Array.from(at), across: Uint16Array.from(over), uv: Float64Array.from(uv), mm: Float64Array.from(mm), rim: Uint32Array.from(rim), radius: Float64Array.from(radius) };
}
