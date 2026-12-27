// Packed solver: whorls of sheets and leaves around one axis, packed without crossing at any opening
// from 0 (closed) to 1 (open).
//
// Detail layers are given first. The solver asks each one for its bound, place by place, and keeps
// that much room between faces, so relief can be added to any pose afterwards without solving again.
//
//   const bud = makePacked(request, layers);
//   if (bud.status === 'ok') { const { carriers } = bud.pose(0.4); ... applyRelief(mesh, layer, carrier) }
//
// Room for relief is made where the relief is, or evenly everywhere. The first keeps the pack slimmer for
// veins, but dense relief can leave it without a solution that the second still has. The closed pack
// decides, once for all openings: the two put the attachments in different places, so mixing them
// would make petals jump.
//
// Parts are called ring id + 'P' + index, for instance 'R0P3'. Their addresses do not change with the
// opening: see pattern.ts for the charts.
import type { Carrier, DetailLayer, Issue, Refusal, RestShape, Status } from '../../contract/types.ts';
import { IssueError } from '../../carriers/input.ts';
import { makeRings } from './field.ts';
import { validateRequest } from './params.ts';
import { restOfSheet } from './pattern.ts';
import { RingSheetCarrier } from './sheet.ts';
import { prepare, solve, type Prepared, type Room, type Solution } from './solve.ts';

export { defaultRequest, mergeRequest, schema, twoSheetRequest, validateRequest } from './params.ts';
export { BACK, FRONT, RIM } from './pattern.ts';
export type { Room } from './solve.ts';
export type { PackedRequest, OrderException, SheetEdit, RingRequest } from './types.ts';

export interface PackedPose {
  opening: number;
  /**
   * 'ok': the solver found nothing wrong. Whether the result is valid is for the checker to say.
   * 'unverified': the sheets keep their distance, but relief may be too tall for a bend (relief-taller-than-bend),
   * and then applying it is refused.
   */
  status: Status;
  /** How relief got its room, the same for every pose of a pack. */
  room: Room;
  issues: Issue[];
  /** One per sheet, outermost ring first. Also there when the status is not 'ok', to look at. */
  carriers: Carrier[];
  /** Vertices of the solver's own coarse mesh, petals then receptacle, in the prototype's layout. */
  solution: Solution;
}

export interface Packed {
  status: 'ok';
  parts: readonly string[];
  /** Triangles for `solution.positions`, the same in every pose. */
  indices: Uint32Array;
  /** Where the receptacle starts in the solver's mesh: first vertex and first triangle. */
  receptacle: { vertex: number; triangle: number };
  /** Throws an IssueError for an opening outside 0..1. With relief the first call also solves the closed pack, to choose the room. */
  pose(opening: number): PackedPose;
}

/** Every sheet at rest, before anything is packed. None for a request that `makePacked` refuses. */
export function sheetsAtRest(request: unknown): RestShape[] {
  const read = validateRequest(request);
  return read.ok ? makeRings(read.request).flatMap((r) => r.petals.map(restOfSheet)) : [];
}

/** What counts as better when the two kinds of room are compared. */
const RANK: Partial<Record<Status, number>> = { ok: 2, unverified: 1 };

/** `room` skips the choice. It means nothing without relief. */
export function makePacked(request: unknown, layers: readonly DetailLayer[] = [], { room }: { room?: Room } = {}): Packed | Refusal {
  const made = prepare(request, layers);
  if (made.status !== 'ok') return made;
  const { prepared } = made, { conn } = prepared;
  let chosen: { bud: Prepared; note: string } | undefined;
  const choose = (): { bud: Prepared; note: string } => {
    // With the fit off nothing may be moved, and giving more room is moving.
    if (!prepared.widen || room === 'local' || !prepared.request.fit.enabled) return { bud: prepared, note: '' };
    const even = prepared.widen();
    if (room === 'even') return { bud: even, note: '' };
    const [a, b] = [prepared, even].map((bud) => {
      const { status, issues, solution } = poseOf(bud, 0);
      return { bud, issues, rank: RANK[status] ?? 0, radius: widest(solution.positions, conn.base.vertexStart) };
    });
    if (!a.rank && !b.rank) return { bud: prepared, note: `Even room for the tallest relief does not help either: ${b.issues[0].message}` };
    return { bud: b.rank > a.rank || (b.rank === a.rank && b.radius < a.radius) ? even : prepared, note: '' };
  };
  return {
    status: 'ok',
    parts: conn.petals.map((p) => p.id),
    indices: conn.indices,
    receptacle: { vertex: conn.base.vertexStart, triangle: conn.base.indexStart / 3 },
    pose(opening) {
      if (!(opening >= 0 && opening <= 1)) {
        throw new IssueError({ code: 'out-of-range', parts: [], observed: opening, limit: opening > 1 ? 1 : 0, unit: 'ratio', message: `The opening must be from 0 to 1, got ${opening}.` });
      }
      const { bud, note } = chosen ??= choose(), pose = poseOf(bud, opening), [first, ...rest] = pose.issues;
      return note && first ? { ...pose, issues: [{ ...first, hint: [first.hint, note].filter(Boolean).join(' ') }, ...rest] } : pose;
    },
  };
}

function poseOf(bud: Prepared, opening: number): PackedPose {
  const { rings, room } = bud, solution = solve(bud, opening);
  if (solution.issues.some((i) => i.code === 'not-finite')) return { opening, status: solution.status, room, issues: solution.issues, carriers: [], solution };
  const made = rings.flatMap((rg) => rg.petals.map((p, i) => ({ carrier: new RingSheetCarrier(rg, p), skin: rg.skins?.[i] }))), carriers = made.map((m) => m.carrier);
  // A fit that was given up leaves shapes nobody will use; judging them would only bury the reason.
  if (solution.fit.stopped) return { opening, status: solution.status, room, issues: solution.issues, carriers, solution };
  const faults = carriers.flatMap((c) => c.faults());
  const tall = faults.length ? [] : made.flatMap(({ carrier, skin }) => (skin ? carrier.tooTall(skin) : []));
  const status = solution.status !== 'ok' ? solution.status : faults.length ? 'infeasible' : tall.length ? 'unverified' : 'ok';
  return { opening, status, room, issues: [...solution.issues, ...faults, ...tall], carriers, solution };
}

/** Largest distance of a sheet's node from the axis. */
function widest(positions: Float64Array, vertices: number): number {
  let most = 0;
  for (let i = 0; i < vertices; i++) most = Math.max(most, Math.hypot(positions[3 * i], positions[3 * i + 1]));
  return most;
}
