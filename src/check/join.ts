// Are joined parts really one smooth surface, with a blend no wider than it may be (D31)?
//
// The surface is looked at wherever joining may have touched it: along the seam, along the outline of the
// blend, at every edge in between, and at whatever else lies as near and is not proven to be a part's own
// shape. How a crease is told from curvature is in crease.ts.
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { CheckItem, CheckSubject, Issue, Mesh, Vec3 } from '../contract/types.ts';
import { STRAIGHT, creaseAt, opposite, pointNormal, turnAcross, turnAt, type Crease, type Edge, type Zone } from './crease.ts';
import { capWitnesses, corner, partsOf, unionFind, type Prepared } from './prepare.ts';
import { add, cross, distance, dot, hypot, length, mid, scale, sub, unit } from './vec.ts';

/** How far a vertex lies from the nearest join of its part, in mm and in local radii of that join. */
interface Reach { ratio: number; mm: number; radius: number; triangle: number; join: string[] }

/** An edge where the surface goes from one side to the other. */
type SeamEdge = Edge;

/**
 * The triangles in which a blend runs out may reach this much further than its last vertices, in local radii. Without
 * a limit one row of long triangles would carry the blend along a whole stem.
 */
const LAST_ROW = 1;
/** The join may be declared this much larger than the seam measures; the seam is made of straight edges. */
const RADIUS_SLACK = 1.1;
/** Bends within this share of the local radius count as one crease, however many steps they take. */
const BLUR = 0.02;
/**
 * How far off its part's surface a corner may lie and still count as the part's own, in local radii. A strip
 * higher than BLUR that is tipped by more than the mark stands further off than this.
 */
const OFF_SURFACE = BLUR * Math.sin((MARKS.joinAngleDeg * Math.PI) / 180);
/** Neighbours that bend less than this, in degrees, cannot hide more than the mark between them. */
const PLAIN = MARKS.joinAngleDeg / 5;
/** An edge within 45 degrees of the way across the seam leads away from it, as a sine. Within 15 of the seam it runs along it. */
const AWAY = Math.SQRT1_2;
const ALONG = Math.sin(Math.PI / 12);
/** An edge this far off the seam's way is no crease round the join by itself. So many that hang together may be, zigzag or not. */
const OBLIQUE = 0.5;
const CHAIN = 3;
/**
 * A crease is a line. Among the many edges near a join a few always read as creased by chance, so fewer than this
 * hanging together leave the question open.
 */
const COMPANY = 9;
/** Sharper than this, in degrees, it needs no company. */
const PLAINLY = 95;
/** The way of the seam is taken over this many local radii to both sides, so that no zigzag of its edges counts. */
const STRETCH = 0.25;
/** How far a line is followed to get out of a blend, in widths of the widest one allowed, and in mesh edges at least. */
const OUT = 3;
const FEW = 3;
/**
 * So near to the seam, in local radii, a sharp edge counts as the join's crease whatever its corners are called.
 * An address proves that a corner lies on its part, not that the part ends there without a crease: whoever moves
 * the seam a row or two into one of the parts would otherwise hide the crease behind honest addresses.
 */
const CLOSE = 0.45;

