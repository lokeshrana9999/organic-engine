// The local budget against the simple rival (constant clearance = 0.06 + height, relief put on afterwards), closed default bud.
// node rival.ts <kind>
import { B, all, build, cross, mesh, radius, ridges, studyVeins, verdict } from './kit.ts';
const d = (): any => B.defaultRequest(), r0 = radius((build(d(), { opening: 0 }) as any).mesh.positions, (B.makeBud(d()) as any).receptacle.vertex);
const kinds: Record<string, [any, string]> = { lengthwise: [ridges(9, 0), 'back'], slanted: [ridges(14, 0.5), 'back'], front: [ridges(12, 0.8), 'front'], frontveins: [studyVeins(), 'front'], low: [ridges(12, 0.8, 4, 0.1), 'back'] };
const [t, chart] = kinds[process.argv[2]];
for (const a of [0.1, 0.2, 0.3, 0.44]) {
  const L = all(d(), chart, t, a), q = d(); q.clearance = Math.min(0.5, 0.06 + a);
  const out: any = { kind: process.argv[2], a };
  for (const [name, bud] of [['local', B.makeBud(d(), L)], ['constant', B.makeBud(q)]] as any) {
    const p = bud.pose(0), c = cross(mesh(p, L, 80, 150), 0.1);
    let k: any; try { k = verdict(p, L, 0.45); } catch { k = { valid: 'no mesh' }; }
    out[name] = `${p.status} [${[...new Set(p.issues.map((i: any) => i.code))]}] growth ${(100 * (radius(p.solution.positions, bud.receptacle.vertex) / r0 - 1)).toFixed(1)}% crossings ${c.count} gap ${c.gap.toFixed(3)} checker ${k.valid} ${k.failed ?? ''}`;
  }
  console.log(JSON.stringify(out));
}
