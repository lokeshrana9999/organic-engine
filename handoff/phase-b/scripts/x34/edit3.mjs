import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('contact.ts', [
 [`  /** Ways to push the parts apart, or one connected surface (by its number) from the other part. Found on first use. */
  lifts: Map<number, Lift[]>;`, `  /** Ways to push the parts apart. Found on first use. */
  lifts: Lift[] | null;`],
 [`patch: null, lifts: new Map(), undecided`, `patch: null, lifts: null, undecided`],
 [` * \`tally\` may be a piece of the contact; with \`surface\` set, only that connected surface has to come free.
 */
function comesApart(m: Prepared, bodies: Bodies, p: Pair, tally: Tally = p, surface = -1): boolean {
  let lifts = p.lifts.get(surface);
  if (!lifts) p.lifts.set(surface, lifts = waysApart(m, p, surface));
  return lifts.some((lift) => undoesARest(m, bodies, p, tally, lift));
}

function waysApart(m: Prepared, p: Pair, surface: number): Lift[] {`, ` * \`tally\` may be a piece of the contact. With \`only\` set, just those triangles have to come free: what wraps
 * round a stem rests on it everywhere, and still no single push takes all of it off.
 */
function comesApart(m: Prepared, bodies: Bodies, p: Pair, tally: Tally = p, only?: (t: number) => boolean): boolean {
  const lifts = only ? waysApart(m, p, only) : (p.lifts ??= waysApart(m, p, () => true));
  return lifts.some((lift) => undoesARest(m, bodies, p, tally, lift));
}

function waysApart(m: Prepared, p: Pair, only: (t: number) => boolean): Lift[] {`],
 [`(surface < 0 || m.component[s] === surface || m.component[t] === surface)`, `(only(s) || only(t))`],
 [`comesApart(m, bodies, pair, g, m.component[id])`, `comesApart(m, bodies, pair, g, (t) => pieces.get(t) === id)`],
 [`function undoesARest(m: Prepared, bodies: Bodies, p: Pair, tally: Tally, lift: Lift): boolean {
  const area = areaOf(tally);`, `function undoesARest(m: Prepared, bodies: Bodies, p: Pair, tally: Tally, lift: Lift): boolean {
  // Whatever room there is beside it: a passage through less than the push is one the push may have undone.
  if (tally.through && !tally.through.crossed && tally.through.length <= MARKS.restingDepth) return false;
  const area = areaOf(tally);`],
])();
