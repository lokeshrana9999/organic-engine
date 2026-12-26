// Solid wall: a separate closed shell made by offsetting the lining to its back side. The lining itself is not touched.
import { at, cross, dot, len, mad, put, sub, unit } from './math.js';
import { analyse, buildTopology } from './topology.js';
import { reason } from './errors.js';
import { selfIntersections } from './intersect.js';
import { vertexNormals } from './bind.js';

export function solidWall(mesh, thickness) {
  const { positions: P, triangles: T, vertexIds: ids, triangleMaterialIds: M } = mesh, nV = ids.length, nT = M.length, N = vertexNormals(P, T, Array.from({ length: nV }, (_, i) => i)), reasons = [];
  const fN = []; for (let t = 0; t < nT; t++) fN.push(unit(cross(sub(at(P, T[3 * t + 1]), at(P, T[3 * t])), sub(at(P, T[3 * t + 2]), at(P, T[3 * t])))));
  // stretch the offset at bends so the distance between the two sheets, not the vertex travel, equals the thickness
  const c = new Float64Array(nV), k = new Uint16Array(nV); for (let i = 0; i < T.length; i++) { c[T[i]] += dot(N[T[i]], fN[(i / 3) | 0]); k[T[i]]++; }
  const Q = new Float64Array(6 * nV); Q.set(P); for (let v = 0; v < nV; v++) put(Q, nV + v, mad(at(P, v), N[v], (-thickness * k[v]) / c[v]));
  const F = Array.from(T), mats = Array.from(M); for (let t = 0; t < nT; t++) { F.push(T[3 * t] + nV, T[3 * t + 2] + nV, T[3 * t + 1] + nV); mats.push(30); }
  const topo = buildTopology(T, nV); for (let e = 0; e < topo.nE; e++) if (topo.faces[e].length === 1) { const [a, b] = topo.dirs[e][0] === 1 ? [topo.a[e], topo.b[e]] : [topo.b[e], topo.a[e]]; F.push(b, a, a + nV, b, a + nV, b + nV); mats.push(31, 31); }
  const top = ids.reduce((a, b) => Math.max(a, b), 0), S = { positions: Q, triangles: Uint32Array.from(F), vertexIds: Uint32Array.from([...ids, ...Array.from(ids, (id) => id + top)]), triangleMaterialIds: Uint32Array.from(mats) }, A = analyse(S.triangles, 2 * nV);
  let volume = 0, inverted = 0, minT = Infinity, witness = []; for (let t = 0; t < S.triangles.length; t += 3) volume += dot(at(Q, S.triangles[t]), cross(at(Q, S.triangles[t + 1]), at(Q, S.triangles[t + 2]))) / 6;
  for (let t = 0; t < nT; t++) { const a = at(Q, T[3 * t] + nV), n = cross(sub(at(Q, T[3 * t + 1] + nV), a), sub(at(Q, T[3 * t + 2] + nV), a)); if (dot(n, fN[t]) <= 0 || !(len(n) > 0)) { inverted++; if (!witness.length) witness = [0, 1, 2].map((i) => ids[T[3 * t + i]]); } for (let i = 0; i < 3; i++) minT = Math.min(minT, -dot(sub(at(Q, T[3 * t + i] + nV), at(P, T[3 * t + i])), fN[t])); }
  const closed = !A.boundary.length && !A.nonManifold.length && !A.clash.length && A.components === 1, crossing = selfIntersections(Q, S.triangles);
  if (!closed) reasons.push(reason('UNEXPECTED_BOUNDARY', 'The solid shell is not closed.', {})); if (inverted) reasons.push(reason('BAD_TRIANGLE', `The wall is thicker than a bend allows: ${inverted} triangles of the back sheet turn over.`, { parameter: 'wall.thickness', observed: thickness, unit: 'mm', witnessIds: witness }));
  if (crossing.length) reasons.push(reason('SELF_INTERSECTION', 'The solid wall runs into itself.', { parameter: 'wall.thickness', expected: 0, observed: crossing.length, witnessIds: crossing[0].flatMap((t) => [0, 1, 2].map((i) => S.vertexIds[S.triangles[3 * t + i]])) }));
  return { ...S, report: { status: reasons.length ? 'infeasible' : 'ok', closed, euler: A.euler, components: A.components, volume, thickness, minThicknessObserved: minT, inverted, selfIntersections: crossing.length, vertices: 2 * nV, triangles: S.triangles.length / 3, reasons, note: 'Geometric shell only. No strength, pressure or manufacturing claim.' } };
}
