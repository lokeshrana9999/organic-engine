// Motion check for vertices that follow cubic curves between two meshes, at every instant.
//
// On any piece of time a cubic lies in the hull of its four control points there. So a pair of triangles is clear on a piece
// when the control points of what lies between them agree on one side, with room for rounding:
//  - apart: one direction in which every corner of one lies before every corner of the other;
//  - one shared corner: one direction in which one opens forwards from it and the other backwards;
//  - a shared edge: the two never lie in one plane, or do so only on opposite sides of the edge.
// What is not clear is halved in time down to PIECE. A crossing counts only when it is shown: an edge runs through the other
// triangle at an instant, or a corner or an edge passes to the other side within a short stretch. The rest is undecided.
import { MARKS, type CheckItem, type CheckSubject, type Vec3 } from '../contract/types.ts';
import { buildMovingMesh, edgeLookup } from './interval-body.ts';
import { PairTimeline, commonDirections, floorOf } from './interval-pair.ts';
import { checkNesting, compare, describe, limitsOf, list, OutOfWork, outcomeOnly, toIssue, type Finding, type IntervalOptions } from './interval.ts';
import { pairIn, touchesOf } from './places.ts';
import { cross, dot, scale, sub } from './vec.ts';

/** The second and the third control point of every vertex, on the way from the one mesh to the other. */
export interface Controls { second: Float64Array; third: Float64Array }

/** Shortest piece of time, as a share of the interval. Two of them together are still shorter than 1e-4. */
const PIECE = 2 ** -15;
/** Contacts are not followed down to an instant: whether they last is another question. */
const CONTACT_PIECE = 2 ** -7;
/** Pieces one pair may use, and stretches one finding may name. */
const PAIR_PIECES = 4000, STRETCHES = 32;
/** The interval is first cut into so many pieces that a vertex goes about this many edge lengths in each. */
const STRIDE = 4, MOST_CUTS = 32;

interface Run { from: number; to: number; /** First and last instant at which the crossing is shown. */ shown?: [number, number] }

