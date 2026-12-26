import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 [`// Both allow curvature to change at the edge, as where a stem runs into a bend, and both say how
// far off they may be, so a mesh too coarse to tell is not taken for smooth or for creased.`,
 `// Both allow curvature to change at the edge, as where a stem runs into a bend, and both say how
// far off they may be, so a mesh too coarse to tell is not taken for smooth or for creased.
//
// A patch needs so many points that it can reach past the end of a narrow fillet, which it does not notice. So
// each verdict is held against a third reading, from the triangles right beside the edge alone:
//
//   beside  How much more the surface turns at the edge than it does at the next edges on both sides of it.`],
 [`  if (wide && worst.angle > plain) worst = { angle: plain, error: worst.error };
  const usual = wide && worst.angle - worst.error > mark && plain - usualTurn(m, edge, along, blur) <= STANDS_OUT * mark;
  return usual ? { angle: worst.angle, error: worst.angle - mark } : worst;
}`, `  if (wide && worst.angle > plain) worst = { angle: plain, error: worst.error };
  if (worst.angle + worst.error <= mark || !wide) return worst;
  const seen = beside(m, edge, along, outward, blur);
  if (worst.angle - worst.error <= mark) return seen && seen.angle + seen.error <= mark ? seen : worst;
  const usual = plain - usualTurn(m, edge, along, blur) <= STANDS_OUT * mark || (seen && (seen.angle <= mark || seen.coarse));
  return usual ? { angle: worst.angle, error: worst.angle - mark } : worst;
}

/** More than this from one mesh edge to the next, in degrees, may be curvature or a corner: a neighbour that turns so much proves nothing. */
const STEP = 20;
/** A bend no tighter than this, in degrees per \`blur\`, may be a fillet. Tighter ones count as a crease in steps. */
const TIGHT = 15;
/** Share of the turn explained by the neighbours that is left as doubt. */
const UNEVEN = 0.25;

/**
 * The turn at an edge beyond what the surface bends by over its two triangles. The bend on each side is taken from the
 * nearest edge there that runs beside this one. Half of the triangle on each side belongs to this edge, so on
 * an even round nothing is left over, and at the end of a fillet, where one side is straight, nothing either.
 * \`coarse\` where a neighbour turns so much that it could be a corner itself. Undefined where a side has no neighbour.
 */
function beside(m: Prepared, edge: Edge, along: Vec3, outward: Vec3, blur: number): (Crease & { coarse: boolean }) | undefined {
  const o = m.P[edge.p], width = (t: number, p: number, q: number): number => (2 * m.area[t]) / distance(m.P[p], m.P[q]);
  const here = turnAt(m, edge.from, edge.to, edge.p), sign = here < 0 ? -1 : 1;
  const side = (start: number, way: number): { rate: number; turn: number } | undefined => {
    let best: { rate: number; turn: number } | undefined, nearest = Infinity;
    const done = new Set<number>();
    for (let c = 0; c < 3; c++) {
      const x = m.tp[3 * start + c];
      for (let i = m.fanStart[x]; i < m.fanStart[x + 1]; i++) {
        const a = m.fan[i];
        if (done.has(a) || m.degenerate[a]) continue;
        done.add(a);
        for (let k = 0; k < 3; k++) {
          const b = m.neighbour[3 * a + k], p = m.tp[3 * a + k], q = m.tp[3 * a + ((k + 1) % 3)];
          if (b < 0 || m.degenerate[b] || Math.abs(dot(unit(sub(m.P[q], m.P[p])), along)) < PARALLEL) continue;
          const aside = way * dot(sub(scale(add(m.P[p], m.P[q]), 0.5), o), outward);
          if (aside <= Math.max(blur, distance(m.P[p], m.P[q]) / 4) || aside >= nearest) continue;
          nearest = aside;
          const turn = sign * turnAt(m, a, b, p);
          best = { turn, rate: turn / (width(a, p, q) + width(b, p, q)) };
        }
      }
    }
    return best;
  };
  const a = side(edge.from, -1), b = side(edge.to, 1);
  if (!a || !b) return undefined;
  const wa = width(edge.from, edge.p, edge.q), wb = width(edge.to, edge.p, edge.q), coarse = Math.max(Math.abs(a.turn), Math.abs(b.turn)) > STEP;
  // Steps this long still show a round where both neighbours turn alike. Then the lesser of them counts for both.
  const rates = coarse ? [Math.min(a.rate, b.rate), Math.min(a.rate, b.rate)] : [a.rate, b.rate];
  const usual = rates[0] * wa + rates[1] * wb, angle = Math.abs(Math.abs(here) - usual);
  const tight = Math.max(Math.abs(rates[0]), Math.abs(rates[1])) * 2 * blur > TIGHT;
  return { angle, error: tight ? 180 : UNEVEN * Math.abs(usual) * (coarse ? 0 : 1), coarse };
}`],
])();