export function joinItem(m: Prepared, subject: CheckSubject): CheckItem {
  const issues: Issue[] = [];
  const { mesh } = m;
  const n = m.names.length;
  const key = (a: number, b: number): number => Math.min(a, b) * n + Math.max(a, b);

  // Seam edges by pair of parts.
  const seams = new Map<number, SeamEdge[]>();
  for (let t = 0; t < m.nt; t++) {
    for (let k = 0; k < 3; k++) {
      const u = m.neighbour[3 * t + k];
      if (u < 0 || m.part[t] >= m.part[u]) continue;
      const id = key(m.part[t], m.part[u]);
      const edge = { from: t, to: u, p: m.tp[3 * t + k], q: m.tp[3 * t + ((k + 1) % 3)] };
      const list = seams.get(id);
      if (list) list.push(edge);
      else seams.set(id, [edge]);
    }
  }

  // A stem with several branches has a blend at each. Every blended triangle is judged with the join it is nearest to:
  // held against another one, its true neighbours would count as strangers and the smoothest blend would read as creased.
  const asked = new Set(subject.joins.map((j) => key(m.partIndex.get(j?.a) ?? -1, m.partIndex.get(j?.b) ?? -1)));
  const around = new Map<number, [number, Vec3[]][]>();
  for (const [id, seam] of seams) if (asked.has(id)) for (const part of [Math.floor(id / n), id % n]) around.set(part, [...(around.get(part) ?? []), [id, seam.map((e) => mid(m.P[e.p], m.P[e.q]))]]);
  const joinOf = (t: number): number | undefined => {
    const all = around.get(m.part[t]);
    if (!all || all.length < 2) return all?.[0][0];
    const [p, q, r] = [0, 1, 2].map((k) => m.P[m.tp[3 * t + k]]), at = scale(add(add(p, q), r), 1 / 3);
    let best = Infinity, near: number | undefined;
    for (const [id, places] of all) for (const x of places) { const d = distance(x, at); if (d < best) [best, near] = [d, id]; }
    return near;
  };

  const declared = new Map<number, number>(); // pair -> radius
  const near = new Map<number, number[]>(); // join -> the triangles with a blended corner that belong to it
  for (let t = 0; t < m.nt; t++) {
    if (!blended(m, t)) continue;
    const id = joinOf(t);
    if (id === undefined) continue; // no declared join: reported below as an undeclared one, or as blended without any
    const list = near.get(id);
    if (list) list.push(t);
    else near.set(id, [t]);
  }
  let worstAngle = 0, worstReach = 0, undecided = 0;
  /** Reach of each blended vertex in local radii, over the joins of its part. */
  const reached = new Map<number, Reach>();
  /** The same for the other corners of the triangles they are in. */
  const spanned = new Map<number, Reach>();

  for (const j of subject.joins) {
    const a = m.partIndex.get(j?.a), b = m.partIndex.get(j?.b);
    if (a === undefined || b === undefined || a === b || !(j.radius > 0) || !Number.isFinite(j.radius)) {
      issues.push({
        code: 'bad-declaration', message: 'a join must name two different parts of the mesh and a radius above 0',
        parts: [String(j?.a), String(j?.b)], observed: Number(j?.radius), limit: 0, unit: 'mm',
      });
      continue;
    }
    const id = key(a, b);
    const parts = [j.a, j.b];
    const before = declared.get(id);
    if (before !== undefined) {
      // The same join listed twice is harmless; two radii for it are not, since only one can be right.
      if (before !== j.radius) {
        issues.push({ code: 'bad-declaration', message: 'the join is declared twice with different radii', parts, observed: j.radius, limit: before, unit: 'mm' });
      }
      continue;
    }
    declared.set(id, j.radius);
    const seam = seams.get(id) ?? [];
    if (!seam.length) {
      issues.push({ code: 'not-joined', message: 'the parts share no edge, so they are not one surface', parts, at: closestPlace(m, a, b), observed: 0, limit: 1, unit: 'count' });
      continue;
    }

    // The declared radius sets how wide the blend may be, so it is held against the seam itself.
    const rings = ringsOf(m, seam);
    const measured = Math.max(...rings.map((r) => r.radius));
    if (j.radius > measured * RADIUS_SLACK) {
      issues.push({
        code: 'bad-declaration', message: 'the declared radius is larger than the seam', parts, at: m.P[seam[0].p],
        observed: j.radius, limit: measured, unit: 'mm', witnesses: capWitnesses(seam.flatMap((e) => [e.from, e.to])),
      });
    }

    const found = creasesAt(m, subject, { a, b, parts, seam, rings, near: near.get(id) ?? [] });
    issues.push(...found.issues);
    worstAngle = Math.max(worstAngle, found.worst);
    undecided += found.undecided;

    // How far the blend reaches from the seam, straight-line distance: its vertices, and the triangles they are in.
    const seen = new Set<number>();
    for (let t = 0; t < m.nt; t++) {
      if ((m.part[t] !== a && m.part[t] !== b) || !blended(m, t)) continue;
      for (let k = 0; k < 3; k++) {
        const v = mesh.indices[3 * t + k];
        if (seen.has(v)) continue;
        seen.add(v);
        let d = Infinity, ring = 0;
        for (const e of seam) {
          const to = toSegment(m.P[m.point[v]], m.P[e.p], m.P[e.q]);
          if (to < d) {
            d = to;
            ring = e.p;
          }
        }
        const local = rings.find((r) => r.points.has(ring))?.radius ?? measured;
        const radius = j.radius > local * RADIUS_SLACK ? local : j.radius;
        const ratio = d / radius, reach = mesh.vertexChart[v] === NO_CHART ? reached : spanned;
        const known = reach.get(v);
        if (!known || ratio < known.ratio) reach.set(v, { ratio, mm: d, radius, triangle: t, join: parts });
      }
    }
  }

  // A vertex blended by several joins belongs to the one it is nearest to.
  const tooFar = new Map<string, { vertex: number; mm: number; radius: number; ratio: number; parts: string[]; witnesses: number[] }>();
  for (const r of reached.values()) worstReach = Math.max(worstReach, r.ratio);
  for (const [v, r] of [...reached, ...spanned]) {
    if (r.ratio <= (MARKS.bandRadii + (spanned.has(v) ? LAST_ROW : 0)) * (1 + 1e-9)) continue;
    const id = r.join.join('\n');
    const known = tooFar.get(id);
    if (!known) tooFar.set(id, { vertex: v, mm: r.mm, radius: r.radius, ratio: r.ratio, parts: r.join, witnesses: [r.triangle] });
    else {
      known.witnesses.push(r.triangle);
      if (r.ratio > known.ratio) Object.assign(known, { vertex: v, mm: r.mm, radius: r.radius, ratio: r.ratio });
    }
  }
  for (const f of tooFar.values()) {
    issues.push({
      code: 'blend-too-wide', message: 'the blended surface reaches further from the join than its local radius', parts: f.parts,
      at: m.P[m.point[f.vertex]], observed: f.mm, limit: f.radius * (MARKS.bandRadii + (spanned.has(f.vertex) ? LAST_ROW : 0)), unit: 'mm', witnesses: capWitnesses(f.witnesses),
    });
  }

  for (const [id, seam] of seams) {
    if (declared.has(id)) continue;
    issues.push({
      code: 'undeclared-join', message: 'the parts share edges, but no join between them is declared', parts: partsOf(m, [seam[0].from, seam[0].to]),
      at: mid(m.P[seam[0].p], m.P[seam[0].q]), observed: seam.length, limit: 0, unit: 'count', witnesses: capWitnesses(seam.flatMap((e) => [e.from, e.to])),
    });
  }
  issues.push(...sharedCorners(m, subject));

  const rims = rimsOf(m, subject);
  issues.push(...rims.issues);
  undecided += rims.undecided;
  worstAngle = Math.max(worstAngle, rims.worst);

  const skipped = subject.joins.length === 0 && seams.size === 0 && !rims.holes && issues.length === 0;
  return {
    name: 'join',
    outcome: issues.length > undecided ? 'fail' : undecided ? 'unresolved' : skipped ? 'skipped' : 'pass',
    measured: skipped ? {} : { joins: subject.joins.length, ...(rims.holes ? { holes: rims.holes } : {}), largestCreaseDeg: worstAngle, largestReachRadii: worstReach },
    issues,
  };
}

