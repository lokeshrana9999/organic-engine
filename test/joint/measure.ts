// The judge's own numbers for D12: how much of each part kept its addresses, how far the blend
// reaches, and the largest crease. All three are held against the exact shapes and the curve where
// they cross, never against what the joined mesh says about itself: a method that moves its seam, or
// marks too much or too little as blended, changes nothing here.
import { MARKS, NO_CHART } from '../../src/contract/types.ts';
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, len, mul, sub } from '../support.ts';
import { Surface, creaseAt } from './crease.ts';
import { Exact, Grid, at, crossingOf, onTriangle, toCurve, type Crossing } from './exact.ts';
import type { Joint } from './fixtures.ts';

interface Sample { point: Vec3; area: number; bend: number }

export interface Reference {
  parts: readonly Exact[];
  crossing: Crossing;
  /** Places on each part that a join has no business changing: outside the other part and outside the band. */
  samples: readonly (readonly Sample[])[];
}

/** The exact side of a joint. Costs a second or two, and serves both densities. */
export function referenceOf(joint: Joint): Reference {
  const edge = 0.8 * joint.edges[1], a = new Exact(joint.a(), edge), b = new Exact(joint.b(), edge), crossing = crossingOf(a, b);
  const samples = [[a, b], [b, a]].map(([own, other]) => {
    const { fine } = own, out: Sample[] = [];
    for (let t = 0; t < fine.indices.length; t += 3) {
      const v = [fine.indices[t], fine.indices[t + 1], fine.indices[t + 2]], [p, q, r] = v.map((i) => at(fine.positions, i));
      const middle = (k: number): number => v.reduce((s, i) => s + fine.uv[2 * i + k], 0) / 3;
      const s = own.at(fine.vertexChart[v[0]], middle(0), middle(1));
      if (!other.outside(s.point) && other.foot(s.point)!.signed < 0) continue;
      if (toCurve(s.point, crossing) <= joint.radius) continue;
      out.push({ point: s.point, area: len(cross(sub(q, p), sub(r, p))) / 2, bend: Math.max(Math.abs(s.curvature[0]), Math.abs(s.curvature[1])) });
    }
    return out;
  });
  return { parts: [a, b], crossing, samples };
}

export interface Measured {
  /** By part name: share of the exact area outside the band that is still there and still finds its way back. */
  addressShare: Record<string, number>;
  /** A place that lost its address, for the first part below the mark. */
  lostAt?: Vec3;
  /** Furthest changed point from the crossing curve, in declared radii. */
  reach: number;
  reachAt?: Vec3;
  /** Largest crease read anywhere, coarse facets included. */
  creaseDeg: number;
  /** Largest crease that coarse facets cannot account for, and where. */
  certainDeg: number;
  creaseAt?: Vec3;
  /** Edges that could not be read. */
  unread: number;
  /** Largest plain angle between neighbouring triangles where joining changed the surface. */
  turnDeg: number;
  shells: number;
  openEdges: number;
  crowdedEdges: number;
}

/** A corner this near to a part's exact surface lies on it, mm. Tighter than the address mark, or the start of a rounding would pass for the part. */
const ON_SURFACE = 2e-3;

