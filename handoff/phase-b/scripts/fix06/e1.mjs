import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('obstacle.ts', [
  [`  axis?(p: Vec3): Vec3;
}`, `  axis?(p: Vec3): Vec3;
  /**
   * Least signed distance from p to any stretch of the obstacle other than the one closest to p, never
   * more than the true one. Infinity when there is none within \`within\` mm. A stem that hooks back may
   * hide a thin shoot from a leaf that only asks for the closest point.
   */
  elsewhere?(p: Vec3, within: number): number;
}`],
  [`  axis(p: Vec3): Vec3;
  /** Where on`, `  axis(p: Vec3): Vec3;
  elsewhere(p: Vec3, within: number): number;
  /** Where on`],
  [`/** Starting places for a search: two per radius of axis, within these limits. */
const LEAST_SEEDS = 16;
const MOST_SEEDS = 256;`, `/** Starting places for a search: two per radius of axis, within these limits. */
const LEAST_SEEDS = 16;
const MOST_SEEDS = 256;
/** A coil needs more than that: the axis may not turn further than this from one to the next, radians. */
const SEED_TURN = 0.35;
/** Past this many a question takes too long to be of use, and the support is refused. */
const TOO_MANY_SEEDS = 8192;`],
  [`  const SEEDS = Math.min(MOST_SEEDS, Math.max(LEAST_SEEDS, Math.ceil((2 * long) / thick)));
`, `  // Fastest turning of the axis, radians per v. Where the axis stands still it has no direction to turn.
  let turning = 0, way: Vec3 | undefined, wayAt = 0;
  for (let k = 0; k < cells; k++) for (let j = 0; j < 4; j++) {
    const v = starts[k] + ((j + 0.5) / 4) * (starts[k + 1] - starts[k]);
    load(v);
    const t: Vec3 = [ring[9], ring[10], ring[11]];
    if (!(len(t) > 1e-6 * long)) continue;
    if (way) turning = Math.max(turning, angle(way, t) / (v - wayAt));
    way = t;
    wayAt = v;
  }
  const SEEDS = Math.max(LEAST_SEEDS, Math.min(MOST_SEEDS, Math.ceil((2 * long) / thick)), Math.ceil(turning / SEED_TURN));
  if (SEEDS > TOO_MANY_SEEDS) refuse('support-too-coiled', \`'\${carrier.part}' turns too often along its length to be rested on.\`);
`],
  [`  let spacing = 0;
  for (let i = 1; i < SEEDS; i++) spacing = Math.max(spacing, Math.hypot(seed[5 * i] - seed[5 * i - 5], seed[5 * i + 1] - seed[5 * i - 4], seed[5 * i + 2] - seed[5 * i - 3]));
`, `  /** How much closer than a seed says its stretch of the body may be: half the way to its neighbours, and a tenth for the bend. */
  const slack = new Float64Array(SEEDS);
  for (let i = 0; i < SEEDS; i++) for (const v of [i / SEEDS, (i + 1) / SEEDS]) {
    load(v);
    const k = 5 * i, wider = Math.max(Math.hypot(ring[3], ring[4], ring[5]), Math.hypot(ring[6], ring[7], ring[8])) - seed[k + 3];
    slack[i] = Math.max(slack[i], 1.1 * Math.hypot(ring[0] - seed[k], ring[1] - seed[k + 1], ring[2] - seed[k + 2]) + Math.max(0, wider));
  }
`],
  [`  const score = new Float64Array(SEEDS);
`, `  const score = new Float64Array(SEEDS);
  /** Whether seed i is the closest of its stretch: only those are worth a search. */
  const leads = (i: number): boolean => !((i > 0 && score[i - 1] < score[i]) || (i + 1 < SEEDS && score[i + 1] <= score[i]));
`],
  [`    let best = Infinity;
    for (let i = 0, k = 0; i < SEEDS; i++, k += 5) {
      const x = px - seed[k], y = py - seed[k + 1], z = pz - seed[k + 2], d = Math.sqrt(x * x + y * y + z * z) - seed[k + 3];
      score[i] = d;
      if (d < best) best = d;
    }
    distance = Infinity;`, `    // The surface is at least \`score - slack\` from p along a stretch, and somewhere at most \`most\`.
    let most = Infinity;
    for (let i = 0, k = 0; i < SEEDS; i++, k += 5) {
      const x = px - seed[k], y = py - seed[k + 1], z = pz - seed[k + 2], d = Math.sqrt(x * x + y * y + z * z);
      score[i] = d - seed[k + 3];
      if (d - seed[k + 4] < most) most = d - seed[k + 4];
    }
    distance = Infinity;
    let inside = false;`],
  [`      // Another stretch of a bent body may be closer than it seems, by as much as its oval is flat.
      if (score[i] > best + seed[5 * i + 3] - seed[5 * i + 4] + 0.1 * spacing) continue;
      if ((i > 0 && score[i - 1] < score[i]) || (i + 1 < SEEDS && score[i + 1] <= score[i])) continue;
      if (!descend(px, py, pz, (i + 0.5) / SEEDS)) continue;
      const d = Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2);
      if (d >= distance) continue;
      distance = d;`, `      if (score[i] - slack[i] > most || score[i] - slack[i] > distance || !leads(i)) continue;
      if (!descend(px, py, pz, (i + 0.5) / SEEDS)) continue;
      const d = Math.sqrt((px - X) ** 2 + (py - Y) ** 2 + (pz - Z) ** 2), within = (px - X) * nx + (py - Y) * ny + (pz - Z) * nz < 0;
      // Inside one stretch is inside the body, however close the outside of another one is.
      if (within === inside ? d >= distance : inside) continue;
      inside = within;
      distance = d;`],
  [`    address(p) {`, `    elsewhere(p, within) {
      find(p);
      const x = X, y = Y, z = Z, a = nx, b = ny, c = nz, d = distance, f = phi, v = place;
      let least = Infinity;
      for (let i = 0; i < SEEDS; i++) {
        const low = score[i] - slack[i];
        if (!(low < within && low < least) || !leads(i)) continue;
        if (!descend(p[0], p[1], p[2], (i + 0.5) / SEEDS)) { least = low; continue; }
        // A search that ends in the closest point has found nothing else.
        if (Math.abs(X - x) + Math.abs(Y - y) + Math.abs(Z - z) > 1e-3) least = Math.min(least, (p[0] - X) * nx + (p[1] - Y) * ny + (p[2] - Z) * nz);
      }
      X = x; Y = y; Z = z; nx = a; ny = b; nz = c; distance = d; phi = f; place = v;
      return least < within ? least : Infinity;
    },
    address(p) {`],
  [`import { cross, dist, dot, len, mul, unit }`, `import { angle, cross, dist, dot, len, mul, unit }`],
]);