/** Where two parts meet: the seam between them, its rings, and the triangles with a blended corner that belong to it. */
interface Meeting { a: number; b: number; parts: string[]; seam: readonly SeamEdge[]; rings: readonly Ring[]; near: readonly number[]; /** The hole whose rims these are, on a mesh that names it as a part of its own. */ rim?: string }

/** The creases along a seam and in the blend around it. `undecided` is 1 where the mesh is too coarse to tell. */
function creasesAt(m: Prepared, subject: CheckSubject, { a, b, parts, seam, rings, near, rim }: Meeting): { issues: Issue[]; worst: number; undecided: number } {
  const measure = (edge: SeamEdge, zones: (p: number) => Zone[]): Crease => creaseAt(m, edge, MARKS.joinAngleDeg, BLUR * radiusNear(m, rings, edge, true), zones);
  const seamZones = (): Zone[] => [ownPart(m)], from = distances(m, seam);
  const slant = (e: SeamEdge): number => slantOf(m, e, seam, STRETCH * radiusNear(m, rings, e));
  /** Does this piece of a line get out of the part of the surface that belongs to the join? */
  const leaves = (e: SeamEdge): boolean => Math.max(from(e.p), from(e.q)) > CLOSE * radiusNear(m, rings, e) * (1 - 1e-9);
  const claims = ownClaims(m, subject, seam), allowed = (e: SeamEdge): number => MARKS.bandRadii * radiusNear(m, rings, e);
  /**
   * The crease, or undefined where the part has the same edge or tight round beyond the blend: that is its own shape.
   * Only a line that leads off from the seam can be that. What runs along the seam lies between the parts, also
   * where one of them goes on in the same line.
   */
  const added = (edge: SeamEdge, crease: Crease): Crease | undefined => {
    if ((!sure(crease) && !unsure(crease)) || slant(edge) < ALONG) return crease;
    const lines = furtherOut(m, edge, claims, OUT * allowed(edge), leaves);
    for (const outside of lines) {
      const here = foldAngle(m, edge), there = foldAngle(m, outside);
      // A ridge is not explained by a hollow. Two that hardly bend are neither: there the sign is chance.
      if (here * there < 0 && Math.abs(here) > PLAIN) continue;
      if (Math.abs(here) - Math.abs(there) * Math.min(1, narrowOf(m, edge) / narrowOf(m, outside)) <= MARKS.joinAngleDeg) return undefined;
      const known = measure(outside, seamZones);
      if (sure(known) && crease.angle - known.angle <= MARKS.joinAngleDeg) return undefined;
    }
    // A line that leads away from the join and gets lost on the way might be either.
    return !lines.length && sure(crease) ? { angle: crease.angle, error: crease.angle - MARKS.joinAngleDeg } : crease;
  };
  const looked: { edge: SeamEdge; crease: Crease }[] = [];
  for (const edge of seam) {
    const crease = added(edge, measure(edge, seamZones));
    if (crease) looked.push({ edge, crease });
  }
  // Points of the seam that have a crease, or may have one.
  const creasedAt = new Set(looked.filter(({ crease: x }) => sure(x) || unsure(x)).flatMap(({ edge }) => [edge.p, edge.q]));
  const beside = besideSeam(m, [a, b], claims, allowed, from, (e) => leaves(e) && slant(e) > AWAY);
  const faint: typeof looked = [];
  for (const edge of [...blendEdges(m, near), ...beside]) {
    const mayCross = (p: number): boolean => (blended(m, edge.from) || blended(m, edge.to) ? !creasedAt.has(p) : !creasedAt.size);
    const crease = added(edge, measure(edge, zonesOf(m, edge, a, b, mayCross)));
    if (!crease) continue;
    // Nothing speaks against the part's claim that this is its own shape, only the proof is missing.
    const mine = !blended(m, edge.from) && !blended(m, edge.to) && claims(edge.from) !== 'false' && claims(edge.to) !== 'false';
    if (mine && unsure(crease) && crease.angle <= Math.max(MARKS.joinAngleDeg, crease.error) && slant(edge) >= OBLIQUE) {
      faint.push({ edge, crease });
      continue;
    }
    looked.push({ edge, crease });
  }
  looked.push(...chained(faint, looked.filter(({ crease: x }) => sure(x) || unsure(x))));
  const top = (list: typeof looked) => list.reduce((x, y) => (y.crease.angle > x.crease.angle ? y : x));
  const worst = looked.length ? top(looked).crease.angle : 0, issues: Issue[] = [];
  /** A blend that runs up to a part's own sharp edge cannot be told from one that ends in a crease. */
  const hint = (e: SeamEdge): string => (blended(m, e.from) !== blended(m, e.to) && [e.p, e.q].every((p) => !blendedAt(m, p)) && [e.from, e.to].some((t) => claims(t) === 'own')
    ? '; if this is an edge of the part itself, end the blend at least one row of vertices before it' : '');
  const all = looked.filter((x) => sure(x.crease)), firm = chained(all, [], Math.min(COMPANY, seam.length));
  const creased = all.filter((x) => x.crease.alone || x.crease.angle > PLAINLY || firm.includes(x));
  // In rows a few doubted edges in line will do; elsewhere chance makes more of them.
  const doubted = [...chained(looked.filter((x) => x.crease.doubted === 'rows'), []), ...chained(looked.filter((x) => x.crease.doubted), [], Math.min(COMPANY, seam.length))];
  const open = looked.filter((x) => unsure(x.crease) || doubted.includes(x) || (sure(x.crease) && !creased.includes(x)));
  if (creased.length) {
    const { edge, crease } = top(creased);
    issues.push({
      code: rim ? 'rim-crease' : 'join-crease', message: `the surface has a crease ${rim ? `at the rim of the hole '${rim}'` : 'where the parts are joined'}${hint(edge)}`, parts,
      at: mid(m.P[edge.p], m.P[edge.q]), observed: crease.angle, limit: MARKS.joinAngleDeg, unit: 'deg',
      witnesses: capWitnesses([edge.from, edge.to, ...creased.flatMap((x) => [x.edge.from, x.edge.to])]),
    });
  } else if (open.length) {
    const { edge, crease } = top(open);
    issues.push({
      code: rim ? 'rim-unresolved' : 'join-unresolved', message: `the mesh is too coarse ${rim ? `at the rim of the hole '${rim}'` : 'here'} to tell a crease from curvature: ${crease.angle.toFixed(1)} degrees, give or take ${crease.error.toFixed(1)}; use shorter edges near the ${rim ? 'rim' : 'join'}${hint(edge)}`, parts,
      at: mid(m.P[edge.p], m.P[edge.q]), observed: crease.angle, limit: MARKS.joinAngleDeg, unit: 'deg',
      witnesses: capWitnesses([edge.from, edge.to, ...open.flatMap((x) => [x.edge.from, x.edge.to])]),
    });
  }
  return { issues, worst, undecided: !creased.length && open.length ? 1 : 0 };
}