export function measureJoin(mesh: Mesh, ref: Reference, radius: number): Measured {
  const surface = new Surface(mesh), names = ref.parts.map((e) => e.carrier.part);
  const partOf = mesh.parts.map((p) => names.indexOf(p.name));
  const n = mesh.pointId.length, place = (v: number): Vec3 => at(mesh.positions, v);

  // How far each vertex is from the point it names; infinite where it names none.
  const off = new Float64Array(n).fill(Infinity), used = new Uint8Array(n);
  for (const v of mesh.indices) used[v] = 1;
  for (let v = 0; v < n; v++) {
    const part = partOf[mesh.vertexPart[v]], chart = mesh.vertexChart[v], u = mesh.uv[2 * v], w = mesh.uv[2 * v + 1];
    if (!used[v] || !(part >= 0) || chart === NO_CHART || !ref.parts[part].carrier.charts[chart] || !(u >= 0 && u <= 1 && w >= 0 && w <= 1)) continue;
    off[v] = len(sub(ref.parts[part].at(chart, u, w).point, place(v)));
  }

  const addressShare: Record<string, number> = {};
  let lostAt: Vec3 | undefined;
  ref.parts.forEach((_, part) => {
    const { good, lost } = recovered(mesh, ref, part, partOf, off);
    addressShare[names[part]] = good;
    if (good < MARKS.addressShare) lostAt ??= lost;
  });

  // Changed: called blended, or no longer on the part it names.
  let reach = 0, reachAt: Vec3 | undefined;
  for (let v = 0; v < n; v++) {
    if (!used[v]) continue;
    if (mesh.vertexChart[v] !== NO_CHART) {
      if (off[v] <= MARKS.addressError) continue;
      const own = ref.parts[partOf[mesh.vertexPart[v]]];
      if (own?.foot(place(v), MARKS.addressError)) continue; // a wrong address on the right surface is counted above
    }
    const d = toCurve(place(v), ref.crossing) / radius;
    if (d > reach) [reach, reachAt] = [d, place(v)];
  }

  // The exact shapes have no creases, so an edge matters only where a triangle beside it has left them.
  const known = new Map<number, boolean>();
  const onPart = (v: number, part: number): boolean => {
    if (partOf[mesh.vertexPart[v]] === part && off[v] <= ON_SURFACE) return true;
    const key = v * ref.parts.length + part;
    let is = known.get(key);
    if (is === undefined) known.set(key, is = !!ref.parts[part]?.foot(place(v), ON_SURFACE));
    return is;
  };
  const own = (t: number): boolean => [0, 1, 2].every((k) => onPart(mesh.indices[3 * t + k], partOf[mesh.trianglePart[t]]));
  let creaseDeg = 0, certainDeg = 0, creasePlace: Vec3 | undefined, turnDeg = 0, unread = 0;
  for (const e of surface.edges) {
    if (mesh.trianglePart[e.from] === mesh.trianglePart[e.to] && own(e.from) && own(e.to)) continue;
    const { crease, noise, turn } = creaseAt(surface, e, radius);
    // An edge that cannot be read, as beside a triangle without area, must not pass for smooth. Its plain turn is NaN too.
    if (!Number.isFinite(crease - noise)) {
      unread++;
      continue;
    }
    turnDeg = Math.max(turnDeg, turn);
    creaseDeg = Math.max(creaseDeg, crease);
    if (crease - noise <= certainDeg) continue;
    certainDeg = crease - noise;
    creasePlace = mul(add(e.p, e.q), 0.5);
  }
  return {
    addressShare, lostAt, reach, reachAt, creaseDeg, certainDeg, creaseAt: creasePlace, turnDeg, unread,
    shells: surface.shells, openEdges: surface.openEdges, crowdedEdges: surface.crowdedEdges,
  };
}

function recovered(mesh: Mesh, ref: Reference, part: number, partOf: readonly number[], off: Float64Array): { good: number; lost?: Vec3 } {
  const FAR = 0.5, grid = new Grid(FAR), own = ref.parts[part];
  const corners = (t: number): number[] => [mesh.indices[3 * t], mesh.indices[3 * t + 1], mesh.indices[3 * t + 2]];
  for (let t = 0; t < mesh.trianglePart.length; t++) if (partOf[mesh.trianglePart[t]] === part) grid.add(t, corners(t).map((v) => at(mesh.positions, v)));
  let total = 0, good = 0, lost: Vec3 | undefined;
  for (const s of ref.samples[part]) {
    total += s.area;
    let nearest = Infinity, triangle = -1, share: Vec3 = [0, 0, 0];
    for (const t of grid.near(s.point, FAR)) {
      const [a, b, c] = corners(t).map((v) => at(mesh.positions, v)), w = onTriangle(s.point, a, b, c);
      const d = len(sub(s.point, add(add(mul(a, w[0]), mul(b, w[1])), mul(c, w[2]))));
      if (d < nearest) [nearest, triangle, share] = [d, t, w];
    }
    if (triangle >= 0 && finds(s, triangle, nearest, share)) good += s.area;
    else lost ??= s.point;
  }
  return { good: total > 0 ? good / total : 0, lost };

  /** Is the surface still at this place, with an address that leads back to it? */
  function finds(s: Sample, t: number, distance: number, share: Vec3): boolean {
    const v = corners(t), [a, b, c] = v.map((i) => at(mesh.positions, i)), longest = Math.max(len(sub(b, a)), len(sub(c, b)), len(sub(a, c)));
    // A triangle with its corners on the surface may dip below it by this much: a circle around it has at most longest / sqrt(3).
    if (distance > MARKS.addressError + (longest * longest * s.bend) / 6) return false;
    const chart = mesh.vertexChart[v[0]];
    if (!v.every((i) => off[i] <= MARKS.addressError && partOf[mesh.vertexPart[i]] === part && mesh.vertexChart[i] === chart)) return false;
    // Between the corners the address must stay in the triangle: it does not where u runs the wrong way round a stem.
    const mix = (k: number): number => share[0] * mesh.uv[2 * v[0] + k] + share[1] * mesh.uv[2 * v[1] + k] + share[2] * mesh.uv[2 * v[2] + k];
    return len(sub(own.at(chart, Math.min(1, Math.max(0, mix(0))), Math.min(1, Math.max(0, mix(1)))).point, s.point)) <= longest;
  }
}
