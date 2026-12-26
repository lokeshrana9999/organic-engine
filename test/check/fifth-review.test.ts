// What the fifth review of the checker found: creases that passed because a patch took them for curvature. The meshes are
// its own, from random surfaces of revolution with a crease of known angle along the seam.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { NO_CHART, type CheckSubject } from '../../src/contract/types.ts';
import { item } from './shapes.ts';

/** `crease` is the sharpest place in degrees, by the exact shape and by the triangles, whichever is less. */
interface Found { what: string; crease: number; radius: number; positions: number[]; triangles: number[]; parts: number[]; blended?: number[] }
const FOUND = JSON.parse(readFileSync(new URL('./fifth-review.json', import.meta.url), 'utf8')) as Found[];

function subjectOf(f: Found): CheckSubject {
  const n = f.positions.length / 3, vertexPart = new Uint16Array(n), vertexChart = new Uint16Array(n), normals = new Float64Array(3 * n);
  f.triangles.forEach((v, i) => { vertexPart[v] = Math.max(vertexPart[v], f.parts[Math.floor(i / 3)]); });
  for (const v of f.blended ?? []) vertexChart[v] = NO_CHART;
  for (let t = 0; t < f.triangles.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => f.positions.slice(3 * f.triangles[t + k], 3 * f.triangles[t + k] + 3)), u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
    const area = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) normals[3 * f.triangles[t + k] + d] += area[d];
  }
  for (let v = 0; v < n; v++) { const l = Math.hypot(normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]); for (let d = 0; d < 3; d++) normals[3 * v + d] /= l; }
  const charts = [{ id: 'side', periodic: [false, false] as const, restSize: [1, 1] as const }];
  return {
    mesh: {
      units: 'mm', parts: ['a', 'b'].map((name) => ({ name, kind: 'tube' as const, charts, closed: true })), positions: Float64Array.from(f.positions), indices: Uint32Array.from(f.triangles),
      trianglePart: Uint16Array.from(f.parts), vertexPart, vertexChart, uv: new Float64Array(2 * n), pointId: Uint32Array.from({ length: n }, (_, i) => i), surfaceNormals: normals, relief: new Float64Array(n), bend: new Float64Array(n),
    },
    contacts: [], joins: [{ a: 'a', b: 'b', radius: f.radius }],
  };
}

for (const [i, f] of FOUND.entries()) test(`crease ${i + 1} of ${f.crease} degrees, ${f.what}, does not pass`, () => {
  const r = check(subjectOf(f));
  assert.ok(['fail', 'unresolved'].includes(item(r, 'join').outcome), JSON.stringify(item(r, 'join')));
  for (const other of r.items) if (other.name !== 'join') assert.ok(['pass', 'skipped'].includes(other.outcome), other.name);
});
