// Measures the marks of experiment 1: node test/solvers/packed/measure.ts [amplitude] [edge] [openings] [part of the openings, e.g. 0/3]
// Each opening is one line of JSON: the checker's verdict on all petals with their relief on, a count
// of petal triangles that cross the receptacle, and the radius of the flower.
import { pathToFileURL } from 'node:url';
import { check } from '../../../src/check/index.ts';
import type { DetailLayer, Mesh } from '../../../src/contract/types.ts';
import { applyRelief, assemble, surfaceLookup } from '../../../src/mesh/index.ts';
import { defaultRequest, makePacked, type Packed, type PackedPose } from '../../../src/solvers/packed/index.ts';
import { blockDistance, buildTree, crossBlocks, refit } from '../../../vendor/study/bud/core/collide.js';
import { veins } from './veins.ts';

export function partsOf(request = defaultRequest()): string[] {
  return request.rings.flatMap((r) => Array.from({ length: r.count }, (_, i) => `${r.id}P${i}`));
}

export function veined(amplitude: number, request = defaultRequest()): DetailLayer[] {
  return partsOf(request).map((id) => veins(id, amplitude));
}

/** The petals of a pose as one mesh, relief applied. */
export function petalMesh(pose: PackedPose, layers: readonly DetailLayer[], edge: number): Mesh {
  const whole = assemble(pose.carriers.map((c) => {
    let mesh = c.tessellate(edge);
    for (const l of layers) {
      if (l.part !== c.part) continue;
      const raised = applyRelief(mesh, l, c);
      if (raised.status !== 'ok') throw new Error(JSON.stringify(raised.issues));
      mesh = raised.mesh;
    }
    return mesh;
  }));
  if (whole.status !== 'ok') throw new Error(JSON.stringify(whole.issues));
  return whole.mesh;
}

/** Largest distance of a vertex from the axis, mm. */
export function radius(positions: ArrayLike<number>, vertices = positions.length / 3): number {
  let most = 0;
  for (let i = 0; i < vertices; i++) most = Math.max(most, Math.hypot(positions[3 * i], positions[3 * i + 1]));
  return most;
}

/** Petal triangles that cross the receptacle. The attachment strips sit in it by design and do not count. */
export function receptacleCrossings(bud: Packed, pose: PackedPose, mesh: Mesh, strip: number): number {
  const at = pose.solution.positions, base = bud.indices.subarray(3 * bud.receptacle.triangle);
  const n = mesh.positions.length / 3, positions = new Float64Array(mesh.positions.length + at.length);
  positions.set(mesh.positions);
  positions.set(at, 3 * n);
  const free: number[] = [];
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    const corners = [0, 1, 2].map((k) => mesh.indices[3 * t + k]), carrier = pose.carriers[mesh.trianglePart[t]];
    const charts = carrier.charts.map((c) => c.id);
    if (corners.every((v) => carrier.held(charts[mesh.vertexChart[v]], mesh.uv[2 * v], mesh.uv[2 * v + 1]) < strip)) free.push(...corners);
  }
  const indices = new Uint32Array([...free, ...Array.from(base, (v) => v + n)]);
  const a = buildTree(positions, indices, 0, free.length / 3), b = buildTree(positions, indices, free.length / 3, base.length / 3);
  return crossBlocks(positions, indices, a, refit(a, positions, indices), b, refit(b, positions, indices), 1e6, null, null);
}

/** Smallest distance between two different petals, mm. */
export function smallestGap(mesh: Mesh): number {
  const { positions, indices, trianglePart } = mesh, blocks = mesh.parts.map((_, p) => {
    const from = trianglePart.indexOf(p), tree = buildTree(positions, indices, from, trianglePart.lastIndexOf(p) - from + 1);
    return { tree, box: refit(tree, positions, indices) };
  });
  let least = Infinity;
  for (let a = 0; a < blocks.length; a++) for (let b = a + 1; b < blocks.length; b++) {
    least = Math.min(least, blockDistance(positions, indices, blocks[a].tree, blocks[a].box, blocks[b].tree, blocks[b].box, least).distance);
  }
  return least;
}

export function measure(bud: Packed, opening: number, layers: readonly DetailLayer[], edge: number) {
  const t0 = performance.now(), pose = bud.pose(opening), t1 = performance.now(), mesh = petalMesh(pose, layers, edge);
  const t2 = performance.now(), report = check({ mesh, contacts: [], joins: [], resolve: surfaceLookup(pose.carriers, layers) });
  const item = (name: string) => report.items.find((i) => i.name === name)!;
  return {
    opening, solver: pose.status, room: pose.room, passes: pose.solution.fit.passes, repairs: pose.solution.fit.repairs,
    valid: report.valid, failed: report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped').map((i) => `${i.name}: ${i.outcome}`),
    selfCrossing: item('self-crossing').measured, touching: report.contacts.filter((c) => c.state !== 'apart').length,
    receptacle: receptacleCrossings(bud, pose, mesh, 0.999), gap: +smallestGap(mesh).toFixed(4), relief: +mesh.relief.reduce((m, h) => Math.max(m, Math.abs(h)), 0).toFixed(4),
    // Of the bare solved surface, as the study measured it, and with the relief on.
    radius: +radius(pose.solution.positions, bud.receptacle.vertex).toFixed(4), radiusWithRelief: +radius(mesh.positions).toFixed(4),
    reliefBend: item('fold').measured.largestReliefBendRatio, triangles: mesh.indices.length / 3,
    issues: [...pose.issues, ...report.items.flatMap((i) => i.issues)].slice(0, 4).map((i) => `${i.code} ${i.parts.join('+')}: ${i.message}`),
    ms: { solve: Math.round(t1 - t0), mesh: Math.round(t2 - t1), check: Math.round(performance.now() - t2) },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [amplitude = 0.45, edge = 0.6, count = 21] = process.argv.slice(2, 5).map(Number), [mine, of] = (process.argv[5] ?? '0/1').split('/').map(Number);
  const layers = veined(amplitude), bud = makePacked(defaultRequest(), layers);
  if (bud.status !== 'ok') throw new Error(JSON.stringify(bud.issues));
  for (let i = mine; i < count; i += of) console.log(JSON.stringify(measure(bud, count > 1 ? i / (count - 1) : 0, layers, edge)));
}
