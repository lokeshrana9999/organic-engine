// The clay prototype accepted grooves that push a sleeve's wall through itself. This rebuilds those
// strokes from the vendored solver, as Engine-Study/experiments/probes/clay-selfcross.mjs did, and
// converts the result to the contract mesh. The vendored code only makes the shape; it judges nothing.

import { readFileSync } from 'node:fs';
import type { CheckSubject, Mesh, PartInfo } from '../../src/contract/types.ts';
import * as clay from '../../vendor/study/clay/core/index.js';

// The vendored files carry no types.
const solver = clay as any;
const file = new URL('../../vendor/study/clay/fixtures/transfer-sleeve.json', import.meta.url);

/** The fixture has no unit of its own; 10 mm per design unit makes the sleeve about 12 mm across. */
const MM = 10;

export interface ClayMesh { positions: Float64Array; rest: Float64Array; restNormals: Float64Array; height: Float64Array; indices: Uint32Array; faceComponent: ArrayLike<number> }

export function clayStroke(strength: number): ClayMesh & { status: string } {
  const fixture = JSON.parse(readFileSync(file, 'utf8'));
  const ys: number[] = fixture.vertices.map((v: number[]) => v[1]), middle = (Math.min(...ys) + Math.max(...ys)) / 2;
  // The probe aims at the face nearest half height; ties keep file order.
  const away = (f: number[]) => Math.abs(f.reduce((s, v) => s + fixture.vertices[v][1], 0) / f.length - middle);
  const target = fixture.faces.map((f: number[], i: number) => [i, away(f)]).sort((a: number[], b: number[]) => a[1] - b[1])[0][0];
  const quads = solver.importFixture(fixture).topology.quadId;
  const q = quads ? Array.from(quads as ArrayLike<number>).indexOf(target) : -1;
  const r = solver.build({
    ...solver.defaultRequest(fixture), budget: { triangles: 40_000 },
    strokes: [{ id: 'g', kind: 'groove', radius: 0.45, strength, falloff: 0.9, spacing: 0.1, points: [{ face: q >= 0 ? q : target, bary: [0.33, 0.33, 0.34] }] }],
  }, fixture);
  return { ...r.meshes.work, status: r.status };
}

/** Largest curvature at each vertex bending towards the side its relief goes to, from the rest surface. */
function bendTowardsRelief(w: ClayMesh): Float64Array {
  const out = new Float64Array(w.height.length), { rest: P, restNormals: N, indices: I } = w;
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) for (const [a, b] of [[I[t + k], I[t + ((k + 1) % 3)]], [I[t + ((k + 1) % 3)], I[t + k]]]) {
    let turn = 0, step = 0;
    for (let c = 0; c < 3; c++) { const d = P[3 * b + c] - P[3 * a + c]; turn += d * (N[3 * b + c] - N[3 * a + c]); step += d * d; }
    // Normals that spread apart mean the surface bends away from them, so towards a groove.
    const towards = -Math.sign(w.height[a]) * (turn / step);
    if (towards > out[a]) out[a] = towards;
  }
  return out;
}

export function claySubject(strength: number): CheckSubject {
  const w = clayStroke(strength), n = w.height.length, uv = new Float64Array(2 * n);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, w.rest[3 * i + 1]); hi = Math.max(hi, w.rest[3 * i + 1]); }
  // The solver addresses points by coarse face, which the contract cannot express, so the sleeve gets
  // a plain chart from its rest shape: angle about the y axis and height.
  for (let i = 0; i < n; i++) {
    uv[2 * i] = Math.min(1, Math.max(0, Math.atan2(w.rest[3 * i + 2], w.rest[3 * i]) / (2 * Math.PI) + 0.5));
    uv[2 * i + 1] = (w.rest[3 * i + 1] - lo) / (hi - lo);
  }
  return clayParts(w, uv, [{ name: 'sleeve', kind: 'tube', closed: false, charts: [{ id: 'side', periodic: [true, false], restSize: [2 * Math.PI * 0.6 * MM, (hi - lo) * MM] }] }]);
}

/** A clay mesh with an address for every vertex, one part per connected piece of the scene. */
export function clayParts(w: ClayMesh, uv: Float64Array, parts: PartInfo[]): CheckSubject {
  const n = w.height.length, bend = bendTowardsRelief(w), trianglePart = Uint16Array.from(w.faceComponent), vertexPart = new Uint16Array(n);
  w.indices.forEach((v, i) => { vertexPart[v] = trianglePart[Math.floor(i / 3)]; });
  const mesh: Mesh = {
    units: 'mm',
    parts,
    positions: w.positions.map((x) => x * MM),
    indices: Uint32Array.from(w.indices),
    trianglePart,
    vertexPart,
    vertexChart: new Uint16Array(n),
    uv,
    pointId: Uint32Array.from({ length: n }, (_, i) => i),
    surfaceNormals: w.restNormals.slice(),
    relief: w.height.map((h) => h * MM),
    bend: bend.map((k) => k / MM),
  };
  return { mesh, contacts: [], joins: [] };
}
