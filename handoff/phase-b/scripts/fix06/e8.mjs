import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
edit('measure.ts', [
  [`      for (let k = 0; k < 16; k++) {
        const m = (lo + hi) / 2;
        if (clears(sign * m)) hi = m; else lo = m;
      }
`, `      const low = lo, high = hi, halve = (answer: (m: number) => boolean): void => {
        lo = low;
        hi = high;
        for (let k = 0; k < HALVINGS; k++) {
          const m = (lo + hi) / 2;
          if (answer(m)) hi = m; else lo = m;
        }
      };
      // One step of the section decides nearly every halving. Where its room runs out is found in a few
      // steps, and answers all halvings that are not right beside it. Both ends are then looked at in full.
      const { root, error } = crossing((lift) => roomAt(failed, lift) - need, low, high);
      halve((m) => (Math.abs(m - root) > error ? m > root : clears(sign * m)));
      if (!(clears(sign * hi) && (lo === low || !clears(sign * lo)))) halve((m) => clears(sign * m));
`],
  [`      if (clears(0)) continue;
`, `      const roomAt = (k: number, lift: number): number => {
        fillSection(half, cup, curl, sign * lift, buf);
        const x = side * buf.x[k], z = buf.z[k];
        return on.clearance([P[0] + x * B[0] + z * N[0], P[1] + x * B[1] + z * N[1], P[2] + x * B[2] + z * N[2]]);
      };
      if (clears(0)) continue;
`],
  [`/**
 * Two responses of each margin`, `/** Halvings that a margin's lift is found by. As many as in the study, so that round branches give its answers. */
const HALVINGS = 16;

/** Where f rises through zero between a and b, and how far off that may be. No error bound when it does not settle. */
function crossing(f: (x: number) => number, a: number, b: number): { root: number; error: number } {
  let fa = f(a), fb = f(b), last = Infinity;
  if (!(fa < 0 && fb > 0)) return { root: b, error: Infinity };
  for (let i = 0; i < 12; i++) {
    const x = (a * fb - b * fa) / (fb - fa), y = f(x);
    if (Math.abs(x - last) < 1e-9 * b) return { root: x, error: 1e-7 * b };
    last = x;
    // The end that stays put counts for half, or it would hold the search back.
    if (y > 0) { b = x; fb = y; fa /= 2; } else { a = x; fa = y; fb /= 2; }
  }
  return { root: b, error: Infinity };
}

/**
 * Two responses of each margin`],
]);
