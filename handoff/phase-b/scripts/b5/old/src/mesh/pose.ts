// Another pose of a part, on the same triangles. Every vertex is looked up again by its address and
// keeps its relief. Motion can only be certified between meshes that share their triangles, and a
// carrier may cut a differently bent shape into different ones.
import { NO_CHART, type Carrier, type Issue, type Mesh } from '../contract/types.ts';
import { mad } from '../math/vec.ts';
import type { MeshResult } from './assemble.ts';
import { bendTowards, foldedRelief } from './relief.ts';

/** A new mesh with the carrier's part in the carrier's pose; the other parts and the input are not touched. */
export function repose(mesh: Mesh, carrier: Carrier): MeshResult {
  const part = mesh.parts.findIndex((p) => p.name === carrier.part), name = carrier.part;
  const refuse = (code: string, message: string, hint?: string): MeshResult =>
    ({ status: 'invalid-input', issues: [{ code, message, parts: [name], ...(hint ? { hint } : {}) }] });
  if (part < 0) return refuse('unknown-part', `There is no part '${name}' in this mesh.`);
  const charts = mesh.parts[part].charts.map((c) => c.id);
  if (charts.join('\n') !== carrier.charts.map((c) => c.id).join('\n')) return refuse('wrong-part', `The shape given for '${name}' has other charts than the mesh.`);

  // A point shared with another part, or without an address, is not this carrier's to move.
  const owner = new Map<number, number>();
  for (let i = 0; i < mesh.indices.length; i++) {
    const v = mesh.indices[i], t = mesh.trianglePart[(i - (i % 3)) / 3], id = mesh.pointId[v], known = owner.get(id) ?? t;
    if ((t === part || known === part) && (t !== known || mesh.vertexPart[v] !== t || mesh.vertexChart[v] === NO_CHART)) {
      return refuse('joined-part', `'${name}' is joined to another part, so it cannot be moved alone.`, 'Pose the parts first, then join them.');
    }
    owner.set(id, known);
  }

  const positions = mesh.positions.slice(), surfaceNormals = mesh.surfaceNormals.slice(), bend = mesh.bend.slice();
  const first = new Map<number, number>();
  let worst: Issue | undefined;
  for (let i = 0; i < mesh.pointId.length; i++) {
    if (mesh.vertexPart[i] !== part) continue;
    const chart = charts[mesh.vertexChart[i]], u = mesh.uv[2 * i], v = mesh.uv[2 * i + 1];
    const s = carrier.evaluate(chart, u, v), same = first.get(mesh.pointId[i]);
    // Copies of one point take over its bytes, so rounding in two charts cannot open a crack.
    const p = same === undefined ? mad(s.point, s.normal, mesh.relief[i]) : positions.slice(3 * same, 3 * same + 3);
    if (same === undefined) first.set(mesh.pointId[i], i);
    for (let d = 0; d < 3; d++) {
      positions[3 * i + d] = p[d];
      surfaceNormals[3 * i + d] = s.normal[d];
    }
    bend[i] = bendTowards(mesh.relief[i], s.curvature);
    worst = foldedRelief(worst, name, chart, u, v, s.point, mesh.relief[i], bend[i]);
  }
  if (worst) return { status: 'infeasible', issues: [worst] };
  return { status: 'ok', mesh: { ...mesh, positions, surfaceNormals, bend }, issues: [] };
}
