// What every way of joining two parts must look like, so one test can judge them all (plan D12, D13).
// Types only. A method never says "valid": test/joint/judge.ts and the checker do that.
import type { Carrier, Issue, JoinDeclaration, Mesh, Refusal, Vec3 } from '../contract/types.ts';

/** One side of a join. */
export interface JoinPart {
  /** Closed mesh with addresses. It reaches into the other side; what ends up inside is dropped. */
  mesh: Mesh;
  /** The exact shape behind the mesh, for placing new points on it. Absent when the side is itself a joined mesh. */
  carrier?: Carrier;
  /** The only chart of the carrier that takes part, on a side whose shape has an inside and an outside. */
  chart?: string;
}

export interface JoinInput {
  /** The side that is grown from, such as the stem. Its mesh holds the part `join.a`. */
  a: JoinPart;
  /** The side that grows out of it, such as the branch or leaf. Its mesh holds the part `join.b`. */
  b: JoinPart;
  /** `radius` bounds the blend: it may change the surface up to that far from where the exact shapes cross. */
  join: JoinDeclaration;
  /** Edge length in mm that both meshes were made with. The joined mesh may be finer near the join. */
  edge: number;
  /** Only the crossing nearest to this place is joined, and what b has behind it is cut away: for a that is thinner than what grows out of it. */
  at?: Vec3;
  /** Past that crossing b may lie against a once more, and is left as it is there. */
  again?: boolean;
  /**
   * The rounding of an opening. 'through': the inside of a hollow b, its chart, runs out through the face of a near `at`. 'hole': b is
   * the wall of a hole through a, facing into it, and both of its rims are rounded.
   */
  opening?: 'through' | 'hole';
  /** Only the widest blend will do, as its rounding was asked for in mm. */
  exact?: boolean;
  /** b follows a line on a with its whole root. Its rim is then narrow beside the join, and the mesh of it further off the exact shape than an edge of the wall is long. */
  along?: boolean;
}

/**
 * One closed surface holding every part of both sides, or every reason there is none. Points off the
 * exact shapes carry NO_CHART; all others keep a true address. The input is left untouched.
 */
export type JoinResult = { status: 'ok'; mesh: Mesh; issues: Issue[] } | (Refusal & { mesh?: undefined });

export interface JoinMethod {
  name: string;
  /** The same input gives the same bytes. May be async only because a WebAssembly library has to load. */
  join(input: JoinInput): JoinResult | Promise<JoinResult>;
}
