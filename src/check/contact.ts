// Contact between parts: apart, resting or fault (D31).
//
// Two faceted surfaces that rest on each other cross in many places by tiny amounts, so a crossing
// alone proves nothing. What counts is the depth: how far any point of one surface lies under the
// other. It is found by splitting triangles until the answer is certain:
//   - the depth of a point is its distance to the other surface, so it changes no faster than the
//     point moves, and it is never more than the distance to any one chosen triangle;
//   - that last distance is convex, so over a piece of triangle it is largest at a corner.
//   - a point under the other surface comes out somewhere above it, so its depth is at most the
//     height of that surface over it, which is largest at a corner of the two overlaid triangles.
// All give upper bounds, points that were measured give lower bounds. When the budget runs out in
// between, the answer is 'unresolved'.
import { MARKS } from '../contract/types.ts';
import type { CheckItem, CheckSubject, ContactFinding, Issue, Vec3 } from '../contract/types.ts';
import { castRay, forEachNear } from '../../vendor/study/gasket/inspect/bvh.js';
import { closestOnTriangle } from '../../vendor/study/gasket/inspect/distance.js';
import { ON_SURFACE, nearest, winding, type Bodies } from './bodies.ts';
import { HIT, meetingPoint, type Hits } from './crossings.ts';
import { liftsApart, type Corners, type Lift } from './lift.ts';
import { placeIssues, touchOf, touchesOf } from './places.ts';
import { NEAR_MM, capWitnesses, centroidOf, corner, normalOf, type Prepared } from './prepare.ts';
import { commonLine, goesThrough, headingUnder, wayOut, type Through } from './through.ts';
import { add, centroid, cross, distance, dot, mid, scale, sub } from './vec.ts';

/** Surface pieces examined per pair of parts before giving up. */
const PIECES = 60_000;
/** Extra pieces spent on a better depth figure once the state is certain. */
const POLISH = 1_500;
/** Crossing lines sampled to see which way the surfaces face. */
const CHORDS = 400;
/** Rounding allowance on the depth limit, mm. */
const SLACK = 1e-9;
/** Share of the contact area that may face the same way as the other surface. */
const SAME_SIDE_SHARE = 0.1;
/** Less than this, mm2, is the flank of a leaning tip: no more than the resting mark either way. */
const SAME_SIDE_AREA = MARKS.restingDepth ** 2;
/** A body counts as solid at a contact when a ball this wide fits into it, mm, at most so far away, mm. */
const SOLID = 2 * MARKS.restingDepth;
const SOLID_WITHIN = 10 * MARKS.restingDepth;
/** Steps in the search for that ball, and buried faces looked at per contact. */
const SOLID_STEPS = 100;
const SOLID_FACES = 24;
/** With more of the area than this not facing the other surface, a rest must be shown, not assumed. */
const NOT_FACING_SHARE = 0.5;

/** What a contact, or a piece of one, is judged by. */
type Tally = Pick<Pair, 'opposing' | 'sideways' | 'same' | 'buried' | 'flat' | 'through'>;

const areaOf = (t: Pick<Pair, 'opposing' | 'sideways' | 'same'>): number => t.same + t.sideways + t.opposing;

interface Pair {
  a: number;
  b: number;
  hits: number[]; // triangle in a, triangle in b, kind
  declared: boolean;
  /** Triangles of either side that may lie under the other surface. */
  suspects: Set<number>;
  depth: number;
  at: Vec3 | undefined;
  deepest: number[];
  /** Contact area by direction of the two normals. */
  opposing: number;
  sideways: number;
  same: number;
  /** Buried area by triangle and the face it is nearest to (t * nt + u). */
  buried: Map<number, number>;
  /** For the same key, a point of that buried area and the point of the other surface it is nearest to. */
  spots: Map<number, readonly [Vec3, Vec3]>;
  /** Area lying flat on a face that looks the same way, by the same key, and on one that looks back at it. */
  flat: Map<number, number>;
  facing: Map<number, number>;
  swallowed: number;
  /** A place where one part goes right through the other, and no short push undoes it. */
  through: Through | null;
  /** A connected piece of one surface that lies the wrong way round inside the other part. */
  patch: { share: number; triangles: number[] } | null;
  /** Ways to push the parts apart. Found on first use. */
  lifts: Lift[] | null;
  undecided: string | null;
}

export interface Contacts {
  findings: ContactFinding[];
  item: CheckItem;
  /** Is this pair declared and not a fault, so its crossings are only facets? */
  allowed(partA: number, partB: number): boolean;
  /** Is this pair neither shown to be resting nor shown to be a fault? */
  undecided(partA: number, partB: number): boolean;
}

