// Prints the solved stance table.
import * as b from '../src/core/body.js';
import * as p from '../src/core/pose.js';
import { defaultPose, STANCES } from '../src/core/recipe.js';
const f = (v) => v.map((x) => x.toFixed(1)).join();
console.log('S', b.spine.S.toFixed(2), 'top', f(b.skinPoint(b.CENTRE, 0)), 'under', f(b.skinPoint(b.CENTRE, Math.PI)), 'loopLeft', f(b.skinPoint(b.CENTRE - b.LOOP.reach, 0)), 'poleFront', f(b.skinPoint(b.CENTRE, -b.LOOP.theta)));
for (const k in STANCES) {
  const q = p.solvePose({ ...defaultPose(), ...STANCES[k] });
  console.log(k.padEnd(15), 'roll', q.roll.toFixed(2), 'shift', q.maxShift.toFixed(2), 'pads', f(q.pads.L), '|', f(q.pads.R), 'bridge', f(p.place(q, [b.CENTRE, 16.5, 0])), 'pivots', q.pivotSpacing.toFixed(3), 'reach', q.reach.L.toFixed(1), q.reach.R.toFixed(1), q.issues.map((i) => i.code).join());
}
