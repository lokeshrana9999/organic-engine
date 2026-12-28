// Motion check (plan D32): is the straight-line motion of every vertex between two meshes
// free of self-crossing and penetration at every instant, not only at samples?
//
//   checkInterval  one interval, times 0..1 from the first mesh to the second
//   checkClip      a row of solved poses with their own times
//
// 'pass' needs a certificate for the whole interval from three parts:
//  1. every pair of triangles is proven clear (interval-pair.ts), except pairs of declared
//     contacts, which are proven to overlap by less than the resting mark (interval-contact.ts);
//  2. triangles that share a vertex or an edge are proven to share nothing else, so a sheet
//     cannot fold through itself;
//  3. no body starts inside another. Without a crossing it cannot get in later either.
// Whatever is neither proven clear nor proven broken is 'unresolved'.

import { MARKS } from '../contract/types.ts';
import type { CheckItem, CheckSubject, Issue, Vec3 } from '../contract/types.ts';
import { findHits } from './crossings.ts';
import { buildMovingMesh, edgeLookup, pointAt, signedVolume, winding } from './interval-body.ts';
import type { MovingMesh } from './interval-body.ts';
import { certifyContact, findBreach } from './interval-contact.ts';
import type { ContactGroup, MovedContact, Stop } from './interval-contact.ts';
import { MovingBvh, PairTimeline, after, commonDirections, floorOf, onGrid } from './interval-pair.ts';
import { faultAt } from './interval-still.ts';
import { pairIn, partnersIn, placeIssues, stillAt, touchDepth, touchesOf } from './places.ts';
import { MAX_WITNESSES, prepare, structuralIssues } from './prepare.ts';

export interface IntervalOptions {
  /**
   * Stop after this long and answer 'unresolved' (or 'fail' if a fault was already certain). For a clip:
   * in total. Off unless set, because it makes the answer depend on the machine: an 'out-of-time'
   * issue marks an answer that must not be kept as a verdict.
   */
  maxMs?: number;
  /** The same as an amount of work, which is equal on every machine: time pieces examined per interval. */
  maxPieces?: number;
}

export interface ClipFrame { time: number; subject: CheckSubject }
export interface ClipResult {
  item: CheckItem;
  /** The first pair of neighbouring frames whose interval did not pass, by their times. */
  blocked?: { from: number; to: number };
}

const MAX_PIECES = 5_000_000;
const MAX_ISSUES = 32;
/** Deadline checks are this many triangle pairs apart. */
const CLOCK_EVERY = 64;

/** A breach found this soon after a certificate ends is the reason it ended. */
const SAME_MOMENT = 2 ** -10;

/** Stretches of time in order, those that meet as one. */
function joined(all: readonly [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...all].sort((p, q) => p[0] - q[0])) { const last = out.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out.slice(0, MAX_ISSUES);
}

export class OutOfWork extends Error {
  readonly code: 'out-of-time' | 'out-of-work';
  constructor(code: 'out-of-time' | 'out-of-work') {
    super(code);
    this.code = code;
  }
}

export const outcomeOnly = (outcome: 'fail' | 'unresolved', code: string, message: string): CheckItem =>
  ({ name: 'interval', outcome, measured: { certifiedShare: 0 }, issues: [{ code, message, parts: [] }] });

/** Limits as given or as usual. A limit that is not a number would never stop anything. */
export function limitsOf(options: IntervalOptions): { maxMs: number; maxPieces: number } | undefined {
  const limits = { maxMs: options?.maxMs ?? Infinity, maxPieces: options?.maxPieces ?? MAX_PIECES };
  return Object.values(limits).every((x) => typeof x === 'number' && x >= 0) ? limits : undefined;
}

export interface Finding {
  u: number;
  /** Certified clear up to here, when that is earlier than u. */
  clearUntil?: number;
  certain: boolean;
  code: string;
  message: string;
  parts: string[];
  at?: Vec3;
  observed?: number;
  limit?: number;
  unit?: Issue['unit'];
  triangles: number[];
  /** Every stretch of time this holds for, as shares of the interval. */
  during?: [number, number][];
}

/**
 * Judges the motion only. It refuses frames it cannot read, but does not repeat the still check: each
 * frame must pass `check` as well. Never throws: whatever goes wrong inside comes out as 'unresolved'.
 */
