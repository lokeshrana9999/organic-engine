// Exact, checked replacements in the bud solver.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'E:/projects/personal/engine/src/solvers/bud/';
function edit(file, pairs) {
  let s = readFileSync(dir + file, 'utf8');
  for (const [a, b] of pairs) {
    if (s.split(a).length !== 2) throw new Error(`${file}: ${s.split(a).length - 1} times: ${a}`);
    s = s.replace(a, () => b);
  }
  writeFileSync(dir + file, s);
}
edit('types.ts', [
  [`  tMax: number;\n  profileError`, `  tMax: number;
  /** Gap the finished faces have to keep. \`clearance\`, on which the spacing is built, is wider when relief gets the same room everywhere. */
  asked: number;
  profileError`],
  [`  passes: number;
  converged: boolean;
}`, `  passes: number;
  converged: boolean;
  /** The displacement passed its budget, so the fit was given up there and the pose is unfinished. */
  stopped: boolean;
}`],
]);
edit('field.ts', [[`    tMax,\n`, `    tMax, asked: c,\n`]]);
edit('clearance.ts', [
  [`export function buildSkin(rg: Ring, p: Petal, bounds: FaceBounds | null): Skin {`, `/** \`known\`: a skin of the same petal at another spacing. The bounds belong to the flat pattern, so they carry over. */
export function buildSkin(rg: Ring, p: Petal, bounds: FaceBounds | null, known?: Skin): Skin {`],
  [`  const front = bounds && face('front'), back = bounds && face('back'), rim = bounds?.rim ?? 0;`, `  const front = known ? known.front : bounds && face('front'), back = known ? known.back : bounds && face('back'), rim = known?.rim ?? bounds?.rim ?? 0;`],
]);
edit('fit.ts', [
  [`const GAP_PASSES = 12;       // further passes a ring may take for gaps that only measuring finds`, `const GAP_PASSES = 12;       // further passes a ring may take for gaps that only measuring finds`],
  [`  for (const t of tightPlaces(rg, inner, rg.clearance - GAP_TOL)) {
    const short = rg.clearance - t.gap,`, `  for (const t of tightPlaces(rg, inner, rg.asked - GAP_TOL)) {
    const short = rg.asked - t.gap,`],
  [`expected: rg.clearance, observed: t.gap,`, `expected: rg.asked, observed: t.gap,`],
  [`/** Start from demands found by an earlier exact check. */`, `/** The node of a ring that its neighbours pushed furthest from where its petal would lie alone. */
export function furthest(rg: Ring): { amount: number; at: number } {
  const most = { amount: 0, at: 0 };
  for (let q = 0; q < rg.h.length; q++) {
    const d = Math.abs(rg.h[q] - rg.S[q] - rg.alone[q]);
    if (d > most.amount) { most.amount = d; most.at = q; }
  }
  return most;
}

/** Start from demands found by an earlier exact check. */`],
  [`  const { enabled, iterations } = request.fit;
  const found: Found = { core: { amount: 0 }, left: { amount: 0 }, passes: 0, converged: true };`, `  const { enabled, iterations, maxOffset } = request.fit;
  const found: Found = { core: { amount: 0 }, left: { amount: 0 }, passes: 0, converged: true, stopped: false };
  // Dense relief can make the spacing chase itself: more of it steepens the petals, and steeper petals
  // come closer. Nothing shrinks again, so past the budget the answer is known. Bare buds go on as the prototype does.
  const spent = (rg: Ring): boolean => rg.skins !== null && furthest(rg).amount > maxOffset;`],
  [`    if (enabled) coreDemand(rg, rg.row2, found);`, `    // Once given up, the rings that are left are only laid out, so that there is something to look at.
    const fitted = enabled && !found.stopped;
    if (fitted) coreDemand(rg, rg.row2, found);`],
  [`    if (!enabled) { if (rg.skins) gapDemand(rg, inner, true); continue; }`, `    if (!fitted) { if (rg.skins && !enabled) gapDemand(rg, inner, true); continue; }`],
  [`      generateRing(rg);
      heightRange(rg);
      found.passes++;
    }
    if (!done) {`, `      generateRing(rg);
      heightRange(rg);
      found.passes++;
      if (spent(rg)) { found.stopped = true; break; }
    }
    if (found.stopped) continue;
    if (!done) {`],
]);
