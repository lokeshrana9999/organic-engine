// Is the mesh a clean surface: connected edge to edge, wound one way, closed and facing outwards?
import type { CheckItem, Issue, Vec3 } from '../contract/types.ts';
import { ON_SURFACE, winding, type Bodies } from './bodies.ts';
import { NEAR_MM, capWitnesses, centroidOf, corner, partsOf, unionFind, type Prepared } from './prepare.ts';
import { cross, distance, dot, mid, sub } from './vec.ts';

/** Collects the places where one rule is broken, so each rule gives one issue per part. */
class Finder {
  readonly found = new Map<string, { parts: string[]; at: Vec3; count: number; witnesses: number[] }>();
  add(parts: string[], at: Vec3, triangles: number[]): void {
    const key = parts.join('\n');
    let g = this.found.get(key);
    if (!g) this.found.set(key, (g = { parts, at, count: 0, witnesses: [] }));
    g.count++;
    if (g.witnesses.length < 64) g.witnesses.push(...triangles);
  }
  issues(code: string, message: string): Issue[] {
    return [...this.found.values()].map((g) => ({
      code,
      message: `${g.count} ${message}`,
      parts: g.parts,
      at: g.at,
      observed: g.count,
      limit: 0,
      unit: 'count' as const,
      witnesses: capWitnesses(g.witnesses),
    }));
  }
  get total(): number {
    let n = 0;
    for (const g of this.found.values()) n += g.count;
    return n;
  }
}

export function topologyItem(m: Prepared, bodies: Bodies): CheckItem {
  const issues: Issue[] = [];
  let unresolved = false;

  if (m.weldError > m.weldLimit) {
    const p = m.point[m.weldVertex];
    const around = capWitnesses(m.fan.subarray(m.fanStart[p], m.fanStart[p + 1]));
    issues.push({
      code: 'split-point',
      message: 'vertices with one pointId lie at different places',
      parts: partsOf(m, around),
      at: m.P[p],
      observed: m.weldError,
      limit: m.weldLimit,
      unit: 'mm',
      witnesses: around,
    });
  }

  const count = new Uint32Array(m.names.length);
  for (let t = 0; t < m.nt; t++) count[m.part[t]]++;
  m.names.forEach((name, i) => {
    if (!count[i]) issues.push({ code: 'empty-part', message: 'the part has no triangles', parts: [name], observed: 0, limit: 1, unit: 'count' });
  });

  // A sliver thinner than the smallest gap we recognise has no usable normal.
  const flat = new Finder();
  for (let t = 0; t < m.nt; t++) {
    const longest = Math.max(
      distance(corner(m, t, 0), corner(m, t, 1)),
      distance(corner(m, t, 1), corner(m, t, 2)),
      distance(corner(m, t, 2), corner(m, t, 0)),
    );
    if (m.degenerate[t] || (2 * m.area[t]) / longest <= NEAR_MM) flat.add(partsOf(m, [t]), centroidOf(m, t), [t]);
  }
  issues.push(...flat.issues('degenerate-triangle', `triangles are thinner than ${NEAR_MM} mm`));

  // A body must close when any of its parts says so.
  const mustClose = bodies.parts.map((parts) => parts.some((p) => m.mesh.parts[p].closed));
  const open = new Finder(), tangled = new Finder(), flipped = new Finder();
  let borders = 0;
  for (let t = 0; t < m.nt; t++) {
    for (let k = 0; k < 3; k++) {
      const e = 3 * t + k;
      const where = mid(corner(m, t, k), corner(m, t, (k + 1) % 3));
      if (m.edgeUse[e] === 1) {
        borders++;
        if (mustClose[bodies.of[m.part[t]]]) open.add(partsOf(m, [t]), where, [t]);
      } else if (m.edgeUse[e] > 2) {
        const users = around(m, m.tp[e], m.tp[3 * t + ((k + 1) % 3)]);
        if (users[0] === t) tangled.add(partsOf(m, users), where, users);
      } else if (!m.edgeConsistent[e] && m.neighbour[e] > t) {
        flipped.add(partsOf(m, [t, m.neighbour[e]]), where, [t, m.neighbour[e]]);
      }
    }
  }
  issues.push(...open.issues('open-edge', 'edges have a triangle on one side only, but the surface must be closed'));
  issues.push(...tangled.issues('non-manifold-edge', 'edges are shared by more than two triangles'));
  issues.push(...flipped.issues('inconsistent-winding', 'edges join triangles that face opposite ways'));

  const pinched = pinchedPoints(m);
  issues.push(...pinched.issues('non-manifold-vertex', 'points hold two separate pieces of surface together'));

  const facing = orientation(m, bodies);
  issues.push(...facing.issues);
  unresolved ||= facing.unresolved;

  const onlyUnresolved = issues.every((i) => i.code === 'orientation-unresolved');
  return {
    name: 'topology',
    outcome: issues.length === 0 ? 'pass' : unresolved && onlyUnresolved ? 'unresolved' : 'fail',
    measured: {
      triangles: m.nt,
      points: m.P.length,
      surfaces: m.components,
      borderEdges: borders,
      openEdges: open.total,
      nonManifoldEdges: tangled.total,
      nonManifoldVertices: pinched.total,
      flippedEdges: flipped.total,
      degenerateTriangles: flat.total,
      weldErrorMm: m.weldError,
      smallestVolumeMm3: facing.smallest,
    },
    issues,
  };
}

