import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 [`/** Share of the turn explained by the neighbours that is left as doubt. */
const UNEVEN = 0.25;`, `/** Share of the turn explained by the neighbours that is left as doubt, and the same where both turn alike. */
const UNEVEN = 0.25;
const EVEN = 0.05;`],
 [` * \`coarse\` where a neighbour turns so much that it could be a corner itself. Undefined where a side has no neighbour.
 */`, ` * \`coarse\` where a neighbour turns so much that it could be a corner itself, and the other one does not turn alike.
 * Undefined where a side has no neighbour. The angle is the least that explains the turn.
 */`],
 [`wb = width(edge.to, edge.p, edge.q), coarse = Math.max(Math.abs(a.turn), Math.abs(b.turn)) > STEP;
  // Steps this long still show a round where both neighbours turn alike. Then the lesser of them counts for both.
  const rates = coarse ? [Math.min(a.rate, b.rate), Math.min(a.rate, b.rate)] : [a.rate, b.rate];
  const usual = rates[0] * wa + rates[1] * wb, angle = Math.abs(Math.abs(here) - usual);
  const tight = Math.max(Math.abs(rates[0]), Math.abs(rates[1])) * 2 * blur > TIGHT;
  return { angle, error: tight ? 180 : UNEVEN * Math.abs(usual) * (coarse ? 0 : 1), coarse };`,
 `wb = width(edge.to, edge.p, edge.q), long = Math.max(Math.abs(a.turn), Math.abs(b.turn)) > STEP;
  // Steps this long still show a round where both neighbours turn alike. Then the lesser of them counts for both.
  const least = Math.min(a.rate, b.rate), usual = (long ? least : a.rate) * wa + (long ? least : b.rate) * wb;
  const rest = Math.abs(Math.abs(here) - usual), doubt = (long ? EVEN : UNEVEN) * Math.abs(usual), angle = Math.max(0, rest - doubt);
  const tight = Math.max(Math.abs(a.rate), Math.abs(b.rate)) * 2 * blur > TIGHT;
  return { angle, error: tight ? 180 : rest + doubt - angle, coarse: long && Math.abs(a.turn - b.turn) > STEP / 2 };`],
])();