edit('spec.ts', [
  [`  if (!Number.isInteger(sampling.across / 2)) read.refuse('out-of-range', 'sampling.across must be an even whole number.', { observed: sampling.across, unit: 'count' });`,
    `  // Each half of the blade takes its columns from SECTION_STEPS steps, so 10 would fall between them.
  if (!Number.isInteger(sampling.across / 2) || SECTION_STEPS % (sampling.across / 2)) read.refuse('out-of-range', 'sampling.across must be 2, 4, 6, 8 or 12.', { observed: sampling.across, unit: 'count' });`],
  [`import { Reader, type Range } from '../../carriers/input.ts';`, `import { Reader, type Range } from '../../carriers/input.ts';
import { SECTION_STEPS } from './blade.ts';`],
]);

edit('measure.ts', [
  [` * station, and \`sign\` the way out from the support.
 */`, ` * station, and \`sign\` the way out from the support. The room is looked at in every third step of the
 * section, as in the study; \`fine\` looks at every step, for supports thinner than that.
 */`],
  [`spineRoom: Float64Array, sign: 1 | -1): {`, `spineRoom: Float64Array, sign: 1 | -1, fine: boolean): {`],
  [`maxTurn = response.maxLift * DEG;`, `maxTurn = response.maxLift * DEG, step = fine ? 1 : 3;`],
  [`for (let k = 3; k <= SECTION_STEPS; k += 3) {
          const x`, `for (let k = step; k <= SECTION_STEPS; k += step) {
          const x`],
  [`  perPoint: Float64Array;
`, `  perPoint: Float64Array;
  /** What each face point's distance is known to be at least, also where it was not measured. */
  atLeast: Float64Array;
`],
  [`  const perPoint = new Float64Array(2 * sheet).fill(NaN);
`, `  const perPoint = new Float64Array(2 * sheet).fill(NaN), atLeast = new Float64Array(2 * sheet).fill(-Infinity);
`],
  [`    if (c - reach > CLOSE) { min = Math.min(min, c - reach); continue; }`, `    if (c - reach > CLOSE) {
      min = Math.min(min, c - reach);
      for (let g = 0; g < 2; g++) atLeast.fill(c - reach, g * sheet + i * row, g * sheet + (i + 1) * row);
      continue;
    }`],
  [`{ min = Math.min(min, least); continue; }`, `{ min = Math.min(min, least); atLeast[v] = least; continue; }`],
  [`      perPoint[v] = d;
`, `      perPoint[v] = d;
      atLeast[v] = d;
`],
  [`return { perPoint, min,`, `return { perPoint, atLeast, min,`],
]);