/** The chart of a hole is named after it: 'hole:side' for its wall, 'hole:rim' and 'hole:rim-far' for its roundings, only the first where it stops inside. */
const HOLE = /^(.+?):(rim(?:-far)?$)?/;

/**
 * Creases at the rims of holes. The wall of a hole is a face of the part it goes through, so no join is declared there. It
 * is looked at as if it were one: the hole as a part of its own that begins halfway over each rounding, and the roundings as
 * blended surface. Where a rounding is missing, the wall meets the part at the seam itself.
 */
function rimsOf(m: Prepared, subject: CheckSubject): { issues: Issue[]; worst: number; undecided: number; holes: number } {
  const { mesh } = m, out = { issues: [] as Issue[], worst: 0, undecided: 0, holes: 0 };
  /** For each part and chart: the hole, by its place in the longer list of parts below, and whether this is a rounding. */
  const parts = [...mesh.parts], holes: { name: string; on: number }[] = [], first = parts.length;
  const faces = mesh.parts.map(({ charts }, on) => {
    const known = new Map<string, number>();
    return charts.map(({ id }) => {
      const [, name, round] = HOLE.exec(id) ?? [];
      if (!name) return undefined;
      if (!known.has(name)) {
        known.set(name, first + holes.length);
        holes.push({ name, on });
        parts.push({ ...mesh.parts[on], name: `${mesh.parts[on].name}\0${name}` });
      }
      return { hole: known.get(name) as number, round: !!round };
    });
  });
  if (!holes.length) return out;
  const face = (v: number) => (mesh.vertexChart[v] === NO_CHART ? undefined : faces[mesh.vertexPart[v]][mesh.vertexChart[v]]);

  const near = holes.map((): number[] => []);
  const trianglePart = mesh.trianglePart.map((part, t) => {
    let on = part;
    const met = new Set<number>();
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k], f = face(v);
      if (!f) continue;
      // Over a rounding v goes from 0 on the part to 1 on the wall.
      if (!f.round || mesh.uv[2 * v + 1] > 0.5 + 1e-9) on = f.hole;
      if (f.round) met.add(f.hole);
    }
    for (const hole of met) near[hole - first].push(t);
    return on;
  });
  const seen: Mesh = {
    ...mesh, parts, trianglePart,
    vertexPart: mesh.vertexPart.map((p, v) => face(v)?.hole ?? p), vertexChart: mesh.vertexChart.map((c, v) => (face(v)?.round ? NO_CHART : c)),
  };
  const names = parts.map((p) => p.name), view: Prepared = { ...m, mesh: seen, names, part: trianglePart, partIndex: new Map(names.map((name, i) => [name, i])) };
  const { resolve } = subject, judged: CheckSubject = { ...subject, mesh: seen, ...(resolve ? { resolve: (part, chart, u, v) => resolve(part.split('\0')[0], chart, u, v) } : {}) };

  const seams = holes.map((): SeamEdge[] => []);
  for (let t = 0; t < m.nt; t++) for (let k = 0; k < 3; k++) {
    const u = m.neighbour[3 * t + k], hole = trianglePart[u] - first;
    if (u >= 0 && hole >= 0 && trianglePart[t] === holes[hole].on) seams[hole].push({ from: t, to: u, p: m.tp[3 * t + k], q: m.tp[3 * t + ((k + 1) % 3)] });
  }
  holes.forEach(({ name, on }, i) => {
    const seam = seams[i];
    if (!seam.length) return;
    const found = creasesAt(view, judged, { a: on, b: first + i, parts: [m.names[on]], seam, rings: thinned(view, ringsOf(view, seam), floorOf(mesh, on, name)), near: near[i], rim: name });
    out.holes++;
    out.issues.push(...found.issues);
    out.undecided += found.undecided;
    out.worst = Math.max(out.worst, found.worst);
  });
  return out;
}

