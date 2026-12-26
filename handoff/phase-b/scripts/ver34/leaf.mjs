// Verifier: leaf on a branch. The study's solved leaf at several settings, branch grown by planted amounts, plus my own analytic leaf.
import { ROOT, check, make, flatPart, brief, tube, shell } from './lib.mjs';
const core = await import(ROOT + 'vendor/study/leaf/core/index.js');
let rests = 0, all = 0, faults = 0, planted = 0;
for (const [wrap, radius, thickness, sides] of [[120, undefined, 0.6, 128], [60, undefined, 0.6, 128], [200, undefined, 0.6, 200], [120, 10, 0.4, 128], [90, 25, 0.8, 256], [150, 14, 0.3, 200]]) {
  const fixture = { ...(radius ? { branch: { radius } } : {}), blade: { thickness } };
  const s = core.build({ route: { wrap } }, fixture);
  if (!s.mesh) { console.log(`wrap ${wrap} r ${radius} t ${thickness}: solver ${s.status} ${s.issues.map((i) => i.code)}`); continue; }
  const B = s.fixture.branch, scene = (d) => make([flatPart('leaf', s.mesh), flatPart('branch', core.createBranch({ ...B, radius: B.radius + d }).mesh(60, sides))], [['leaf', 'branch']]);
  for (const d of [0, 0.01, 0.03, 0.05, 0.1]) {
    const r = check(scene(d)), line = brief(r);
    if (d === 0) { all++; rests += r.contacts[0].state === 'resting' && r.valid ? 1 : 0; }
    if (d === 0.05) { planted++; faults += r.contacts[0].state === 'fault' && !r.valid ? 1 : 0; }
    console.log(`study leaf (${s.status}) wrap ${wrap} radius ${B.radius} thick ${thickness} sides ${sides} pressed ${d}: ${line}`);
  }
}
// Mine: a leaf strip wrapped round a cylinder of radius R at height h over the true circle. Sampled branch lies inside its circle.
for (const [R, wrap, nu, sides, t] of [[8, 90, 40, 96, 0.3], [20, 140, 90, 240, 0.5], [3, 60, 20, 64, 0.1], [12, 200, 160, 301, 0.05]]) {
  const sag = (n, a) => R * (1 - Math.cos(a / n / 2)), a = (wrap * Math.PI) / 180;
  const branch = tube('branch', sides, 24, (u, v) => [R * Math.cos(2 * Math.PI * u), R * Math.sin(2 * Math.PI * u), 60 * v - 30], [0, 0, -30], [0, 0, 30]);
  for (const d of [-0.005, 0.01, 0.05, 0.12]) {
    // The lowest points of the leaf's inner side are its chord middles.
    const lift = sag(nu, a) - d, leaf = shell('leaf', nu, 12, (u, v, s) => { const q = a * (u - 0.5), r = R + lift + s * t; return [r * Math.cos(q), r * Math.sin(q), 10 * (v - 0.5) * (1 + 0.5 * Math.sin(3 * u)) + 0.37]; });
    const r = check(make([leaf, branch], [['leaf', 'branch']]));
    all += d === -0.005 || d === 0.01 ? 0 : 0; if (d === 0.05) { planted++; faults += r.valid ? 0 : 1; }
    console.log(`my leaf R ${R} wrap ${wrap} thick ${t}, planted overlap at most ${d}: ${brief(r)}`);
  }
}
console.log(`study leaves resting ${rests}/${all}; 0.05 mm planted refused ${faults}/${planted}`);
