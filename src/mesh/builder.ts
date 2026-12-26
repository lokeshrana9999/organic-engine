// Collects one part's vertices and triangles into a contract Mesh.
import type { CarrierKind, Chart, Mesh, SurfacePoint } from '../contract/types.ts';

export class PartBuilder {
  private readonly part: string;
  private readonly kind: CarrierKind;
  private readonly charts: readonly Chart[];
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uv: number[] = [];
  private readonly chart: number[] = [];
  private readonly bend: number[] = [];
  private readonly pointId: number[] = [];
  private readonly indices: number[] = [];
  private points = 0;

  constructor(part: string, kind: CarrierKind, charts: readonly Chart[]) {
    this.part = part;
    this.kind = kind;
    this.charts = charts;
  }

  /**
   * Add a vertex. With `weldTo` it is the same point of the surface as that earlier vertex: it
   * takes over the position bytes, so rounding in two charts can never open a hairline crack.
   */
  vertex(chart: number, u: number, v: number, s: SurfacePoint, weldTo = -1): number {
    const i = this.pointId.length;
    for (let d = 0; d < 3; d++) this.positions.push(weldTo < 0 ? s.point[d] : this.positions[3 * weldTo + d]);
    this.pointId.push(weldTo < 0 ? this.points++ : this.pointId[weldTo]);
    this.normals.push(s.normal[0], s.normal[1], s.normal[2]);
    this.uv.push(u, v);
    this.chart.push(chart);
    this.bend.push(Math.max(0, s.curvature[0], s.curvature[1]));
    return i;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  finish(): Mesh {
    const n = this.pointId.length;
    return {
      units: 'mm',
      parts: [{ name: this.part, kind: this.kind, charts: this.charts, closed: true }],
      positions: new Float64Array(this.positions),
      indices: new Uint32Array(this.indices),
      trianglePart: new Uint16Array(this.indices.length / 3),
      vertexPart: new Uint16Array(n),
      vertexChart: new Uint16Array(this.chart),
      uv: new Float64Array(this.uv),
      pointId: new Uint32Array(this.pointId),
      surfaceNormals: new Float64Array(this.normals),
      relief: new Float64Array(n),
      bend: new Float64Array(this.bend),
    };
  }
}
