// Prepare and solve: from a request and the detail layers to petal grids at one opening.
// Adapted from vendor/study/bud/core/solve.js. A pose depends on the request, the layers and the
// opening alone, never on the pose before it.
import type { DetailLayer, Issue, Status, Vec3 } from '../../contract/types.ts';
import { buildTree, crossBlocks, refit, type Hit, type Tree } from './collide.ts';
import { leanOf, makeRings } from './field.ts';
import { ROOT, furthest, seedsFrom, solveRings } from './fit.ts';
import { attachSwaps, type Conflict } from './order.ts';
import { validateRequest } from './params.ts';
import { smooth } from './profile.ts';
import { buildPads, buildSkins, reuseSkins } from './relief.ts';
import { basePositions, buildConnectivity, flowerPositions, restPositions, type Connectivity } from './solid.ts';
import type { PackedRequest, Crossing, Demand, Found, Ring, Seed } from './types.ts';

const REPAIRS = 4;
/** Crossings counted before the solver stops looking. */
const ENOUGH = 64;

/**
 * How relief gets its room. 'local': at each place only as much as the relief there needs. 'even': every
 * gap is wider by the tallest relief, as if the clearance were larger; the sheets stay as smooth as bare ones.
 */
export type Room = 'local' | 'even';

export interface Prepared {
  room: Room;
  /** The same bud with even room. Null when no layer raises anything. */
  widen: (() => Prepared) | null;
  request: PackedRequest;
  rings: Ring[];
  conn: Connectivity;
  conflicts: Conflict[];
  trees: Tree[];
  baseTree: Tree;
}

export interface Solution {
  /**
   * 'ok' means the solver found nothing wrong: no crossing on its own coarse mesh, and with relief no gap
   * on its samples more than 0.01 mm short of the clearance. It is no verdict.
   */
  status: Status;
  issues: Issue[];
  /** Vertices of the solver's own mesh, petal after petal, then the base. The same layout in every pose. */
  positions: Float64Array;
  fit: { passes: number; converged: boolean; repairs: number; stopped: boolean };
  /** Largest distance neighbours pushed any sheet from where it would lie alone, mm. */
  push: number;
}

const kebab = (code: string): string => code.toLowerCase().replaceAll('_', '-');

export function prepare(input: unknown, layers: readonly DetailLayer[]): { status: 'ok'; prepared: Prepared } | { status: 'invalid-input' | 'infeasible'; issues: Issue[] } {
  const read = validateRequest(input);
  if (!read.ok) return { status: 'invalid-input', issues: read.errors.map((e) => ({ code: kebab(e.code), message: e.text, parts: [] })) };
  const { request } = read, rings = makeRings(request);
  const parts = rings.flatMap((r) => r.petals.map((p) => p.id));
  const lost = layers.filter((l) => !parts.includes(l.part));
  if (lost.length) {
    return { status: 'invalid-input', issues: lost.map((l) => ({ code: 'unknown-part', message: `Layer '${l.id}' is for part '${l.part}', which this ring set does not have.`, parts: [l.part], hint: `Its parts: ${parts.join(', ')}.` })) };
  }
  const far = rings.filter((r) => r.profileError).map((r): Issue => {
    const e = r.profileError!, [lo, hi] = e.reachable;
    return {
      code: 'profile-unreachable', parts: r.petals.map((p) => p.id), observed: e.requested, limit: e.requested < lo ? lo : hi, unit: 'mm',
      message: `${r.id}: a closed ${e.what} of ${e.requested} mm cannot be reached with this length and attachment (reachable ${lo.toFixed(2)} to ${hi.toFixed(2)} mm).`,
    };
  });
  if (far.length) return { status: 'infeasible', issues: far };
  try {
    for (const rg of rings) rg.pads = buildPads(rg, layers);
    if (rings.some((rg) => rg.pads)) for (const rg of rings) rg.skins = buildSkins(rg, layers);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { status: 'invalid-input', issues: [{ code: 'bad-bound', message: error.message, parts: [...new Set(layers.map((l) => l.part))] }] };
  }
  const widen = rings.some((rg) => rg.pads) ? () => {
    // Any two faces that meet are an inner and an outer one, so this much more holds both reliefs anywhere.
    const tallest = (face: 'inner' | 'outer'): number => Math.max(...rings.flatMap((rg) => rg.pads?.petals.map((p) => p[face]?.max ?? 0) ?? []));
    const wide = makeRings({ ...request, clearance: request.clearance + tallest('inner') + tallest('outer') });
    wide.forEach((rg, r) => { rg.asked = request.clearance; rg.skins = reuseSkins(rg, rings[r].skins!); });
    return ready(request, wide, 'even', null);
  } : null;
  return { status: 'ok', prepared: ready(request, rings, 'local', widen) };
}

