// Finds every pair of triangles that meet where a clean surface may not.
// Exact predicates decide; floats only skip pairs that are clearly apart.
import type { CheckItem, Issue, Vec3 } from '../contract/types.ts';
import { triangleDistance } from '../../vendor/study/gasket/inspect/distance.js';
import { orient2d, orient3dFilter } from '../../vendor/study/gasket/inspect/predicates.js';
import { REL, createRelator } from '../../vendor/study/gasket/inspect/tritri.js';
import { NEAR_MM, capWitnesses, centroidOf, corner, normalOf, partsOf, type Prepared } from './prepare.ts';
import { pairsOf } from './tree.ts';
import { cross, dot, lerp, mid, sub } from './vec.ts';

/** How two triangles meet. */
export const HIT = {
  /** Pass through each other. */
  cross: 0,
  /** Lie in one plane and share area. */
  overlap: 1,
  /** Share a point or a line that is not theirs by connection. */
  touch: 2,
  /** Do not meet, but the gap is below what counts as a gap. */
  near: 3,
} as const;

export interface Hits {
  count: number;
  /** Triangle, triangle, HIT kind: 3 per hit, with the lower triangle first. */
  data: number[];
  /** Candidate pairs that went through the tests. */
  tested: number;
}

/**
 * True when a plane along one of a's edges, or a's own plane, leaves a clear gap wider than NEAR_MM.
 * Rounding stays far below NEAR_MM because coordinates are limited to MAX_COORDINATE_MM.
 */
function clearlyApart(m: Prepared, a: number, b: number): boolean {
  const { P, tp, normal } = m;
  const nx = normal[3 * a], ny = normal[3 * a + 1], nz = normal[3 * a + 2];
  const p = P[tp[3 * a]];
  const q0 = P[tp[3 * b]], q1 = P[tp[3 * b + 1]], q2 = P[tp[3 * b + 2]];
  const h0 = (q0[0] - p[0]) * nx + (q0[1] - p[1]) * ny + (q0[2] - p[2]) * nz;
  const h1 = (q1[0] - p[0]) * nx + (q1[1] - p[1]) * ny + (q1[2] - p[2]) * nz;
  const h2 = (q2[0] - p[0]) * nx + (q2[1] - p[1]) * ny + (q2[2] - p[2]) * nz;
  const M = 2 * NEAR_MM;
  if ((h0 > M && h1 > M && h2 > M) || (h0 < -M && h1 < -M && h2 < -M)) return true;
  for (let k = 0; k < 3; k++) {
    const e = P[tp[3 * a + k]], f = P[tp[3 * a + (k === 2 ? 0 : k + 1)]];
    const ex = f[0] - e[0], ey = f[1] - e[1], ez = f[2] - e[2];
    // Points out of the triangle, in its plane; length equals the edge length.
    const ox = ey * nz - ez * ny, oy = ez * nx - ex * nz, oz = ex * ny - ey * nx;
    const limit = M * Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (
      (q0[0] - e[0]) * ox + (q0[1] - e[1]) * oy + (q0[2] - e[2]) * oz > limit &&
      (q1[0] - e[0]) * ox + (q1[1] - e[1]) * oy + (q1[2] - e[2]) * oz > limit &&
      (q2[0] - e[0]) * ox + (q2[1] - e[1]) * oy + (q2[2] - e[2]) * oz > limit
    ) return true;
  }
  return false;
}

/** Certified: both other corners of `b` lie strictly on one side of the plane of `a`. */
function oneSide(m: Prepared, a: number, u: number, v: number): boolean {
  const { P, tp } = m;
  const s = orient3dFilter(P[tp[3 * a]], P[tp[3 * a + 1]], P[tp[3 * a + 2]], P[u]);
  return (s === 1 || s === -1) && s === orient3dFilter(P[tp[3 * a]], P[tp[3 * a + 1]], P[tp[3 * a + 2]], P[v]);
}

/**
 * Is p strictly outside the line through edge k of triangle a, seen along a's projection axis?
 * The line and that axis span a plane with all of a on its inner side. A neighbour whose own corners
 * all lie strictly outside meets a only at what they share. Exact, and it settles most neighbours.
 */
