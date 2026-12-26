// Is any piece of surface turned over? Three separate questions, because the subject's own
// normals and bend values come from the code under test and may be wrong:
//   1. does a triangle face away from the surface normals at its corners,
//   2. is relief taller than the radius the surface bends with,
//   3. do the triangles double back on themselves where any one normal speaks against them.
// An overhang is allowed: a ledge or a drooping leaf rim doubles back too, but its normals agree with it.
import type { CheckItem, Issue, Vec3 } from '../contract/types.ts';
import { orient3d } from '../../vendor/study/gasket/inspect/predicates.js';
import { capWitnesses, centroidOf, corner, normalOf, partsOf, type Prepared } from './prepare.ts';
import { angleDeg, dot, length, mid, scale, sub, unit } from './vec.ts';

/** Neighbours turned more than 120 degrees against each other form a sharp ridge or a sharp crevice. */
const SHARP = -0.5;
/** How far a surface normal may be from unit length. */
const UNIT_SLACK = 1e-3;

interface Group { parts: string[]; count: number; worst: number; at: Vec3; witnesses: number[] }

/** One issue per part, with the worst place first among the witnesses. */
class Worst {
  readonly found = new Map<string, Group>();
  count = 0;
  add(parts: string[], amount: number, at: Vec3, triangles: number[]): void {
    this.count++;
    const key = parts.join('\n');
    const g = this.found.get(key);
    if (!g) this.found.set(key, { parts, count: 1, worst: amount, at, witnesses: [...triangles] });
    else {
      g.count++;
      if (amount > g.worst) {
        g.worst = amount;
        g.at = at;
        g.witnesses.unshift(...triangles);
      } else if (g.witnesses.length < 64) g.witnesses.push(...triangles);
      if (g.witnesses.length > 128) g.witnesses.length = 64;
    }
  }
  issues(code: string, message: string, limit: number, unit: Issue['unit']): Issue[] {
    return [...this.found.values()].map((g) => ({
      code, message: `${message} (${g.count} places)`, parts: g.parts, at: g.at, observed: g.worst, limit, unit,
      witnesses: capWitnesses(g.witnesses),
    }));
  }
}

export function foldItem(m: Prepared): CheckItem {
  const { mesh } = m;
  const nv = mesh.positions.length / 3;
  const used = new Int32Array(nv).fill(-1); // one triangle per vertex, to name a place
  for (let i = 0; i < mesh.indices.length; i++) used[mesh.indices[i]] = Math.floor(i / 3);

  const badData = new Worst(), tall = new Worst();
  let steepest = 0;
  const usable = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) {
    if (used[v] < 0) continue;
    const l = Math.hypot(mesh.surfaceNormals[3 * v], mesh.surfaceNormals[3 * v + 1], mesh.surfaceNormals[3 * v + 2]);
    const t = used[v];
    if (Math.abs(l - 1) <= UNIT_SLACK) usable[v] = 1;
    const ratio = Math.abs(mesh.relief[v]) * mesh.bend[v];
    if (!usable[v] || !Number.isFinite(ratio) || mesh.bend[v] < 0) {
      badData.add(partsOf(m, [t]), 1, m.P[m.point[v]], [t]);
      continue;
    }
    steepest = Math.max(steepest, ratio);
    if (ratio >= 1) tall.add(partsOf(m, [t]), ratio, m.P[m.point[v]], [t]);
  }

  const turned = new Worst();
  let largestTurn = 0;
  /** Triangles that at least one of their corner normals is against, or whose normals cannot be used. */
  const doubtful = new Uint8Array(m.nt);
  for (let t = 0; t < m.nt; t++) {
    if (m.degenerate[t]) continue;
    const n = normalOf(m, t);
    let sum: Vec3 = [0, 0, 0];
    let against = 0;
    let known = 0;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k];
      if (!usable[v]) continue;
      known++;
      const s: Vec3 = [mesh.surfaceNormals[3 * v], mesh.surfaceNormals[3 * v + 1], mesh.surfaceNormals[3 * v + 2]];
      if (dot(n, s) < -1e-6) {
        against++;
        doubtful[t] = 1;
      }
      sum = [sum[0] + s[0], sum[1] + s[1], sum[2] + s[2]];
    }
    if (known < 3) {
      doubtful[t] = 1;
      continue; // already reported as bad data
    }
    // On the rim of a thin sheet the corner normals point both ways and their average means nothing.
    const decisive = length(sum) > 1.5;
    const angle = decisive ? angleDeg(n, sum) : 0;
    largestTurn = Math.max(largestTurn, angle);
    if (against === 3 || (decisive && dot(n, sum) < -1e-6)) {
      turned.add(partsOf(m, [t]), decisive ? angle : 180, centroidOf(m, t), [t]);
    }
  }

  const doubled = doubledBack(m, doubtful);
  const issues = [
    ...badData.issues('bad-surface-data', 'surface normals must be unit length, and relief and bend finite with bend at least 0', 0, 'count'),
    ...turned.issues('turned-triangle', 'triangles face away from the surface they belong to', 90, 'deg'),
    ...tall.issues('relief-too-tall', 'relief is as tall as the radius the surface bends with', 1, 'ratio'),
    ...doubled.issues('folded-surface', 'the triangles double back over their neighbours', 120, 'deg'),
  ];
  const flat = m.degenerate.indexOf(1);
  let outcome: CheckItem['outcome'] = issues.length ? 'fail' : 'pass';
  if (flat >= 0 && outcome === 'pass') {
    outcome = 'unresolved';
    issues.push({
      code: 'untested-triangles', message: 'triangles without area have no direction to test', parts: partsOf(m, [flat]),
      at: centroidOf(m, flat), observed: m.degenerate.reduce((s, x) => s + x, 0), limit: 0, unit: 'count', witnesses: [flat],
    });
  }
  return {
    name: 'fold',
    outcome,
    measured: {
      turnedTriangles: turned.count,
      largestTurnDeg: largestTurn,
      largestReliefBendRatio: steepest,
      tallVertices: tall.count,
      foldedPlaces: doubled.count,
    },
    issues,
  };
}

