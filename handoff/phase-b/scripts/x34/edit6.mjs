import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 [`/** The same for the turn about the direction of an edge alone: what many steps across it add up to. */
export function turnAcross(m: Prepared, { p, q }: Edge, blur: number): number {
  const along = unit(sub(m.P[q], m.P[p]));
  const flat = trianglesWithin(m, [p, q], blur).map((t) => { const n = normalOf(m, t); return sub(n, scale(along, dot(n, along))); });
  return widest(flat.filter((n) => length(n) > 0.1)) * (180 / Math.PI);
}`, `/**
 * The same for the turn about the direction of an edge alone: what many steps across it add up to. Leaves out what
 * is around a corner from the edge, such as the underside of a leaf whose rim it crosses.
 */
export function turnAcross(m: Prepared, { from, to, p, q }: Edge, blur: number): number {
  const along = unit(sub(m.P[q], m.P[p])), up = unit(add(normalOf(m, from), normalOf(m, to)));
  const normals = trianglesWithin(m, [p, q], blur).map((t) => normalOf(m, t)).filter((n) => dot(n, up) > SAME_FACE);
  return Math.max(angleDeg(normalOf(m, from), normalOf(m, to)), widest(normals.map((n) => sub(n, scale(along, dot(n, along))))) * (180 / Math.PI));
}`],
 [`  if (wide && plain <= mark) return { angle: plain, error: 0 };
`, `  if (wide && plain <= mark) return { angle: plain, error: 0 };
  const turned = turnAcross(m, edge, blur);
  if (turned <= mark) return { angle: turned, error: 0 };
`],
])();
