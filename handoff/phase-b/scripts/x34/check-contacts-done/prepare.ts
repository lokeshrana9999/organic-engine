// Turns the raw subject into the welded, indexed form every check works on.
// Anything that would make later code read garbage is reported here as a structural fault.
import { MAX_COORDINATE_MM } from '../contract/types.ts';
import type { CheckSubject, Issue, Mesh, Vec3 } from '../contract/types.ts';
import { buildBvh, triangleBoxes } from '../../vendor/study/gasket/inspect/bvh.js';
import { isDegenerate, orient2d } from '../../vendor/study/gasket/inspect/predicates.js';
import { centroid, distance } from './vec.ts';

/** Most triangle ids an issue may carry. */
export const MAX_WITNESSES = 32;
/** Vertices sharing a pointId may differ by rounding (cos of 0 against cos of 2 pi), not by more. */
const WELD_MM = 1e-9;
/** Surfaces closer than this count as touching: the contract treats 1e-6 mm of movement as none. */
export const NEAR_MM = 1e-6;

export interface Bvh {
  nt: number;
  boxes: Float64Array;
  order: Int32Array;
  bounds: Float64Array;
  left: Int32Array;
  first: Int32Array;
  count: Int32Array;
}
/** A tree over some triangles. `ids` maps the tree's own numbering back to mesh triangles. */
export interface Tree {
  bvh: Bvh;
  ids: Int32Array | null;
}

export interface Prepared {
  mesh: Mesh;
  nt: number;
  names: string[];
  partIndex: Map<string, number>;
  /** Dense welded point for each vertex, and one position per welded point. */
  point: Int32Array;
  P: Vec3[];
  /** Welded points of each triangle, 3 per triangle. */
  tp: Int32Array;
  part: Uint16Array;
  /** Unit normal (3 per triangle) and area, from the triangle alone. */
  normal: Float64Array;
  area: Float64Array;
  /** 1 where the triangle is exactly flat to a line or repeats a point. */
  degenerate: Uint8Array;
  /** Projection axis and orientation sign used by the exact predicates. */
  axis: Uint8Array;
  axisSign: Int8Array;
  boxes: Float64Array;
  /** Triangle across edge k (corner k to k+1), or -1 at a border or where the edge is not manifold. */
  neighbour: Int32Array;
  /** Number of triangles on edge k, and whether its two triangles agree on winding. */
  edgeUse: Uint32Array;
  edgeConsistent: Uint8Array;
  /** Triangles around each welded point (compressed rows). */
  fanStart: Int32Array;
  fan: Int32Array;
  /** Largest distance between vertices that claim to be one point, with one such vertex. */
  weldError: number;
  weldVertex: number;
  /** What rounding explains: WELD_MM, or a few steps of the number format far from the origin. */
  weldLimit: number;
  /** Connected surface component of each triangle. */
  component: Int32Array;
  components: number;
  tree(): Tree;
  partTree(part: number): Tree;
}

const LENGTHS: readonly [keyof Mesh, 'v' | 't', number, string][] = [
  ['positions', 'v', 3, 'Float64Array'],
  ['indices', 't', 3, 'Uint32Array'],
  ['trianglePart', 't', 1, 'Uint16Array'],
  ['vertexPart', 'v', 1, 'Uint16Array'],
  ['vertexChart', 'v', 1, 'Uint16Array'],
  ['uv', 'v', 2, 'Float64Array'],
  ['pointId', 'v', 1, 'Uint32Array'],
  ['surfaceNormals', 'v', 3, 'Float64Array'],
  ['relief', 'v', 1, 'Float64Array'],
  ['bend', 'v', 1, 'Float64Array'],
];