/** Corners on the floor of a hole that stops inside, or on the rounding between that and its wall. None for a hole that goes through. */
function floorOf(mesh: Mesh, on: number, hole: string): Vec3[] {
  const k = mesh.parts[on].charts.findIndex((c) => c.floor !== undefined && HOLE.exec(c.id)?.[1] === hole), { floor = 0 } = mesh.parts[on].charts[k] ?? {}, out: Vec3[] = [];
  if (k >= 0) for (let v = 0; v < mesh.vertexChart.length; v++) if (mesh.vertexPart[v] === on && mesh.vertexChart[v] === k && mesh.uv[2 * v + 1] <= floor + 1e-9) out.push([mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]]);
  return out;
}

/**
 * A rounding can be no wider than half the wall it lies on, so on a thin wall that is what its bends are measured by and not the
 * hole's radius. The wall of a hole that stops inside ends where its floor begins to round off.
 */
function thinned(m: Prepared, rings: readonly Ring[], floor: readonly Vec3[]): Ring[] {
  if (rings.length === 1 && floor.length) {
    const wall = Math.min(...Array.from(rings[0].points, (p) => floor.reduce((least, q) => Math.min(least, distance(m.P[p], q)), Infinity)));
    return rings.map((r) => ({ ...r, radius: Math.min(r.radius, wall / 2) }));
  }
  if (rings.length !== 2) return [...rings];
  const [one, other] = rings.map((r) => Array.from(r.points, (p) => m.P[p])), wall = Math.min(...one.map((p) => Math.min(...other.map((q) => distance(p, q)))));
  return rings.map((r) => ({ ...r, radius: Math.min(r.radius, wall / 2) }));
}

/** Parts that share a single point must at least hang together through declared joins. */
function sharedCorners(m: Prepared, subject: CheckSubject): Issue[] {
  const group = m.names.map((_, i) => i);
  for (const j of subject.joins) {
    const a = m.partIndex.get(j?.a), b = m.partIndex.get(j?.b);
    if (a === undefined || b === undefined) continue;
    const from = group[a], to = group[b];
    group.forEach((g, i) => { if (g === from) group[i] = to; });
  }
  const found = new Map<string, Issue>();
  for (let p = 0; p < m.P.length; p++) {
    const first = m.fanStart[p], last = m.fanStart[p + 1];
    for (let i = first + 1; i < last; i++) {
      const t = m.fan[first], u = m.fan[i];
      if (m.part[t] === m.part[u] || group[m.part[t]] === group[m.part[u]]) continue;
      const parts = partsOf(m, [t, u]);
      const id = parts.join('\n');
      const known = found.get(id);
      if (known) {
        known.observed = (known.observed ?? 0) + 1;
        if ((known.witnesses as number[]).length < 31) (known.witnesses as number[]).push(t, u);
      } else {
        found.set(id, { code: 'undeclared-join', message: 'the parts share points, but no join connects them', parts, at: m.P[p], observed: 1, limit: 0, unit: 'count', witnesses: [t, u] });
      }
      break;
    }
  }
  return [...found.values()];
}

const blended = (m: Prepared, t: number): boolean =>
  [0, 1, 2].some((k) => m.mesh.vertexChart[m.mesh.indices[3 * t + k]] === NO_CHART);

