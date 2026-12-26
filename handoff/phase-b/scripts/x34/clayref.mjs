// Splits what turns a clay mesh into a subject out of claySubject, so that the sweep can use it as well.
import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/library/clay.ts';
let s = readFileSync(f, 'utf8');
for (const [a, b] of [
 ["import type { CheckSubject, Mesh } from", "import type { CheckSubject, Mesh, MeshPart } from"],
 ["export function clayStroke(strength: number): { positions: Float64Array; rest: Float64Array; restNormals: Float64Array; height: Float64Array; indices: Uint32Array; status: string } {", "export interface ClayMesh { positions: Float64Array; rest: Float64Array; restNormals: Float64Array; height: Float64Array; indices: Uint32Array; faceComponent: ArrayLike<number> }\n\nexport function clayStroke(strength: number): ClayMesh & { status: string } {"],
 ["function bendTowardsRelief(w: ReturnType<typeof clayStroke>)", "function bendTowardsRelief(w: ClayMesh)"],
 ["  const bend = bendTowardsRelief(w);\n  const mesh: Mesh = {\n    units: 'mm',\n    parts: [{ name: 'sleeve', kind: 'tube', closed: false, charts: [{ id: 'side', periodic: [true, false], restSize: [2 * Math.PI * 0.6 * MM, (hi - lo) * MM] }] }],",
  "  return clayParts(w, uv, [{ name: 'sleeve', kind: 'tube', closed: false, charts: [{ id: 'side', periodic: [true, false], restSize: [2 * Math.PI * 0.6 * MM, (hi - lo) * MM] }] }]);\n}\n\n/** A clay mesh with an address for every vertex, one part per connected piece of the scene. */\nexport function clayParts(w: ClayMesh, uv: Float64Array, parts: MeshPart[]): CheckSubject {\n  const n = w.height.length, bend = bendTowardsRelief(w), trianglePart = Uint16Array.from(w.faceComponent), vertexPart = new Uint16Array(n);\n  w.indices.forEach((v, i) => { vertexPart[v] = trianglePart[Math.floor(i / 3)]; });\n  const mesh: Mesh = {\n    units: 'mm',\n    parts,"],
 ["    trianglePart: new Uint16Array(w.indices.length / 3),\n    vertexPart: new Uint16Array(n),", "    trianglePart,\n    vertexPart,"],
]) { if (s.split(a).length !== 2) throw new Error(s.split(a).length + a.slice(0, 90)); s = s.replace(a, () => b); }
writeFileSync(f, s);