function beyond(m: Prepared, a: number, k: number, p: number): boolean {
  const { P, tp, axis, axisSign } = m;
  return axisSign[a] * orient2d(P[tp[3 * a + k]], P[tp[3 * a + (k === 2 ? 0 : k + 1)]], P[p], axis[a]) < 0;
}

/** Do two triangles share area when both are laid flat onto the plane with normal n? Rounding may only say no. */
function overlie(A: Vec3[], B: Vec3[], n: Vec3): boolean {
  // Two triangles are apart if and only if a line along one of their six sides separates them.
  for (const [own, other] of [[A, B], [B, A]]) {
    for (let k = 0; k < 3; k++) {
      const e = own[k], side = cross(n, sub(own[(k + 1) % 3], e)), inner = dot(sub(own[(k + 2) % 3], e), side), s = inner < 0 ? -1 : 1;
      const slack = NEAR_MM * Math.sqrt(dot(side, side));
      if (other.every((p) => s * dot(sub(p, e), side) <= slack)) return false;
    }
  }
  return true;
}

/**
 * Do two triangles that hang together at a point or an edge lie flat on each other? At what they
 * share the gap is always 0, so what counts is that all of one stays within NEAR_MM of the other's
 * plane while covering part of it. Side by side in one plane is fine: then neither covers the other.
 */
function pressedTogether(m: Prepared, a: number, b: number): boolean {
  const A = [corner(m, a, 0), corner(m, a, 1), corner(m, a, 2)], B = [corner(m, b, 0), corner(m, b, 1), corner(m, b, 2)];
  const na = normalOf(m, a), nb = normalOf(m, b);
  const flat = (n: Vec3, o: Vec3, P: Vec3[]): boolean => P.every((p) => Math.abs(dot(sub(p, o), n)) <= NEAR_MM);
  return (flat(na, A[0], B) && overlie(A, B, na)) || (flat(nb, B[0], A) && overlie(A, B, nb));
}

export function findHits(m: Prepared): Hits {
  const { tp, degenerate, P } = m;
  const { relate } = createRelator({ P, idx: tp, posId: Int32Array.from(P, (_, i) => i), axis: m.axis, axisSign: m.axisSign });
  const found = pairsOf(m.tree().bvh, NEAR_MM);
  const data: number[] = [];
  const add = (a: number, b: number, kind: number): void => { data.push(a, b, kind); };
  for (let i = 0; i < found.count; i++) {
    const a = found.pairs[2 * i], b = found.pairs[2 * i + 1];
    if (degenerate[a] || degenerate[b]) continue; // reported by topology, which already fails
    const a0 = tp[3 * a], a1 = tp[3 * a + 1], a2 = tp[3 * a + 2];
    const b0 = tp[3 * b], b1 = tp[3 * b + 1], b2 = tp[3 * b + 2];
    const s0 = b0 === a0 || b0 === a1 || b0 === a2;
    const s1 = b1 === a0 || b1 === a1 || b1 === a2;
    const s2 = b2 === a0 || b2 === a1 || b2 === a2;
    const shared = (s0 ? 1 : 0) + (s1 ? 1 : 0) + (s2 ? 1 : 0);

    if (shared === 0) {
      if (clearlyApart(m, a, b) || clearlyApart(m, b, a)) continue;
      const r = relate(a, b);
      if (r === REL.CROSS) add(a, b, HIT.cross);
      else if (r === REL.AREA) add(a, b, HIT.overlap);
      else if (r !== REL.DISJOINT) add(a, b, HIT.touch);
      else {
        const A = [corner(m, a, 0), corner(m, a, 1), corner(m, a, 2)];
        const B = [corner(m, b, 0), corner(m, b, 1), corner(m, b, 2)];
        if (triangleDistance(A, B).distance <= NEAR_MM) add(a, b, HIT.near);
      }
      continue;
    }

    // Neighbours always meet at what they share. The question is whether they meet anywhere else.
    if (shared === 1) {
      const u = s0 ? b1 : b0;
      const v = s2 ? b1 : b2;
      const own = s0 ? b0 : s1 ? b1 : b2;
      const at = own === a0 ? 0 : own === a1 ? 1 : 2;
      const before = at === 0 ? 2 : at - 1;
      if (beyond(m, a, at, u) && beyond(m, a, at, v)) continue;
      if (beyond(m, a, before, u) && beyond(m, a, before, v)) continue;
      const r = oneSide(m, a, u, v) || oneSide(m, b, a0 === own ? a1 : a0, a2 === own ? a1 : a2) ? REL.POINT : relate(a, b);
      if (r === REL.POINT) { // the shared corner itself: two triangles meet in one convex set
        if (pressedTogether(m, a, b)) add(a, b, HIT.near);
        continue;
      }
      add(a, b, r === REL.CROSS ? HIT.cross : r === REL.AREA ? HIT.overlap : HIT.touch);
    } else if (shared === 2) {
      const w = !s0 ? b0 : !s1 ? b1 : b2;
      const lone = a0 !== b0 && a0 !== b1 && a0 !== b2 ? 0 : a1 !== b0 && a1 !== b1 && a1 !== b2 ? 1 : 2;
      if (beyond(m, a, lone === 2 ? 0 : lone + 1, w)) continue; // the edge opposite the lone corner is the shared one
      const s = orient3dFilter(P[a0], P[a1], P[a2], P[w]);
      // Different planes meet only along the shared edge.
      if (s !== 1 && s !== -1 && relate(a, b) === REL.AREA) add(a, b, HIT.overlap);
      else if (pressedTogether(m, a, b)) add(a, b, HIT.near);
    } else add(a, b, HIT.overlap);
  }
  return { count: data.length / 3, data, tested: found.count };
}