function ready(request: PackedRequest, rings: Ring[], room: Room, widen: Prepared['widen']): Prepared {
  const conn = buildConnectivity(rings, request.resolution), rest = restPositions(rings, conn);
  basePositions(request, conn, rest);
  return {
    room, widen, request, rings, conn,
    conflicts: attachSwaps(rings, request).conflicts,
    trees: conn.petals.map((p) => buildTree(rest, conn.indices, p.indexStart / 3, p.indexCount / 3)),
    baseTree: buildTree(rest, conn.indices, conn.base.indexStart / 3, conn.base.indexCount / 3),
  };
}

/** Solve one opening. The sheet grids stay in `prepared.rings` until the next call. */
export function solve(prepared: Prepared, opening: number): Solution {
  const { request, rings, conn, conflicts } = prepared;
  const lean = leanOf(request, rings, 1 - Math.min(1, Math.max(0, opening)));
  const place = (seeds: Seed[][] | null): { found: Found; positions: Float64Array } => {
    const found = solveRings(rings, request, opening, lean, seeds), positions = flowerPositions(rings, conn);
    basePositions(request, conn, positions);
    return { found, positions };
  };
  let { found, positions } = place(null), repairs = 0;
  const done = (status: Status, issues: Issue[]): Solution =>
    ({ status, issues, positions, fit: { passes: found.passes, converged: found.converged, repairs, stopped: found.stopped }, push: largestPush(rings).amount });
  if (!positions.every(Number.isFinite)) return done('numerical-failure', [{ code: 'not-finite', message: 'The solver produced coordinates that are not finite.', parts: [] }]);

  // An unfinished pose is full of crossings and gaps that say nothing. The reason it was given up does.
  // Relief next to an attachment can be why: nothing moves there, so what is around it runs away. Then that is said as well.
  const givenUp = (): Solution => done('infeasible', [noRoom(largestPush(rings), request.fit.maxOffset, true), ...atRoot(rings)]);
  if (found.stopped) return givenUp();

  // The fit works on nodes and slopes. Where triangles still cross, ask for more room there and solve again.
  let crossings = allCrossings(prepared, positions, ENOUGH), seeds: Seed[][] | null = null;
  while (crossings.length && request.fit.enabled && !conflicts.length && repairs < REPAIRS) {
    if (largestPush(rings).amount > request.fit.maxOffset) break;
    seeds = seedsFrom(rings, crossings.filter((c) => c.b !== 'base').map((c) => locate(conn, rings, c)), seeds);
    if (!seeds) break;
    repairs++;
    ({ found, positions } = place(seeds));
    if (found.stopped) return givenUp();
    crossings = allCrossings(prepared, positions, ENOUGH);
  }

  const issues: Issue[] = conflicts.map((c) => ({ code: kebab(c.code), message: `${c.text}.`, parts: c.ids }));
  let status: Status = issues.length ? 'infeasible' : 'ok';
  const fail = (as: Status, issue: Issue): void => {
    issues.push(issue);
    if (status === 'ok') status = as;
  };
  if (request.fit.enabled) {
    const push = largestPush(rings);
    if (push.amount > request.fit.maxOffset) fail('infeasible', noRoom(push, request.fit.maxOffset, false));
    if (!found.converged) {
      const l = found.left;
      fail('numerical-failure', {
        code: 'fit-not-converged', parts: [l.inner!, l.outer!], at: point(l.ring!, l.at!), observed: l.observed, limit: l.expected, unit: 'mm',
        message: `The contact fit stopped after ${request.fit.iterations} passes with ${l.amount.toFixed(3)} mm still missing between ${l.inner} and ${l.outer}.`,
      });
    }
    for (const issue of atRoot(rings)) fail('infeasible', issue);
  }
  for (const rg of rings) {
    const t = rg.tight;
    if (!(t.amount > 0) || (issues.some((i) => i.code === 'relief-at-root') && isFixed(t))) continue;
    fail(!request.fit.enabled || isFixed(t) ? 'infeasible' : 'numerical-failure', {
      code: 'gap-too-small', parts: [t.inner!, t.outer!], at: point(t.ring!, t.at!), observed: t.observed, limit: t.expected, unit: 'mm',
      message: `With their relief, ${t.inner} and ${t.outer} are ${t.observed!.toFixed(3)} mm apart at ${Math.round(100 * t.s!)}% of the length, where ${t.expected} mm is asked for.${t.observed! < 0 ? ' Below 0 they overlap.' : ''}`,
      hint: request.fit.enabled ? 'Lower the relief there, or move it away from where the sheets are packed.' : 'Turn the contact fit on.',
    });
  }
  if (crossings.length) {
    const w = crossings.find((c) => c.b === 'base' || isRoot(rings, conn, c)) ?? crossings[0];
    fail(!request.fit.enabled || w.b === 'base' || isRoot(rings, conn, w) ? 'infeasible' : 'numerical-failure', {
      code: 'crossing', parts: [w.a, w.b], at: w.point, observed: crossings.length, limit: 0, unit: 'count',
      message: `${w.a} and ${w.b} cross at ${Math.round(100 * w.s)}% of the length (${crossings.length}${crossings.length >= ENOUGH ? ' or more' : ''} triangle pairs, after ${repairs} repairs).`,
    });
  }
  return done(status, issues);
}

