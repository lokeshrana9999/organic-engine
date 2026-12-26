// solve.ts, relief.ts, petal.ts, index.ts
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(file, pairs) {
  let s = readFileSync(dir + file, 'utf8');
  for (const [a, b] of pairs) {
    if (s.split(a).length !== 2) throw new Error(`${file}: ${s.split(a).length - 1} times: ${a}`);
    s = s.replace(a, () => b);
  }
  writeFileSync(dir + file, s);
}
edit('solve.ts', [
  [`import { ROOT, seedsFrom, solveRings } from './fit.ts';`, `import { ROOT, furthest, seedsFrom, solveRings } from './fit.ts';`],
  [`import { buildPads, buildSkins } from './relief.ts';`, `import { buildPads, buildSkins, reuseSkins } from './relief.ts';`],
  [`export interface Prepared {
  request: BudRequest;`, `/**
 * How relief gets its room. 'local': at each place only as much as the relief there needs. 'even': every
 * gap is wider by the tallest relief, as if the clearance were larger; the petals stay as smooth as bare ones.
 */
export type Room = 'local' | 'even';

export interface Prepared {
  room: Room;
  /** The same bud with even room. Null when no layer raises anything. */
  widen: (() => Prepared) | null;
  request: BudRequest;`],
  [`  const { request } = read, cache: ShapeCache = {}, rings = makeRings(request, cache);`, `  const { request } = read, rings = makeRings(request);`],
  [`import { leanOf, makeRings, type ShapeCache } from './field.ts';`, `import { leanOf, makeRings } from './field.ts';`],
  [`  const conn = buildConnectivity(rings, request.resolution), rest = restPositions(rings, conn);
  basePositions(request, conn, rest);
  return {
    status: 'ok',
    prepared: {
      request, rings, conn,
      conflicts: attachSwaps(rings, request).conflicts,
      trees: conn.petals.map((p) => buildTree(rest, conn.indices, p.indexStart / 3, p.indexCount / 3)),
      baseTree: buildTree(rest, conn.indices, conn.base.indexStart / 3, conn.base.indexCount / 3),
    },
  };
}`, `  const widen = rings.some((rg) => rg.pads) ? () => {
    // Any two faces that meet are an inner and an outer one, so this much more holds both reliefs anywhere.
    const tallest = (face: 'inner' | 'outer'): number => Math.max(...rings.flatMap((rg) => rg.pads?.petals.map((p) => p[face]?.max ?? 0) ?? []));
    const wide = makeRings({ ...request, clearance: request.clearance + tallest('inner') + tallest('outer') });
    wide.forEach((rg, r) => { rg.asked = request.clearance; rg.skins = reuseSkins(rg, rings[r].skins!); });
    return ready(request, wide, 'even', null);
  } : null;
  return { status: 'ok', prepared: ready(request, rings, 'local', widen) };
}

function ready(request: BudRequest, rings: Ring[], room: Room, widen: Prepared['widen']): Prepared {
  const conn = buildConnectivity(rings, request.resolution), rest = restPositions(rings, conn);
  basePositions(request, conn, rest);
  return {
    room, widen, request, rings, conn,
    conflicts: attachSwaps(rings, request).conflicts,
    trees: conn.petals.map((p) => buildTree(rest, conn.indices, p.indexStart / 3, p.indexCount / 3)),
    baseTree: buildTree(rest, conn.indices, conn.base.indexStart / 3, conn.base.indexCount / 3),
  };
}`],
  [`  // The fit works on nodes and slopes. Where triangles`, `  // An unfinished pose is full of crossings and gaps that say nothing. The reason it was given up does.
  const givenUp = (): Solution => done('infeasible', [noRoom(largestPush(rings), request.fit.maxOffset, true)]);
  if (found.stopped) return givenUp();

  // The fit works on nodes and slopes. Where triangles`],
  [`    ({ found, positions } = place(seeds));
    crossings`, `    ({ found, positions } = place(seeds));
    if (found.stopped) return givenUp();
    crossings`],
  [`    if (push.amount > request.fit.maxOffset) fail('infeasible', noRoom(push, request.fit.maxOffset));`, `    if (push.amount > request.fit.maxOffset) fail('infeasible', noRoom(push, request.fit.maxOffset, false));`],
  [`  for (const rg of rings) for (let q = 0; q < rg.h.length; q++) {
    const d = Math.abs(rg.h[q] - rg.S[q] - rg.alone[q]);
    if (d > most.amount) { most.amount = d; most.rg = rg; most.at = q; }
  }
  return most;`, `  for (const rg of rings) {
    const { amount, at } = furthest(rg);
    if (amount > most.amount) Object.assign(most, { amount, rg, at });
  }
  return most;`],
  [`function noRoom({ amount, rg, at }: Push, budget: number): Issue {`, `function noRoom({ amount, rg, at }: Push, budget: number, stopped: boolean): Issue {`],
  ["need${pushed ? '' : 's'} ${amount.toFixed(2)} mm of displacement at ${Math.round(100 * s)}% of the length; the budget is ${budget} mm.`,", "need${pushed ? '' : 's'} ${stopped ? 'more than ' : ''}${amount.toFixed(2)} mm of displacement at ${Math.round(100 * s)}% of the length; the budget is ${budget} mm.${stopped ? ' The fit was given up there.' : ''}`,\n    ...(stopped ? { hint: 'Lower the relief or thin it out, or allow more displacement (fit.maxOffset).' } : {}),"],
]);
edit('relief.ts', [
  [`/** Room for the relief on a ring's petals, or null when there is none to make. */`, `/** The same for the same ring laid out at another spacing, without asking the layers again. */
export const reuseSkins = (rg: Ring, known: readonly Skin[]): Skin[] => rg.petals.map((p, i) => buildSkin(rg, p, null, known[i]));

/** Room for the relief on a ring's petals, or null when there is none to make. */`],
]);
edit('petal.ts', [
  [`import type { Petal, Ring } from './types.ts';`, `import type { Skin } from './clearance.ts';
import type { Petal, Ring } from './types.ts';`],
  [`    let fill = 0, at: Vec3 = [0, 0, 0];
    for (let j = 0; j <= 3 * this.rows; j++) for (let i = -16; i <= 16; i++) {
      const m = this.middle(i / 16, (L * j) / (3 * this.rows));
      const [a, b] = principal(m.s, m.f, dot(m.ss, m.n), dot(m.fs, m.n), dot(m.ff, m.n)), k = h * Math.max(Math.abs(a), Math.abs(b));
      if (!(k <= fill)) { fill = k; at = m.point; }
    }
`, `    const bend = (f: number, s: number): { k: number; point: Vec3 } => {
      const m = this.middle(f, s), [a, b] = principal(m.s, m.f, dot(m.ss, m.n), dot(m.fs, m.n), dot(m.ff, m.n));
      return { k: h * Math.max(Math.abs(a), Math.abs(b)), point: m.point };
    };
    // Second derivatives of a cubic spline run straight between knots, so the tightest places are at or near
    // the nodes. An even grid steps over them: it once missed petals that turn over within half a millimetre.
    const spots: { k: number; f: number; s: number; j: number }[] = [];
    for (let j = 0; j < this.rows; j++) for (let part = 0; part < (j < this.rows - 1 ? 3 : 1); part++) {
      const s = this.srow[j] + (part / 3) * ((this.srow[j + 1] ?? L) - this.srow[j]), o = j * this.columns;
      for (let m = 0; m < 2 * this.columns - 1; m++) {
        const f = (this.share[o + (m >> 1)] + this.share[o + ((m + 1) >> 1)]) / 2;
        spots.push({ k: bend(f, s).k, f, s, j });
      }
    }
    let fill = 0, at: Vec3 = [0, 0, 0];
    // From the worst few, walk uphill.
    for (const spot of spots.sort((a, b) => (Number.isNaN(a.k) ? -1 : Number.isNaN(b.k) ? 1 : b.k - a.k)).slice(0, 6)) {
      let best = bend(spot.f, spot.s), { f, s } = spot, df = 0.5 / this.columns, ds = ((this.srow[spot.j + 1] ?? L) - this.srow[Math.max(0, spot.j - 1)]) / 8;
      for (let step = 0; step < 6; df /= 2, ds /= 2, step++) for (const [x, y] of [[df, 0], [-df, 0], [0, ds], [0, -ds]]) {
        const f1 = Math.min(1, Math.max(-1, f + x)), s1 = Math.min(L, Math.max(0, s + y)), next = bend(f1, s1);
        if (next.k > best.k) { best = next; f = f1; s = s1; }
      }
      if (!(best.k <= fill)) { fill = best.k; at = best.point; }
    }
`],
  [`  // ---- mesh

  tessellate`, `  /**
   * Where relief may be as tall as the radius the surface bends with, which folds it (D31). A layer tells how
   * tall it may be and not to which side, so this is a warning about both; applying the relief decides.
   */
  tooTall(skin: Skin): Issue[] {
    const L = this.pattern.length, last = skin.columns - 1;
    let fill = 0, tall = 0, at: Vec3 = [0, 0, 0], where = '';
    const look = (chart: string, h: number, surface: SurfacePoint, bend: number): void => {
      if (!(h * bend <= fill)) { fill = h * bend; tall = h; at = surface.point; where = chart; }
    };
    for (const [sign, bounds] of [[1, skin.front], [-1, skin.back]] as const) if (bounds) bounds.forEach((h, i) => {
      if (!(h > 0)) return;
      const f = (2 * (i % skin.columns)) / last - 1, surface = this.face(sign, f, Math.min(L, skin.s[Math.floor(i / skin.columns)]));
      look(sign > 0 ? FRONT : BACK, h, surface, Math.max(surface.curvature[0], -surface.curvature[1]));
    });
    // Across, the edge is always round, and relief that stands out from it cannot fold. Along it, it can.
    if (skin.rim > 0) for (let i = 0; i <= 256; i++) { const surface = this.rim(i / 256, 0.5); look(RIM, skin.rim, surface, surface.curvature[0]); }
    return fill < 1 ? [] : [{
      code: 'relief-taller-than-bend', parts: [this.part], at, observed: fill, limit: 1, unit: 'ratio',
      message: \`Relief on '\${this.part}' may rise \${tall.toFixed(3)} mm on its \${where}, where the surface bends with a radius of \${(tall / fill).toFixed(3)} mm. If it rises that far towards the inside of the bend, it folds.\`,
      hint: 'Lower the relief there, or give the closed bud a larger tip radius.',
    }];
  }

  // ---- mesh

  tessellate`],
  [`  private readonly along: Lengthwise;
`, `  private readonly along: Lengthwise;
  /** Arc length of each row. */
  private readonly srow: readonly number[];
`],
  [`    this.along = new Lengthwise(srow, rg.strip);
`, `    this.along = new Lengthwise(srow, rg.strip);
    this.srow = srow;
`],
]);
edit('index.ts', [
  [`import { prepare, solve, type Solution } from './solve.ts';`, `import { prepare, solve, type Prepared, type Room, type Solution } from './solve.ts';`],
  [`export type { BudRequest,`, `export type { Room } from './solve.ts';
export type { BudRequest,`],
  [`//   if (bud.status === 'ok') { const { carriers } = bud.pose(0.4); ... applyRelief(mesh, layer, carrier) }
//`, `//   if (bud.status === 'ok') { const { carriers } = bud.pose(0.4); ... applyRelief(mesh, layer, carrier) }
//
// Room for relief is made where the relief is, or evenly everywhere. The first keeps the bud slimmer for
// veins, but dense relief can leave it without a solution that the second still has. The closed bud
// decides, once for all openings: the two put the attachments in different places, so mixing them
// would make petals jump.
//`],
  [`export interface BudPose {
  opening: number;
  /** 'ok': the solver found nothing wrong. Whether the result is valid is for the checker to say. */
  status: Status;`, `export interface BudPose {
  opening: number;
  /**
   * 'ok': the solver found nothing wrong. Whether the result is valid is for the checker to say.
   * 'unverified': the petals keep their distance, but relief may be too tall for a bend (relief-taller-than-bend),
   * and then applying it is refused.
   */
  status: Status;
  /** How relief got its room, the same for every pose of a bud. */
  room: Room;`],
  [`  /** Throws an IssueError for an opening outside 0..1. */`, `  /** Throws an IssueError for an opening outside 0..1. With relief the first call also solves the closed bud, to choose the room. */`],
  [`export function makeBud(request: unknown, layers: readonly DetailLayer[] = []): Bud | Refusal {
  const made = prepare(request, layers);
  if (made.status !== 'ok') return made;
  const { prepared } = made, { conn, rings } = prepared;
  return {`, `/** What counts as better when the two kinds of room are compared. */
const RANK: Partial<Record<Status, number>> = { ok: 2, unverified: 1 };

/** \`room\` skips the choice. It means nothing without relief. */
export function makeBud(request: unknown, layers: readonly DetailLayer[] = [], { room }: { room?: Room } = {}): Bud | Refusal {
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
    if (!a.rank && !b.rank) return { bud: prepared, note: \`Even room for the tallest relief does not help either: \${b.issues[0].message}\` };
    return { bud: b.rank > a.rank || (b.rank === a.rank && b.radius < a.radius) ? even : prepared, note: '' };
  };
  return {`],
  [`      const solution = solve(prepared, opening);
      if (solution.issues.some((i) => i.code === 'not-finite')) return { opening, status: solution.status, issues: solution.issues, carriers: [], solution };
      const carriers = rings.flatMap((rg) => rg.petals.map((p) => new PetalCarrier(rg, p)));
      const faults = carriers.flatMap((c) => c.faults());
      const status = solution.status === 'ok' && faults.length ? 'infeasible' : solution.status;
      return { opening, status, issues: [...solution.issues, ...faults], carriers, solution };
    },
  };
}`, `      const { bud, note } = chosen ??= choose(), pose = poseOf(bud, opening), [first, ...rest] = pose.issues;
      return note && first ? { ...pose, issues: [{ ...first, hint: [first.hint, note].filter(Boolean).join(' ') }, ...rest] } : pose;
    },
  };
}

function poseOf(bud: Prepared, opening: number): BudPose {
  const { rings, room } = bud, solution = solve(bud, opening);
  if (solution.issues.some((i) => i.code === 'not-finite')) return { opening, status: solution.status, room, issues: solution.issues, carriers: [], solution };
  const made = rings.flatMap((rg) => rg.petals.map((p, i) => ({ carrier: new PetalCarrier(rg, p), skin: rg.skins?.[i] }))), carriers = made.map((m) => m.carrier);
  // A fit that was given up leaves shapes nobody will use; judging them would only bury the reason.
  if (solution.fit.stopped) return { opening, status: solution.status, room, issues: solution.issues, carriers, solution };
  const faults = carriers.flatMap((c) => c.faults());
  const tall = faults.length ? [] : made.flatMap(({ carrier, skin }) => (skin ? carrier.tooTall(skin) : []));
  const status = solution.status !== 'ok' ? solution.status : faults.length ? 'infeasible' : tall.length ? 'unverified' : 'ok';
  return { opening, status, room, issues: [...solution.issues, ...faults, ...tall], carriers, solution };
}

/** Largest distance of a petal's node from the axis. */
function widest(positions: Float64Array, vertices: number): number {
  let most = 0;
  for (let i = 0; i < vertices; i++) most = Math.max(most, Math.hypot(positions[3 * i], positions[3 * i + 1]));
  return most;
}`],
]);
edit('solve.ts', [
  [`fit: { passes: number; converged: boolean; repairs: number };`, `fit: { passes: number; converged: boolean; repairs: number; stopped: boolean };`],
  [`converged: found.converged, repairs }`, `converged: found.converged, repairs, stopped: found.stopped }`],
]);
