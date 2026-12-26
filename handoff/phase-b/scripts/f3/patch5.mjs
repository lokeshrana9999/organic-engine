import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/measure.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap(`      const clears = (lift: number): boolean => {`, `      /** Room of step k at a lift, less what it needs. */
      const spare = (lift: number, k: number): number => {
        fillSection(half, cup, curl, lift, buf);
        const x = side * buf.x[k], z = buf.z[k];
        return on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]) - (k % 3 ? need - leaf.limits.penetration / 2 : need);
      };
      const clears = (lift: number): boolean => {`);
swap(`      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (clears(sign * m)) hi = m; else lo = m;
      }
`, `      // The answer is the one that 16 halvings give, as in the study. Most of them need no look: a few steps
      // along the room of the place that hits find a narrow range, below which the margin hits and above which it clears.
      let under = lo, over = hi;
      const narrow = (hi - lo) / 2 ** 18;
      for (let n = 0, k = failed, a = lo, fa = spare(sign * lo, k), b = hi, fb = spare(sign * hi, k); n < SECANTS && over - under > 2 * narrow; n++) {
        const root = b - (fb * (b - a)) / (fb - fa), m = root + (n % 2 ? -narrow : narrow) / 2;
        // Off the range, or no slope to follow: leave the rest to halving.
        if (!(m > under && m < over)) break;
        if (clears(sign * m)) over = m;
        else {
          under = m;
          if (k !== failed) { k = failed; b = over; fb = spare(sign * over, k); }
        }
        a = b; fa = fb; b = m; fb = spare(sign * m, k);
      }
      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (m >= over || (m > under && clears(sign * m))) hi = m; else lo = m;
      }
`);
swap(`/** Allowance when one clearance is judged`, `/** Steps along the room of one place, before halving takes over. */
const SECANTS = 6;
/** Allowance when one clearance is judged`);
writeFileSync(file, t);