/**
 * Seen across the crevice, does the strip from there to the ridge go against the way the surface takes
 * from the middle of the triangle before it to the middle of the one after?
 */
function runsBack(m: Prepared, t: number, before: number, u: number, after: number): boolean {
  const crevice = sharedEdge(m, t, before), ridge = sharedEdge(m, u, after);
  if (!crevice || !ridge) return true;
  const along = unit(sub(crevice.q, crevice.p));
  const across = (v: Vec3): Vec3 => sub(v, scale(along, dot(v, along)));
  const from = mid(crevice.p, crevice.q), to = mid(ridge.p, ridge.q);
  return dot(across(sub(to, from)), across(sub(mid(to, ridge.apex), mid(from, crevice.apex)))) < 0;
}

/** The edge two neighbours share, and the corner of the second one off it. */
function sharedEdge(m: Prepared, t: number, u: number): { p: Vec3; q: Vec3; apex: Vec3 } | null {
  for (let k = 0; k < 3; k++) {
    if (m.neighbour[3 * t + k] !== u) continue;
    const a = m.tp[3 * t + k], b = m.tp[3 * t + ((k + 1) % 3)];
    for (let j = 0; j < 3; j++) if (m.tp[3 * u + j] !== a && m.tp[3 * u + j] !== b) return { p: m.P[a], q: m.P[b], apex: m.P[m.tp[3 * u + j]] };
  }
  return null;
}

/**
 * A fold seen in the triangles. A sharp ridge by itself is fine (the rim of a leaf) and so is a sharp
 * crevice (the angle between leaf and stem). A fold has both, one triangle apart, with the surface
 * facing the same way before and after, and the strip between them runs back over ground the surface
 * has already covered. Pleats and ribs, however steep, never do that: every wall leads further on.
 *
 * An overhang one triangle deep has the same triangles as a fold, and with more rows no local look finds
 * either. So the triangles only convict together with a surface normal that is against the strip. Deeper
 * folds have whole triangles against their normals and are found as turned.
 */
function doubledBack(m: Prepared, doubtful: Uint8Array): Worst {
  const out = new Worst();
  // For each triangle: the neighbour across a sharp crevice, and across a sharp ridge.
  const crevice = new Map<number, number[]>(), ridge = new Map<number, number[]>();
  const push = (map: Map<number, number[]>, t: number, u: number): void => {
    const list = map.get(t);
    if (list) list.push(u);
    else map.set(t, [u]);
  };
  for (let t = 0; t < m.nt; t++) {
    for (let k = 0; k < 3; k++) {
      const u = m.neighbour[3 * t + k];
      if (u < 0 || m.degenerate[t] || m.degenerate[u] || !m.edgeConsistent[3 * t + k]) continue;
      if (dot(normalOf(m, t), normalOf(m, u)) >= SHARP) continue;
      const a = m.tp[3 * t + k], b = m.tp[3 * t + ((k + 1) % 3)];
      const apex = [0, 1, 2].map((j) => m.tp[3 * u + j]).find((p) => p !== a && p !== b);
      if (apex === undefined) continue;
      const side = orient3d(corner(m, t, 0), corner(m, t, 1), corner(m, t, 2), m.P[apex]);
      if (side > 0) push(crevice, t, u);
      else if (side < 0) push(ridge, t, u);
      else if (t < u) out.add(partsOf(m, [t, u]), 180, centroidOf(m, t), [t, u]); // folded exactly flat
    }
  }
  for (const [t, before] of crevice) {
    const n = normalOf(m, t);
    const near = new Set<number>();
    for (let k = 0; k < 3; k++) {
      const p = m.tp[3 * t + k];
      for (let i = m.fanStart[p]; i < m.fanStart[p + 1]; i++) near.add(m.fan[i]);
    }
    for (const u of near) {
      const after = ridge.get(u);
      if (!after || !(doubtful[t] || doubtful[u]) || dot(n, normalOf(m, u)) <= 0.5) continue;
      const pair = before.flatMap((x) => after.map((y) => [x, y]))
        .find(([x, y]) => dot(normalOf(m, x), normalOf(m, y)) > 0 && runsBack(m, t, x, u, y));
      if (!pair) continue;
      out.add(partsOf(m, [t, u]), angleDeg(n, normalOf(m, pair[0])), centroidOf(m, t), [t, u]);
      break;
    }
  }
  return out;
}