/** A point where the two triangles meet, or the middle of their closest approach. */
export function meetingPoint(m: Prepared, a: number, b: number): Vec3 {
  const points: Vec3[] = [];
  const pierce = (s: number, t: number): void => {
    const A = corner(m, t, 0);
    const n = cross(sub(corner(m, t, 1), A), sub(corner(m, t, 2), A));
    for (let k = 0; k < 3; k++) {
      const p = corner(m, s, k), q = corner(m, s, (k + 1) % 3);
      const hp = dot(sub(p, A), n), hq = dot(sub(q, A), n);
      if (!(hp * hq < 0)) continue;
      const x = lerp(p, q, hp / (hp - hq));
      let inside = true;
      for (let j = 0; j < 3 && inside; j++) {
        const e = corner(m, t, j);
        inside = dot(cross(sub(corner(m, t, (j + 1) % 3), e), sub(x, e)), n) >= 0;
      }
      if (inside) points.push(x);
    }
  };
  pierce(a, b);
  pierce(b, a);
  if (points.length) return mid(points[0], points[points.length - 1]);
  const A = [corner(m, a, 0), corner(m, a, 1), corner(m, a, 2)];
  const B = [corner(m, b, 0), corner(m, b, 1), corner(m, b, 2)];
  const { p, q } = triangleDistance(A, B) as { p: Vec3; q: Vec3 };
  return mid(p, q);
}

const shareEdge = (m: Prepared, a: number, b: number): boolean => m.neighbour[3 * a] === b || m.neighbour[3 * a + 1] === b || m.neighbour[3 * a + 2] === b;

const TEXT: Record<number, [string, string]> = {
  [HIT.cross]: ['self-crossing', 'triangles pass through each other'],
  [HIT.overlap]: ['coplanar-overlap', 'triangles lie on top of each other in one plane'],
  [HIT.touch]: ['self-touching', 'triangles touch where the surface is not connected'],
  [HIT.near]: ['self-touching', 'triangles are too close to tell apart from touching'],
};

/** What the check of declared touches (places.ts) says about pairs inside one part. */
export interface Inside {
  issues: readonly Issue[];
  undecided: boolean;
  covers(s: number, t: number): 'resting' | 'judged' | undefined;
  missed(s: number, t: number): { place: string; other: string } | undefined;
}

