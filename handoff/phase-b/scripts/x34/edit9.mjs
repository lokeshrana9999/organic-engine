import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('join.ts', [
 [`/** An edge within 45 degrees of the way across the seam leads away from it. */
const AWAY = Math.SQRT1_2;`, `/** An edge within 45 degrees of the way across the seam leads away from it, as a sine. Within 15 of the seam it runs along it. */
const AWAY = Math.SQRT1_2;
const ALONG = Math.sin(Math.PI / 12);
/** The way of the seam is taken over this many local radii to both sides, so that no zigzag of its edges counts. */
const STRETCH = 0.25;`],
 [`     * Only a line that leads away from the seam can be that. What runs along the seam lies between the parts, also
     * where one of them goes on in the same line.`, `     * Only a line that leads off from the seam can be that. What runs along the seam lies between the parts, also
     * where one of them goes on in the same line.`],
 [`|| !runsAway(m, edge, seam)) return crease;`, `|| slant(edge) < ALONG) return crease;`],
 [`(e) => leaves(e) && runsAway(m, e, seam));`, `(e) => leaves(e) && slant(e) > AWAY);`],
 [`    /** Does this piece of a line get out`, `    const slant = (e: SeamEdge): number => slantOf(m, e, seam, STRETCH * radiusNear(m, rings, e));
    /** Does this piece of a line get out`],
 [`/** Does an edge lead away from the seam rather than along it? */
function runsAway(m: Prepared, edge: SeamEdge, seam: readonly SeamEdge[]): boolean {
  const { edge: s } = nearestOf(m, seam, mid(m.P[edge.p], m.P[edge.q]));
  const up = unit(add(normalOf(m, edge.from), normalOf(m, edge.to))), across = unit(cross(unit(sub(m.P[s.q], m.P[s.p])), up));
  return Math.abs(dot(unit(sub(m.P[edge.q], m.P[edge.p])), across)) > AWAY;
}`, `/** How far an edge leads away from the seam rather than along it, as the sine of the angle between them. */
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
  const up = unit(add(normalOf(m, edge.from), normalOf(m, edge.to))), across = unit(cross(unit(sub(to, from)), up));
  return Math.abs(dot(unit(sub(m.P[edge.q], m.P[edge.p])), across));
}`],
])();