export function judgeContacts(m: Prepared, subject: CheckSubject, bodies: Bodies, hits: Hits): Contacts {
  const n = m.names.length;
  const key = (a: number, b: number): number => Math.min(a, b) * n + Math.max(a, b);
  const issues: Issue[] = [];
  const pairs = new Map<number, Pair>();
  const declared = new Set<number>();
  const pairOf = (a: number, b: number): Pair => {
    const k = key(a, b);
    let p = pairs.get(k);
    if (!p) {
      p = {
        a: Math.min(a, b), b: Math.max(a, b), hits: [], declared: declared.has(k), suspects: new Set(), depth: 0, at: undefined,
        deepest: [], opposing: 0, sideways: 0, same: 0, buried: new Map(), spots: new Map(), flat: new Map(), facing: new Map(),
        swallowed: 0, through: null, patch: null, lifts: null, undecided: null,
      };
      pairs.set(k, p);
    }
    return p;
  };

  for (const c of subject.contacts) {
    const a = m.partIndex.get(c?.a), b = m.partIndex.get(c?.b);
    if (a === undefined || b === undefined || a === b) {
      issues.push({
        code: 'bad-declaration', message: 'a contact must name two different parts of the mesh',
        parts: [String(c?.a), String(c?.b)], observed: 1, limit: 0, unit: 'count',
      });
      continue;
    }
    declared.add(key(a, b));
    pairOf(a, b);
  }

  // Two parts that are one surface and may rest on each other in places: places.ts judges what they do there.
  const touches = placeIssues(subject).length ? [] : touchesOf(subject);
  for (let i = 0; i < hits.data.length; i += 3) {
    const s = hits.data[i], t = hits.data[i + 1];
    if (m.part[s] === m.part[t] || touchOf(m, touches, s, t) >= 0) continue;
    const p = pairOf(m.part[s], m.part[t]);
    if (m.part[s] === p.a) p.hits.push(s, t, hits.data[i + 2]);
    else p.hits.push(t, s, hits.data[i + 2]);
  }

  // Which triangles may lie under another body: those that meet it, and whole patches between them.
  for (const p of pairs.values()) {
    for (let i = 0; i < p.hits.length; i += 3) p.suspects.add(p.hits[i]).add(p.hits[i + 1]);
  }
  addBuried(m, bodies, pairs, pairOf, hits);

  const findings: ContactFinding[] = [];
  let deepest = 0, unresolved = 0, faults = 0, resting = 0;
  const allowed = new Set<number>(), open = new Set<number>();
  for (const p of [...pairs.values()].sort((x, y) => x.a - y.a || x.b - y.b)) {
    const names = [m.names[p.a], m.names[p.b]];
    const finding: ContactFinding = { a: names[0], b: names[1], state: 'apart', declared: p.declared, depth: 0 };
    findings.push(finding);
    if (!p.hits.length && !p.swallowed && !p.undecided) continue; // apart

    measure(m, bodies, p);
    finding.depth = p.depth;
    deepest = Math.max(deepest, p.depth);
    const at = p.at ?? (p.hits.length ? meetingPoint(m, p.hits[0], p.hits[1]) : undefined);
    const witnesses = capWitnesses([...p.deepest, ...p.hits.filter((_, i) => i % 3 !== 2)]);
    const report = (code: string, message: string, observed: number, limit: number, unit: Issue['unit']): void => {
      issues.push({ code, message, parts: names, at, observed, limit, unit, witnesses });
    };
    const before = issues.length;
    if (p.swallowed) report('swallowed', 'surface lies wholly inside the other body', p.depth, p.declared ? MARKS.restingDepth : 0, 'mm');
    const area = areaOf(p);
    if (!p.declared && (p.hits.length || p.swallowed)) {
      report('undeclared-contact', 'the parts touch or overlap, but no contact between them is declared', p.depth, 0, 'mm');
    } else if (p.depth > MARKS.restingDepth + SLACK) {
      report('penetration', 'the parts overlap deeper than resting contact allows', p.depth, MARKS.restingDepth, 'mm');
    } else if (p.same > SAME_SIDE_SHARE * area && p.same > SAME_SIDE_AREA && !comesApart(m, bodies, p)) {
      report('same-side-contact', 'the touching surfaces face the same way instead of facing each other',
        p.same / area, SAME_SIDE_SHARE, 'ratio');
    } else if (p.patch) {
      issues.push({
        code: 'same-side-contact', message: 'a connected piece of the touching surfaces faces the same way as the other part instead of facing it', parts: names,
        at: centroidOf(m, p.patch.triangles[0]), observed: p.patch.share, limit: SAME_SIDE_SHARE, unit: 'ratio', witnesses: capWitnesses([...p.patch.triangles, ...witnesses]),
      });
    } else if (p.through) {
      issues.push({
        code: 'same-side-contact', message: 'one part passes right through the other and comes out on its far side', parts: names,
        at: p.through.at, observed: 1, limit: 0, unit: 'count', witnesses: capWitnesses([...p.through.triangles, ...witnesses]),
      });
    } else if (p.undecided && !p.swallowed) {
      finding.state = 'unresolved';
      unresolved++;
      open.add(key(p.a, p.b));
      report('contact-unresolved', p.undecided, p.depth, MARKS.restingDepth, 'mm');
      continue;
    }
    if (issues.length > before) {
      finding.state = 'fault';
      faults++;
    } else {
      finding.state = 'resting';
      resting++;
      allowed.add(key(p.a, p.b));
    }
  }
  const bad = issues.some((i) => i.code !== 'contact-unresolved');
  return {
    findings,
    allowed: (a, b) => allowed.has(key(a, b)),
    undecided: (a, b) => open.has(key(a, b)),
    item: {
      name: 'penetration',
      outcome: bad ? 'fail' : unresolved ? 'unresolved' : 'pass',
      measured: { deepestMm: deepest, restingPairs: resting, faultPairs: faults, unresolvedPairs: unresolved, declaredPairs: declared.size },
      issues,
    },
  };
}