/** Is a welded point part of a blend? */
const blendedAt = (m: Prepared, p: number): boolean => {
  const t = m.fan[m.fanStart[p]], k = [0, 1, 2].find((c) => m.tp[3 * t + c] === p) as number;
  return m.mesh.vertexChart[m.mesh.indices[3 * t + k]] === NO_CHART;
};

/** Every edge inside a part with blended surface on at least one side. */
function blendEdges(m: Prepared, near: readonly number[]): SeamEdge[] {
  const out: SeamEdge[] = [];
  for (const t of near) {
    for (let k = 0; k < 3; k++) {
      const u = m.neighbour[3 * t + k];
      // An edge between two blended triangles is met from both; take it once.
      if (u < 0 || m.part[u] !== m.part[t] || (u < t && blended(m, u))) continue;
      out.push({ from: t, to: u, p: m.tp[3 * t + k], q: m.tp[3 * t + ((k + 1) % 3)] });
    }
  }
  return out;
}

const sure = (x: Crease): boolean => x.angle - x.error > MARKS.joinAngleDeg;
const unsure = (x: Crease): boolean => !sure(x) && x.angle + x.error > MARKS.joinAngleDeg;
/** Angle between the two triangles at an edge, in degrees: positive for a ridge, negative for a hollow. */
const foldAngle = (m: Prepared, e: SeamEdge): number => turnAt(m, e.from, e.to, e.p);

/**
 * Width of the narrower triangle at an edge, square to it. Where a flat face meets a rounded rim that one is part
 * of the rim, and how much of the rim it spans decides the angle, not how wide the face is.
 */
const narrowOf = (m: Prepared, e: SeamEdge): number => (2 * Math.min(m.area[e.from], m.area[e.to])) / distance(m.P[e.p], m.P[e.q]);

/** Is a triangle its part's own shape, as told by its corners? 'open' where a corner on the seam names the other part, as it may. */
type Claims = (t: number) => 'own' | 'open' | 'false';

/**
 * A part may have sharp edges of its own beside a join, but the crease of a join may also lie a little beside
 * the line where the parts are said to meet. So a triangle only counts as its part's own when all its corners
 * have addresses on that part which lead back to where they are. Without a lookup the seam proves
 * nothing, because its vertices may name either part.
 */
function ownClaims(m: Prepared, subject: CheckSubject, seam: readonly SeamEdge[]): Claims {
  const { mesh } = m, { resolve } = subject;
  const onSeam = new Set(seam.flatMap((e) => [e.p, e.q])), known = new Map<number, boolean>();
  const near = OFF_SURFACE * Math.min(...ringsOf(m, seam).map((r) => r.radius));
  const claim = (t: number, v: number): ReturnType<Claims> => {
    if (mesh.vertexChart[v] === NO_CHART) return 'false';
    if (mesh.vertexPart[v] !== m.part[t]) return onSeam.has(m.point[v]) ? 'open' : 'false';
    if (!resolve) return onSeam.has(m.point[v]) ? 'open' : 'own';
    let is = known.get(v);
    if (is === undefined) {
      const { name, charts } = mesh.parts[m.part[t]], chart = charts[mesh.vertexChart[v]];
      const to = chart && resolve(name, chart.id, mesh.uv[2 * v], mesh.uv[2 * v + 1]);
      known.set(v, is = !!to && distance(to, m.P[m.point[v]]) <= near);
    }
    return is ? 'own' : 'false';
  };
  return (t) => {
    const all = [0, 1, 2].map((k) => claim(t, mesh.indices[3 * t + k]));
    return all.includes('false') ? 'false' : all.includes('open') ? 'open' : 'own';
  };
}

/**
 * Edges inside the parts, without blend, that bend and lie within reach of the seam: those that are CLOSE, and further
 * out those not proven to be a part's own. What bends may also be many edges that do so by next to nothing each.
 * An edge of a part that `leads` out of there is the side of a stem or the rim of a leaf, not a crease round the join.
 */
function besideSeam(m: Prepared, parts: readonly number[], claims: Claims, reach: (e: SeamEdge) => number, from: (p: number) => number, leads: (e: SeamEdge) => boolean): SeamEdge[] {
  const out: SeamEdge[] = [];
  for (let t = 0; t < m.nt; t++) {
    if (!parts.includes(m.part[t]) || blended(m, t)) continue;
    for (let k = 0; k < 3; k++) {
      const u = m.neighbour[3 * t + k];
      if (u < t || m.part[u] !== m.part[t] || blended(m, u)) continue;
      const edge = { from: t, to: u, p: m.tp[3 * t + k], q: m.tp[3 * t + ((k + 1) % 3)] };
      const away = Math.min(from(edge.p), from(edge.q)), far = reach(edge);
      if (away > far) continue;
      const own = claims(t) === 'own' && claims(u) === 'own';
      if (own && away > (CLOSE / MARKS.bandRadii) * far) continue;
      if (Math.abs(foldAngle(m, edge)) <= PLAIN && !(turnAcross(m, edge, (BLUR * far) / MARKS.bandRadii) > MARKS.joinAngleDeg)) continue;
      if (own && leads(edge)) continue;
      out.push(edge);
    }
  }
  return out;
}

