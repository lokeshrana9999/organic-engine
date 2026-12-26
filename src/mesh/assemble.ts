// Puts part meshes side by side into one contract Mesh. Nothing is merged: parts that only touch
// share no vertices, and points stay welded only within their own part. Joining is another step.
import type { Issue, Mesh, Refusal } from '../contract/types.ts';

export type MeshResult = { status: 'ok'; mesh: Mesh; issues: Issue[] } | (Refusal & { mesh?: undefined });

const MAX_PARTS = 0xffff;

export function assemble(meshes: readonly Mesh[]): MeshResult {
  const parts = meshes.flatMap((m) => m.parts), issues: Issue[] = [], seen = new Set<string>();
  for (const p of parts) {
    if (seen.has(p.name)) issues.push({ code: 'duplicate-part', parts: [p.name], message: `Two parts are called '${p.name}'. Addresses need distinct names.` });
    seen.add(p.name);
  }
  if (!meshes.length) issues.push({ code: 'no-parts', parts: [], message: 'There is no part mesh to assemble.' });
  if (parts.length > MAX_PARTS) {
    issues.push({ code: 'too-many-parts', parts: [], message: `${parts.length} parts do not fit one mesh.`, observed: parts.length, limit: MAX_PARTS, unit: 'count' });
  }
  if (issues.length) return { status: 'invalid-input', issues };

  const vertices = meshes.reduce((n, m) => n + m.pointId.length, 0), corners = meshes.reduce((n, m) => n + m.indices.length, 0);
  const mesh: Mesh = {
    units: 'mm',
    parts,
    positions: new Float64Array(3 * vertices),
    indices: new Uint32Array(corners),
    trianglePart: new Uint16Array(corners / 3),
    vertexPart: new Uint16Array(vertices),
    vertexChart: new Uint16Array(vertices),
    uv: new Float64Array(2 * vertices),
    pointId: new Uint32Array(vertices),
    surfaceNormals: new Float64Array(3 * vertices),
    relief: new Float64Array(vertices),
    bend: new Float64Array(vertices),
  };
  let v = 0, c = 0, part = 0, point = 0;
  for (const m of meshes) {
    mesh.positions.set(m.positions, 3 * v);
    mesh.surfaceNormals.set(m.surfaceNormals, 3 * v);
    mesh.uv.set(m.uv, 2 * v);
    mesh.vertexChart.set(m.vertexChart, v);
    mesh.relief.set(m.relief, v);
    mesh.bend.set(m.bend, v);
    let highest = -1;
    for (let i = 0; i < m.pointId.length; i++) {
      mesh.vertexPart[v + i] = m.vertexPart[i] + part;
      mesh.pointId[v + i] = m.pointId[i] + point;
      if (m.pointId[i] > highest) highest = m.pointId[i];
    }
    for (let i = 0; i < m.indices.length; i++) mesh.indices[c + i] = m.indices[i] + v;
    for (let i = 0; i < m.trianglePart.length; i++) mesh.trianglePart[c / 3 + i] = m.trianglePart[i] + part;
    v += m.pointId.length;
    c += m.indices.length;
    part += m.parts.length;
    point += highest + 1;
  }
  return { status: 'ok', mesh, issues: [] };
}