/**
 * Two crossed ridges have flanks that look the same way without any fault. So before faces that look the
 * same way count against a contact: does a push no longer than the resting mark take the parts apart, with
 * the buried faces of each looking towards the way out? A sheet sunk into the other part has one that does not,
 * and what has come more than halfway through a sheet is nearest to one that does not. But so has a solid tip that
 * leans, on its overhanging flank. What tells them apart is that the tip has room inside right behind that flank:
 * a push that short cannot have undone the passage through a body several times as thick.
 *
 * `tally` may be a piece of the contact. With `only` set, just those triangles have to come free: what wraps
 * round a stem rests on it everywhere, and still no single push takes all of it off.
 */
function comesApart(m: Prepared, bodies: Bodies, p: Pair, tally: Tally = p, only?: (t: number) => boolean): boolean {
  const lifts = only ? waysApart(m, p, only) : (p.lifts ??= waysApart(m, p, () => true));
  return lifts.some((lift) => undoesARest(m, bodies, p, tally, lift));
}

function waysApart(m: Prepared, p: Pair, only: (t: number) => boolean): Lift[] {
  const corners = (t: number): Corners => [corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)];
  const { bvh, ids } = m.partTree(p.a), pairs: [Corners, Corners][] = [];
  for (let t = 0; t < m.nt; t++) {
    if (m.part[t] !== p.b || m.degenerate[t]) continue;
    forEachNear(bvh, m.boxes.subarray(6 * t, 6 * t + 3), m.boxes.subarray(6 * t + 3, 6 * t + 6), MARKS.restingDepth, (i: number) => {
      const s = ids ? ids[i] : i;
      if (!m.degenerate[s] && (only(s) || only(t))) pairs.push([corners(s), corners(t)]);
    });
  }
  return liftsApart(pairs, MARKS.restingDepth);
}

/** Does this push, which frees the parts, take each of them back the way it came in? */
function undoesARest(m: Prepared, bodies: Bodies, p: Pair, tally: Tally, lift: Lift): boolean {
  // Whatever room there is beside it: a passage through less than the push is one the push may have undone.
  if (tally.through && !tally.through.crossed && tally.through.length <= MARKS.restingDepth) return false;
  const area = areaOf(tally);
  const away = (t: number): boolean => dot(normalOf(m, t), lift.direction) * (m.part[t] === p.a ? 1 : -1) < -0.1;
  const astray = [...tally.buried].filter(([key]) => away(Math.floor(key / m.nt)) || away(key % m.nt)).sort((x, y) => y[1] - x[1] || x[0] - y[0]);
  // Two walls in one plane slide past each other when that plane holds the way out.
  let wrong = astray.reduce((sum, [, size]) => sum + size, 0);
  for (const [key, size] of tally.flat) if (away(Math.floor(key / m.nt)) || away(key % m.nt)) wrong += size;
  const tooMuch = (): boolean => wrong > SAME_SIDE_SHARE * area && wrong > SAME_SIDE_AREA;
  const at = tally.through?.at, bothSolid = !at || [p.a, p.b].every((part) => { const q = nearest(m, [part], at); return solidAt(m, bodies, q.triangle, q.point); });
  // What runs between two sides of the other part has gone through it, unless both are solid there or only cross like ridges.
  if (!bothSolid && (!tally.through?.crossed || tooMuch())) return false;
  if (!tooMuch()) return true;
  for (const [key, size] of astray.slice(0, SOLID_FACES)) {
    const t = Math.floor(key / m.nt), u = key % m.nt, spot = p.spots.get(key);
    if (spot && solidAt(m, bodies, t, spot[0]) && solidAt(m, bodies, u, spot[1])) wrong -= size;
  }
  return !tooMuch();
}

/** Does a ball SOLID mm wide fit into the body of triangle t close to its point p? Grows one from there into the open. */
function solidAt(m: Prepared, bodies: Bodies, t: number, p: Vec3): boolean {
  const body = bodies.of[m.part[t]];
  if (!bodies.closed[body]) return false;
  let c = add(p, scale(normalOf(m, t), -NEAR_MM));
  const walls: Vec3[] = [];
  for (let i = 0; i < SOLID_STEPS && distance(c, p) <= SOLID_WITHIN; i++) {
    const { distance: room, point } = nearest(m, bodies.parts[body], c);
    if (room >= SOLID / 2) return true;
    if (!(room > 0)) return false;
    // Away from the last walls met, all at once: along the middle of a wedge or a corner. In a sheet they cancel.
    const away = scale(sub(c, point), 1 / room), same = walls.findIndex((w) => dot(w, away) > 0.999);
    if (same >= 0) walls.splice(same, 1);
    walls.push(away);
    if (walls.length > 8) walls.shift();
    const way = shortestMix(walls), size = Math.hypot(...way);
    if (size < 0.05) return false;
    c = add(c, scale(way, room / 2 / size));
  }
  return false;
}

