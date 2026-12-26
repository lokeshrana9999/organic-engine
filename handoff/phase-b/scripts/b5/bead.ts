// Where the beading on the side veins comes from: one open petal, drawn at several edges, with the vein table read
// between its values in straight lines (as now) and with a smooth curve.
import { applyRelief } from 'file:///E:/projects/personal/engine/src/mesh/index.ts';
import { savePng } from 'file:///E:/projects/personal/engine/tools/render.ts';
import { veins } from 'file:///E:/projects/personal/engine/test/solvers/bud/veins.ts';
import { B } from './kit.ts';
const c = (B.makeBud(B.defaultRequest()) as any).pose(1).carriers[0], layer = veins(c.part, 0.45);
const mid = c.evaluate('back', 0.35, 0.5), n = mid.normal;
for (const e of process.argv.slice(2).map(Number)) {
  const m: any = c.tessellate(e), r: any = applyRelief(m, layer, c);
  console.log(e, r.status, m.indices.length / 3);
  // Only the triangles near the middle of the petal, so the picture is a close-up.
  const keep: number[] = [];
  for (let t = 0; t < m.indices.length / 3; t++) { const v = m.indices[3 * t]; if (m.vertexChart[v] === 1 && Math.abs(m.uv[2 * v] - 0.3) < 0.2 && Math.abs(m.uv[2 * v + 1] - 0.5) < 0.12) keep.push(t); }
  const mesh = { ...r.mesh, indices: Uint32Array.from(keep.flatMap((t) => [0, 1, 2].map((k) => m.indices[3 * t + k]))), trianglePart: Uint16Array.from(keep, () => 0) };
  savePng(`bead-${e}.png`, mesh, { from: [n[0] + 0.3, n[1] + 0.3, n[2]], light: 'key', tint: 'plain', samples: 2 } as any);
}
