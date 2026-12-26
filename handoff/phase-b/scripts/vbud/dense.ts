// Do the crossings survive refinement? node dense.ts <case>
import { B, bumps, cross, layer, mesh, ownVeins, partsOf, studyVeins, verdict } from './lib.ts';
import { randomRequest } from './random.ts';
const d = () => B.defaultRequest(), all = (q: any, t: any) => partsOf(q).map((p) => layer(p, 'back', t, 0.45));
const cases: Record<string, () => [any, any[], number]> = {
  study: () => [d(), all(d(), studyVeins()), 0], study90: () => [d(), all(d(), studyVeins()), 0.9],
  own: () => [d(), all(d(), ownVeins()), 0],
  dense: () => [d(), all(d(), ownVeins(12, 1, 0.012, 0.2)), 0],
  random13: () => { const q = randomRequest(13); return [q, all(q, studyVeins()), 0]; },
  random14: () => { const q = randomRequest(14); return [q, all(q, studyVeins()), 0]; },
  bumps3: () => [d(), partsOf(d()).map((p, i) => layer(p, 'back', bumps(300 + i), 0.45)), 0.3],
};
const name = process.argv[2], [q, L, o] = cases[name](), bud: any = B.makeBud(q, L), pose = bud.pose(o);
const bare: any = (B.makeBud(q) as any).pose(o);
console.log(name, 'opening', o, 'solver', pose.status, 'bare: own mesh', cross(mesh(bare, [], 120, 220), 0.1).count, 'gap', cross(mesh(bare, [], 120, 220), 0.1).gap.toFixed(4), 'checker', verdict(bare, [], 0.6).valid);
for (const e of [0.9, 0.6, 0.45, 0.3, 0.22]) { try { const v = verdict(pose, L, e); console.log(name, 'project mesh, edge', e, v.valid, v.pairs, v.failed.join(' ')); } catch (x) { console.log(name, 'edge', e, String(x).slice(0, 120)); } }
for (const [a, b] of [[60, 110], [120, 220], [200, 400]]) { const c = cross(mesh(pose, L, a, b), 0.1); console.log(name, 'own mesh', a, b, 'crossings', c.count, 'gap', c.gap.toFixed(4), c.names.map((n) => n.replace(/\d+/g, (x, i) => (i > n.indexOf(':') ? x : pose.carriers[+x].part))).join(' '), c.at.map((x) => x.toFixed(2)).join(',')); }