/** The shortest weighted mean of some unit vectors. It leans towards every one of them, unless they cancel out. */
function shortestMix(list: readonly Vec3[]): Vec3 {
  let v = list[list.length - 1];
  for (let i = 0; i < 40; i++) {
    const least = list.reduce((x, y) => (dot(v, y) < dot(v, x) ? y : x)), d = sub(least, v), l = dot(d, d);
    const share = l > 0 ? Math.min(1, -dot(v, d) / l) : 0;
    if (!(share > 1e-6)) break;
    v = add(v, scale(d, share));
  }
  return v;
}

/** `sample`: its largest triangle. */
interface Patch { list: number[]; whole: boolean; box: number[]; sample: number }

/**
 * Finds surface that lies inside another body without meeting it. Cutting a body's surface along the
 * triangles that meet that other body leaves patches that are wholly in or wholly out, so one point settles
 * each. Meetings with a third body must not cut here: they would hide the triangles they take part in.
 */
function addBuried(m: Prepared, bodies: Bodies, pairs: Map<number, Pair>, pairOf: (a: number, b: number) => Pair, hits: Hits): void {
  /** Triangles of each body that meet each body, itself included. */
  const cuts = new Map<string, number[]>();
  for (let i = 0; i < hits.data.length; i += 3) {
    const s = hits.data[i], t = hits.data[i + 1], x = bodies.of[m.part[s]], y = bodies.of[m.part[t]];
    for (const [key, triangle] of [[`${x}/${y}`, s], [`${y}/${x}`, t]] as const) {
      const known = cuts.get(key);
      if (known) known.push(triangle);
      else cuts.set(key, [triangle]);
    }
  }
  /** The last search for patches each triangle was taken up in, by number. */
  const done = new Int32Array(m.nt).fill(-1);
  let searches = 0;
  /** `whole`: no triangle of the patch has a neighbour that meets the other body, so it is a closed surface of its own. */
  const patchesOf = (own: number, other: number): Patch[] => {
    const patches: Patch[] = [], now = searches++, cut = new Set(cuts.get(`${own}/${other}`));
    for (const t of cut) done[t] = now;
    for (const s of lists[own]) {
      if (done[s] === now || m.degenerate[s]) continue;
      const list = [s];
      let whole = true;
      done[s] = now;
      for (let i = 0; i < list.length; i++) {
        for (let k = 0; k < 3; k++) {
          const u = m.neighbour[3 * list[i] + k];
          if (cut.has(u)) whole = false;
          if (u < 0 || done[u] === now || m.degenerate[u]) continue;
          done[u] = now;
          list.push(u);
        }
      }
      patches.push({ list, whole, box: box(list), sample: list.reduce((a, b) => (m.area[b] > m.area[a] ? b : a)) });
    }
    return patches;
  };
  /** A body that another one does not meet falls into the same patches whichever that is. */
  const uncut = new Map<number, Patch[]>();
  const patchesFor = (own: number, other: number): Patch[] => {
    if (cuts.has(`${own}/${other}`)) return patchesOf(own, other);
    let all = uncut.get(own);
    if (!all) uncut.set(own, all = patchesOf(own, other));
    return all;
  };
  const box = (triangles: Iterable<number>): number[] => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const t of triangles) for (let k = 0; k < 3; k++) {
      b[k] = Math.min(b[k], m.boxes[6 * t + k]);
      b[3 + k] = Math.max(b[3 + k], m.boxes[6 * t + 3 + k]);
    }
    return b;
  };
  const lists: number[][] = bodies.parts.map(() => []);
  for (let t = 0; t < m.nt; t++) lists[bodies.of[m.part[t]]].push(t);
  const bodyBox = lists.map(box);
  /** Does this body meet that one anywhere? Then a buried patch is part of a crossing, not a swallowed body. */
  const meets = new Set<string>();
  const partners = new Map<string, number>(); // part and body -> a part of that body it meets
  for (const p of pairs.values()) {
    if (!p.hits.length) continue;
    const x = bodies.of[p.a], y = bodies.of[p.b];
    meets.add(`${x}/${y}`).add(`${y}/${x}`);
    if (!partners.has(`${p.a}/${y}`)) partners.set(`${p.a}/${y}`, p.b);
    if (!partners.has(`${p.b}/${x}`)) partners.set(`${p.b}/${x}`, p.a);
  }
  for (let own = 0; own < bodies.parts.length; own++) for (let other = 0; other < bodies.parts.length; other++) {
    if (!bodies.closed[other]) continue;
    const outer = bodyBox[other];
    // Within one body only a patch between meeting parts can be under its own surface;
    // whole surfaces nested in one body are the topology check's business.
    if (other === own ? !meets.has(`${own}/${own}`) : [0, 1, 2].some((k) => bodyBox[own][k] > outer[3 + k] || bodyBox[own][3 + k] < outer[k])) continue;
    for (const { list, whole, box: inner, sample } of patchesFor(own, other)) {
      const p = centroidOf(m, sample);
      if (other === own) {
        const w = winding(m, bodies.parts[own], p, sample);
        if (w === ON_SURFACE || w === 0) continue;
        const near = nearest(m, bodies.parts[own].filter((x) => x !== m.part[sample]), p);
        if (near.triangle < 0) continue;
        const pair = pairOf(m.part[sample], m.part[near.triangle]);
        if (!pair.hits.length) continue;
        if (w === undefined) pair.undecided ??= 'could not decide whether part of the surface is covered';
        else if (w > 0) for (const t of list) if (m.part[t] === m.part[sample]) pair.suspects.add(t);
        continue;
      }
      if ([0, 1, 2].some((k) => inner[k] < outer[k] || inner[3 + k] > outer[3 + k])) continue; // sticks out
      const w = winding(m, bodies.parts[other], p);
      if (w === 0 || w === ON_SURFACE) continue;
      const near = nearest(m, bodies.parts[other], p);
      const crossing = meets.has(`${own}/${other}`);
      for (const part of new Set(list.map((t) => m.part[t]))) {
        const partner = partners.get(`${part}/${other}`) ?? m.part[near.triangle];
        const pair = pairOf(part, partner);
        if (w === undefined) {
          pair.undecided ??= 'could not decide whether one part lies inside the other';
          continue;
        }
        // A body turned inside out (w < 0) still has something inside it.
        for (const t of list) if (m.part[t] === part) pair.suspects.add(t);
        // A surface that nowhere meets the other body is wholly under, whatever else its part touches.
        if (!crossing || whole) pair.swallowed++;
        else if (!pair.hits.length) pair.swallowed++; // this part is wholly under, its neighbour crosses
      }
    }
  }
}