export function checkInterval(from: CheckSubject, to: CheckSubject, options: IntervalOptions = {}): CheckItem {
  const limits = limitsOf(options);
  if (!limits) return outcomeOnly('unresolved', 'bad-options', 'maxMs and maxPieces must be numbers of at least 0.');
  try {
    return judge(from, to, limits);
  } catch (error) {
    return outcomeOnly('unresolved', 'internal-error', `The check broke off: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function judge(from: CheckSubject, to: CheckSubject, limits: { maxMs: number; maxPieces: number }): CheckItem {
  const refused = compare(from, to);
  if (refused.length) return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0 }, issues: refused };
  const m = buildMovingMesh(from, to);
  if (m.seamGap > MARKS.unmoved) {
    const issue: Issue = { code: 'seam-open', message: 'Vertices declared to be one point of the surface lie at different places.', parts: [], observed: m.seamGap, limit: MARKS.unmoved, unit: 'mm' };
    return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0, seamGapMm: m.seamGap }, issues: [issue] };
  }
  // A part that calls itself closed but has a hole would have its nesting left out in silence.
  const holed = new Set(m.bodies.flatMap((b) => (b.closed ? [] : b.triangles.map((t) => m.part[t]))));
  const open = from.mesh.parts.filter((p, i) => p.closed && holed.has(i)).map((p) => p.name);
  if (open.length) {
    const issue: Issue = { code: 'open-surface', message: 'Parts that must be closed have a border or a tangled edge.', parts: open };
    return { name: 'interval', outcome: 'fail', measured: { certifiedShare: 0 }, issues: [issue] };
  }
  return inspect(from, m, limits);
}

export function checkClip(frames: readonly ClipFrame[], options: IntervalOptions = {}): ClipResult {
  const bad = !Array.isArray(frames) || frames.length < 2 ? 'A clip needs at least two frames.'
    : frames.some((f, i) => !Number.isFinite(f?.time) || (i > 0 && !(f.time > frames[i - 1].time))) ? 'Frame times must be finite and increasing.' : undefined;
  if (bad) return { item: outcomeOnly('fail', 'bad-frames', bad) };
  const limits = limitsOf(options);
  if (!limits) return { item: outcomeOnly('unresolved', 'bad-options', 'maxMs and maxPieces must be numbers of at least 0.') };

  const started = performance.now();
  const total = frames[frames.length - 1].time - frames[0].time;
  const measured: Record<string, number> = { certifiedShare: 0, intervals: frames.length - 1, certifiedIntervals: 0 };
  const issues: Issue[] = [];
  let outcome: CheckItem['outcome'] = 'pass', blocked: ClipResult['blocked'], certified = 0;
  for (let k = 0; k + 1 < frames.length; k++) {
    const a = frames[k].time, b = frames[k + 1].time, at = (u: number) => a + u * (b - a);
    const maxMs = Math.max(0, limits.maxMs - (performance.now() - started));
    const item = checkInterval(frames[k].subject, frames[k + 1].subject, { maxMs, maxPieces: limits.maxPieces });
    certified += item.measured.certifiedShare * (b - a);
    for (const key of ['firstBlockedTime', 'firstUndecidedTime']) if (key in item.measured && !(key in measured)) measured[key] = at(item.measured[key]);
    if (item.outcome === 'pass') { measured.certifiedIntervals++; continue; }
    blocked ??= { from: a, to: b };
    if (item.outcome === 'fail' || outcome === 'pass') outcome = item.outcome;
    for (const issue of item.issues) if (issues.length < MAX_ISSUES) issues.push({ ...issue, ...(issue.during ? { during: issue.during.map(([p, q]): [number, number] => [at(p), at(q)]) } : {}), message: `Between ${a} and ${b}: ${issue.message}` });
  }
  measured.certifiedShare = measured.certifiedIntervals === frames.length - 1 ? 1 : certified / total;
  return blocked ? { item: { name: 'interval', outcome, measured, issues }, blocked } : { item: { name: 'interval', outcome, measured, issues } };
}

// ---------------------------------------------------------------- input

function sameArray(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Declarations as a set: order, and which part is named first, do not matter. */
const declared = (list: readonly { a: string; b: string; radius?: number }[]) =>
  [...new Set(list.map((d) => JSON.stringify([...[d?.a, d?.b].sort(), d?.radius ?? 0])))].sort().join();

export function compare(from: CheckSubject, to: CheckSubject): Issue[] {
  const issues: Issue[] = [];
  const fail = (code: string, message: string, parts: string[] = []) => issues.push({ code, message, parts });
  for (const s of [from, to]) {
    const broken = structuralIssues(s);
    if (broken.length) issues.push({ ...broken[0], code: 'bad-mesh', message: broken.map((x) => `${x.message} (${x.code})`).join('; ') });
  }
  if (issues.length) return issues;
  const a = from.mesh, b = to.mesh;
  if (JSON.stringify(a.parts) !== JSON.stringify(b.parts)) fail('parts-changed', 'The two meshes have different part tables.');
  for (const key of ['indices', 'pointId', 'trianglePart', 'vertexPart', 'vertexChart'] as const) {
    if (!sameArray(a[key], b[key])) fail('connectivity-changed', `The two meshes differ in ${key}. Motion can only be checked between meshes with the same connectivity.`);
  }
  if (a.positions.length !== b.positions.length) fail('connectivity-changed', `The meshes have ${a.positions.length / 3} and ${b.positions.length / 3} vertices.`);
  if (declared(from.contacts) !== declared(to.contacts) || declared(from.joins) !== declared(to.joins)) fail('declarations-changed', 'The two meshes declare different contacts or joins.');
  if (JSON.stringify([from.places, from.touches]) !== JSON.stringify([to.places, to.touches])) fail('declarations-changed', 'The two meshes declare different places or touches.');
  if (issues.length) return issues;
  issues.push(...placeIssues(from));
  if (issues.length) return issues;

  const names = new Set(a.parts.map((p) => p.name));
  for (const [what, list] of [['contact', from.contacts], ['join', from.joins]] as const) {
    for (const c of list) if (!c || c.a === c.b || !names.has(c.a) || !names.has(c.b)) fail('bad-declaration', `A ${what} must name two different parts of the mesh.`, [String(c?.a), String(c?.b)]);
  }
  return issues;
}

// ---------------------------------------------------------------- one interval

function inspect(subject: CheckSubject, m: MovingMesh, limits: { maxMs: number; maxPieces: number }): CheckItem {
  const started = performance.now();
  const names = subject.mesh.parts.map((p) => p.name), np = names.length;
  const nv = m.p0.length / 3;
  const measured: Record<string, number> = { certifiedShare: 0, triangles: m.source.length, trianglePairs: 0 };
  if (m.seamGap > 0) measured.seamGapMm = m.seamGap;
  if (m.source.length === 0) {
    return { name: 'interval', outcome: 'fail', measured, issues: [{ code: 'bad-mesh', message: 'Every triangle has zero area.', parts: [] }] };
  }
  const findings = new Map<string, Finding>();
  const partsOf = (i: number, j: number) => [...new Set([names[m.part[i]], names[m.part[j]]])];
  /** Keep the earliest certain and the earliest undecided finding of each part pair. */
  const record = (f: Finding) => {
    const key = `${f.certain} ${f.code} ${[...f.parts].sort().join('|')}`, old = findings.get(key);
    if (!old) { findings.set(key, f); return; }
    const [keep, other] = f.u < old.u ? [f, old] : [old, f];
    if (f.clearUntil !== undefined || old.clearUntil !== undefined) keep.clearUntil = Math.min(f.clearUntil ?? f.u, old.clearUntil ?? old.u);
    if (f.during || old.during) keep.during = joined([...(old.during ?? []), ...(f.during ?? [])]);
    keep.triangles = [...new Set([...keep.triangles, ...other.triangles])].slice(0, MAX_WITNESSES);
    findings.set(key, keep);
  };

  const index = new Map(names.map((n, i) => [n, i]));
  const contact = new Set<number>();
  for (const c of subject.contacts) {
    const a = index.get(c.a)!, b = index.get(c.b)!;
    contact.add(Math.min(a, b) * np + Math.max(a, b));
  }

  let pieces = 0, pairs = 0;
  const work = {
    spend(n: number) {
      pieces += n;
      if (pieces > limits.maxPieces) throw new OutOfWork('out-of-work');
      if (limits.maxMs < Infinity && pairs++ % CLOCK_EVERY === 0 && performance.now() - started >= limits.maxMs) throw new OutOfWork('out-of-time');
    },
  };
  // Once a crossing is certain only what comes before it still matters.
  let end = 1, exhausted: OutOfWork | undefined;
  const groups = new Map<number, ContactGroup>();
  /**
   * Parts with a declared contact, and for their triangles the others of the same body close to them at any time.
   * The body counts, not the part: the two skins of a leaf may be two parts, and neither is thin by itself.
   */
  const touches = touchesOf(subject), touching: Map<number, ContactGroup> = new Map();
  const resting = new Set([...[...contact].flatMap((key) => [Math.floor(key / np), key % np]), ...touches.flatMap((x) => x.parts)]);
  const moved = new Map<number, MovedContact>();
  try {
    work.spend(0);
    const directions = commonDirections(m.p0, m.p1, m.indices);
    const timeline = new PairTimeline(m.p0, m.p1, m.indices, directions, edgeLookup(m.indices, nv));
    const connected = (i: number, j: number) => {
      for (let a = 3 * i; a < 3 * i + 3; a++) for (let b = 3 * j; b < 3 * j + 3; b++) if (m.indices[a] === m.indices[b]) return true;
      return false;
    };
    // The bounding volumes compare rounded projections; their error is far below a quarter of the floor.
    const reach = (contact.size || touches.length ? MARKS.restingDepth : 0) + 1.25 * floorOf(m.p0, m.p1);
    const bvh = new MovingBvh(m.p0, m.p1, m.indices, directions);
    const partners = resting.size ? partnersIn(m, bvh, resting, touches) : new Map<number, number[]>();
    bvh.forEachPair(reach, (i, j) => {
      measured.trianglePairs++;
      const swap = m.part[i] > m.part[j], a = swap ? j : i, b = swap ? i : j;
      const key = m.part[a] * np + m.part[b];
      if (contact.has(key) && !connected(i, j)) {
        const g = groups.get(key);
        if (g) g.pairs.push(a, b); else groups.set(key, { partA: m.part[a], partB: m.part[b], pairs: [a, b] });
        return;
      }
      const place = touches.length && !connected(i, j) ? pairIn(m, touches, i, j) : undefined;
      if (place) {
        const g = touching.get(place.touch);
        if (g) g.pairs.push(place.a, place.b); else touching.set(place.touch, { partA: m.part[place.a], partB: m.part[place.b], pairs: [place.a, place.b] });
        return;
      }
      const before = timeline.pieces;
      const r = timeline.solve(i, j, end);
      work.spend(timeline.pieces - before);
      if (!r) return;
      const parts = partsOf(i, j);
      const fault = r.segments.find((s) => s.state === 'crossing' || s.state === 'invalid-coincidence');
      const open = r.segments.find((s) => s.state === 'unresolved');
      const triangles = [m.source[i], m.source[j]];
      if (fault) {
        record({ u: fault.a, certain: true, ...describe(fault.state, fault.code, parts), parts, at: timeline.pointOf(i, j, fault, r.vertices), triangles });
        end = Math.min(end, after(fault.a));
      }
      if (open) {
        record({ u: open.a, certain: false, during: r.segments.filter((s) => s.state === 'unresolved').map((s) => [s.a, s.b]), code: 'undecided-motion', message: `Could not decide whether ${list(parts)} ${parts.length > 1 ? 'stay' : 'stays'} clear (${open.code}).`, parts, at: timeline.pointOf(i, j, open, r.vertices), triangles });
      }
    });

    for (const [key, group] of groups) {
      const r = certifyContact(m, group, end, work, timeline, partners);
      if (r.moved) { moved.set(key, r.moved); continue; }
      const stopped = r.stopped!;
      const parts = [names[group.partA], names[group.partB]];
      const breach = findBreach(m, group, timeline, stopped, end, (u) => faultAt(subject, m, group.partA, group.partB, u));
      if (breach) {
        record({
          ...breach.issue, u: breach.u, clearUntil: stopped.u, certain: true, parts, triangles: breach.triangles.map((t) => m.source[t]),
          message: `The declared contact between ${list(parts)} is broken: ${breach.issue.message}.`,
        });
        end = Math.min(end, after(breach.u));
      }
      if (!breach || breach.u - stopped.u > SAME_MOMENT) {
        record({
          u: stopped.u, certain: false, during: [[stopped.u, end]], code: 'undecided-contact', parts, at: pointAt(m.p0, m.p1, m.indices[3 * stopped.pair[0]], stopped.u), triangles: stopped.pair.map((t) => m.source[t]),
          message: `Could not certify that the declared contact between ${list(parts)} stays within the resting mark.`,
        });
      }
    }
    for (const [k, group] of touching) {
      const { moved: free, stopped } = certifyContact(m, group, end, work, timeline, partners);
      if (free) continue;
      const { a, b } = touches[k], parts = [...new Set([names[group.partA], names[group.partB]])], { u, pair } = stopped!, breach = breachOf(subject, m, touches, k, stopped!, end);
      if (breach) {
        record({ u: breach.u, clearUntil: u, certain: true, code: 'penetration', parts, at: breach.at, observed: breach.depth, limit: MARKS.restingDepth, unit: 'mm', triangles: breach.triangles.map((t) => m.source[t]), message: `The places '${a}' and '${b}' of ${list(parts)} overlap deeper than resting contact allows.` });
        end = Math.min(end, after(breach.u));
      }
      if (!breach || breach.u - u > SAME_MOMENT) record({ u, certain: false, during: [[u, end]], code: 'undecided-contact', parts, at: pointAt(m.p0, m.p1, m.indices[3 * pair[0]], u), triangles: pair.map((t) => m.source[t]), message: `Could not certify that the places '${a}' and '${b}' of ${list(parts)} stay within the resting mark.` });
    }
    if (![...findings.values()].some((f) => f.u === 0)) checkNesting(m, names, contact, groups, moved, record, work);
  } catch (error) {
    if (!(error instanceof OutOfWork)) throw error;
    exhausted = error;
  }
  // Pairs that were never looked at could cross at any time, so nothing at all is certified.
  if (exhausted) {
    record({ u: 0, certain: false, code: exhausted.code, message: `The check reached its ${exhausted.code === 'out-of-time' ? 'time' : 'work'} limit before every pair was examined.`, parts: [], triangles: [], during: [[0, 1]] });
  }

  const all = [...findings.values()].sort((p, q) => Number(q.certain) - Number(p.certain) || p.u - q.u);
  const earliest = (certain: boolean) => all.reduce((u, f) => (f.certain === certain ? Math.min(u, f.u) : u), Infinity);
  const blockedAt = earliest(true), openAt = earliest(false);
  // The share is counted from the start of the interval up to the first instant that is not certified.
  measured.certifiedShare = Math.min(1, ...all.map((f) => f.clearUntil ?? f.u));
  if (blockedAt < Infinity) measured.firstBlockedTime = blockedAt;
  if (openAt < Infinity) measured.firstUndecidedTime = openAt;
  measured.timePieces = pieces;
  return { name: 'interval', outcome: blockedAt < Infinity ? 'fail' : openAt < Infinity ? 'unresolved' : 'pass', measured, issues: all.slice(0, MAX_ISSUES).map(toIssue) };
}

/** Instants after a certificate ends at which the still check is asked how deep two places lie, as shares of the time left. */
const INSTANTS = [0, 1 / 64, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 3 / 8, 1 / 2, 5 / 8, 3 / 4, 7 / 8, 1];
/** The first of some instants at which two places certainly overlap too deep. */
function breachOf(subject: CheckSubject, m: MovingMesh, touches: ReturnType<typeof touchesOf>, k: number, { u: from }: Stop, end: number): { u: number; depth: number; at?: Vec3; triangles: number[] } | undefined {
  for (const share of INSTANTS) {
    const u = onGrid(from + share * (end - from)), still = stillAt(subject, m, [touches[k]], u), prepared = prepare(still.mesh), found = touchDepth(prepared, still.touches[0], findHits(prepared));
    if (found.depth > MARKS.restingDepth) return { u, ...found };
  }
  return undefined;
}

export const list = (parts: string[]) => parts.map((p) => `"${p}"`).join(' and ');

export function describe(state: string, code: string, parts: string[]): { code: string; message: string } {
  if (code === 'adjacent-inversion') return { code: 'self-crossing', message: `Neighbouring triangles of ${list(parts)} fold through each other.` };
  if (code === 'duplicate-same-orientation') return { code: 'self-crossing', message: `${list(parts)} has two triangles in the same place.` };
  const verb = state === 'crossing' ? 'cross' : 'touch';
  if (parts.length === 1) return { code: 'self-crossing', message: `The surface of ${list(parts)} ${verb}es itself.` };
  return { code: 'penetration', message: `${list(parts)} ${verb}, and no contact is declared between them.` };
}

export function toIssue(f: Finding): Issue {
  const issue: Issue = { code: f.code, message: `${f.message} First at ${f.u.toFixed(4)} of the interval.`, parts: f.parts, witnesses: f.triangles };
  if (f.at) issue.at = f.at;
  if (f.during) issue.during = f.during;
  if (f.observed !== undefined) { issue.observed = f.observed; issue.limit = f.limit; issue.unit = f.unit; }
  return issue;
}

// ---------------------------------------------------------------- bodies inside bodies

/**
 * A body wholly inside another meets no surface, so no triangle pair shows it. Surfaces that
 * are certified apart cannot change that during the interval, so the start decides for all of
 * it. Contacts are judged by the moved surfaces their certificate is about.
 */
export function checkNesting(m: MovingMesh, names: string[], contact: Set<number>, groups: Map<number, ContactGroup>, moved: Map<number, MovedContact>, record: (f: Finding) => void, work: { spend(n: number): void }): void {
  const n = m.bodies.length, np = names.length;
  if (n < 2) return;
  const plain = (t: number, k: number) => pointAt(m.p0, m.p1, m.indices[3 * t + k], 0);
  const boxes = m.bodies.map((body) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const v of body.vertices) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.p0[3 * v + k]); hi[k] = Math.max(hi[k], m.p0[3 * v + k]); }
    return { lo, hi };
  });
  const partOfVertex = new Map<number, number>();
  for (let t = 0; t < m.part.length; t++) for (let k = 0; k < 3; k++) partOfVertex.set(m.indices[3 * t + k], m.part[t]);
  // Vertices near a declared contact stand on moved positions there; any other vertex is a cleaner probe.
  const inContact = new Set<number>();
  for (const g of groups.values()) for (const t of g.pairs) for (let k = 0; k < 3; k++) inContact.add(m.indices[3 * t + k]);

  m.bodies.forEach((body, c) => {
    const free = body.vertices.find((v) => !inContact.has(v));
    const v = free ?? body.vertices[0], part = partOfVertex.get(v)!;
    const p = pointAt(m.p0, m.p1, v, 0);
    let sum = 0, unsure = false, host = -1;
    const partner = (q: number) => Math.min(part, q) * np + Math.max(part, q);
    for (let d = 0; d < n; d++) {
      const other = m.bodies[d], { lo, hi } = boxes[d];
      // A surface with a boundary has no inside; the pair tests are all there is to say about it.
      if (d === c || !other.closed || p.some((x, k) => x < lo[k] - MARKS.restingDepth || x > hi[k] + MARKS.restingDepth)) continue;
      let probe = p, corner = plain;
      if (free === undefined) {
        // A contact without a certificate is already reported, and its overlap would look like nesting here.
        if (other.triangles.some((t) => contact.has(partner(m.part[t])) && groups.has(partner(m.part[t])) && !moved.has(partner(m.part[t])))) return;
        // Every vertex is near a contact: compare the moved surfaces, if there is one set of them.
        const sets = [...new Set(other.triangles.map((t) => m.part[t]))].map((q) => {
          const key = partner(q), g = contact.has(key) ? groups.get(key) : undefined;
          return g && moved.get(key) ? { own: g.partA === part ? moved.get(key)!.startA : moved.get(key)!.startB, theirs: g.partA === part ? moved.get(key)!.startB : moved.get(key)!.startA } : undefined;
        }).filter((x) => x !== undefined);
        if (sets.length > 1) { unsure = true; continue; }
        if (sets.length === 1) {
          probe = sets[0].own.get(v) ?? p;
          const theirs = sets[0].theirs;
          corner = (t, k) => theirs.get(m.indices[3 * t + k]) ?? plain(t, k);
        }
      }
      const w = winding(probe, other.triangles, corner);
      work.spend(0);
      if (Math.abs(w - Math.round(w)) > 0.05) unsure = true;
      if (Math.round(w) > 0 && host < 0) host = d;
      sum += Math.round(w);
    }
    // The wall of a cavity faces inwards and belongs inside exactly one body.
    const expected = body.closed && signedVolume(body.triangles, plain) < 0 ? 1 : 0;
    if (!unsure && sum === expected) return;
    const parts = [...new Set([names[part], ...(host < 0 ? [] : [names[m.part[m.bodies[host].triangles[0]]]])])];
    const base = { u: 0, parts, at: p, triangles: [m.source[body.triangles[0]]] };
    if (unsure) record({ ...base, certain: false, code: 'undecided-nesting', message: `Could not decide whether "${names[part]}" lies inside another body.` });
    else if (sum > expected) record({ ...base, certain: true, code: 'penetration', message: `"${names[part]}" lies inside ${parts.length > 1 ? `"${parts[1]}"` : 'another body of its own part'}.` });
    else record({ ...base, certain: false, code: 'inside-out', message: `A closed body of "${names[part]}" faces inwards and lies in no other body.` });
  });
}
