import { straight } from '../v06c/lib.ts';
import { carrierObstacle, makeLeaf } from 'file:///E:/projects/personal/engine/src/solvers/leaf/index.ts';
import { leastFacing } from 'file:///E:/projects/personal/engine/src/mesh/facing.ts';
const on = carrierObstacle(straight(19, 1.8, 35, 'back').carrier);
for (const [length, wrap] of [[330, 0], [330, 0.001], [330, 0.01], [330, 0.1], [330, 1], [330, 5], [200, 0], [260, 0]]) {
  const m: any = makeLeaf({ part: 'leaf', blade: { length, maxWidth: 26 }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] }, route: { wrap } } as any, on), c = m.carrier ?? m.rejected;
  const out: any[] = [];
  for (const e of [4, 2, 1, 0.7, 0.5, 0.35, 0.25]) { try { c.tessellate(e); out.push(e); } catch (x: any) { out.push('no ' + e); } }
  console.log(length, wrap, m.status, 'contact', m.readings?.contact.start, m.readings?.contact.end, 'marks', c.marks, 'meshes at', out.join(' '));
  if (wrap === 0) {
    const mesh = c.mesh(0.5, Math.PI / 4), p = mesh.positions, q = mesh.surfaceNormals, bad: any = {}; let n = 0;
    console.log('  least facing', leastFacing(mesh));
    for (let t = 0; t < mesh.indices.length && n < 6; t += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => mesh.indices[t + k]), P = (i: number) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]], U = P(b).map((x, k) => x - P(a)[k]), V = P(d).map((x, k) => x - P(a)[k]);
      const x = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], s = Math.hypot(...x);
      const f = Math.min(...[a, b, d].map((i) => (x[0] * q[3 * i] + x[1] * q[3 * i + 1] + x[2] * q[3 * i + 2]) / s));
      if (!(s > 0) || f < 0.2) { n++; console.log('  bad', f, 'area', s, 'chart', mesh.vertexChart[a], [a, b, d].map((i) => [mesh.vertexUV[2 * i], mesh.vertexUV[2 * i + 1]].join(',')).join(' | ')); }
    }
  }
}