interface Piece {
  t: number; // triangle it came from
  a: Vec3;
  b: Vec3;
  c: Vec3;
  /** Nothing in this piece lies deeper than this. */
  bound: number;
  /** The face of the other surface that its middle is nearest to. */
  near: number;
  /** Where this piece's area was counted, so its children can replace it. */
  side: 'opposing' | 'sideways' | 'same' | null;
  area: number;
}

/** Largest first; ties by insertion, so the run order is fixed. */
class Heap {
  private readonly items: { piece: Piece; order: number }[] = [];
  private next = 0;
  get size(): number { return this.items.length; }
  get top(): number { return this.items.length ? this.items[0].piece.bound : 0; }
  private before(i: number, j: number): boolean {
    const x = this.items[i], y = this.items[j];
    return x.piece.bound > y.piece.bound || (x.piece.bound === y.piece.bound && x.order < y.order);
  }
  private swap(i: number, j: number): void {
    const x = this.items[i];
    this.items[i] = this.items[j];
    this.items[j] = x;
  }
  push(piece: Piece): void {
    let i = this.items.length;
    this.items.push({ piece, order: this.next++ });
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.before(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): Piece {
    const out = this.items[0].piece;
    const last = this.items.pop();
    if (this.items.length && last) {
      this.items[0] = last;
      for (let i = 0; ;) {
        let best = i;
        for (const j of [2 * i + 1, 2 * i + 2]) if (j < this.items.length && this.before(j, best)) best = j;
        if (best === i) break;
        this.swap(i, best);
        i = best;
      }
    }
    return out;
  }
}

/** Depth of overlap between the two parts of a pair, and the direction of the surfaces in contact. */
function measure(m: Prepared, bodies: Bodies, pair: Pair): void {
  const heap = new Heap();
  const limit = MARKS.restingDepth;
  const own = bodies.of[pair.a] === bodies.of[pair.b];
  const targetsOf = (part: number): { parts: number[]; own: boolean; closed: boolean } => {
    const other = part === pair.a ? pair.b : pair.a;
    return { parts: bodies.parts[bodies.of[other]].filter((x) => x !== part), own, closed: bodies.closed[bodies.of[other]] };
  };
  /** For any triangle of the two bodies: a surface followed inside the other one may lead on into a joined part. */
  const targets = (t: number): { parts: number[] } | undefined =>
    target.get(m.part[t]) ?? (own ? undefined : target.get(bodies.of[m.part[t]] === bodies.of[pair.a] ? pair.a : pair.b));
  const target = new Map([pair.a, pair.b].map((p) => [p, targetsOf(p)]));
  if ([...target.values()].some((t) => !t.closed) && !onlyLiesAgainst(m, pair, (part) => !target.get(part === pair.a ? pair.b : pair.a)?.closed)) {
    pair.undecided ??= 'the surfaces meet, and depth cannot be measured against a part that is not closed';
  }

  let undecidedPoints = 0;
  /** Depth of p, a point inside triangle t. 0 when it is not under the other surface. */
  const depthAt = (t: number, p: Vec3): { depth: number; far: number; near: number; q: Vec3; known: boolean } => {
    const side = targets(t);
    if (!side) {
      // Three parts of one body: which of the other two this one should be measured against has no answer.
      undecidedPoints++;
      return { depth: 0, far: 0, near: -1, q: p, known: false };
    }
    const { parts } = side;
    const close = nearest(m, parts, p);
    const miss = { depth: 0, far: close.distance, near: close.triangle, q: close.point, known: true };
    if (close.triangle < 0) return miss;
    // Within one body, the point must also lie behind the part it is measured against.
    if (own && dot(sub(p, close.point), normalOf(m, close.triangle)) > 0) return miss;
    const w = winding(m, own ? bodies.parts[bodies.of[m.part[t]]] : bodies.parts[bodies.of[m.part[close.triangle]]], p, own ? t : -1);
    if (w === undefined) {
      undecidedPoints++;
      return { ...miss, known: false };
    }
    return w !== ON_SURFACE && w !== 0 && !(own && w < 0) ? { ...miss, depth: close.distance } : miss;
  };
  const record = (t: number, p: Vec3, d: { depth: number; near: number; q: Vec3 }): void => {
    if (d.depth <= pair.depth) return;
    pair.depth = d.depth;
    pair.at = mid(p, d.q);
    pair.deepest = [t, d.near, ...pair.deepest].slice(0, 8);
  };
  const count = (t: number, u: number, side: 'opposing' | 'sideways' | 'same', area: number, spot?: readonly [Vec3, Vec3]): void => {
    pair[side] += area;
    if (spot) pair.spots.set(t * m.nt + u, spot);
    pair.buried.set(t * m.nt + u, (pair.buried.get(t * m.nt + u) ?? 0) + area);
  };
  const place = (t: number, a: Vec3, b: Vec3, c: Vec3): void => {
    const o = centroid(a, b, c);
    const d = depthAt(t, o);
    record(t, o, d);
    if (d.near < 0) return;
    const T = [corner(m, d.near, 0), corner(m, d.near, 1), corner(m, d.near, 2)];
    let convex = 0, radius = 0;
    let far = a;
    for (const x of [a, b, c]) {
      const e = distance(x, closestOnTriangle(x, T[0], T[1], T[2]) as Vec3);
      if (e > convex) {
        convex = e;
        far = x;
      }
      radius = Math.max(radius, distance(x, o));
    }
    let bound = !d.known ? convex : Math.min(convex, d.depth > 0 ? d.depth + radius : Math.max(0, radius - d.far));
    if (bound > limit) bound = Math.min(bound, heightOver(m, targets(t)?.parts ?? [], [a, b, c], normalOf(m, d.near), bound));
    if (bound > pair.depth) {
      // The deepest point is often a corner. Step a hair inwards so it stays inside this triangle.
      const x = add(far, scale(sub(o, far), 1e-6));
      record(t, x, depthAt(t, x));
    }
    let side: Piece['side'] = null, area = 0;
    if (d.depth > NEAR_MM) {
      side = facingOf(m, t, d.near);
      area = Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
      count(t, d.near, side, area, [o, d.q]);
    }
    heap.push({ t, a, b, c, bound, near: d.near, side, area });
  };

  for (const t of [...pair.suspects].sort((x, y) => x - y)) {
    if (!m.degenerate[t] && target.get(m.part[t])?.closed) place(t, corner(m, t, 0), corner(m, t, 1), corner(m, t, 2));
  }
  let pieces = 0, polish = 0;
  while (heap.size) {
    const settled = pair.depth > limit + SLACK || heap.top <= limit + SLACK;
    if (heap.top <= pair.depth + 1e-5) break; // nothing left that could be noticeably deeper
    if (settled && ++polish > POLISH) break;
    if (++pieces > PIECES) {
      pair.undecided ??= `depth lies between ${pair.depth} and ${heap.top} mm, not settled within the work limit`;
      break;
    }
    const { t, a, b, c, near, side, area } = heap.pop();
    if (side) count(t, near, side, -area);
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    place(t, a, ab, ca);
    place(t, ab, b, bc);
    place(t, ca, bc, c);
    place(t, ab, bc, ca);
  }

  // The pieces above stop as soon as the depth is settled, which for a very thin blade is at once.
  // So also look straight across the overlap from the lines where the surfaces cross.
  const group = new Uint8Array(m.nt);
  for (const [part, side] of target) {
    if (!side.closed) continue;
    const bit = part === pair.a ? 1 : 2;
    const wanted = new Set(side.parts);
    for (let t = 0; t < m.nt; t++) if (wanted.has(m.part[t])) group[t] |= bit;
  }
  const lines = pair.hits.length / 3;
  for (let i = 0; i < lines; i += Math.max(1, Math.ceil(lines / CHORDS))) {
    const s = pair.hits[3 * i], u = pair.hits[3 * i + 1];
    for (const [t, other] of [[s, u], [u, s]]) {
      if (!target.get(m.part[t])?.closed) continue;
      const chord = chordInside(m, t, other, group, m.part[t] === pair.a ? 1 : 2);
      if (!chord) continue;
      const d = depthAt(t, chord.middle);
      record(t, chord.middle, d);
      if (d.depth > NEAR_MM) count(t, d.near, facingOf(m, t, d.near), chord.area, [chord.middle, d.q]);
    }
  }
  const facingAway = pair.same + pair.sideways, all = areaOf(pair);
  tallyFlatAreas(m, pair);
  if (pair.declared && pair.depth <= limit + SLACK && !pair.swallowed) {
    const side = (part: number, mask: number) => ({ part, mask, closed: target.get(part)?.closed === true });
    const seen = goesThrough(m, [side(pair.a, 1), side(pair.b, 2)], pair.hits, pair.suspects, group, (t, p) => depthAt(t, p).depth, (through) => !comesApart(m, bodies, pair, { ...pair, through }));
    pair.through = seen.through;
    for (const i of [0, 1] as const) pair.patch ??= wrongPatch(m, bodies, pair, seen.pieceOf(i));
    if (!seen.complete) pair.undecided ??= 'could not settle within the work limit whether one part passes through the other';
    else if (!seen.settled && facingAway > NOT_FACING_SHARE * all) {
      pair.undecided ??= 'the surfaces meet sideways, and it could not be decided whether one passes through the other';
    }
  }
  if (undecidedPoints && pair.depth <= limit) pair.undecided ??= 'could not decide on which side some points lie';
}

/**
 * The contact as a whole may look right because an honest rest elsewhere outweighs a sheet that is stuck in the
 * other part. So each connected piece of buried surface is weighed alone, by the same rule. `pieces` names the
 * piece each triangle of one side belongs to.
 */
function wrongPatch(m: Prepared, bodies: Bodies, pair: Pair, pieces: ReadonlyMap<number, number>): Pair['patch'] {
  const groups = new Map<number, Tally>();
  const groupOf = (key: number): Tally | undefined => {
    const id = pieces.get(Math.floor(key / m.nt)) ?? pieces.get(key % m.nt);
    if (id === undefined) return undefined; // counted with the other side's pieces
    let g = groups.get(id);
    if (!g) groups.set(id, g = { opposing: 0, sideways: 0, same: 0, buried: new Map(), flat: new Map(), through: null });
    return g;
  };
  for (const [key, size] of pair.buried) {
    const g = groupOf(key);
    if (!g) continue;
    g[facingOf(m, Math.floor(key / m.nt), key % m.nt)] += size;
    g.buried.set(key, size);
  }
  for (const [key, size] of pair.facing) {
    const g = groupOf(key);
    if (g) g.opposing += size;
  }
  for (const [key, size] of pair.flat) {
    const g = groupOf(key);
    if (!g) continue;
    g.same += size;
    g.flat.set(key, size);
  }
  if (groups.size < 2) return null; // that is the contact as a whole
  for (const [id, g] of groups) {
    if (!(g.same > SAME_SIDE_SHARE * areaOf(g)) || !(g.same > SAME_SIDE_AREA)) continue;
    if (comesApart(m, bodies, pair, g) || comesApart(m, bodies, pair, g, (t) => pieces.get(t) === id)) continue;
    return { share: g.same / areaOf(g), triangles: [id, ...[...g.buried.keys()].flatMap((key) => [Math.floor(key / m.nt), key % m.nt])] };
  }
  return null;
}

/**
 * A part without an inside gives no depth, so contact with it is only accepted where it can be seen
 * from the triangles: faces lying flat on each other and facing each other, and nothing that touches
 * the open part reaching behind it.
 */
function onlyLiesAgainst(m: Prepared, pair: Pair, open: (part: number) => boolean): boolean {
  for (let i = 0; i < pair.hits.length; i += 3) {
    const s = pair.hits[i], t = pair.hits[i + 1], kind = pair.hits[i + 2];
    if (kind === HIT.cross) return false;
    if (kind === HIT.touch) {
      for (const [own, other] of [[s, t], [t, s]]) {
        if (!open(m.part[own])) continue;
        const n = normalOf(m, own), o = corner(m, own, 0);
        if ([0, 1, 2].some((k) => dot(sub(corner(m, other, k), o), n) < -NEAR_MM)) return false;
      }
    } else if (dot(normalOf(m, s), normalOf(m, t)) > -0.9) return false;
  }
  return true;
}

/**
 * Largest height, along d, of the parts' outer surface over any point of the triangle abc. Gives up
 * and returns Infinity as soon as it exceeds `enough`.
 */
function heightOver(m: Prepared, parts: readonly number[], piece: Vec3[], d: Vec3, enough: number): number {
  let top = 0;
  // Seen along d, the piece is a small triangle; these three directions bound it far tighter than a box.
  const views = ([[0, -d[2], d[1]], [d[2], 0, -d[0]], [-d[1], d[0], 0]] as Vec3[]).map((axis) => {
    const at = piece.map((p) => dot(p, axis));
    return { axis, lo: Math.min(...at) - NEAR_MM, hi: Math.max(...at) + NEAR_MM };
  });
  for (const part of parts) {
    const { bvh, ids } = m.partTree(part);
    if (!bvh.nt) continue;
    // Box of the piece, stretched along d until it leaves the part.
    const lo = [0, 1, 2].map((k) => Math.min(piece[0][k], piece[1][k], piece[2][k]) - NEAR_MM);
    const hi = [0, 1, 2].map((k) => Math.max(piece[0][k], piece[1][k], piece[2][k]) + NEAR_MM);
    let reach = Infinity;
    for (let k = 0; k < 3; k++) {
      if (d[k] > 0) reach = Math.min(reach, (bvh.bounds[3 + k] - lo[k]) / d[k]);
      else if (d[k] < 0) reach = Math.min(reach, (bvh.bounds[k] - hi[k]) / d[k]);
    }
    if (reach < 0) continue; // wholly beyond the part
    for (let k = 0; k < 3; k++) {
      if (d[k] > 0) hi[k] += reach * d[k];
      else lo[k] += reach * d[k];
    }
    const outside = (box: Float64Array, o: number): boolean => {
      if (box[o] > hi[0] || box[o + 1] > hi[1] || box[o + 2] > hi[2] || box[o + 3] < lo[0] || box[o + 4] < lo[1] || box[o + 5] < lo[2]) return true;
      for (const { axis, lo: from, hi: to } of views) {
        let low = 0, high = 0;
        for (let k = 0; k < 3; k++) {
          low += axis[k] * box[axis[k] > 0 ? o + k : o + 3 + k];
          high += axis[k] * box[axis[k] > 0 ? o + 3 + k : o + k];
        }
        if (low > to || high < from) return true;
      }
      return false;
    };
    const stack = [0];
    while (stack.length) {
      const node = stack.pop() as number;
      if (outside(bvh.bounds, 6 * node)) continue;
      if (bvh.left[node] >= 0) {
        stack.push(bvh.left[node], bvh.left[node] + 1);
        continue;
      }
      for (let i = bvh.first[node]; i < bvh.first[node] + bvh.count[node]; i++) {
        if (outside(bvh.boxes, 6 * bvh.order[i])) continue;
        const u = ids ? ids[bvh.order[i]] : bvh.order[i];
        const nu = normalOf(m, u);
        const slope = dot(nu, d);
        if (!(slope > 0)) continue; // the way out leads through front faces only
        let poly = piece;
        for (let k = 0; k < 3 && poly.length; k++) {
          const e = corner(m, u, k);
          poly = clip(poly, e, cross(d, sub(corner(m, u, (k + 1) % 3), e)));
        }
        const o = corner(m, u, 0);
        for (const x of poly) top = Math.max(top, dot(sub(o, x), nu) / slope);
        if (top >= enough) return Infinity;
      }
    }
  }
  return top;
}

/** The part of a convex polygon on the side of the plane that `inwards` points to. */
function clip(poly: Vec3[], through: Vec3, inwards: Vec3): Vec3[] {
  const side = poly.map((p) => dot(sub(p, through), inwards));
  const out: Vec3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    if (side[i] >= 0) out.push(poly[i]);
    if ((side[i] > 0 && side[j] < 0) || (side[i] < 0 && side[j] > 0)) {
      out.push(add(poly[i], scale(sub(poly[j], poly[i]), side[i] / (side[i] - side[j]))));
    }
  }
  return out;
}