/** Places next to an attachment, where nothing may move, that lack room for the relief there. */
function atRoot(rings: readonly Ring[]): Issue[] {
  if (!rings.some((rg) => rg.pads)) return [];
  return rings.filter((rg) => rg.root.amount > rg.clearance).map(({ root: r }): Issue => ({
    code: 'relief-at-root', parts: [r.inner!, r.outer!], at: point(r.ring!, r.at!), observed: r.observed, limit: r.expected, unit: 'mm',
    message: `${r.inner} and ${r.outer} lack ${r.amount.toFixed(3)} mm of room at ${Math.round(100 * r.s!)}% of the length, next to their attachment, where nothing may move.`,
    hint: 'Let the relief start further from the base.',
  }));
}

const point = (rg: Ring, at: number): Vec3 => [rg.x[at], rg.y[at], rg.z[at]];

interface Push { amount: number; rg: Ring; at: number }

function largestPush(rings: readonly Ring[]): Push {
  const most: Push = { amount: 0, rg: rings[0], at: 0 };
  for (const rg of rings) {
    const { amount, at } = furthest(rg);
    if (amount > most.amount) Object.assign(most, { amount, rg, at });
  }
  return most;
}

/** Names the sheet that would have to move further than allowed, and the one that pushes it. */
function noRoom({ amount, rg, at }: Push, budget: number, stopped: boolean): Issue {
  const i = Math.floor(at / (rg.NR * rg.NC)), d: Demand = rg.demand, row = Math.floor(at / rg.NC);
  const pushed = d.amount > 0.5 * amount, parts = pushed ? [d.inner!, d.outer!] : [rg.petals[i].id];
  const s = pushed ? d.s! : rg.srow[row] / rg.petals[i].L;
  return {
    code: s > 0.8 ? 'tip-trapped' : 'no-room', parts, at: pushed ? point(d.ring!, d.at!) : point(rg, at), observed: amount, limit: budget, unit: 'mm',
    message: `${parts.join(' and ')} need${pushed ? '' : 's'} ${stopped ? 'more than ' : ''}${amount.toFixed(2)} mm of displacement at ${Math.round(100 * s)}% of the length; the budget is ${budget} mm.${stopped ? ' The fit was given up there.' : ''}`,
    ...(stopped ? { hint: 'Lower the relief or thin it out, or allow more displacement (fit.maxOffset).' } : {}),
  };
}

