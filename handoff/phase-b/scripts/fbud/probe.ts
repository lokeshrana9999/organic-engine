// node probe.ts <case,...> [mesh edge or 0] : growth, passes, tightest measured gap, time; and the mesh's own gap
import { B, bumps, cross, layer, mesh, ownVeins, partsOf, radius, studyVeins, plateau, verdict } from '../vbud/lib.ts';
import { randomRequest } from '../vbud/random.ts';
const d = () => B.defaultRequest(), all = (q: any, t: any, a = 0.45, c = 'back') => partsOf(q).map((p) => layer(p, c, t, a));
const field = (name: string): [any, any[]] => {
  if (name.startsWith('random')) { const q = randomRequest(+name.slice(6)); return [q, all(q, studyVeins())]; }
  if (name.startsWith('bumps')) return [d(), partsOf(d()).map((_, i) => layer(partsOf(d())[i], 'back', bumps(100 * +name.slice(5) + i), 0.45))];
  switch (name) {
    case 'study': return [d(), all(d(), studyVeins())];
    case 'own': return [d(), all(d(), ownVeins())];
    case 'dense': return [d(), all(d(), ownVeins(12, 1, 0.012, 0.2))];
    case 'both': return [d(), [...all(d(), studyVeins(), 0.3), ...all(d(), studyVeins(), 0.3, 'front')]];
    case 'plateau': return [d(), all(d(), plateau())];
  }
  throw name;
};
const cache = new Map<string, any>();
for (const item of process.argv[2].split(',')) {
  const [name, os = '0'] = item.split('@'), o = +os;
  if (!cache.has(name)) { const [q, L] = field(name); cache.set(name, { q, L, bud: B.makeBud(q, L), bare: B.makeBud(q) }); }
  const { L, bud, bare } = cache.get(name), t0 = performance.now(), p = bud.pose(o), ms = performance.now() - t0, n = bud.receptacle.vertex, r0 = radius(bare.pose(o).solution.positions, n);
  const c = +(process.argv[3] ?? 1) ? cross(mesh(p, L, 100, 180), 0.1) : { count: -1, gap: NaN, names: [] };
  console.log(item, p.status, p.issues.map((i: any) => `${i.code}:${i.parts.join('+')}:${i.observed?.toFixed(4)}`).join(' '), 'growth', (100 * (radius(p.solution.positions, n) / r0 - 1)).toFixed(2), 'passes', p.solution.fit.passes, 'ms', Math.round(ms), 'mesh', c.count, c.gap.toFixed(4), c.names.join(' '));
}