/** Those of the faint edges that hang together in a chain, with each other or with the plain ones. */
function chained<T extends { edge: SeamEdge }>(faint: readonly T[], plain: readonly T[], least = CHAIN): T[] {
  const all = [...faint, ...plain], at = new Map<number, number[]>();
  all.forEach(({ edge }, i) => { for (const p of [edge.p, edge.q]) at.set(p, [...(at.get(p) ?? []), i]); });
  const groups = unionFind(all.length), size = new Map<number, number>();
  for (const list of at.values()) for (const i of list) groups.join(list[0], i);
  all.forEach((_, i) => size.set(groups.find(i), (size.get(groups.find(i)) ?? 0) + 1));
  return faint.filter((_, i) => (size.get(groups.find(i)) as number) >= least);
}

/** Distance of each point from the seam. */
function distances(m: Prepared, seam: readonly SeamEdge[]): (p: number) => number {
  const known = new Map<number, number>();
  return (p) => {
    let d = known.get(p);
    if (d === undefined) known.set(p, d = nearestOf(m, seam, m.P[p]).distance);
    return d;
  };
}

function nearestOf(m: Prepared, seam: readonly SeamEdge[], p: Vec3): { distance: number; edge: SeamEdge } {
  let best = { distance: Infinity, edge: seam[0] };
  for (const edge of seam) {
    const d = toSegment(p, m.P[edge.p], m.P[edge.q]);
    if (d < best.distance) best = { distance: d, edge };
  }
  return best;
}

/** How far an edge leads away from the seam rather than along it, as the sine of the angle between them. */
function slantOf(m: Prepared, edge: SeamEdge, seam: readonly SeamEdge[], stretch: number): number {
  const middle = mid(m.P[edge.p], m.P[edge.q]), { edge: s, distance: off } = nearestOf(m, seam, middle);
  // The way of the seam there: between the two points of it furthest apart, out of those around.
  let from = m.P[s.p], to = m.P[s.q];
  const around = seam.flatMap((e) => [m.P[e.p], m.P[e.q]]).filter((x) => distance(x, middle) <= off + stretch);
  const furthest = (x: Vec3): Vec3 => around.reduce((y, z) => (distance(x, z) > distance(x, y) ? z : y), x);
  if (around.length) {
    const a = furthest(from), b = furthest(a);
    if (distance(a, b) > distance(from, to)) [from, to] = [a, b];
  }
  return length(cross(unit(sub(m.P[edge.q], m.P[edge.p])), unit(sub(to, from))));
}

/**
 * Follows the mesh line of an edge both ways, out of the blend, to the first piece of it that is a part's own
 * and leads `away` or lies far enough off: a crease that goes round the join must not be its own excuse.
 * Leaves out the ways on which the line gets lost or has not come to such a piece within `far` mm.
 */
function furtherOut(m: Prepared, edge: SeamEdge, claims: Claims, far: number, away: (e: SeamEdge) => boolean): SeamEdge[] {
  const out: SeamEdge[] = [];
  for (let [from, at] of [[edge.p, edge.q], [edge.q, edge.p]]) {
    for (let gone = 0, i = 0; i < FEW || gone <= far; i++) {
      let next = opposite(m, at, from);
      if (next === undefined) {
        // As straight as it goes, seen from above.
        const n = pointNormal(m, at), over = (v: Vec3): Vec3 => unit(sub(v, scale(n, dot(v, n)))), ahead = over(sub(m.P[at], m.P[from]));
        let straight = STRAIGHT;
        for (let j = m.fanStart[at]; j < m.fanStart[at + 1]; j++) for (let k = 0; k < 3; k++) {
          const x = m.tp[3 * m.fan[j] + k], c = x === at ? -1 : dot(ahead, over(sub(m.P[x], m.P[at])));
          if (c > straight) {
            straight = c;
            next = x;
          }
        }
      }
      if (next === undefined) break;
      [from, at] = [at, next];
      gone += distance(m.P[from], m.P[at]);
      const sides = trianglesAt(m, from, at);
      if (sides.length !== 2) break;
      const found = { from: sides[0], to: sides[1], p: from, q: at };
      if (m.part[sides[0]] === m.part[sides[1]] && sides.every((t) => !blended(m, t) && claims(t) === 'own') && away(found)) {
        out.push(found);
        break;
      }
    }
  }
  return out;
}

function trianglesAt(m: Prepared, p: number, q: number): number[] {
  const out: number[] = [];
  for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) if ([0, 1, 2].some((k) => m.tp[3 * m.fan[i] + k] === q)) out.push(m.fan[i]);
  return out;
}

const ownPart = (m: Prepared): Zone => (start) => (t) => m.part[t] === m.part[start];

/**
 * Which triangles a side of this edge may be judged by. Curvature may change where the parts or the
 * blend end, so a side keeps to its own first. If that is too little it may go on into the other part, which
 * is the same surface; but not where `mayCross` forbids it, or a crease of the seam would be laid at this edge's door.
 */