/** True when the smallest gap is next to the attachment, where nothing may move. */
const isFixed = (d: Demand): boolean => smooth((d.ring!.sig[Math.floor(d.at! / d.ring!.NC)] - d.ring!.a) / (0.13 * d.ring!.maxL)) < ROOT;

/** True when both petals of a crossing are at a place that the fixed strip keeps from moving. */
function isRoot(rings: readonly Ring[], conn: Connectivity, c: Crossing): boolean {
  const { ringA, atA, ringB, atB } = locate(conn, rings, c);
  const free = (r: number, at: number): number => { const g = rings[r]; return (g.sig[Math.floor(at / g.NC)] - g.a) / (0.13 * g.maxL); };
  return Math.min(free(ringA, atA), free(ringB, atB)) < 0.3;
}

/** Grid nodes behind the two triangles of a crossing. */
function locate(conn: Connectivity, rings: readonly Ring[], c: Crossing) {
  const node = (tri: number): [number, number] => {
    const v = conn.indices[tri * 3], T = conn.topo;
    let k = Math.floor(v / T.V), q = v - k * T.V, r = 0;
    q = q < 2 * T.G ? q % T.G : T.loop[Math.floor((q - 2 * T.G) / (T.rim - 1))];
    while (k >= rings[r].n) { k -= rings[r].n; r++; }
    return [r, k * T.G + q];
  };
  const [ringA, atA] = node(c.triA), [ringB, atB] = node(c.triB);
  return { ringA, atA, ringB, atB };
}

function allCrossings(prepared: Prepared, positions: Float64Array, limit: number): Crossing[] {
  const { conn, trees, baseTree } = prepared, { topo, indices, petals } = conn;
  const boxes = trees.map((t) => refit(t, positions, indices)), base = refit(baseTree, positions, indices);
  // The strips sit in the base on purpose.
  const strip = (t: number): boolean => conn.triangleMaterial[t] === 5;
  const out: Crossing[] = [];
  const run = (tA: Tree, bA: Float64Array, tB: Tree, bB: Float64Array, a: string, b: string): void => {
    if (out.length >= limit) return;
    const hits: Hit[] = [];
    crossBlocks(positions, indices, tA, bA, tB, bB, limit - out.length, b === 'base' ? strip : null, hits);
    for (const h of hits) {
      const v = indices[h.triA * 3] - Math.floor(h.triA / conn.trianglesPerPetal) * topo.V;
      const q = v < 2 * topo.G ? v % topo.G : topo.loop[Math.floor((v - 2 * topo.G) / (topo.rim - 1))];
      out.push({ ...h, a, b, s: Math.floor(q / topo.NC) / (topo.NR - 1) });
    }
  };
  for (let i = 0; i < trees.length; i++) {
    for (let j = i; j < trees.length; j++) run(trees[i], boxes[i], trees[j], boxes[j], petals[i].id, petals[j].id);
    run(trees[i], boxes[i], baseTree, base, petals[i].id, 'base');
  }
  return out;
}
