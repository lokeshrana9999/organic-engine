// A shape as a map of space leaves it, such as that of a press. It keeps the addresses of the shape at rest.
import type { SweepCarrier } from '../../carriers/sweep.ts';
import type { Carrier, FineZone, Mesh, SurfacePoint, Vec3 } from '../../contract/types.ts';
import { principal } from '../../math/curvature.ts';
import { cross, dot, mul, unit } from '../../math/vec.ts';
import type { pressed } from './map.ts';

export class PressedCarrier implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: Carrier['charts'];
  readonly rest: Carrier['rest'];
  readonly plain: SweepCarrier;
  /** Where a place goes. */
  private readonly map: (p: Vec3) => ReturnType<typeof pressed>;
  /** How much longer its surface gets at most, as a share. */
  private readonly wider: number;

  constructor(plain: SweepCarrier, map: (p: Vec3) => ReturnType<typeof pressed>, wider: number) {
    this.plain = plain; this.map = map; this.wider = wider;
    this.part = plain.part; this.kind = plain.kind; this.charts = plain.charts; this.rest = plain.rest;
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    // Turns down an address the shape doesn't have.
    this.plain.held(chart, u, v);
    const { point, normal: was, a, b, wide, by, forms: [ring, mixed, long] } = this.plain.formsAt(u, v), to = this.map(point), [A, B] = [a, b].map(to.carry), normal = unit(cross(A, B));
    return {
      point: to.point, normal, du: mul(A, wide), dv: B,
      get curvature() {
        // What bent before still does, by the share of the old way out that is left, and the map bends what runs along the surface.
        const [c, d] = by, kept = dot(normal, to.carry(was)), form = (x: Vec3, y: Vec3, before: number): number => kept * before + dot(normal, to.bent(x, y));
        return principal(to.carry(c), to.carry(d), form(c, c, ring), form(c, d, mixed), form(d, d, long));
      },
    };
  }

  held(chart: string, u: number, v: number): number { return this.plain.held(chart, u, v); }

  tessellate(edge: number, fine?: readonly FineZone[]): Mesh {
    const mesh = this.plain.tessellate(edge / (1 + this.wider), fine), positions = mesh.positions.slice(), surfaceNormals = mesh.surfaceNormals.slice(), bend = mesh.bend.slice(), known = new Map<number, Vec3>();
    for (let v = 0; v < mesh.pointId.length; v++) {
      const s = this.evaluate(this.charts[mesh.vertexChart[v]].id, mesh.uv[2 * v], mesh.uv[2 * v + 1]), id = mesh.pointId[v];
      if (!known.has(id)) known.set(id, s.point);
      positions.set(known.get(id)!, 3 * v);
      surfaceNormals.set(s.normal, 3 * v);
      bend[v] = Math.max(0, s.curvature[0]);
    }
    return { ...mesh, positions, surfaceNormals, bend };
  }
}
