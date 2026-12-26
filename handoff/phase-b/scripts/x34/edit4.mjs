import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('join.ts', [
 [`    /** The crease, or undefined where the part has the same edge or tight round beyond the blend: that is its own shape. */
    const added = (edge: SeamEdge, crease: Crease): Crease | undefined => {
      if (!sure(crease) && !unsure(crease)) return crease;
      const lines = furtherOut(m, edge, claims, OUT * allowed(edge), (x) => distanceTo(m, seam, x) > CLOSE * radiusNear(m, rings, edge) || runsAway(m, x, seam));`,
 `    /**
     * The crease, or undefined where the part has the same edge or tight round beyond the blend: that is its own shape.
     * Only a line that leads away from the seam can be that. What runs along the seam lies between the parts, also
     * where one of them goes on in the same line.
     */
    const added = (edge: SeamEdge, crease: Crease): Crease | undefined => {
      if ((!sure(crease) && !unsure(crease)) || !runsAway(m, edge, seam)) return crease;
      const lines = furtherOut(m, edge, claims, OUT * allowed(edge), (x) => distanceTo(m, seam, x) > CLOSE * radiusNear(m, rings, edge));`],
 [`      return !lines.length && sure(crease) && runsAway(m, edge, seam) ? {`, `      return !lines.length && sure(crease) ? {`],
 [`      // Nothing speaks against this part's claim, only the proof is missing: smooth unless a crease is the likelier reading.
      if (!doubtful && !sure(crease) && crease.angle <= Math.max(MARKS.joinAngleDeg, crease.error)) continue;
`, ``],
 [`      if (Math.abs(foldAngle(m, edge)) <= PLAIN) continue;
      const both`, `      const both`],
 [`      if (own && runsAway(m, edge, seam)) continue; // the side of a stem or the rim of a leaf, not a crease round the join
`, `      if (Math.abs(foldAngle(m, edge)) <= PLAIN && !(turnAcross(m, edge, BLUR * reach(edge) / MARKS.bandRadii) > MARKS.joinAngleDeg)) continue;
`],
])();
edit('crease.ts', [
 [`/** Largest angle, in degrees, between two triangles at these points or at others within \`blur\` mm of them. */
function turnWithin(m: Prepared, from: readonly number[], blur: number): number {`, `/** Largest angle, in degrees, between two triangles at these points or at others within \`blur\` mm of them. */
const turnWithin = (m: Prepared, from: readonly number[], blur: number): number =>
  widest(trianglesWithin(m, from, blur).map((t) => normalOf(m, t))) * (180 / Math.PI);

/** The same for the turn about the direction of an edge alone: what many steps across it add up to. */
export function turnAcross(m: Prepared, { p, q }: Edge, blur: number): number {
  const along = unit(sub(m.P[q], m.P[p]));
  const flat = trianglesWithin(m, [p, q], blur).map((t) => { const n = normalOf(m, t); return sub(n, scale(along, dot(n, along))); });
  return widest(flat.filter((n) => length(n) > 0.1)) * (180 / Math.PI);
}

function trianglesWithin(m: Prepared, from: readonly number[], blur: number): number[] {`],
 [`  return widest([...triangles].map((t) => normalOf(m, t))) * (180 / Math.PI);
}`, `  return [...triangles];
}`],
])();
