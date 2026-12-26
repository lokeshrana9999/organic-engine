// The still check's opinion of one declared contact at one instant of a motion. The motion check may
// only call a contact broken where a frame at that instant would be faulted too; with a depth
// measure of its own it would refuse clips whose every frame is valid.
import type { CheckSubject, Issue, Mesh } from '../contract/types.ts';
import { findBodies } from './bodies.ts';
import { judgeContacts } from './contact.ts';
import { findHits } from './crossings.ts';
import { lerp, type MovingMesh } from './interval-body.ts';
import { prepare } from './prepare.ts';

export interface StillFault {
  issue: Issue;
  /** Triangles of the moving mesh that show it. */
  triangles: number[];
}

/** The fault between two parts at time u, or undefined where the still check does not find one for certain. */
export function faultAt(subject: CheckSubject, m: MovingMesh, partA: number, partB: number, u: number): StillFault | undefined {
  // Depth needs the whole of both bodies, other bodies only cost time.
  const bodies = new Set<number>();
  m.part.forEach((p, t) => { if (p === partA || p === partB) bodies.add(m.bodyOf[t]); });
  const kept: number[] = [];
  for (let t = 0; t < m.part.length; t++) if (bodies.has(m.bodyOf[t])) kept.push(t);

  const nv = m.p0.length / 3;
  const mesh: Mesh = {
    units: 'mm', parts: subject.mesh.parts,
    positions: m.p0.map((x, i) => lerp(x, m.p1[i], u)),
    indices: Uint32Array.from(kept.flatMap((t) => [m.indices[3 * t], m.indices[3 * t + 1], m.indices[3 * t + 2]])),
    trianglePart: Uint16Array.from(kept, (t) => m.part[t]),
    pointId: Uint32Array.from({ length: nv }, (_, v) => v),
    // The contact check reads triangles only.
    vertexPart: new Uint16Array(nv), vertexChart: new Uint16Array(nv), uv: new Float64Array(2 * nv),
    surfaceNormals: new Float64Array(3 * nv), relief: new Float64Array(nv), bend: new Float64Array(nv),
  };
  const [a, b] = [partA, partB].map((p) => mesh.parts[p].name);
  const still: CheckSubject = { mesh, contacts: [{ a, b }], joins: subject.joins };
  const prepared = prepare(mesh);
  const { findings, item } = judgeContacts(prepared, still, findBodies(prepared, still), findHits(prepared));
  if (!findings.some((f) => f.state === 'fault' && [f.a, f.b].includes(a) && [f.a, f.b].includes(b))) return undefined;
  const issue = item.issues.find((i) => i.parts.includes(a) && i.parts.includes(b));
  return issue && { issue, triangles: (issue.witnesses ?? []).map((t) => kept[t]) };
}
