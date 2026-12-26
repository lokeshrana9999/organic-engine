import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('join.ts', [
 [`    const seamZones = (): Zone[] => [ownPart(m)];`, `    const seamZones = (): Zone[] => [ownPart(m)], from = distances(m, seam);
    /** Does this piece of a line get out of the part of the surface that belongs to the join? */
    const leaves = (e: SeamEdge): boolean => Math.max(from(e.p), from(e.q)) > CLOSE * radiusNear(m, rings, e) * (1 - 1e-9);`],
 [`(x) => distanceTo(m, seam, x) > CLOSE * radiusNear(m, rings, edge));`, `leaves);`],
 [`besideSeam(m, [a, b], seam, claims, allowed);
    for (const { edge, doubtful } of [...blendEdges(m, [a, b], near).map((edge) => ({ edge, doubtful: true })), ...beside]) {`, `besideSeam(m, [a, b], claims, allowed, from, (e) => leaves(e) && runsAway(m, e, seam));
    for (const edge of [...blendEdges(m, [a, b], near), ...beside]) {`],
 [` * Edges inside the parts, without blend, that bend and lie within reach of the seam: all of those that run along it
 * and are CLOSE, and further out those not proven to be a part's own. \`doubtful\` where an address there is wrong.
 */
function besideSeam(m: Prepared, parts: readonly number[], seam: readonly SeamEdge[], claims: Claims, reach: (e: SeamEdge) => number): { edge: SeamEdge; doubtful: boolean }[] {
  const out: { edge: SeamEdge; doubtful: boolean }[] = [];`, ` * Edges inside the parts, without blend, that bend and lie within reach of the seam: those that are CLOSE, and further
 * out those not proven to be a part's own. What bends may also be many edges that do so by next to nothing each.
 * An edge of a part that \`leads\` out of there is the side of a stem or the rim of a leaf, not a crease round the join.
 */
function besideSeam(m: Prepared, parts: readonly number[], claims: Claims, reach: (e: SeamEdge) => number, from: (p: number) => number, leads: (e: SeamEdge) => boolean): SeamEdge[] {
  const out: SeamEdge[] = [];`],
 [`      const both = [claims(t), claims(u)];
      const own = both.every((x) => x === 'own');
      if (distanceTo(m, seam, edge) > (own ? CLOSE / MARKS.bandRadii : 1) * reach(edge)) continue;
      if (Math.abs(foldAngle(m, edge)) <= PLAIN && !(turnAcross(m, edge, BLUR * reach(edge) / MARKS.bandRadii) > MARKS.joinAngleDeg)) continue;
      out.push({ edge, doubtful: both.includes('false') });`, `      const away = Math.min(from(edge.p), from(edge.q)), far = reach(edge);
      if (away > far) continue;
      const own = claims(t) === 'own' && claims(u) === 'own';
      if (own && away > (CLOSE / MARKS.bandRadii) * far) continue;
      if (Math.abs(foldAngle(m, edge)) <= PLAIN && !(turnAcross(m, edge, (BLUR * far) / MARKS.bandRadii) > MARKS.joinAngleDeg)) continue;
      if (own && leads(edge)) continue;
      out.push(edge);`],
 [`/** How near an edge comes to the seam, by its two ends. */
const distanceTo = (m: Prepared, seam: readonly SeamEdge[], e: SeamEdge): number => Math.min(...[e.p, e.q].map((p) => nearestOf(m, seam, m.P[p]).distance));
`, `/** Distance of each point from the seam. */
function distances(m: Prepared, seam: readonly SeamEdge[]): (p: number) => number {
  const known = new Map<number, number>();
  return (p) => {
    let d = known.get(p);
    if (d === undefined) known.set(p, d = nearestOf(m, seam, m.P[p]).distance);
    return d;
  };
}
`],
])();
