// Parts that grow together, posed by the recipe itself instead of by bones. Every point that knows its place on a part is looked up
// there again. What lies between two parts, and the wall of an opening, has no shape of its own: it goes along with what is round it.
//
// Round such a stretch every point has turned and shifted by a known amount. The turn and the shift inside are the smoothest that run
// on from there without a kink: the least bend energy over the resting surface, solved exactly.
import { NO_CHART, type Carrier, type Mesh, type Vec3 } from '../contract/types.ts';
import { cross, dot, len, mad, sub, unit } from '../math/vec.ts';
import { bendTowards } from '../mesh/relief.ts';

/** Entries kept of the factor. More than this and the stretch is too large to solve, which no blend comes near. */
const MOST = 6e7;

export interface Follower {
  /** The mesh with the given parts in another pose. Everything else keeps its bytes. */
  pose(posed: ReadonlyMap<string, Carrier>): Mesh;
  /** 1 for every vertex that goes along with its neighbours, and has no place in the recipe. */
  between: Uint8Array;
}

interface Stretch { ids: number[]; centre: Vec3; /** For each of ids what it takes from known points: [its number, point, weight]. */ from: [number, number, number][]; solve(b: Float64Array): void }

const frameOf = (c: Carrier, chart: string, u: number, v: number): { at: Vec3; axes: [Vec3, Vec3, Vec3]; curvature: readonly [number, number] } => {
  const s = c.evaluate(chart, u, v), flat = (d: Vec3): Vec3 => mad(d, s.normal, -dot(d, s.normal));
  const x = flat(s.du), y = flat(s.dv), first = len(x) > 1e-9 * (1 + len(y)) ? unit(x) : len(y) > 0 ? unit(cross(y, s.normal)) : unit(flat(Math.abs(s.normal[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0]));
  return { at: s.point, axes: [first, cross(s.normal, first), s.normal], curvature: s.curvature };
};

export function follower(mesh: Mesh, still: ReadonlyMap<string, Carrier>, parts: ReadonlySet<string>, openings: ReadonlySet<string>): Follower {
  const n = mesh.pointId.length, points = mesh.pointId.reduce((m, i) => Math.max(m, i), -1) + 1, names = mesh.parts.map((p) => p.name), first = new Int32Array(points).fill(-1), several = new Uint8Array(points), taken = new Uint8Array(points);
  const known = (v: number): boolean => { const part = names[mesh.vertexPart[v]], chart = mesh.vertexChart[v]; return parts.has(part) && !openings.has(part) && chart !== NO_CHART && chart < still.get(part)!.charts.length; };
  for (let v = 0; v < n; v++) {
    const id = mesh.pointId[v], part = names[mesh.vertexPart[v]];
    if (parts.has(part) || openings.has(part)) taken[id] = 1;
    if (!known(v)) continue;
    if (first[id] < 0) first[id] = v; else if (mesh.vertexPart[first[id]] !== mesh.vertexPart[v]) several[id] = 1;
  }
  // A point where two parts meet without a blend is on both, and on neither once they move.
  const loose = (id: number): boolean => taken[id] === 1 && (first[id] < 0 || several[id] === 1), place: Vec3[] = new Array(points);
  for (let v = 0; v < n; v++) place[mesh.pointId[v]] ??= [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];

  // ---- the surface next to the loose points, as weights between neighbours
  let near = new Uint8Array(points);
  for (let id = 0; id < points; id++) if (loose(id)) near[id] = 1;
  for (let ring = 0; ring < 2; ring++) {
    const wide = near.slice();
    for (let i = 0; i < mesh.indices.length; i += 3) { const three = [0, 1, 2].map((k) => mesh.pointId[mesh.indices[i + k]]); if (three.some((id) => near[id])) for (const id of three) wide[id] = 1; }
    near = wide;
  }
  const beside = new Map<number, Map<number, number>>(), area = new Map<number, number>();
  const link = (a: number, b: number, w: number): void => { for (const [x, y] of [[a, b], [b, a]]) { let m = beside.get(x); if (!m) beside.set(x, m = new Map()); m.set(y, (m.get(y) ?? 0) + w); } };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = [0, 1, 2].map((k) => mesh.pointId[mesh.indices[i + k]]);
    if (!ids.every((id) => near[id])) continue;
    const size = len(cross(sub(place[ids[1]], place[ids[0]]), sub(place[ids[2]], place[ids[0]])));
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [ids[k], ids[(k + 1) % 3], ids[(k + 2) % 3]];
      link(a, b, Math.max(1e-3, dot(sub(place[a], place[c]), sub(place[b], place[c])) / Math.max(1e-12, size)) / 2);
      area.set(a, (area.get(a) ?? 0) + size / 6);
    }
  }

  // ---- every stretch of loose points that hangs together
  const seen = new Uint8Array(points), stretches: Stretch[] = [];
  for (let id = 0; id < points; id++) if (loose(id) && !seen[id]) {
    // In rings from a point at one end, so that neighbours have numbers close together.
    const walk = (from: number, mark: boolean): number[] => { const list = [from], had = new Set(list); for (let i = 0; i < list.length; i++) for (const q of [...(beside.get(list[i])?.keys() ?? [])].sort((a, b) => a - b)) if (loose(q) && !had.has(q)) { had.add(q); list.push(q); } if (mark) for (const q of list) seen[q] = 1; return list; };
    const ids = walk(walk(id, false).at(-1)!, true).reverse();
    stretches.push(stretch(ids, beside, area, place));
  }

  const rests = new Map<number, ReturnType<typeof frameOf>>(), restAt = (v: number): ReturnType<typeof frameOf> => { let f = rests.get(v); if (!f) rests.set(v, f = frameOf(still.get(names[mesh.vertexPart[v]])!, chartOf(v), mesh.uv[2 * v], mesh.uv[2 * v + 1])); return f; };
  const chartOf = (v: number): string => mesh.parts[mesh.vertexPart[v]].charts[mesh.vertexChart[v]].id;
  const pose = (posed: ReadonlyMap<string, Carrier>): Mesh => {
    const positions = mesh.positions.slice(), surfaceNormals = mesh.surfaceNormals.slice(), bend = mesh.bend.slice(), put = new Map<number, Vec3>();
    for (let v = 0; v < n; v++) {
      const c = posed.get(names[mesh.vertexPart[v]]);
      if (!c || !known(v)) continue;
      const id = mesh.pointId[v], s = c.evaluate(chartOf(v), mesh.uv[2 * v], mesh.uv[2 * v + 1]);
      // Copies of one point take over its bytes, so rounding in two charts cannot open a crack.
      let p = put.get(id);
      if (!p) put.set(id, p = mad(s.point, s.normal, mesh.relief[v]));
      if (!loose(id)) positions.set(p, 3 * v);
      surfaceNormals.set(s.normal, 3 * v);
      bend[v] = bendTowards(mesh.relief[v], s.curvature);
    }
    // For a known point: how far it has turned, less no turn at all, and its shift about the middle of the stretch.
    const inside = new Map<number, Float64Array>();
    for (const { ids, centre, from, solve } of stretches) {
      const moves = new Map<number, Float64Array>(), moveOf = (id: number): Float64Array => {
        let m = moves.get(id);
        if (m) return m;
        moves.set(id, m = new Float64Array(12));
        const v = first[id], c = v < 0 ? undefined : posed.get(names[mesh.vertexPart[v]]);
        if (!c) return m;
        const a = restAt(v), b = frameOf(c, chartOf(v), mesh.uv[2 * v], mesh.uv[2 * v + 1]), now = mad(b.at, b.axes[2], mesh.relief[v]), arm = sub(place[id], centre);
        for (let r = 0; r < 3; r++) {
          for (let k = 0; k < 3; k++) m[3 * r + k] = b.axes[0][r] * a.axes[0][k] + b.axes[1][r] * a.axes[1][k] + b.axes[2][r] * a.axes[2][k] - +(r === k);
          m[9 + r] = now[r] - place[id][r] - m[3 * r] * arm[0] - m[3 * r + 1] * arm[1] - m[3 * r + 2] * arm[2];
        }
        return m;
      };
      const all = Array.from({ length: 12 }, () => new Float64Array(ids.length));
      for (const [i, id, w] of from) { const m = moveOf(id); for (let k = 0; k < 12; k++) all[k][i] += w * m[k]; }
      for (const b of all) if (b.some((x) => x !== 0)) solve(b);
      ids.forEach((id, i) => { inside.set(id, Float64Array.from(all, (b) => b[i])); const p = place[id], arm = sub(p, centre); put.set(id, [0, 1, 2].map((r) => p[r] + all[9 + r][i] + all[3 * r][i] * arm[0] + all[3 * r + 1][i] * arm[1] + all[3 * r + 2][i] * arm[2]) as unknown as Vec3); });
    }
    for (let v = 0; v < n; v++) {
      const id = mesh.pointId[v], m = inside.get(id);
      if (!m) continue;
      positions.set(put.get(id)!, 3 * v);
      if (known(v)) continue;
      const q = [0, 1, 2].map((k) => mesh.surfaceNormals[3 * v + k]);
      surfaceNormals.set(unit([0, 1, 2].map((r) => q[r] + m[3 * r] * q[0] + m[3 * r + 1] * q[1] + m[3 * r + 2] * q[2]) as unknown as Vec3), 3 * v);
    }
    return { ...mesh, positions, surfaceNormals, bend };
  };
  return { pose, between: Uint8Array.from(mesh.pointId, (id) => +loose(id)) };
}

