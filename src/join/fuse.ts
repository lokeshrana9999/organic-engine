// The walls of holes as faces of the part they go through. While a hole is made it is a part of its own; in the finished mesh
// its wall and its rims are charts of the other part, as the rim of a sheet is.
import { NO_CHART } from '../contract/types.ts';
import type { Carrier, Chart, FineZone, Mesh, SurfacePoint } from '../contract/types.ts';
import { mul } from '../math/vec.ts';

const ROUNDS = ['rim', 'rim-far'];
/** Charts of the roundings of a hole, after those of its wall: two, or one where it stops inside. */
const roundsOf = (wall: readonly Chart[]): Chart[] => ROUNDS.slice(0, wall.some((c) => c.floor !== undefined) ? 1 : 2).map(roundChart);
const nameOf = (hole: string, chart: string): string => `${hole}:${chart}`;
const roundChart = (id: string): Chart => ({ id, periodic: [true, false], restSize: [1, 1] });

/** `into`: the part each hole goes through. The holes go from the list of parts, and vertices and triangles keep their numbers. */
export function fused(mesh: Mesh, into: ReadonlyMap<string, string>): Mesh {
  if (!into.size) return mesh;
  const left = mesh.parts.filter((p) => !into.has(p.name)), charts = new Map(left.map((p) => [p.name, [...p.charts]])), to: number[] = [], shift: number[] = [];
  for (const p of mesh.parts) {
    const home = into.get(p.name) ?? p.name, list = charts.get(home)!;
    to.push(left.findIndex((q) => q.name === home));
    shift.push(into.has(p.name) ? list.length : 0);
    if (into.has(p.name)) list.push(...[...p.charts, ...roundsOf(p.charts)].map((c) => ({ ...c, id: nameOf(p.name, c.id) })));
  }
  return {
    ...mesh, parts: left.map((p) => ({ ...p, charts: charts.get(p.name)! })), trianglePart: mesh.trianglePart.map((p) => to[p]), vertexPart: mesh.vertexPart.map((p) => to[p]),
    vertexChart: mesh.vertexChart.map((c, v) => (c === NO_CHART ? c : c + shift[mesh.vertexPart[v]])),
  };
}

/** A chart that the mesh took over from a hole, and the hole it came from. */
export const holeOf = (chart: string): string | undefined => (chart.includes(':') ? chart.slice(0, chart.indexOf(':')) : undefined);

/** What a hole adds to the part it goes through: its wall, and its roundings as they were laid, on the turned sides. */
export interface Hole { name: string; wall: Carrier; rounds: readonly ((u: number, v: number) => SurfacePoint)[] }

/** A part with the walls of its holes. Its own faces are what they were, also where a hole has taken them away. */
export class PiercedCarrier implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: readonly Chart[];
  readonly rest: Carrier['rest'];
  readonly own: Carrier;
  private readonly holes = new Map<string, { hole: Hole; chart: string }>();

  constructor(own: Carrier, holes: readonly Hole[]) {
    this.own = own;
    this.part = own.part; this.kind = own.kind; this.rest = own.rest;
    const added = holes.flatMap((hole) => [...hole.wall.charts, ...roundsOf(hole.wall.charts)].map((c) => { const id = nameOf(hole.name, c.id); this.holes.set(id, { hole, chart: c.id }); return { ...c, id }; }));
    this.charts = [...own.charts, ...added];
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const at = this.holes.get(chart);
    if (!at) return this.own.evaluate(chart, u, v);
    const round = ROUNDS.indexOf(at.chart);
    if (round < 0) return at.hole.wall.evaluate(at.chart, u, v);
    const s = at.hole.rounds[round](u, v), [hi, lo] = s.curvature;
    return { point: s.point, normal: mul(s.normal, -1), du: s.du, dv: s.dv, curvature: [-lo, -hi] };
  }

  held(chart: string, u: number, v: number): number { return this.holes.has(chart) ? 0 : this.own.held(chart, u, v); }
  tessellate(edge: number, fine?: readonly FineZone[]): Mesh { return this.own.tessellate(edge, fine); }
}
