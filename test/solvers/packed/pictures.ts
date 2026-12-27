// Pictures of the default flower with 0.45 mm of vein relief, for a person to look at.
// Usage: node test/solvers/packed/pictures.ts
import { fileURLToPath } from 'node:url';
import type { Mesh, Vec3 } from '../../../src/contract/types.ts';
import { savePng } from '../../../tools/render.ts';
import { defaultRequest, makePacked, type Packed, type PackedPose } from '../../../src/solvers/packed/index.ts';
import { petalMesh, veined } from './measure.ts';

/** The petals with the solver's receptacle added as a part of its own. For drawing only. */
function withReceptacle(petals: Mesh, bud: Packed, pose: PackedPose): Mesh {
  const n = petals.positions.length / 3, from = bud.receptacle.vertex, base = pose.solution.positions.subarray(3 * from), more = base.length / 3;
  const triangles = Array.from(bud.indices.subarray(3 * bud.receptacle.triangle), (v) => v - from + n);
  const points = petals.pointId.reduce((most, p) => Math.max(most, p), 0) + 1;
  return {
    ...petals,
    positions: Float64Array.from([...petals.positions, ...base]),
    indices: Uint32Array.from([...petals.indices, ...triangles]),
    pointId: Uint32Array.from([...petals.pointId, ...Array.from({ length: more }, (_, i) => points + i)]),
    trianglePart: Uint16Array.from([...petals.trianglePart, ...Array.from({ length: triangles.length / 3 }, () => petals.parts.length)]),
  };
}

const FOLDER = fileURLToPath(new URL('../../../captures/plant/', import.meta.url));
const layers = veined(0.45), bud = makePacked(defaultRequest(), layers);
if (bud.status !== 'ok') throw new Error(JSON.stringify(bud.issues));
// The relief is on the outer faces, so the open flower is seen from below. The side veins run across
// the grid of the mesh; only a mesh much finer than they are wide draws them without steps.
const views: [number, Vec3][] = [[0, [0.5, -1, 0.35]], [0.35, [0.5, -1, 0.15]], [1, [0.5, -1, -1.1]]];
for (const [opening, from] of views) {
  const path = `${FOLDER}bud-relief-${Math.round(100 * opening)}.png`, pose = bud.pose(opening);
  savePng(path, withReceptacle(petalMesh(pose, layers, 0.15), bud, pose), { from, light: 'key', tint: 'plain', samples: 3 });
  console.log(path);
}
