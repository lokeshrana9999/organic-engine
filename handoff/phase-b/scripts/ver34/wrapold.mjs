// Verifier: honest leaves wrapped past half way round. Every leaf stays at most `d` into the branch, all round, and is otherwise sound.
import { ROOT, check, make, flatPart, brief, tube, shell } from './libold.mjs';
const core = await import(ROOT + 'vendor/study/leaf/core/index.js');
let n = 0, ok = 0; const msg = new Set();
const note = (what, r) => { n++; ok += r.valid ? 1 : 0; for (const i of r.items) for (const x of i.issues) msg.add(`${x.code}: ${x.message}`); console.log(`${what}: ${brief(r)}`); };
for (const wrap of [150, 170, 180, 190, 200, 210, 230, 250]) for (const sides of [128, 200]) {
  const s = core.build({ route: { wrap } }, {}); if (s.status !== 'ok') { console.log(wrap, s.status, s.issues.map((i) => i.code).join()); break; }
  const B = s.fixture.branch; note(`solved leaf wrap ${wrap}, branch of ${sides} sides`, check(make([flatPart('leaf', s.mesh), flatPart('branch', core.createBranch(B).mesh(60, sides))], [['leaf', 'branch']])));
}
for (const wrap of [120, 170, 190, 220, 260]) for (const [R, t, nu] of [[14, 0.3, 90], [6, 0.2, 60], [12, 0.05, 160]]) {
  const a = wrap * Math.PI / 180, d = 0.005, sag = R * (1 - Math.cos(a / nu / 2)), sides = 180;
  const branch = tube('branch', sides, 24, (u, v) => [R * Math.cos(2 * Math.PI * u), R * Math.sin(2 * Math.PI * u), 60 * v - 30], [0, 0, -30], [0, 0, 30]);
  note(`my leaf wrap ${wrap} R ${R} thick ${t} overlap ${d}`, check(make([shell('leaf', nu, 12, (u, v, s) => { const q = a * (u - 0.5), r = R + sag - d + s * t; return [r * Math.cos(q), r * Math.sin(q), 10 * (v - 0.5) + 0.37]; }), branch], [['leaf', 'branch']])));
}
console.log(`accepted ${ok} of ${n}`); console.log([...msg].join('\n'));