export function checkCurve(from: CheckSubject, to: CheckSubject, controls: Controls, options: IntervalOptions = {}): CheckItem {
  const limits = limitsOf(options);
  if (!limits) return outcomeOnly('unresolved', 'bad-options', 'maxMs and maxPieces must be numbers of at least 0.');
  try {
    return judge(from, to, controls, limits);
  } catch (error) {
    return outcomeOnly('unresolved', 'internal-error', `The check broke off: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function judge(from: CheckSubject, to: CheckSubject, { second, third }: Controls, limits: { maxMs: number; maxPieces: number }): CheckItem {
  const refused = compare(from, to), n = from.mesh.positions.length;
  if (refused.length) return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0 }, issues: refused };
  if ([second, third].some((c) => c.length !== n || !c.every(Number.isFinite))) return outcomeOnly('fail', 'bad-mesh', 'The control points do not fit the mesh, or are not numbers.');
  const m = buildMovingMesh(from, to), inner = buildMovingMesh({ ...from, mesh: { ...from.mesh, positions: second } }, { ...to, mesh: { ...to.mesh, positions: third } }), seamGap = Math.max(m.seamGap, inner.seamGap);
  if (seamGap > MARKS.unmoved) return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0, seamGapMm: seamGap }, issues: [{ code: 'seam-open', message: 'Vertices declared to be one point of the surface lie at different places.', parts: [], observed: seamGap, limit: MARKS.unmoved, unit: 'mm' }] };
  const holed = new Set(m.bodies.flatMap((b) => (b.closed ? [] : b.triangles.map((t) => m.part[t])))), open = from.mesh.parts.filter((p, i) => p.closed && holed.has(i)).map((p) => p.name);
  if (open.length) return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0 }, issues: [{ code: 'open-surface', message: 'Parts that must be closed have a border or a tangled edge.', parts: open }] };

  const started = performance.now(), names = from.mesh.parts.map((p) => p.name), np = names.length, count = m.source.length, c = [m.p0, inner.p0, inner.p1, m.p1], floor = Math.max(floorOf(m.p0, m.p1), floorOf(inner.p0, inner.p1));
  const measured: Record<string, number> = { certifiedShare: 0, triangles: count, trianglePairs: 0 };
  if (!count) return { name: 'interval', outcome: 'fail', measured, issues: [{ code: 'bad-mesh', message: 'Every triangle has zero area.', parts: [] }] };
  const contact = new Set(from.contacts.map(({ a, b }) => { const [i, j] = [names.indexOf(a), names.indexOf(b)]; return Math.min(i, j) * np + Math.max(i, j); })), touches = touchesOf(from);
  const rests = new Uint8Array(m.p0.length / 3).map((_, v) => (c.every((p) => [0, 1, 2].every((k) => p[3 * v + k] === m.p0[3 * v + k])) ? 1 : 0)), still = (t: number): boolean => rests[m.indices[3 * t]] + rests[m.indices[3 * t + 1]] + rests[m.indices[3 * t + 2]] === 3;

  let pieces = 0;
  const work = { spend(k: number): void { pieces += k; if (pieces > limits.maxPieces) throw new OutOfWork('out-of-work'); if (limits.maxMs < Infinity && (pieces & 63) === 0 && performance.now() - started >= limits.maxMs) throw new OutOfWork('out-of-time'); } };
  const found = new Map<string, { runs: Run[]; first: number; code: string; message: string; parts: string[]; certain: boolean; at?: Vec3; triangles: number[] }>();
  const record = (i: number, j: number, runs: Run[], resting: boolean, pair: Pair): void => {
    const parts = [...new Set([names[m.part[i]], names[m.part[j]]])];
    for (const run of runs) {
      const certain = !!run.shown, key = `${certain} ${resting} ${[...parts].sort().join('|')}`, u = run.shown?.[0] ?? run.from;
      let f = found.get(key);
      if (!f) found.set(key, f = { runs: [], first: Infinity, parts, certain, triangles: [], ...(certain ? describe('crossing', '', parts) : resting ? { code: 'undecided-contact', message: `Could not certify that the declared contact between ${list(parts)} lasts while it moves along a curve.` } : { code: 'undecided-motion', message: `Could not decide whether ${list(parts)} ${parts.length > 1 ? 'stay' : 'stays'} clear.` }) });
      f.runs.push(run);
      if (run.from < f.first) { f.first = run.from; f.at = pair.corner(u); }
      if (f.triangles.length < STRETCHES) f.triangles = [...new Set([...f.triangles, m.source[i], m.source[j]])].slice(0, STRETCHES);
    }
  };
  let exhausted: OutOfWork | undefined;
  const groups = new Map<number, { partA: number; partB: number; pairs: number[] }>(), fixed: Finding[] = [];
  try {
    work.spend(0);
    let timeline: PairTimeline | undefined;
    const held = new Set<number>(), cuts = cutsOf(c, m.indices), pair = new Pair(c, m.indices, floor);
    for (let k = 0; k < cuts; k++) {
      eachPair(boxesOver(c, m.indices, k / cuts, (k + 1) / cuts, floor), (i, j) => {
        const quiet = still(i) && still(j);
        if (quiet && k) return;
        const shared = pair.set(i, j);
        // Neighbours stay side by side, however far they go together, so the whole interval is looked at in one.
        if (shared && k) return;
        measured.trianglePairs++;
        work.spend(1);
        const [a, b] = shared ? [0, 1] : [k / cuts, (k + 1) / cuts], key = Math.min(m.part[i], m.part[j]) * np + Math.max(m.part[i], m.part[j]);
        if (pair.clear(a, b)) return;
        const resting = !shared && (contact.has(key) || (touches.length > 0 && m.part[i] === m.part[j] && !!pairIn(m, touches, i, j)));
        // What does not move at all was judged with the mesh itself.
        if (resting && !groups.has(key) && contact.has(key)) groups.set(key, { partA: Math.floor(key / np), partB: key % np, pairs: [i, j] });
        if (quiet) {
          if (resting) return;
          timeline ??= new PairTimeline(m.p0, m.p0, m.indices, commonDirections(m.p0, m.p0, m.indices), edgeLookup(m.indices, m.p0.length / 3));
          const r = timeline.solve(i, j, 1), s = r?.segments.find((q) => q.state !== 'allowed-contact');
          if (s) record(i, j, [{ from: 0, to: 1, ...(s.state === 'unresolved' ? {} : { shown: [0, 1] as [number, number] }) }], false, pair);
          return;
        }
        if (resting) {
          // One pair of a contact that does not hold says it for the piece of time.
          const slot = key * MOST_CUTS + k;
          if (held.has(slot)) return;
          const runs = pair.follow(a, b, CONTACT_PIECE, work, false);
          if (runs.some((r) => r.from <= a && r.to >= b)) held.add(slot);
          record(i, j, runs, true, pair);
        } else record(i, j, pair.follow(a, b, PIECE, work, true), false, pair);
      });
    }
    if (!found.size) checkNesting(m, names, contact, groups, new Map(), (f) => fixed.push(f), work);
  } catch (error) {
    if (!(error instanceof OutOfWork)) throw error;
    exhausted = error;
  }
  if (exhausted) fixed.push({ u: 0, certain: false, code: exhausted.code, message: `The check reached its ${exhausted.code === 'out-of-time' ? 'time' : 'work'} limit before every pair was examined.`, parts: [], triangles: [], during: [[0, 1]] });

  const all: Finding[] = [...fixed, ...[...found.values()].map(({ runs, first: _, certain, at, ...f }): Finding => {
    const merged = join(runs);
    return { ...f, certain, u: Math.min(...merged.map((r) => r.shown?.[0] ?? r.from)), clearUntil: merged[0].from, ...(at ? { at } : {}), during: merged.slice(0, STRETCHES).map((r) => [r.from, r.to]) };
  })].sort((p, q) => Number(q.certain) - Number(p.certain) || p.u - q.u);
  const earliest = (certain: boolean): number => Math.min(Infinity, ...all.filter((f) => f.certain === certain).map((f) => f.u)), blockedAt = earliest(true), openAt = earliest(false);
  measured.certifiedShare = Math.min(1, ...all.map((f) => f.clearUntil ?? f.u));
  if (blockedAt < Infinity) measured.firstBlockedTime = blockedAt;
  if (openAt < Infinity) measured.firstUndecidedTime = openAt;
  measured.timePieces = pieces;
  return { name: 'interval', outcome: blockedAt < Infinity ? 'fail' : openAt < Infinity ? 'unresolved' : 'pass', measured, issues: all.slice(0, STRETCHES).map(toIssue) };
}

/** Stretches that meet become one. */
function join(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const r of [...runs].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (!last || r.from > last.to) { out.push({ ...r }); continue; }
    last.to = Math.max(last.to, r.to);
    if (r.shown) last.shown = last.shown ? [Math.min(last.shown[0], r.shown[0]), Math.max(last.shown[1], r.shown[1])] : r.shown;
  }
  return out;
}

/** Into how many pieces the interval is cut before pairs are looked for. */
function cutsOf(c: readonly Float64Array[], indices: Uint32Array): number {
  let far = 0, long = 0;
  for (let i = 0; i < c[0].length; i += 3) far = Math.max(far, [1, 2, 3].reduce((s, k) => s + Math.hypot(c[k][i] - c[k - 1][i], c[k][i + 1] - c[k - 1][i + 1], c[k][i + 2] - c[k - 1][i + 2]), 0));
  for (let t = 0; t < indices.length; t += 3) long += Math.hypot(...[0, 1, 2].map((k) => c[0][3 * indices[t] + k] - c[0][3 * indices[t + 1] + k]));
  const edge = long / (indices.length / 3);
  return Math.min(MOST_CUTS, 2 ** Math.max(0, Math.ceil(Math.log2(far / (STRIDE * edge) || 1))));
}

/** One coordinate of a cubic, taken three times: at (a, a, a), (a, a, b), (a, b, b) and (b, b, b) these are its control points on [a, b]. */
function blossom(p0: number, p1: number, p2: number, p3: number, r: number, s: number, t: number): number {
  const a = p0 + r * (p1 - p0), b = p1 + r * (p2 - p1), c = p2 + r * (p3 - p2), d = a + s * (b - a), e = b + s * (c - b);
  return d + t * (e - d);
}

/** For every triangle the box that holds it all through a piece of time. */
function boxesOver(c: readonly Float64Array[], indices: Uint32Array, a: number, b: number, floor: number): Float64Array {
  const n = c[0].length, lo = new Float64Array(n), hi = new Float64Array(n), [p, q, r, s] = c, out = new Float64Array(2 * indices.length);
  for (let i = 0; i < n; i++) {
    const w = blossom(p[i], q[i], r[i], s[i], a, a, a), x = blossom(p[i], q[i], r[i], s[i], a, a, b), y = blossom(p[i], q[i], r[i], s[i], a, b, b), z = blossom(p[i], q[i], r[i], s[i], b, b, b);
    lo[i] = Math.min(w, x, y, z) - floor; hi[i] = Math.max(w, x, y, z) + floor;
  }
  for (let t = 0; t < indices.length / 3; t++) for (let k = 0; k < 3; k++) {
    const u = 3 * indices[3 * t] + k, v = 3 * indices[3 * t + 1] + k, w = 3 * indices[3 * t + 2] + k;
    out[6 * t + k] = Math.min(lo[u], lo[v], lo[w]); out[6 * t + 3 + k] = Math.max(hi[u], hi[v], hi[w]);
  }
  return out;
}

/** Every pair of boxes that meet, each once. */
function eachPair(box: Float64Array, visit: (i: number, j: number) => void): void {
  const n = box.length / 6, order = Uint32Array.from({ length: n }, (_, i) => i), nodes: { box: number[]; from: number; to: number; left?: number; right?: number }[] = [];
  const build = (from: number, to: number): number => {
    const own = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], id = nodes.push({ box: own, from, to }) - 1;
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) { own[k] = Math.min(own[k], box[6 * order[i] + k]); own[k + 3] = Math.max(own[k + 3], box[6 * order[i] + k + 3]); }
    if (to - from <= 4) return id;
    const wide = [0, 1, 2].map((k) => own[k + 3] - own[k]), axis = wide.indexOf(Math.max(...wide)), half = (from + to) >> 1;
    order.subarray(from, to).sort((i, j) => box[6 * i + axis] + box[6 * i + axis + 3] - box[6 * j + axis] - box[6 * j + axis + 3] || i - j);
    nodes[id].left = build(from, half);
    nodes[id].right = build(half, to);
    return id;
  };
  build(0, n);
  const meet = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): boolean => a[i] <= b[j + 3] && b[j] <= a[i + 3] && a[i + 1] <= b[j + 4] && b[j + 1] <= a[i + 4] && a[i + 2] <= b[j + 5] && b[j + 2] <= a[i + 5];
  const stack = [0, 0];
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!, p = nodes[x], q = nodes[y];
    if (x !== y && !meet(p.box, 0, q.box, 0)) continue;
    if (p.left === undefined && q.left === undefined) {
      for (let i = p.from; i < p.to; i++) for (let j = x === y ? i + 1 : q.from; j < q.to; j++) { const s = order[i], t = order[j]; if (meet(box, 6 * s, box, 6 * t)) visit(Math.min(s, t), Math.max(s, t)); }
    } else if (x === y) stack.push(p.left!, p.left!, p.right!, p.right!, p.left!, p.right!);
    else if (q.left === undefined || (p.left !== undefined && p.to - p.from >= q.to - q.from)) stack.push(p.left!, y, p.right!, y);
    else stack.push(x, q.left, x, q.right!);
  }
}

/** Two triangles on their way. Corners 0 to 2 are of the first, 3 to 5 of the second. */
class Pair {
  private readonly c: readonly Float64Array[];
  private readonly indices: Uint32Array;
  private readonly floor: number;
  private readonly ids = [0, 0, 0, 0, 0, 0];
  /** Corners of the first and of the second that are the same vertex. */
  private same: [number, number][] = [];
  /** Control points on the piece at hand: corner, then control point, then axis. */
  private readonly p = new Float64Array(72);

  constructor(c: readonly Float64Array[], indices: Uint32Array, floor: number) { this.c = c; this.indices = indices; this.floor = floor; }

  /** Takes up a pair and says how many vertices it shares. */
  set(i: number, j: number): number {
    for (let k = 0; k < 3; k++) { this.ids[k] = this.indices[3 * i + k]; this.ids[k + 3] = this.indices[3 * j + k]; }
    this.same = [];
    for (let x = 0; x < 3; x++) for (let y = 3; y < 6; y++) if (this.ids[x] === this.ids[y]) this.same.push([x, y]);
    return this.same.length;
  }

  private place(corner: number, u: number): Vec3 {
    const v = 3 * this.ids[corner], [p, q, r, s] = this.c, at = (k: number): number => blossom(p[v + k], q[v + k], r[v + k], s[v + k], u, u, u);
    return [at(0), at(1), at(2)];
  }
  corner(u: number): Vec3 { return this.place(0, u); }

  private take(a: number, b: number): void {
    const [p, q, r, s] = this.c, out = this.p;
    for (let x = 0; x < 6; x++) for (let k = 0; k < 3; k++) {
      const v = 3 * this.ids[x] + k, o = 12 * x + k;
      out[o] = blossom(p[v], q[v], r[v], s[v], a, a, a); out[o + 3] = blossom(p[v], q[v], r[v], s[v], a, a, b);
      out[o + 6] = blossom(p[v], q[v], r[v], s[v], a, b, b); out[o + 9] = blossom(p[v], q[v], r[v], s[v], b, b, b);
    }
  }
  /** The four control points of the way from one corner to another. */
  private way(from: number, to: number): Vec3[] {
    const p = this.p, x = 12 * from, y = 12 * to;
    return [0, 3, 6, 9].map((o): Vec3 => [p[y + o] - p[x + o], p[y + o + 1] - p[x + o + 1], p[y + o + 2] - p[x + o + 2]]);
  }

  /** Proof that the two share nothing but their common corners, all through a piece of time. */
  clear(a: number, b: number): boolean {
    this.take(a, b);
    const u = (a + b) / 2, { same, floor } = this;
    if (!same.length) {
      const at = [0, 1, 2, 3, 4, 5].map((x) => this.place(x, u)), d = between(at.slice(0, 3), at.slice(3)), long = Math.hypot(d[0], d[1], d[2]), p = this.p;
      if (!(long > floor)) return false;
      const [x, y, z] = scale(d, 1 / long);
      for (let o = 0; o < 12; o += 3) {
        let most = -Infinity, least = Infinity;
        for (let v = 0; v < 72; v += 12) { const s = x * p[v + o] + y * p[v + o + 1] + z * p[v + o + 2]; if (v < 36) most = Math.max(most, s); else least = Math.min(least, s); }
        if (!(least - most > 2 * floor)) return false;
      }
      return true;
    }
    if (same.length === 1) {
      const [[x, y]] = same, ways = [...[0, 1, 2].filter((k) => k !== x).map((k) => ({ k, sign: 1, from: x })), ...[3, 4, 5].filter((k) => k !== y).map((k) => ({ k, sign: -1, from: y }))];
      const o = this.place(x, u), d = lowest(ways.map(({ k, sign }): Vec3 => { const w = sub(this.place(k, u), o); return scale(w, sign / (Math.hypot(w[0], w[1], w[2]) || 1)); }));
      return !!d && ways.every(({ k, sign, from }) => this.way(from, k).every((w) => sign * dot(w, d) > 2 * floor));
    }
    if (same.length > 2) return false;
    const { side, turn, room } = this.hinge();
    return side.every((s) => s > room[0]) || side.every((s) => s < -room[0]) || turn.every((s) => s < -room[1]);
  }

  /** For two triangles on one edge: on which side of the one the other lies, and whether they lean the same way from the edge. */
  private hinge(): { side: number[]; turn: number[]; room: [number, number] } {
    const [[x0, y0], [x1]] = this.same, e = this.way(x0, x1), a = this.way(x0, 3 - x0 - x1), b = this.way(y0, 12 - y0 - this.same[1][1]), n = crossed(e, a), o = crossed(e, b);
    let long = 0;
    for (const w of [e, a, b]) for (const q of w) long = Math.max(long, Math.hypot(...q));
    return { side: dotted(n, b), turn: dotted(n, o), room: [8 * this.floor * long ** 2, 8 * this.floor * long ** 3] };
  }

  /** Whether an edge of one certainly runs through the other at an instant. */
  private crossesAt(u: number): boolean {
    if (this.same.length > 1) return false;
    const at = [0, 1, 2, 3, 4, 5].map((x) => this.place(x, u)), common = this.same.flat();
    for (const own of [0, 3]) for (let k = 0; k < 3; k++) {
      const s = own + k, t = own + ((k + 1) % 3);
      if (common.includes(s) || common.includes(t)) continue;
      const [q0, q1, q2] = [0, 1, 2].map((x) => at[3 - own + x]), long = Math.max(...at.map((p) => Math.hypot(...sub(p, q0)))), room = 8 * this.floor * long ** 2, six = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): number => dot(sub(b, a), cross(sub(c, a), sub(d, a)));
      const f = six(at[s], q0, q1, q2), g = six(at[t], q0, q1, q2);
      if (!(Math.min(Math.abs(f), Math.abs(g)) > room) || f > 0 === g > 0) continue;
      const w = [six(at[s], at[t], q0, q1), six(at[s], at[t], q1, q2), six(at[s], at[t], q2, q0)];
      if (w.every((x) => x > room) || w.every((x) => x < -room)) return true;
    }
    return false;
  }

  /** Whether one certainly passes to the other side of the other within a short stretch. */
  private passes(a: number, b: number): boolean {
    this.take(a, b);
    if (this.same.length > 2) return false;
    if (this.same.length === 2) { const { side, turn, room } = this.hinge(); return turn.every((s) => s > room[1]) && Math.min(Math.abs(side[0]), Math.abs(side.at(-1)!)) > room[0] && side[0] > 0 !== side.at(-1)! > 0; }
    const u = (a + b) / 2, at = [0, 1, 2, 3, 4, 5].map((x) => this.place(x, u)), long = Math.max(...at.map((p) => Math.hypot(...sub(p, at[0])))), room = 8 * this.floor * long ** 2;
    /** Bounds over the piece of how far corner r lies beside the way from p to q, seen along n. */
    const beside = (n: Vec3, p: number, q: number, r: number): [number, number] => { const c = dotted(this.way(p, r).map((w) => cross(n, w)), this.way(p, q)); return [Math.min(...c), Math.max(...c)]; };
    const flips = (p: number, q: number, r: number, s: number): boolean => { const [f, g] = [a, b].map((t) => { const o = this.place(p, t); return dot(sub(this.place(s, t), o), cross(sub(this.place(q, t), o), sub(this.place(r, t), o))); }); return Math.min(Math.abs(f), Math.abs(g)) > room && f > 0 !== g > 0; };
    const sure = ([lo, hi]: [number, number], slack: number): number => (lo > slack ? 1 : hi < -slack ? -1 : 0), common = this.same.flat();
    for (const own of [0, 3]) for (let k = 0; k < 3; k++) {
      const v = own + k, [p, q, r] = [3 - own, 4 - own, 5 - own];
      if (common.includes(v) || !flips(p, q, r, v)) continue;
      const n = cross(sub(at[q], at[p]), sub(at[r], at[p])), slack = room * Math.hypot(...n), s = [beside(n, p, q, v), beside(n, q, r, v), beside(n, r, p, v)].map((x) => sure(x, slack));
      if (s[0] && s[0] === s[1] && s[1] === s[2]) return true;
    }
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const [p, q, r, s] = [i, (i + 1) % 3, 3 + j, 3 + ((j + 1) % 3)];
      if ([p, q, r, s].some((x) => common.includes(x)) || !flips(p, q, r, s)) continue;
      const n = cross(sub(at[q], at[p]), sub(at[s], at[r])), slack = room * Math.hypot(...n), [w, x, y, z] = [beside(n, r, s, p), beside(n, r, s, q), beside(n, p, q, r), beside(n, p, q, s)].map((t) => sure(t, slack));
      if (w && x === -w && y && z === -y) return true;
    }
    return false;
  }

  /** The stretches of a piece of time on which the two are not proven clear. */
  follow(a: number, b: number, shortest: number, work: { spend(n: number): void }, show: boolean): Run[] {
    const runs: Run[] = [], known = new Map<number, boolean>(), crosses = (u: number): boolean => { let k = known.get(u); if (k === undefined) known.set(u, k = show && this.crossesAt(u)); return k; };
    let left = PAIR_PIECES;
    const add = (from: number, to: number): void => {
      const shown = [from, to].filter(crosses);
      runs.push({ from, to, ...(shown.length ? { shown: [shown[0], shown.at(-1)!] as [number, number] } : {}) });
    };
    const go = (from: number, to: number): void => {
      work.spend(1);
      if (this.clear(from, to)) return;
      const middle = (from + to) / 2;
      if (to - from <= shortest || --left < 0 || (crosses(from) && crosses(middle) && crosses(to))) { add(from, to); return; }
      go(from, middle);
      go(middle, to);
    };
    go(a, b);
    const out = join(runs);
    for (const r of out) if (show && !r.shown && r.to - r.from <= 4 * PIECE && this.passes(r.from, r.to)) r.shown = [r.to, r.to];
    return out;
  }
}

// ---------------------------------------------------------------- polynomials by their control values

const CHOOSE = Array.from({ length: 13 }, (_, n) => { const row = [1]; for (let k = 0; k < n; k++) row.push((row[k] * (n - k)) / (k + 1)); return row; });
/** Control values of the sum of products of coordinates. */
function dotted(a: readonly Vec3[], b: readonly Vec3[]): number[] {
  const m = a.length - 1, n = b.length - 1, out = new Array<number>(m + n + 1).fill(0);
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) out[i + j] += ((CHOOSE[m][i] * CHOOSE[n][j]) / CHOOSE[m + n][i + j]) * dot(a[i], b[j]);
  return out;
}
function crossed(a: readonly Vec3[], b: readonly Vec3[]): Vec3[] {
  const m = a.length - 1, n = b.length - 1, out = Array.from({ length: m + n + 1 }, () => [0, 0, 0]);
  for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) { const c = cross(a[i], b[j]), w = (CHOOSE[m][i] * CHOOSE[n][j]) / CHOOSE[m + n][i + j]; for (let k = 0; k < 3; k++) out[i + j][k] += w * c[k]; }
  return out as unknown as Vec3[];
}

// ---------------------------------------------------------------- directions to try

/** The shortest way from one triangle to another. */
function between(a: readonly Vec3[], b: readonly Vec3[]): Vec3 {
  let best: Vec3 = [0, 0, 0], least = Infinity;
  const offer = (d: Vec3): void => { const q = dot(d, d); if (q < least) { least = q; best = d; } };
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const p = a[i], q = b[j], u = sub(a[(i + 1) % 3], p), v = sub(b[(j + 1) % 3], q), r = sub(p, q), uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), ur = dot(u, r), vr = dot(v, r), den = uu * vv - uv * uv;
    let s = den > 1e-14 * uu * vv ? clamp((uv * vr - vv * ur) / den) : 0;
    const t = clamp((uv * s + vr) / (vv || 1));
    s = clamp((uv * t - ur) / (uu || 1));
    offer([q[0] + t * v[0] - p[0] - s * u[0], q[1] + t * v[1] - p[1] - s * u[1], q[2] + t * v[2] - p[2] - s * u[2]]);
  }
  for (const [x, y, sign] of [[a, b, 1], [b, a, -1]] as const) {
    const n = cross(sub(y[1], y[0]), sub(y[2], y[0])), nn = dot(n, n);
    if (!(nn > 0)) continue;
    for (const p of x) if ([0, 1, 2].every((k) => dot(cross(sub(y[(k + 1) % 3], y[k]), sub(p, y[k])), n) >= 0)) offer(scale(n, (sign * dot(sub(y[0], p), n)) / nn));
  }
  return best;
}

/** The place nearest to the origin in the hull of four directions. It is the direction that all four have most in common. */
function lowest(w: readonly Vec3[]): Vec3 | undefined {
  let best: Vec3 | undefined, most = 0;
  const offer = (d: Vec3): void => { const long = Math.hypot(d[0], d[1], d[2]); if (long > 1e-9) { const least = Math.min(dot(w[0], d), dot(w[1], d), dot(w[2], d), dot(w[3], d)) / long; if (least > most) { most = least; best = scale(d, 1 / long); } } };
  for (let i = 0; i < 4; i++) {
    offer(w[i]);
    for (let j = i + 1; j < 4; j++) {
      offer([w[i][0] + w[j][0], w[i][1] + w[j][1], w[i][2] + w[j][2]]);
      for (let k = j + 1; k < 4; k++) { const n = cross(sub(w[j], w[i]), sub(w[k], w[i])); offer(dot(n, w[i]) < 0 ? scale(n, -1) : n); }
    }
  }
  return best;
}
