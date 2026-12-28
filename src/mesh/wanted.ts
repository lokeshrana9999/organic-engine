// How long the edges of a mesh may be at a place so that it stays within a given distance of the exact surface, and a mesh made
// that fine. Curvature says it: flat and straight stretches need nothing, however thin they are or however fast they taper.
import { type Carrier, type CoarsePlace, type DetailLayer, type Mesh, type PlaceArea, type Vec2, type Vec3 } from '../contract/types.ts';
import { add, cross, dist, len, mul, sub } from '../math/vec.ts';
import { refine, type Wanted } from './refine.ts';

/** The largest share of a wall that flat triangles may cut off at a curve, whatever the error asked for. */
const OF_WALL = 0.05;
/** A place that has a name gets this many edges across it near its border. */
const ACROSS_PLACE = 4;
/** How much longer the edges may get per mm away from a finer place. From one triangle to the next that is a factor of 1.5 at most. */
const GRADE = 0.5;
/** Rounds of making the mesh finer; each takes over what the one before has shown to be needed. */
const ROUNDS = 4;
/** Edges at most this much longer than wanted are not worth a word: they are held by the border of a join. */
const SLACK = 1.25;

/** An edge length at which triangles stay within `error` of a surface that curves by `k` everywhere: the farthest point of an even triangle is its middle. */
const chord = (error: number, k: number): number => (k > 0 ? Math.sqrt((6 * error) / k) : Infinity);
/** And the other way round. */
const errorOf = (long: number, wanted: number, error: number): number => error * (long / wanted) ** 2;

export interface Asked { error: number; /** The place across the wall from an address, where there is one. */ across?: (chart: string, u: number, v: number) => Vec3 | undefined; layers: readonly DetailLayer[]; places: readonly PlaceArea[]; /** Wishes of whatever else is on the surface. */ more?: readonly Wanted[] }

/** The edge length wanted at each address of a shape, and how far apart to look for places that want more, mm. */
export function wantedOn(c: Carrier, { error, across, layers, places, more = [] }: Asked): { wanted: Wanted; probe: number } {
  const own = layers.filter((l) => l.part === c.part), borders = places.filter((p) => p.part === c.part).flatMap((p) => p.areas.flatMap(({ chart, outline }) => (outline ? [bordered(c, chart, outline)] : [])));
  const raised = (chart: string, u: number, v: number, du: number, dv: number): number => own.reduce((sum, l) => {
    // Slopes a little to both sides, close enough together to see the smallest feature.
    const step = l.wavelength / 12, a = du > 1e-9 ? Math.min(0.05, step / du) : 0, b = dv > 1e-9 ? Math.min(0.05, step / dv) : 0, bent = (d: 0 | 1, x: number, size: number): number => {
      if (!x) return 0;
      const at = (s: number): [number, number] => (d ? [u, Math.min(1, Math.max(0, v + s))] : [Math.min(1, Math.max(0, u + s)), v]), [p, q] = [at(-x), at(x)], far = q[d] - p[d];
      return far > 0 ? Math.abs(l.height(chart, ...q).slope[d] - l.height(chart, ...p).slope[d]) / far / size ** 2 : 0;
    };
    return sum + bent(0, a, du) + bent(1, b, dv);
  }, 0);
  // The same vertices are asked about in every round, and a bent shape takes long to answer.
  const known = new Map<string, number>();
  const wanted: Wanted = (chart, u, v) => { const key = `${chart} ${u} ${v}`; let x = known.get(key); if (x === undefined) known.set(key, (x = least(chart, u, v))); return x; };
  const least: Wanted = (chart, u, v) => {
    const s = c.evaluate(chart, u, v), du = len(s.du), dv = len(s.dv), bend = Math.max(Math.abs(s.curvature[0]), Math.abs(s.curvature[1])), k = (Number.isFinite(bend) ? bend : 0) + (own.length ? raised(chart, u, v, du, dv) : 0);
    let e = error;
    if (k > 0 && across) { const other = across(chart, u, v); if (other) e = Math.min(e, OF_WALL * dist(s.point, other)); }
    let long = chord(e, k);
    for (const b of borders) if (b.chart === chart) { const far = b.off(u, v, s.du, s.dv); long = Math.min(long, b.width / ACROSS_PLACE + GRADE * Math.max(0, far - b.width / ACROSS_PLACE)); }
    for (const w of more) long = Math.min(long, w(chart, u, v));
    return long;
  };
  return { wanted, probe: Math.min(Infinity, ...own.map((l) => l.wavelength / 4), ...borders.map((b) => b.width / ACROSS_PLACE)) };
}

