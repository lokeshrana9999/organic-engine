// The control that must fail: a plain Manifold union, sharp where the parts meet. It keeps every
// address, so the crease is all that is wrong with it. Not a join method; those live in src/join.
import Module from 'manifold-3d';
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import type { JoinMethod, JoinPart } from '../../src/join/types.ts';

const solid = await Module();
solid.setup();

/** x, y, z, u, v, chart, bend, then the surface normal. */
const PROPS = 10;

function toSolid(part: JoinPart, id: number) {
  const m = part.mesh, n = m.pointId.length, props = new Float64Array(PROPS * n);
  const first = new Map<number, number>(), from: number[] = [], to: number[] = [];
  for (let i = 0; i < n; i++) {
    props.set([
      ...m.positions.subarray(3 * i, 3 * i + 3), m.uv[2 * i], m.uv[2 * i + 1], m.vertexChart[i], m.bend[i],
      ...m.surfaceNormals.subarray(3 * i, 3 * i + 3),
    ], PROPS * i);
    const home = first.get(m.pointId[i]);
    if (home === undefined) first.set(m.pointId[i], i);
    else { from.push(i); to.push(home); }
  }
  return new solid.Manifold(new solid.Mesh64({
    numProp: PROPS, vertProperties: props, triVerts: Uint32Array.from(m.indices),
    mergeFromVert: Uint32Array.from(from), mergeToVert: Uint32Array.from(to),
    runIndex: Uint32Array.from([0, m.indices.length]), runOriginalID: Uint32Array.from([id]),
  }));
}

/** `tidy` lets Manifold drop slivers up to that many mm thin, so that nothing but the crease is left to refuse. */
const union = (name: string, tidy = 0): JoinMethod => ({
  name,
  join({ a, b }) {
    const id = solid.Manifold.reserveIDs(2), sa = toSolid(a, id), sb = toSolid(b, id + 1), raw = sa.add(sb);
    const both = tidy ? raw.simplify(tidy) : raw, out = both.getMesh64();
    for (const s of new Set([sa, sb, raw, both])) s.delete();
    const n = out.vertProperties.length / PROPS, home = Uint32Array.from({ length: n }, (_, i) => i);
    out.mergeFromVert.forEach((v: number, i: number) => { home[v] = out.mergeToVert[i]; });
    const root = (v: number): number => { while (home[v] !== v) v = home[v]; return v; };

    const trianglePart = new Uint16Array(out.triVerts.length / 3), vertexPart = new Uint16Array(n);
    for (let r = 0; r < out.runOriginalID.length; r++) {
      const part = out.runOriginalID[r] === id ? 0 : 1;
      for (let c = out.runIndex[r]; c < out.runIndex[r + 1]; c++) {
        trianglePart[Math.floor(c / 3)] = part;
        vertexPart[out.triVerts[c]] = part;
      }
    }
    const mesh: Mesh = {
      units: 'mm', parts: [...a.mesh.parts, ...b.mesh.parts],
      positions: new Float64Array(3 * n), indices: Uint32Array.from(out.triVerts), trianglePart, vertexPart,
      vertexChart: new Uint16Array(n), uv: new Float64Array(2 * n), pointId: Uint32Array.from({ length: n }, (_, i) => root(i)),
      surfaceNormals: new Float64Array(3 * n), relief: new Float64Array(n), bend: new Float64Array(n),
    };
    for (let i = 0; i < n; i++) {
      const p = out.vertProperties.subarray(PROPS * i, PROPS * (i + 1)), l = Math.hypot(p[7], p[8], p[9]);
      const normal: Vec3 = [p[7] / l, p[8] / l, p[9] / l];
      // Merged corners must share their bytes exactly, or a hairline crack would open.
      mesh.positions.set(out.vertProperties.subarray(PROPS * root(i), PROPS * root(i) + 3), 3 * i);
      mesh.uv.set([Math.min(1, Math.max(0, p[3])), Math.min(1, Math.max(0, p[4]))], 2 * i);
      mesh.vertexChart[i] = Math.round(p[5]);
      mesh.bend[i] = p[6];
      mesh.surfaceNormals.set(normal, 3 * i);
    }
    return { status: 'ok', mesh, issues: [] };
  },
});

export const bareUnion = union('bare Manifold union');
export const tidyUnion = union('bare Manifold union without slivers', 1e-3);