function zonesOf(m: Prepared, edge: SeamEdge, a: number, b: number, mayCross: (p: number) => boolean): (p: number) => Zone[] {
  const outline = blended(m, edge.from) !== blended(m, edge.to);
  const either: Zone = () => (t) => m.part[t] === a || m.part[t] === b;
  const own: Zone = (start) => (t) => m.part[t] === m.part[start] && blended(m, t) === blended(m, start);
  return (p) => [...(outline ? [own] : []), ownPart(m), ...(mayCross(p) ? [either] : [])];
}

/** `narrow` is set where a closed ring is so long for its width that its radius says nothing about its roundings. */
interface Ring { points: Set<number>; radius: number; narrow?: number }

/** A closed ring narrower than this share of its radius has its roundings measured by its width: none can be much wider than that. */
const LONG = 0.5;

/**
 * The connected pieces of a seam and the local radius of each: the mean distance of a closed seam from its
 * middle, or for a seam with ends, half the distance between the two points furthest apart.
 */
function ringsOf(m: Prepared, seam: readonly SeamEdge[]): Ring[] {
  const at = new Map<number, SeamEdge[]>();
  for (const e of seam) for (const p of [e.p, e.q]) at.set(p, [...(at.get(p) ?? []), e]);
  const done = new Set<number>(), out: Ring[] = [];
  for (const start of at.keys()) {
    if (done.has(start)) continue;
    const list = [start], edges = new Set<SeamEdge>();
    done.add(start);
    for (let i = 0; i < list.length; i++) for (const e of at.get(list[i]) as SeamEdge[]) {
      edges.add(e);
      for (const p of [e.p, e.q]) if (!done.has(p)) {
        done.add(p);
        list.push(p);
      }
    }
    let total = 0, middle: Vec3 = [0, 0, 0], sum = 0;
    for (const e of edges) {
      const l = distance(m.P[e.p], m.P[e.q]);
      total += l;
      middle = add(middle, scale(mid(m.P[e.p], m.P[e.q]), l));
    }
    middle = scale(middle, 1 / total);
    for (const e of edges) sum += distance(m.P[e.p], m.P[e.q]) * (distance(m.P[e.p], middle) + distance(m.P[e.q], middle)) / 2;
    const closed = list.every((p) => (at.get(p) as SeamEdge[]).length === 2);
    const far = (from: Vec3): number => list.reduce((x, p) => (distance(m.P[p], from) > distance(m.P[x], from) ? p : x), list[0]);
    const end = m.P[far(m.P[list[0]])];
    const radius = closed ? sum / total : distance(end, m.P[far(end)]) / 2;
    // Twice the area by the way round: the radius of a circle, and the width of a long slot.
    const narrow = closed ? length(scale(aroundIt(m, edges, middle), 1 / total)) : Infinity;
    out.push({ points: new Set(list), radius, ...(narrow < LONG * radius ? { narrow } : {}) });
  }
  return out;
}

/** Twice the area inside a closed ring, as a vector across it. The edges are put in order, for each may be given either way round. */
function aroundIt(m: Prepared, edges: ReadonlySet<SeamEdge>, middle: Vec3): Vec3 {
  const left = new Set(edges), first = [...edges][0];
  let sum: Vec3 = [0, 0, 0], p = first.p;
  const beside = new Map<number, SeamEdge[]>();
  for (const e of edges) for (const q of [e.p, e.q]) beside.set(q, [...(beside.get(q) ?? []), e]);
  for (let e: SeamEdge | undefined = first; e; e = beside.get(p)!.find((x) => left.has(x))) {
    left.delete(e);
    const q = e.p === p ? e.q : e.p;
    sum = add(sum, cross(sub(m.P[p], middle), sub(m.P[q], middle)));
    p = q;
  }
  return sum;
}

/** Radius of the seam nearest to an edge, or its width where it is a long slot and `bends` are what is measured. */
function radiusNear(m: Prepared, rings: readonly Ring[], edge: SeamEdge, bends = false): number {
  const of = (r: Ring): number => (bends ? r.narrow : undefined) ?? r.radius;
  if (rings.length === 1) return of(rings[0]);
  let best = Infinity, radius = of(rings[0]);
  for (const r of rings) for (const p of r.points) {
    const d = distance(m.P[p], m.P[edge.p]);
    if (d < best) {
      best = d;
      radius = of(r);
    }
  }
  return radius;
}

function toSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = x * x + y * y + z * z;
  const t = l > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / l)) : 0;
  return hypot(p[0] - (a[0] + t * x), p[1] - (a[1] + t * y), p[2] - (a[2] + t * z));
}

/** A corner of part a, near part b's middle: a place to look at when the two never meet. */
function closestPlace(m: Prepared, a: number, b: number): Vec3 | undefined {
  let sum: Vec3 = [0, 0, 0], count = 0;
  for (let t = 0; t < m.nt; t++) {
    if (m.part[t] !== b) continue;
    const c = corner(m, t, 0);
    sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
    count++;
  }
  if (!count) return undefined;
  const middle = scale(sum, 1 / count);
  let best: Vec3 | undefined;
  for (let t = 0; t < m.nt; t++) {
    if (m.part[t] !== a) continue;
    const c = corner(m, t, 0);
    if (!best || distance(c, middle) < distance(best, middle)) best = c;
  }
  return best;
}