/** The border of a place: how wide the place is, and how far an address is from it, mm. */
function bordered(c: Carrier, chart: string, outline: readonly Vec2[]): { chart: string; width: number; off(u: number, v: number, du: Vec3, dv: Vec3): number } {
  const at = outline.map(([u, v]) => c.evaluate(chart, u, v).point), round = at.reduce((s, p, i) => s + dist(p, at[(i + 1) % at.length]), 0);
  const area = mul(at.reduce<Vec3>((s, p, i) => { const q = at[(i + 1) % at.length]; return add(s, cross(sub(p, at[0]), sub(q, at[0]))); }, [0, 0, 0]), 0.5);
  // Of a long strip that is its width. One that is rolled up shows less area this way, so its mesh comes out finer than need be.
  const width = Math.max((2 * len(area)) / round, round / 200);
  // An outline can have thousands of points, and it only has to be known where it runs: its corners and some between them.
  const every = Math.ceil(outline.length / 100), line = outline.filter((p, i) => {
    const a = outline[(i + outline.length - 1) % outline.length], b = outline[(i + 1) % outline.length], x: Vec3 = [p[0] - a[0], p[1] - a[1], 0], y: Vec3 = [b[0] - p[0], b[1] - p[1], 0];
    return i % every === 0 || !(x[0] * y[0] + x[1] * y[1] > 0.95 * len(x) * len(y));
  });
  return { chart, width, off: (u, v, du, dv) => line.reduce((least, [a, b], i) => {
    const [p, q] = line[(i + 1) % line.length], x = p - a, y = q - b, l = x * x + y * y, s = l > 0 ? Math.min(1, Math.max(0, ((u - a) * x + (v - b) * y) / l)) : 0, [m, n] = [a + s * x - u, b + s * y - v];
    return Math.min(least, Math.hypot(du[0] * m + dv[0] * n, du[1] * m + dv[1] * n, du[2] * m + dv[2] * n));
  }, Infinity) };
}

/** The mesh as fine as it is wanted everywhere, or nothing where that takes more than `room` further vertices. */
export function finer(start: Mesh, c: Carrier, { wanted, probe }: ReturnType<typeof wantedOn>, room: number, longer = 1, upright = false): { mesh: Mesh; added: number } | undefined {
  let mesh = start, added = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const got = refine(mesh, c, graded(mesh, c, (chart, u, v) => longer * wanted(chart, u, v)), probe, room - added, undefined, upright);
    if (!got) return undefined;
    if (!got.added) break;
    ({ mesh } = got);
    added += got.added;
  }
  return { mesh, added };
}

/** The same wishes, with no more than so much growth from a place to the next, as far as the vertices of a mesh show it. */
function graded(mesh: Mesh, c: Carrier, own: Wanted): Wanted {
  const part = mesh.parts.findIndex((p) => p.name === c.part), { charts } = c, { indices: ix, uv, pointId, vertexChart } = mesh, least = new Map<number, number>(), next = new Map<number, Map<number, number>>(), mine: number[] = [];
  const at = (i: number): Vec3 => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]], lower = (p: number, x: number): void => { if (x < (least.get(p) ?? Infinity)) least.set(p, x); };
  const seen = new Set<number>();
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    if (mesh.trianglePart[t] !== part) continue;
    const v = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]], one = v.every((i) => vertexChart[i] < charts.length && vertexChart[i] === vertexChart[v[0]]);
    if (one) mine.push(t);
    // A blend is as fine as it is, and what is beside it follows. It has slivers, so its longest edges count.
    else { const size = Math.max(...v.map((i, k) => dist(at(i), at(v[(k + 1) % 3])))); for (const i of v) lower(pointId[i], size); }
    for (let k = 0; k < 3; k++) {
      const [a, b] = [v[k], v[(k + 1) % 3]], [p, q] = [pointId[a], pointId[b]], far = dist(at(a), at(b));
      if (!next.has(p)) next.set(p, new Map());
      if (!next.has(q)) next.set(q, new Map());
      next.get(p)!.set(q, far); next.get(q)!.set(p, far);
      if (one && !seen.has(a)) { seen.add(a); lower(p, own(charts[vertexChart[a]].id, uv[2 * a], uv[2 * a + 1])); }
    }
  }
  // From the finest places outwards.
  const heap = [...least].filter(([, x]) => Number.isFinite(x)).sort((a, b) => a[1] - b[1]), queue: [number, number][][] = [heap];
  while (queue.length) {
    const wave = queue.pop()!, changed = new Map<number, number>();
    for (const [p, x] of wave) if (x <= least.get(p)!) for (const [q, far] of next.get(p) ?? []) { const y = x + GRADE * far; if (y < (least.get(q) ?? Infinity)) { least.set(q, y); changed.set(q, y); } }
    if (changed.size) queue.push([...changed].sort((a, b) => a[1] - b[1]));
  }
  const CELLS = 48, cell = (x: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor(x * CELLS))), cells = new Map<number, number[]>();
  for (const t of mine) {
    const v = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]], us = v.map((i) => uv[2 * i]), vs = v.map((i) => uv[2 * i + 1]), chart = vertexChart[v[0]];
    for (let i = cell(Math.min(...us)); i <= cell(Math.max(...us)); i++) for (let j = cell(Math.min(...vs)); j <= cell(Math.max(...vs)); j++) { const key = (chart * CELLS + i) * CELLS + j, had = cells.get(key); if (had) had.push(t); else cells.set(key, [t]); }
  }
  const index = new Map(charts.map((x, i) => [x.id, i]));
  return (chart, u, v) => {
    const mineHere = own(chart, u, v);
    for (const t of cells.get((index.get(chart)! * CELLS + cell(u)) * CELLS + cell(v)) ?? []) {
      const [a, b, d] = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]], bu = uv[2 * b] - uv[2 * a], bv = uv[2 * b + 1] - uv[2 * a + 1], cu = uv[2 * d] - uv[2 * a], cv = uv[2 * d + 1] - uv[2 * a + 1], x = u - uv[2 * a], y = v - uv[2 * a + 1];
      const all = bu * cv - cu * bv, q = (x * cv - cu * y) / all, r = (bu * y - x * bv) / all;
      if (!(Math.min(q, r, 1 - q - r) >= -1e-9)) continue;
      const [l, m, n] = [a, b, d].map((i) => least.get(pointId[i]) ?? Infinity);
      return Math.min(mineHere, Number.isFinite(l + m + n) ? (1 - q - r) * l + q * m + r * n : Infinity);
    }
    return mineHere;
  };
}

