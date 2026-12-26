// node marks.ts <field: study|own> <shard> <of> : 21 openings, 0.45 mm on every outer face
import { B, build, cross, layer, mesh, ownVeins, partsOf, radius, receptacle, studyVeins, verdict } from './lib.ts';
const [field, s, of] = [process.argv[2], +process.argv[3], +process.argv[4]];
const q = B.defaultRequest(), t = field === 'study' ? studyVeins() : ownVeins(), layers = partsOf(q).map((p) => layer(p, 'back', t, 0.45));
const bud: any = B.makeBud(q, layers);
for (let i = s; i <= 20; i += of) {
  const o = i / 20, pose = bud.pose(o), v = build(q, { opening: o }) as any, bareBud: any = B.makeBud(q), bare = bareBud.pose(o);
  const n = bud.receptacle.vertex, m = mesh(pose, layers), m0 = mesh(bare, []), c = cross(m, 0.1), k = verdict(pose, layers, 0.6);
  const r0 = radius(v.mesh.positions, n), r1 = radius(pose.solution.positions, n), a0 = radius(m0.P), a1 = radius(m.P);
  console.log(JSON.stringify({ field, o, status: pose.status, cross: c.count, gap: +c.gap.toFixed(4), base: receptacle(bud, pose, m), checker: k.valid, pairs: k.pairs, failed: k.failed, r0: +r0.toFixed(4), r1: +r1.toFixed(4), growth: +(100 * (r1 / r0 - 1)).toFixed(2), withRelief: +(100 * (a1 / a0 - 1)).toFixed(2) }));
}
