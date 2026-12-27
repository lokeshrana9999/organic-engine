// The same surface seen from its other side: a cavity as if it were filled, and what is solid as if it were hollow. An opening
// through a wall is then a join like any other, laid on the turned surfaces, and what it makes is turned back.
import { NO_CHART } from '../contract/types.ts';
import type { Carrier, FineZone, Mesh, SurfacePoint } from '../contract/types.ts';
import { Compiled, compiledOf, compiledUnder } from '../compiled/index.ts';
import { mul } from '../math/vec.ts';

const meshes = new WeakMap<Mesh, Mesh>(), carriers = new WeakMap<Carrier, Carrier>();

/** Triangles, vertices and addresses keep their numbers; only corners are listed the other way round. */
export function turnedMesh(mesh: Mesh): Mesh {
  const known = meshes.get(mesh);
  if (known) return known;
  const indices = mesh.indices.slice(), made: Mesh = { ...mesh, indices, surfaceNormals: mesh.surfaceNormals.map((x) => -x) };
  for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  meshes.set(mesh, made);
  meshes.set(made, mesh);
  return made;
}

export function turnedCarrier(c: Carrier): Carrier {
  const known = carriers.get(c);
  if (known) return known;
  const made = new TurnedCarrier(c);
  carriers.set(c, made);
  carriers.set(made, c);
  return made;
}

class TurnedCarrier implements Carrier {
  readonly part: string;
  readonly kind: Carrier['kind'];
  readonly charts: Carrier['charts'];
  readonly rest: Carrier['rest'];
  readonly even: Carrier['even'];
  private readonly own: Carrier;
  /** The same in the compiled library, where what it turns has a twin. */
  readonly compiled?: Compiled;
  readonly listed?: Compiled;

  constructor(own: Carrier) {
    this.own = own;
    this.part = own.part; this.kind = own.kind; this.charts = own.charts; this.rest = own.rest; this.even = own.even;
    const [twin, under] = [compiledOf(own), compiledUnder(own)].map((c) => c && new Compiled([5], [c]));
    this.compiled = twin; this.listed = under;
  }

  evaluate(chart: string, u: number, v: number): SurfacePoint {
    const s = this.own.evaluate(chart, u, v);
    return { point: s.point, normal: mul(s.normal, -1), du: s.du, dv: s.dv, get curvature() { const [hi, lo] = s.curvature; return [-lo, -hi] as const; } };
  }

  held(chart: string, u: number, v: number): number { return this.own.held(chart, u, v); }

  tessellate(edge: number, fine?: readonly FineZone[]): Mesh {
    const mesh = this.own.tessellate(edge, fine), { charts } = this, out = { ...turnedMesh(mesh) };
    // Relief on it goes the other way, so what counts is how it bends towards there.
    out.bend = Float64Array.from(mesh.bend, (_, i) => (mesh.vertexChart[i] === NO_CHART ? 0 : Math.max(0, this.evaluate(charts[mesh.vertexChart[i]].id, mesh.uv[2 * i], mesh.uv[2 * i + 1]).curvature[0])));
    return out;
  }
}