/** Least sum over the surface of the squared Laplacian, with everything round the stretch held. */
function stretch(ids: number[], beside: ReadonlyMap<number, ReadonlyMap<number, number>>, area: ReadonlyMap<number, number>, place: readonly Vec3[]): Stretch {
  const n = ids.length, at = new Map(ids.map((id, i) => [id, i])), rows = new Set(ids), left: Map<number, number>[] = ids.map(() => new Map()), right = new Map<string, [number, number, number]>();
  for (const id of ids) for (const q of beside.get(id)!.keys()) rows.add(q);
  for (const row of rows) {
    const list = [...beside.get(row)!], own = list.reduce((s, [, w]) => s + w, 0), all: [number, number][] = [[row, own], ...list.map(([q, w]): [number, number] => [q, -w])], share = 1 / area.get(row)!;
    for (const [a, x] of all) {
      const i = at.get(a);
      if (i === undefined) continue;
      for (const [b, y] of all) {
        const j = at.get(b), w = x * y * share;
        if (j === undefined) { const key = `${i} ${b}`, e = right.get(key); if (e) e[2] -= w; else right.set(key, [i, b, -w]); }
        else if (j <= i) left[i].set(j, (left[i].get(j) ?? 0) + w);
      }
    }
  }
  // Cholesky, each row from its first entry on.
  const start = left.map((m) => Math.min(...m.keys())), room = start.reduce((s, x, i) => s + i - x + 1, 0);
  if (room > MOST) throw new Error(`a blend of ${n} points is too large to follow`);
  const L = left.map((m, i) => { const r = new Float64Array(i - start[i] + 1); for (const [j, w] of m) r[j - start[i]] = w; return r; });
  for (let i = 0; i < n; i++) {
    const a = L[i], s = start[i];
    for (let j = s; j < i; j++) {
      const b = L[j], t = start[j], k0 = Math.max(s, t);
      let x = a[j - s];
      for (let k = k0; k < j; k++) x -= a[k - s] * b[k - t];
      a[j - s] = x / b[j - t];
    }
    let d = a[i - s];
    const floor = 1e-14 * d;
    for (let k = s; k < i; k++) d -= a[k - s] ** 2;
    a[i - s] = Math.sqrt(Math.max(d, floor));
  }
  const solve = (b: Float64Array): void => {
    for (let i = 0; i < n; i++) { const a = L[i], s = start[i]; let x = b[i]; for (let k = s; k < i; k++) x -= a[k - s] * b[k]; b[i] = x / a[i - s]; }
    for (let i = n - 1; i >= 0; i--) { const a = L[i], s = start[i], x = b[i] /= a[i - s]; for (let k = s; k < i; k++) b[k] -= a[k - s] * x; }
  };
  const centre = [0, 1, 2].map((k) => ids.reduce((s, id) => s + place[id][k], 0) / n) as unknown as Vec3;
  return { ids, centre, from: [...right.values()], solve };
}