function facingOf(m: Prepared, t: number, u: number): 'opposing' | 'sideways' | 'same' {
  const facing = dot(normalOf(m, t), normalOf(m, u));
  return facing < -0.1 ? 'opposing' : facing > 0.1 ? 'same' : 'sideways';
}

/**
 * Where triangle t dips under triangle u, follow t square to their common line until it comes out of
 * the other body or t ends. Gives the middle of that stretch and roughly the area it stands for.
 */
function chordInside(m: Prepared, t: number, u: number, group: Uint8Array, mask: number): { middle: Vec3; area: number } | null {
  const line = commonLine(m, t, u);
  if (!line) return null;
  const d = headingUnder(m, t, u, line.along), { end } = wayOut(m, t, line.start, d);
  if (!(end > 1e-9) || end === Infinity) return null;
  const hit = { tri: -1, distance: null as number | null };
  castRay(m.tree().bvh, { P: m.P, idx: m.tp }, line.start, d, 1e-9, end, group, mask, hit);
  const width = hit.distance ?? end;
  return { middle: add(line.start, scale(d, width / 2)), area: width * line.width };
}

/** Adds the area where two triangles lie in one plane, exactly or within the smallest gap. */
function tallyFlatAreas(m: Prepared, pair: Pair): void {
  for (let i = 0; i < pair.hits.length; i += 3) {
    const s = pair.hits[i], t = pair.hits[i + 1], kind = pair.hits[i + 2];
    if (kind !== HIT.overlap && kind !== HIT.near) continue;
    const facing = dot(normalOf(m, s), normalOf(m, t));
    if (Math.abs(facing) < 0.9) continue;
    const size = sharedArea(m, s, t);
    if (facing < 0) {
      pair.opposing += size;
      pair.facing.set(s * m.nt + t, size);
    } else {
      pair.same += size;
      pair.flat.set(s * m.nt + t, size);
    }
  }
}

/** Area of t projected onto the plane of s and clipped to s. */
function sharedArea(m: Prepared, s: number, t: number): number {
  const n = normalOf(m, s);
  let poly = [corner(m, t, 0), corner(m, t, 1), corner(m, t, 2)];
  for (let k = 0; k < 3 && poly.length; k++) {
    const e = corner(m, s, k);
    poly = clip(poly, e, cross(n, sub(corner(m, s, (k + 1) % 3), e)));
  }
  let total = 0;
  for (let i = 1; i + 1 < poly.length; i++) total += dot(cross(sub(poly[i], poly[0]), sub(poly[i + 1], poly[0])), n);
  return Math.abs(total) / 2;
}