/** Faults that make the mesh unreadable. With any of these, nothing else can be judged. */
export function structuralIssues(subject: CheckSubject): Issue[] {
  const issues: Issue[] = [];
  const mesh = subject?.mesh as Mesh | undefined;
  const names = Array.isArray(mesh?.parts) ? mesh.parts.map((p) => String(p?.name)) : [];
  const fail = (code: string, message: string, extra: Partial<Issue> = {}): void => {
    issues.push({ code, message, parts: names, ...extra });
  };
  if (!mesh || typeof mesh !== 'object') {
    fail('bad-mesh', 'the subject has no mesh');
    return issues;
  }
  if (mesh.units !== 'mm') fail('bad-units', `mesh units must be mm, got ${String(mesh.units)}`);
  if (!Array.isArray(mesh.parts) || mesh.parts.length === 0) fail('bad-parts', 'the mesh lists no parts');
  if (!Array.isArray(subject.contacts) || !Array.isArray(subject.joins)) fail('bad-declarations', 'contacts and joins must be lists');
  for (const [name, , , type] of LENGTHS) {
    const array = mesh[name] as unknown;
    if (Object.prototype.toString.call(array) !== `[object ${type}]`) fail('bad-array', `${name} must be a ${type}`);
  }
  if (issues.length) return issues;

  const nv = mesh.positions.length / 3;
  const nt = mesh.indices.length / 3;
  for (const [name, basis, size] of LENGTHS) {
    const got = (mesh[name] as Float64Array).length;
    const want = (basis === 'v' ? nv : nt) * size;
    if (got !== want || !Number.isInteger(got / size)) {
      fail('bad-length', `${name} has ${got} entries, expected ${want}`, { observed: got, limit: want, unit: 'count' });
    }
  }
  if (nt === 0) fail('empty-mesh', 'the mesh has no triangles', { observed: 0, limit: 1, unit: 'count' });
  mesh.parts.forEach((p, i) => {
    if (!p || typeof p.name !== 'string' || p.name === '') fail('bad-parts', `part ${i} has no name`);
    else if (names.indexOf(p.name) !== i) fail('duplicate-part', `two parts are called ${p.name}`, { parts: [p.name] });
    if (typeof p?.closed !== 'boolean' || !Array.isArray(p?.charts)) fail('bad-parts', `part ${i} lacks its closed flag or charts`);
    else {
      const ids = p.charts.map((c) => c?.id as unknown);
      if (ids.some((id) => typeof id !== 'string' || id === '')) fail('bad-parts', `part ${i} has a chart without an id`, { parts: [String(p.name)] });
      else if (new Set(ids).size !== ids.length) fail('duplicate-chart', `two charts of ${p.name} have the same id, so an address on them names two places`, { parts: [p.name] });
    }
  });
  if (issues.length) return issues;

  /** One issue for all offenders, so a broken buffer does not produce thousands. */
  const report = (code: string, message: string, bad: number[], limit: number, triangles: boolean): void => {
    if (!bad.length) return;
    const witnesses = triangles ? bad.slice(0, MAX_WITNESSES) : trianglesOf(mesh, bad);
    fail(code, `${message} (${bad.length} found)`, { observed: bad.length, limit, unit: 'count', witnesses });
  };
  const badPosition: number[] = [];
  const far: number[] = [];
  for (let v = 0; v < nv; v++) {
    const x = Math.max(Math.abs(mesh.positions[3 * v]), Math.abs(mesh.positions[3 * v + 1]), Math.abs(mesh.positions[3 * v + 2]));
    if (!Number.isFinite(x)) badPosition.push(v);
    else if (x > MAX_COORDINATE_MM) far.push(v);
  }
  report('non-finite', 'vertex positions are not finite numbers', badPosition, 0, false);
  report('out-of-scale', `vertices lie beyond ${MAX_COORDINATE_MM} mm, where distances can no longer be trusted`, far, 0, false);
  const badIndex: number[] = [];
  const badPart: number[] = [];
  for (let t = 0; t < nt; t++) {
    if (mesh.indices[3 * t] >= nv || mesh.indices[3 * t + 1] >= nv || mesh.indices[3 * t + 2] >= nv) badIndex.push(t);
    if (mesh.trianglePart[t] >= mesh.parts.length) badPart.push(t);
  }
  report('index-out-of-range', 'triangles use vertices that do not exist', badIndex, 0, true);
  report('part-out-of-range', 'triangles name a part that does not exist', badPart, 0, true);
  const badVertexPart: number[] = [];
  for (let v = 0; v < nv; v++) if (mesh.vertexPart[v] >= mesh.parts.length) badVertexPart.push(v);
  report('part-out-of-range', 'vertices name a part that does not exist', badVertexPart, 0, false);
  return issues;
}