/**
 * Crossings inside a part fail, unless they lie in two places that are declared to touch and shown to rest on each other. Crossings between parts fail too, unless the penetration check
 * has shown them to be the facets of a resting contact. Where it could not decide, neither can this.
 * Two triangles with an edge in common that lie on each other are no contact but a surface folded flat, whatever parts
 * they belong to.
 */
export function selfCrossingItem(
  m: Prepared,
  hits: Hits,
  contacts: { allowed(partA: number, partB: number): boolean; undecided(partA: number, partB: number): boolean },
  inside: Inside,
): CheckItem {
  let waiting: [number, number] | null = null;
  let waitingCount = 0;
  const groups = new Map<string, { code: string; text: string; count: number; first: [number, number]; witnesses: Set<number>; hint?: string }>();
  let crossings = 0, overlaps = 0, touches = 0;
  for (let i = 0; i < hits.data.length; i += 3) {
    const a = hits.data[i], b = hits.data[i + 1], kind = hits.data[i + 2];
    const pa = m.part[a], pb = m.part[b];
    const folded = shareEdge(m, a, b);
    if (pa !== pb && !folded && contacts.allowed(pa, pb)) continue;
    if (pa !== pb && !folded && contacts.undecided(pa, pb)) {
      waiting ??= [a, b];
      waitingCount++;
      continue;
    }
    // What the touch itself was judged by is reported once, by the touch.
    if (pa === pb && !folded && inside.covers(a, b)) continue;
    if (kind === HIT.cross) crossings++;
    else if (kind === HIT.overlap) overlaps++;
    else touches++;
    const missed = pa === pb && !folded ? inside.missed(a, b) : undefined;
    const [code, text] = missed ? ['outside-place', `triangles meet outside the places '${missed.place}' and '${missed.other}', which alone may touch, and '${missed.place}' is what does not reach them`] : TEXT[kind];
    const key = `${code}/${missed?.place}/${Math.min(pa, pb)}/${Math.max(pa, pb)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { code, text, count: 0, first: [a, b], witnesses: new Set(), ...(missed ? { hint: `Widen the place '${missed.place}' until every triangle that meets '${missed.other}' lies wholly in it, or keep the surface apart there.` } : {}) }));
    g.count++;
    g.witnesses.add(a).add(b);
  }
  const issues: Issue[] = [...groups.values()].map((g) => ({
    code: g.code,
    message: `${g.count} pairs of ${g.text}`,
    parts: partsOf(m, g.first),
    at: meetingPoint(m, ...g.first),
    observed: g.count,
    limit: 0,
    unit: 'count' as const,
    witnesses: capWitnesses(g.witnesses),
    ...(g.hint ? { hint: g.hint } : {}),
  }));
  const open = (i: Issue): boolean => i.code === 'contact-unresolved';
  let outcome: CheckItem['outcome'] = issues.length || inside.issues.some((i) => !open(i)) ? 'fail' : inside.undecided ? 'unresolved' : 'pass';
  issues.push(...inside.issues);
  if (waiting && outcome !== 'fail') {
    outcome = 'unresolved';
    issues.push({
      code: 'crossing-unresolved', message: 'parts meet, and it is not settled whether they rest on each other or cross', parts: partsOf(m, waiting),
      at: meetingPoint(m, ...waiting), observed: waitingCount, limit: 0, unit: 'count', witnesses: capWitnesses(waiting),
    });
  }
  const flat = m.degenerate.indexOf(1);
  if (flat >= 0 && outcome === 'pass') {
    outcome = 'unresolved';
    issues.push({
      code: 'untested-triangles',
      message: 'triangles without area cannot be tested for crossings',
      parts: partsOf(m, [flat]),
      at: centroidOf(m, flat),
      observed: m.degenerate.reduce((s, x) => s + x, 0),
      limit: 0,
      unit: 'count',
      witnesses: [flat],
    });
  }
  return {
    name: 'self-crossing',
    outcome,
    measured: { crossingPairs: crossings, overlappingPairs: overlaps, touchingPairs: touches, testedPairs: hits.tested },
    issues,
  };
}