/** Whether a triangle has come to lie the wrong way round: an outline that curves within the length of an edge draws its middle past the triangles behind it. */
export function overturned(mesh: Mesh): boolean {
  const { indices: ix, positions: p, surfaceNormals: n, vertexChart } = mesh, at = (i: number): Vec3 => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    const [a, b, c] = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]], face = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    // The blend of a join is left as it was made, and so are the slivers beside it.
    if (len(face) > 1e-9 && vertexChart[a] === vertexChart[b] && vertexChart[a] === vertexChart[c] && vertexChart[a] < mesh.parts[mesh.trianglePart[t]].charts.length && [a, b, c].every((i) => face[0] * n[3 * i] + face[1] * n[3 * i + 1] + face[2] * n[3 * i + 2] <= 0)) return true;
  }
  return false;
}

/** Where a mesh is coarser than wanted: triangles that hang together, with the error that is left there at most. */
export function coarsePlaces(mesh: Mesh, c: Carrier, wanted: Wanted, error: number): CoarsePlace[] {
  const part = mesh.parts.findIndex((p) => p.name === c.part), { indices: ix, uv, vertexChart, pointId } = mesh, left = new Map<number, number>(), at = (i: number): Vec3 => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]], by = new Map<number, number[]>();
  const middle = (t: number): Vec3 => mul([0, 1, 2].map((k) => at(ix[3 * t + k])).reduce(add), 1 / 3);
  for (let t = 0; t < mesh.trianglePart.length; t++) {
    const v = [ix[3 * t], ix[3 * t + 1], ix[3 * t + 2]], chart = vertexChart[v[0]];
    if (mesh.trianglePart[t] !== part || chart >= c.charts.length || v.some((i) => vertexChart[i] !== chart)) continue;
    const long = Math.max(...v.map((i, k) => dist(at(i), at(v[(k + 1) % 3])))), least = Math.min(...[...v.map((i): Vec2 => [uv[2 * i], uv[2 * i + 1]]), [0, 1].map((d) => (uv[2 * v[0] + d] + uv[2 * v[1] + d] + uv[2 * v[2] + d]) / 3) as unknown as Vec2].map(([a, b]) => wanted(c.charts[chart].id, a, b)));
    if (long <= SLACK * least) continue;
    left.set(t, errorOf(long, least, error));
    for (const i of v) by.set(pointId[i], [...(by.get(pointId[i]) ?? []), t]);
  }
  const done = new Set<number>(), out: CoarsePlace[] = [];
  for (const t of left.keys()) {
    if (done.has(t)) continue;
    const list = [t];
    done.add(t);
    for (let i = 0; i < list.length; i++) for (let k = 0; k < 3; k++) for (const n of by.get(pointId[ix[3 * list[i] + k]])!) if (!done.has(n)) { done.add(n); list.push(n); }
    const worst = list.reduce((a, b) => (left.get(b)! > left.get(a)! ? b : a));
    out.push({ part: c.part, triangles: Uint32Array.from(list).sort(), at: middle(worst), mm: left.get(worst)! });
  }
  return out.sort((a, b) => b.mm - a.mm);
}