function trianglesOf(mesh: Mesh, vertices: number[]): number[] {
  const wanted = new Set(vertices);
  const out: number[] = [];
  for (let i = 0; i < mesh.indices.length && out.length < MAX_WITNESSES; i++) {
    const t = Math.floor(i / 3);
    if (wanted.has(mesh.indices[i]) && out[out.length - 1] !== t) out.push(t);
  }
  return out;
}

/** Only call on a subject without structural issues. */
export function prepare(mesh: Mesh): Prepared {
  const nv = mesh.positions.length / 3;
  const nt = mesh.indices.length / 3;

  // Weld by pointId. The first vertex of a point gives its position, so rounding
  // on a seam cannot make the exact predicates see a crack.
  const point = new Int32Array(nv);
  const P: Vec3[] = [];
  const dense = new Map<number, number>();
  let weldError = 0;
  let weldVertex = -1;
  let furthest = 0;
  for (let v = 0; v < nv; v++) {
    const at: Vec3 = [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
    furthest = Math.max(furthest, Math.abs(at[0]), Math.abs(at[1]), Math.abs(at[2]));
    let p = dense.get(mesh.pointId[v]);
    if (p === undefined) {
      p = P.length;
      dense.set(mesh.pointId[v], p);
      P.push(at);
    } else {
      const d = distance(P[p], at);
      if (d > weldError) {
        weldError = d;
        weldVertex = v;
      }
    }
    point[v] = p;
  }

  const tp = new Int32Array(3 * nt);
  for (let i = 0; i < tp.length; i++) tp[i] = point[mesh.indices[i]];

  const normal = new Float64Array(3 * nt);
  const area = new Float64Array(nt);
  const degenerate = new Uint8Array(nt);
  const axis = new Uint8Array(nt);
  const axisSign = new Int8Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = P[tp[3 * t]];
    const b = P[tp[3 * t + 1]];
    const c = P[tp[3 * t + 2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    area[t] = l / 2;
    if (l > 0) {
      normal[3 * t] = x / l;
      normal[3 * t + 1] = y / l;
      normal[3 * t + 2] = z / l;
    }
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let k = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    let s = orient2d(a, b, c, k);
    // The widest projection can still round to zero for a sliver; any non-zero one will do.
    for (let i = 0; s === 0 && i < 3; i++) {
      const again = orient2d(a, b, c, i);
      if (again !== 0) {
        k = i;
        s = again;
      }
    }
    axis[t] = k;
    axisSign[t] = s;
    // No float normal is just as unusable as exactly no area.
    if (!(l > 0) || isDegenerate(a, b, c)) degenerate[t] = 1;
  }

  const fanStart = new Int32Array(P.length + 1);
  for (let i = 0; i < tp.length; i++) fanStart[tp[i] + 1]++;
  for (let p = 0; p < P.length; p++) fanStart[p + 1] += fanStart[p];
  const fan = new Int32Array(tp.length);
  const fill = fanStart.slice();
  for (let i = 0; i < tp.length; i++) fan[fill[tp[i]]++] = Math.floor(i / 3);

  // Edges, found by looking around the lower of their two points.
  const neighbour = new Int32Array(3 * nt).fill(-1);
  const edgeUse = new Uint32Array(3 * nt);
  const edgeConsistent = new Uint8Array(3 * nt).fill(1);
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      const a = tp[3 * t + k];
      const b = tp[3 * t + ((k + 1) % 3)];
      let use = 0;
      let other = -1;
      let same = 0;
      const p = Math.min(a, b);
      let previous = -1;
      for (let i = fanStart[p]; i < fanStart[p + 1]; i++) {
        const u = fan[i];
        if (u === previous) continue; // a triangle that repeats a point is listed twice
        previous = u;
        for (let j = 0; j < 3; j++) {
          const c = tp[3 * u + j];
          const d = tp[3 * u + ((j + 1) % 3)];
          if (!((c === a && d === b) || (c === b && d === a))) continue;
          use++;
          if (c === a && d === b) same++;
          if (u !== t) other = u;
        }
      }
      edgeUse[3 * t + k] = use;
      if (use === 2) {
        neighbour[3 * t + k] = other;
        if (same !== 1) edgeConsistent[3 * t + k] = 0;
      }
    }
  }

  const component = new Int32Array(nt).fill(-1);
  let components = 0;
  const stack: number[] = [];
  for (let s = 0; s < nt; s++) {
    if (component[s] >= 0) continue;
    component[s] = components;
    stack.push(s);
    while (stack.length) {
      const t = stack.pop() as number;
      for (let k = 0; k < 3; k++) {
        const p = tp[3 * t + k];
        for (let i = fanStart[p]; i < fanStart[p + 1]; i++) {
          if (component[fan[i]] >= 0) continue;
          component[fan[i]] = components;
          stack.push(fan[i]);
        }
      }
    }
    components++;
  }

  const flat = new Float64Array(3 * P.length);
  P.forEach((p, i) => flat.set(p, 3 * i));
  const boxes = triangleBoxes(flat, tp) as Float64Array;
  const names = mesh.parts.map((p) => p.name);

  let whole: Tree | null = null;
  const partTrees: (Tree | undefined)[] = [];
  let byPart: number[][] | null = null;
  return {
    mesh, nt, names, partIndex: new Map(names.map((n, i) => [n, i])),
    point, P, tp, part: mesh.trianglePart, normal, area, degenerate, axis, axisSign, boxes,
    neighbour, edgeUse, edgeConsistent, fanStart, fan, weldError, weldVertex,
    weldLimit: Math.max(WELD_MM, 8 * Number.EPSILON * furthest), component, components,
    tree() {
      whole ??= { bvh: buildBvh(boxes) as Bvh, ids: null };
      return whole;
    },
    partTree(part: number) {
      const known = partTrees[part];
      if (known) return known;
      if (!byPart) {
        byPart = names.map(() => []);
        for (let t = 0; t < nt; t++) byPart[mesh.trianglePart[t]].push(t);
      }
      const ids = Int32Array.from(byPart[part]);
      const own = new Float64Array(6 * ids.length);
      ids.forEach((t, i) => own.set(boxes.subarray(6 * t, 6 * t + 6), 6 * i));
      const built = { bvh: buildBvh(own) as Bvh, ids };
      partTrees[part] = built;
      return built;
    },
  };
}

export const corner = (m: Prepared, t: number, k: number): Vec3 => m.P[m.tp[3 * t + k]];
export const normalOf = (m: Prepared, t: number): Vec3 => [m.normal[3 * t], m.normal[3 * t + 1], m.normal[3 * t + 2]];
export const centroidOf = (m: Prepared, t: number): Vec3 => centroid(corner(m, t, 0), corner(m, t, 1), corner(m, t, 2));

/** Names of the parts these triangles belong to, in part order. */
export function partsOf(m: Prepared, triangles: Iterable<number>): string[] {
  const found = new Set<number>();
  for (const t of triangles) found.add(m.part[t]);
  return [...found].sort((a, b) => a - b).map((i) => m.names[i]);
}

export function capWitnesses(triangles: Iterable<number>): number[] {
  const out = new Set<number>();
  for (const t of triangles) {
    if (out.size >= MAX_WITNESSES) break;
    out.add(t);
  }
  return [...out];
}

/** Union-find over small integers. */
export function unionFind(n: number): { find(x: number): number; join(a: number, b: number): void } {
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  return {
    find,
    join(a, b) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    },
  };
}