/** Triangles that use both points, in order. */
function around(m: Prepared, a: number, b: number): number[] {
  const out: number[] = [];
  for (let i = m.fanStart[a]; i < m.fanStart[a + 1]; i++) {
    const t = m.fan[i];
    if (out[out.length - 1] === t) continue;
    if (m.tp[3 * t] === b || m.tp[3 * t + 1] === b || m.tp[3 * t + 2] === b) out.push(t);
  }
  return out;
}

/** Points whose triangles do not form one fan. Points on tangled edges are reported as edges instead. */
function pinchedPoints(m: Prepared): Finder {
  const uf = unionFind(3 * m.nt);
  const skip = new Uint8Array(m.P.length);
  const cornerAt = (t: number, p: number): number => (m.tp[3 * t] === p ? 3 * t : m.tp[3 * t + 1] === p ? 3 * t + 1 : 3 * t + 2);
  for (let t = 0; t < m.nt; t++) {
    for (let k = 0; k < 3; k++) {
      const a = m.tp[3 * t + k], b = m.tp[3 * t + ((k + 1) % 3)], u = m.neighbour[3 * t + k];
      if (u < 0) {
        if (m.edgeUse[3 * t + k] > 2) skip[a] = skip[b] = 1;
        continue;
      }
      uf.join(cornerAt(t, a), cornerAt(u, a));
      uf.join(cornerAt(t, b), cornerAt(u, b));
    }
    if (m.degenerate[t]) skip[m.tp[3 * t]] = skip[m.tp[3 * t + 1]] = skip[m.tp[3 * t + 2]] = 1;
  }
  const out = new Finder();
  for (let p = 0; p < m.P.length; p++) {
    if (skip[p] || m.fanStart[p + 1] === m.fanStart[p]) continue;
    const fan = [...m.fan.subarray(m.fanStart[p], m.fanStart[p + 1])];
    const root = uf.find(cornerAt(fan[0], p));
    if (fan.some((t) => uf.find(cornerAt(t, p)) !== root)) out.add(partsOf(m, fan), m.P[p], fan);
  }
  return out;
}

/** Each closed surface must enclose a volume and face away from it. */
function orientation(m: Prepared, bodies: Bodies): { issues: Issue[]; unresolved: boolean; smallest: number } {
  const issues: Issue[] = [];
  let unresolved = false;
  let smallest = Infinity;
  const members: number[][] = Array.from({ length: m.components }, () => []);
  for (let t = 0; t < m.nt; t++) members[m.component[t]].push(t);
  for (const list of members) {
    const body = bodies.of[m.part[list[0]]];
    if (!bodies.closed[body]) continue; // no inside; topology has already failed if it had to close
    const o = corner(m, list[0], 0);
    let volume = 0, size = 0;
    for (const t of list) {
      const x = dot(sub(corner(m, t, 0), o), cross(sub(corner(m, t, 1), o), sub(corner(m, t, 2), o))) / 6;
      volume += x;
      size += Math.abs(x);
    }
    smallest = Math.min(smallest, volume);
    const big = list.reduce((a, b) => (m.area[b] > m.area[a] ? b : a));
    const base = { parts: partsOf(m, list), at: centroidOf(m, big), observed: volume, limit: 0, unit: 'mm3' as const, witnesses: [big] };
    if (Math.abs(volume) <= 1e-12 * size || size === 0) {
      issues.push({ ...base, code: 'no-volume', message: 'the closed surface encloses no volume' });
      continue;
    }
    // Just outside a correct surface its own body wraps around nothing. The volume alone cannot tell
    // an inside-out body from a hollow, nor a proper body from one buried in another of the same part.
    const outside: number[] = [];
    const picks = Math.min(8, list.length);
    for (let i = 0; i < picks; i++) {
      const t = i === 0 ? big : list[Math.floor((i * list.length) / picks)];
      const w = winding(m, bodies.parts[body], centroidOf(m, t), t);
      if (typeof w === 'number') outside.push(w);
      else if (w === ON_SURFACE) outside.push(0); // touches itself: the crossing check reports that
    }
    if (outside.length < picks) {
      unresolved = true;
      issues.push({ ...base, code: 'orientation-unresolved', message: 'could not decide which side of the surface is outside' });
      continue;
    }
    const least = Math.min(...outside), most = Math.max(...outside);
    if (volume < 0 && (least < 0 || most > 0)) {
      issues.push({ ...base, code: 'inside-out', message: 'the closed surface faces inwards' });
    } else if (volume > 0 && least > 0) {
      issues.push({ ...base, code: 'buried-surface', message: 'a closed surface lies wholly inside another one of the same body', observed: least, limit: 0, unit: 'count' });
    } else if (volume > 0 && most < 0) {
      issues.push({ ...base, code: 'inside-out', message: 'the closed surface lies in a region that faces inwards' });
    }
  }
  return { issues, unresolved, smallest: Number.isFinite(smallest) ? smallest : 0 };
}
