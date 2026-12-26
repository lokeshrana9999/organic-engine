// Bud solver: whorls of petals and leaves around one axis, packed without crossing at any opening
// from 0 (closed) to 1 (open).
//
// Detail layers are given first. The solver asks each one for its bound, place by place, and keeps
// that much room between faces, so relief can be added to any pose afterwards without solving again.
//
//   const bud = makeBud(request, layers);
//   if (bud.status === 'ok') { const { carriers } = bud.pose(0.4); ... applyRelief(mesh, layer, carrier) }
//
// Parts are called ring id + 'P' + index, for instance 'R0P3'. Their addresses do not change with the
// opening: see pattern.ts for the charts.
import type { Carrier, DetailLayer, Issue, Refusal, Status } from '../../contract/types.ts';
import { IssueError } from '../../carriers/input.ts';
import { PetalCarrier } from './petal.ts';
import { prepare, solve, type Solution } from './solve.ts';

export { defaultRequest, mergeRequest, schema, twoPetalRequest } from './params.ts';
export { BACK, FRONT, RIM } from './pattern.ts';
export type { BudRequest, OrderException, PetalEdit, RingRequest } from './types.ts';

export interface BudPose {
  opening: number;
  /** 'ok': the solver found nothing wrong. Whether the result is valid is for the checker to say. */
  status: Status;
  issues: Issue[];
  /** One per petal or leaf, outermost ring first. Also there when the status is not 'ok', to look at. */
  carriers: Carrier[];
  /** Vertices of the solver's own coarse mesh, petals then receptacle, in the prototype's layout. */
  solution: Solution;
}

export interface Bud {
  status: 'ok';
  parts: readonly string[];
  /** Triangles for `solution.positions`, the same in every pose. */
  indices: Uint32Array;
  /** Where the receptacle starts in the solver's mesh: first vertex and first triangle. */
  receptacle: { vertex: number; triangle: number };
  /** Throws an IssueError for an opening outside 0..1. */
  pose(opening: number): BudPose;
}

export function makeBud(request: unknown, layers: readonly DetailLayer[] = []): Bud | Refusal {
  const made = prepare(request, layers);
  if (made.status !== 'ok') return made;
  const { prepared } = made, { conn, rings } = prepared;
  return {
    status: 'ok',
    parts: conn.petals.map((p) => p.id),
    indices: conn.indices,
    receptacle: { vertex: conn.base.vertexStart, triangle: conn.base.indexStart / 3 },
    pose(opening) {
      if (!(opening >= 0 && opening <= 1)) {
        throw new IssueError({ code: 'out-of-range', parts: [], observed: opening, limit: opening > 1 ? 1 : 0, unit: 'ratio', message: `The opening must be from 0 to 1, got ${opening}.` });
      }
      const solution = solve(prepared, opening);
      if (solution.issues.some((i) => i.code === 'not-finite')) return { opening, status: solution.status, issues: solution.issues, carriers: [], solution };
      const carriers = rings.flatMap((rg) => rg.petals.map((p) => new PetalCarrier(rg, p)));
      const faults = carriers.flatMap((c) => c.faults());
      const status = solution.status === 'ok' && faults.length ? 'infeasible' : solution.status;
      return { opening, status, issues: [...solution.issues, ...faults], carriers, solution };
    },
  };
}
