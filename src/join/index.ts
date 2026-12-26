// Method 1 of D13: a Manifold union of the two sides, then a smooth, finer strip in place of its seam.
//
//   1  unite both meshes; keep the triangles that come out whole, with their own vertices and addresses
//   2  find the curve where the exact shapes cross, starting from the loop where the meshes do
//   3  lay a strip along it that rounds the crease off (blend.ts)
//   4  cut the old triangles away under the strip and fill the ring between with new ones (ring.ts)
//
// New points on a part lie on its exact shape and carry the address found there; only the rounding has none. A strip
// that folds or does not fit is tried again narrower. What comes out has been looked at for holes and turned
// triangles, but only the checker can say that it is valid.
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { Issue, Mesh, Vec3 } from '../contract/types.ts';
import { add, cross, dist, dot, len, mul, sub } from '../math/vec.ts';
import { layStrip, type Node, type Strip } from './blend.ts';
import { fillRing } from './ring.ts';
import { Seam, toSegment } from './seam.ts';
import { Shape, type Spot } from './shape.ts';
import type { JoinInput, JoinMethod, JoinResult } from './types.ts';
import { unite, type Union } from './union.ts';

/** How far the blend reaches on each side, in shares of the furthest it may, widest first. */
const REACHES = [0.85, 0.65, 0.5, 0.35, 0.25];
/** Room between the strip and the old triangles, in mesh edges. */
const ROOM = 0.4;
/** A triangle lower than this many mm is as good as a line. */
const LEAST_HEIGHT = 1e-5;

/** A point of the new surface. On an old vertex `old` lists the vertices of its mesh there; the rest is as in Node. */
interface Point extends Node {
  old?: number[];
  /** The side whose surface it lies on, for the vertex to name. */
  side: number;
}

interface Triangle {
  side: number;
  v: [number, number, number];
}

class Misfit extends Error {}

export const manifoldJoin: JoinMethod = { name: 'Manifold union with a rounded seam', join };

function join(input: JoinInput): JoinResult {
  const { join: j, edge } = input, sides = [input.a, input.b], names = [j.a, j.b];
  const issues: Issue[] = [];
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message, parts: names, ...more }); };
  const parts = sides.map(({ mesh }, i) => mesh.parts.findIndex((p) => p.name === names[i]));
  if (!(j.radius > 0 && Number.isFinite(j.radius))) refuse('bad-radius', 'The radius of a join must be above 0.', { observed: j.radius, limit: 0, unit: 'mm' });
  if (!(edge > 0 && Number.isFinite(edge))) refuse('bad-edge', 'The edge length must be above 0.', { observed: edge, limit: 0, unit: 'mm' });
  const twice = input.a.mesh.parts.find((p) => input.b.mesh.parts.some((q) => q.name === p.name));
  if (twice) refuse('duplicate-part', `Both sides have a part called '${twice.name}'. Addresses need distinct names.`);
  sides.forEach(({ mesh, carrier }, i) => {
    if (parts[i] < 0) refuse('unknown-part', `The mesh of this side has no part called '${names[i]}'.`, { parts: [names[i]] });
    if (carrier?.part !== names[i]) {
      refuse('no-exact-shape', `The exact shape of '${names[i]}' is needed to place new points on it.`, { parts: [names[i]], hint: 'Give the carrier of the part that the join names, also when its mesh already holds other parts.' });
    }
    if (mesh.relief.some((h) => h !== 0)) refuse('relief-before-join', `'${names[i]}' already has relief on it, and the join works on the bare shape.`, { parts: [names[i]], hint: 'Join first, then add relief.' });
  });
  if (issues.length) return { status: 'invalid-input', issues };

  let united: Union;
  try {
    united = unite(input.a.mesh, input.b.mesh);
  } catch (error) {
    refuse('not-a-solid', `The union could not be made: ${error instanceof Error ? error.message : String(error)}`);
    return { status: 'invalid-input', issues };
  }
  if (!united.loops.length) {
    refuse('parts-do-not-cross', `'${j.a}' and '${j.b}' do not cross, so there is nothing to join.`, { hint: 'Move one so that it reaches into the other.' });
    return { status: 'infeasible', issues };
  }
  const shapes = sides.map(({ mesh, carrier }, i) => new Shape(carrier as NonNullable<typeof carrier>, mesh, parts[i], edge)) as [Shape, Shape];
  const seams: Seam[] = [];
  for (const loop of united.loops) {
    const seam = Seam.from(loop, shapes, j.radius, edge);
    if (seam) seams.push(seam);
    else refuse('no-clean-crossing', 'The surfaces only graze each other here, or cross where another part is in the way.', { at: loop[0], hint: 'Let one reach deeper into the other, or meet it at a steeper angle.' });
  }
  if (issues.length) return { status: 'infeasible', issues };

  let why = '';
  for (const share of REACHES) {
    try {
      return { status: 'ok', mesh: build(input, parts, united, shapes, seams, share * MARKS.bandRadii * j.radius), issues: [] };
    } catch (error) {
      if (!(error instanceof Misfit)) throw error;
      why = error.message;
    }
  }
  refuse('no-room-for-blend', `No rounding of any width fits here: ${why}.`, { at: seams[0].at(0)?.p, observed: j.radius, limit: j.radius, unit: 'mm', hint: 'Use shorter edges, or keep other joins and tight bends further away.' });
  return { status: 'infeasible', issues };
}

/** The joined mesh for one width of the blend. Throws a Misfit when that width does not work out. */
function build({ a, b, edge }: JoinInput, parts: readonly number[], united: Union, shapes: readonly [Shape, Shape], seams: readonly Seam[], reach: number): Mesh {
  const meshes = [a.mesh, b.mesh], points: Point[] = [], triangles: Triangle[] = [];
  const strips = seams.map((seam) => {
    const strip = layStrip(seam, shapes, reach, edge);
    if (!strip) throw new Misfit('the strip along the seam folds');
    return strip;
  });
  const grids = strips.map((strip) => addStrip(strip, points, triangles));

  const kept = meshes.map((mesh, side) => {
    const keep = clear(mesh, united.whole[side], parts[side], strips, side, ROOM * edge);
    const known = new Map<number, number>(), holes = holesOf(mesh, keep);
    if (holes.length !== seams.length) throw new Misfit('the mesh around the seam does not open into one ring for each crossing');
    const free = new Set(grids.map((_, i) => i));
    for (const hole of holes) {
      const middle = placeOf(mesh, hole[0]);
      const nearest = [...free].reduce((x, y) => (seams[y].distance(middle) < seams[x].distance(middle) ? y : x));
      free.delete(nearest);
      const row = side ? grids[nearest].at(-1) as number[] : grids[nearest][0];
      const around = hole.map((v) => {
        const id = mesh.pointId[v];
        if (!known.has(id)) {
          known.set(id, points.length);
          points.push(oldPoint(mesh, id, parts[side], side, shapes[side]));
        }
        return known.get(id) as number;
      });
      const ids = [...row, ...around], ring = fillRing(row.map((v) => points[v]), around.map((v) => points[v]), side ? 1 : -1, (x, y) => !shared(points[ids[x]], points[ids[y]], shapes[side]));
      if (!ring) throw new Misfit('the ring around the blend cannot be laid flat');
      for (let i = 0; i < ring.length; i += 3) triangles.push({ side, v: [ids[ring[i]], ids[ring[i + 1]], ids[ring[i + 2]]] });
    }
    return keep;
  });
  const split = splitAtBorders(points, triangles, shapes);
  inspect(points, split);
  return emit(meshes, parts, kept, points, split, shapes);
}

function addStrip({ rows, middle }: Strip, points: Point[], triangles: Triangle[]): number[][] {
  const ids = rows.map((row, r) => row.map((node) => points.push({ ...node, side: r <= middle ? 0 : 1 }) - 1));
  const back = leaning(rows);
  for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < rows[r].length; i++) {
    const k = (i + 1) % rows[r].length, side = r < middle ? 0 : 1, [a, b, c, d] = [ids[r][i], ids[r + 1][i], ids[r + 1][k], ids[r][k]];
    if (back[i]) triangles.push({ side, v: [a, b, d] }, { side, v: [b, c, d] });
    else triangles.push({ side, v: [a, b, c] }, { side, v: [a, c, d] });
  }
  return ids;
}

/**
 * Which way the cells between each column and the next are cut in two: along the shorter diagonal, as the longer one stands
 * off a surface that bends across it. One way for a whole column, and changing seldom, so that the grid stays regular.
 */
function leaning(rows: readonly Node[][]): boolean[] {
  const n = rows[0].length, slant = rows[0].map((_, i) => {
    const k = (i + 1) % n;
    let one = 0, other = 0;
    for (let r = 0; r + 1 < rows.length; r++) {
      one += dist(rows[r][i].p, rows[r + 1][k].p);
      other += dist(rows[r + 1][i].p, rows[r][k].p);
    }
    return (one - other) / (one + other);
  });
  return slant.map((_, i) => [-2, -1, 0, 1, 2].reduce((s, d) => s + slant[(i + d + n) % n], 0) > 0);
}

// ---------------------------------------------------------------- the old mesh

const placeOf = (mesh: Mesh, v: number): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];

/** Which triangles stay: those outside the other side that are clear of the strips and beyond them. */
function clear(mesh: Mesh, whole: Uint8Array, part: number, strips: readonly Strip[], side: number, room: number): Uint8Array {
  const keep = whole.slice(), nt = keep.length;
  // The rows on this side's own surface make a belt. What lies inside it goes too, as it hangs on to the cut.
  const belts = strips.map(({ rows, blend }) => {
    const own = side ? rows.slice(blend[1]) : rows.slice(0, blend[0] + 1), all = own.flat().map((x) => x.p);
    const middle = mul(all.reduce(add), 1 / all.length);
    return { own, middle, radius: Math.max(...all.map((p) => dist(p, middle))) + room };
  });
  const near = new Map<number, boolean>();
  const isNear = (p: Vec3): boolean => belts.some(({ own, middle, radius }) => dist(p, middle) < radius
    && own.some((row) => row.some((x, i) => toSegment(p, x.p, row[(i + 1) % row.length].p).distance < room)));
  const drop = (t: number): void => {
    const corners = [0, 1, 2].map((k) => mesh.indices[3 * t + k]);
    if (mesh.trianglePart[t] !== part || corners.some((v) => mesh.vertexChart[v] === NO_CHART)) throw new Misfit('another join is too near');
    keep[t] = 0;
  };
  for (let t = 0; t < nt; t++) {
    if (!keep[t]) continue;
    const ids = [0, 1, 2].map((k) => mesh.indices[3 * t + k]), p = ids.map((v) => placeOf(mesh, v));
    const corner = ids.some((v, k) => {
      if (!near.has(v)) near.set(v, isNear(p[k]));
      return near.get(v);
    });
    // A long triangle may pass close by with all its corners further off.
    const passes = (): boolean => [0, 1, 2].some((k) => {
      const q = p[(k + 1) % 3], n = Math.ceil(dist(p[k], q) / (room || 1));
      return n > 1 && Array.from({ length: n - 1 }, (_, i) => (i + 1) / n).some((s) => isNear([0, 1, 2].map((d) => p[k][d] + s * (q[d] - p[k][d])) as unknown as Vec3));
    });
    if (corner || passes()) drop(t);
  }
  const across = new Map<number, number>(), id = (i: number): number => mesh.pointId[mesh.indices[i]], after = (i: number): number => (i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < mesh.indices.length; i++) across.set(id(i) * PAIR + id(after(i)), Math.floor(i / 3));
  const open = Array.from(whole.keys()).filter((t) => !whole[t]);
  for (let t = open.pop(); t !== undefined; t = open.pop()) for (let k = 0; k < 3; k++) {
    const u = across.get(id(after(3 * t + k)) * PAIR + id(3 * t + k));
    if (u === undefined || !keep[u]) continue;
    drop(u);
    open.push(u);
  }
  // Where the hole touches itself at a point it would not be one ring: open it there.
  for (;;) {
    const out = new Map<number, number>(), pinched = new Set<number>();
    for (const [x] of borderOf(mesh, keep)) {
      out.set(mesh.pointId[x], (out.get(mesh.pointId[x]) ?? 0) + 1);
      if (out.get(mesh.pointId[x]) as number > 1) pinched.add(mesh.pointId[x]);
    }
    if (!pinched.size) return keep;
    for (let t = 0; t < nt; t++) if (keep[t] && [0, 1, 2].some((k) => pinched.has(mesh.pointId[mesh.indices[3 * t + k]]))) drop(t);
  }
}

/** Two point numbers as one: a * PAIR + b. Exact for up to 67 million points. */
const PAIR = 2 ** 26;

/** Edges of the kept triangles with nothing kept on their other side, as two vertices each. */
function borderOf(mesh: Mesh, keep: Uint8Array): [number, number][] {
  const edges = new Map<number, [number, number]>();
  for (let i = 0; i < mesh.indices.length; i++) if (keep[Math.floor(i / 3)]) {
    const x = mesh.indices[i], y = mesh.indices[i % 3 === 2 ? i - 2 : i + 1];
    edges.set(mesh.pointId[x] * PAIR + mesh.pointId[y], [x, y]);
  }
  return [...edges.values()].filter(([x, y]) => !edges.has(mesh.pointId[y] * PAIR + mesh.pointId[x]));
}

function holesOf(mesh: Mesh, keep: Uint8Array): number[][] {
  const next = new Map(borderOf(mesh, keep).map(([x, y]) => [mesh.pointId[x], { x, y }])), out: number[][] = [];
  for (const start of [...next.keys()]) {
    const hole: number[] = [];
    for (let e = next.get(start), id = start; e; e = next.get(id)) {
      hole.push(e.x);
      next.delete(id);
      id = mesh.pointId[e.y];
    }
    if (hole.length > 2) out.push(hole);
  }
  return out;
}

function oldPoint(mesh: Mesh, id: number, part: number, side: number, shape: Shape): Point {
  const old: number[] = [];
  for (let v = 0; v < mesh.pointId.length; v++) if (mesh.pointId[v] === id && mesh.vertexPart[v] === part && mesh.vertexChart[v] !== NO_CHART) old.push(v);
  if (!old.length) throw new Misfit('another join is too near');
  const spots = old.map((v): Spot => {
    const chart = mesh.vertexChart[v], u = mesh.uv[2 * v], w = mesh.uv[2 * v + 1];
    return { chart, u, v: w, s: shape.carrier.evaluate(shape.carrier.charts[chart].id, u, w) };
  });
  return { p: placeOf(mesh, old[0]), normal: spots[0].s.normal, spots, bend: 0, old, side };
}

// ---------------------------------------------------------------- charts

const shared = (x: Point, y: Point, shape: Shape): boolean => !x.spots.length || !y.spots.length || x.spots.some((s) => y.spots.some((t) => shape.sameSheet(s, t)));

/** Splits every triangle that spans two charts, or the line where one meets itself, along the border on the exact shape. */
function splitAtBorders(points: Point[], triangles: readonly Triangle[], shapes: readonly [Shape, Shape]): Triangle[] {
  const cuts = new Map<string, number>(), out: Triangle[] = [];
  const cut = (side: number, x: number, y: number): number => {
    const [p, q] = x < y ? [x, y] : [y, x], key = `${p},${q}`, known = cuts.get(key);
    if (known !== undefined) return known;
    let made = -1;
    // An edge of the blend's outline belongs to the part it lies on, whichever triangle asks.
    if (points[p].side === points[q].side && !shared(points[p], points[q], shapes[points[p].side])) {
      const at = shapes[side].border(points[p].spots[0], points[q].spots[0]);
      if (at) made = points.push({ p: at.before.s.point, normal: at.before.s.normal, spots: [at.before, at.after], bend: 0, side }) - 1;
    }
    cuts.set(key, made);
    return made;
  };
  for (const { side, v } of triangles) {
    const m = [0, 1, 2].map((k) => cut(side, v[k], v[(k + 1) % 3])), n = m.filter((x) => x >= 0).length;
    const put = (...w: [number, number, number]): void => { out.push({ side, v: w }); };
    if (!n) put(...v);
    else if (n === 1) {
      const k = m.findIndex((x) => x >= 0), [p, q, r] = [v[k], v[(k + 1) % 3], v[(k + 2) % 3]];
      put(p, m[k], r);
      put(m[k], q, r);
    } else if (n === 2) {
      // The corner between the two cuts comes off; what is left has four sides.
      const k = m.findIndex((x) => x < 0), p = v[k], q = v[(k + 1) % 3], r = v[(k + 2) % 3], x = m[(k + 1) % 3], y = m[(k + 2) % 3];
      put(x, r, y);
      if (dist(points[p].p, points[x].p) <= dist(points[q].p, points[y].p)) {
        put(p, q, x);
        put(p, x, y);
      } else {
        put(p, q, y);
        put(q, x, y);
      }
    } else {
      put(m[0], m[1], m[2]);
      for (let k = 0; k < 3; k++) put(v[k], m[k], m[(k + 2) % 3]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- the new mesh

/** Throws a Misfit when a new triangle faces the wrong way or is as good as a line. */
function inspect(points: readonly Point[], triangles: readonly Triangle[]): void {
  for (const { v } of triangles) {
    const [p, q, r] = v.map((i) => points[i].p), n = cross(sub(q, p), sub(r, p)), twice = len(n);
    if (!(twice / Math.max(dist(p, q), dist(q, r), dist(r, p)) > LEAST_HEIGHT)) throw new Misfit('a triangle beside the blend has no height');
    if (!v.every((i) => dot(mul(n, 1 / twice), points[i].normal) > 0)) throw new Misfit('a triangle beside the blend is turned over');
  }
}

/** Old vertices first, in their old order and with their old bytes, then the new ones. */
function emit(meshes: readonly Mesh[], parts: readonly number[], kept: readonly Uint8Array[], points: readonly Point[], triangles: readonly Triangle[], shapes: readonly [Shape, Shape]): Mesh {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], bend: number[] = [], chart: number[] = [], part: number[] = [], point: number[] = [], indices: number[] = [], owner: number[] = [];
  const first = [0, meshes[0].parts.length];
  const put = (p: Vec3, n: Vec3, k: number, at: { chart: number; u: number; v: number } | undefined, name: number, id: number): number => {
    position.push(...p);
    normal.push(...n);
    uv.push(at?.u ?? 0, at?.v ?? 0);
    bend.push(k);
    chart.push(at?.chart ?? NO_CHART);
    part.push(name);
    return point.push(id) - 1;
  };
  let ids = 0;
  const placed = meshes.map((mesh, side) => {
    const used = new Uint8Array(mesh.pointId.length), to = new Int32Array(used.length).fill(-1), welded = new Map<number, number>();
    for (let i = 0; i < mesh.indices.length; i++) if (kept[side][Math.floor(i / 3)]) used[mesh.indices[i]] = 1;
    for (let v = 0; v < used.length; v++) {
      if (!used[v]) continue;
      const id = welded.get(mesh.pointId[v]) ?? ids++;
      welded.set(mesh.pointId[v], id);
      const at = { chart: mesh.vertexChart[v], u: mesh.uv[2 * v], v: mesh.uv[2 * v + 1] };
      to[v] = put(placeOf(mesh, v), [mesh.surfaceNormals[3 * v], mesh.surfaceNormals[3 * v + 1], mesh.surfaceNormals[3 * v + 2]], mesh.bend[v], at, first[side] + mesh.vertexPart[v], id);
    }
    for (let i = 0; i < mesh.indices.length; i++) if (kept[side][Math.floor(i / 3)]) {
      indices.push(to[mesh.indices[i]]);
      if (i % 3 === 0) owner.push(first[side] + mesh.trianglePart[i / 3]);
    }
    return { to, welded };
  });

  const own = new Map<number, number>(), made = new Map<string, number>();
  const idOf = (i: number): number => {
    const { old, side } = points[i];
    if (old) return placed[side].welded.get(meshes[side].pointId[old[0]]) as number;
    if (!own.has(i)) own.set(i, ids++);
    return own.get(i) as number;
  };
  const vertex = (i: number, spot: number): number => {
    const { p, normal: n, spots, bend: k, old, side } = points[i], key = `${i},${spot}`, at = spots[spot];
    if (old && placed[side].to[old[spot]] >= 0) return placed[side].to[old[spot]];
    if (!made.has(key)) made.set(key, put(p, at?.s.normal ?? n, at ? Math.max(0, at.s.curvature[0]) : k, at, first[side] + parts[side], idOf(i)));
    return made.get(key) as number;
  };
  for (const { side, v } of triangles) {
    const pick = oneSheet(v.map((i) => points[i].spots), shapes[points[v[0]].side]);
    indices.push(vertex(v[0], pick[0]), vertex(v[1], pick[1]), vertex(v[2], pick[2]));
    owner.push(first[side] + parts[side]);
  }
  return closed({
    units: 'mm', parts: meshes.flatMap((m) => m.parts), positions: Float64Array.from(position), indices: Uint32Array.from(indices),
    trianglePart: Uint16Array.from(owner), vertexPart: Uint16Array.from(part), vertexChart: Uint16Array.from(chart), uv: Float64Array.from(uv),
    pointId: Uint32Array.from(point), surfaceNormals: Float64Array.from(normal), relief: new Float64Array(point.length), bend: Float64Array.from(bend),
  });
}

/** For each corner, which of its addresses to use so that all three lie on one sheet. The first ones where there is no such choice, as on the blend. */
function oneSheet(spots: readonly Spot[][], shape: Shape): number[] {
  const with0 = spots.map((s) => (s.length ? s.map((_, i) => i) : [0]));
  for (const i of with0[0]) for (const j of with0[1]) for (const k of with0[2]) {
    const at = [spots[0][i], spots[1][j], spots[2][k]].filter((s) => s);
    if (at.every((x, n) => at.slice(n + 1).every((y) => shape.sameSheet(x, y)))) return [i, j, k];
  }
  return [0, 0, 0];
}

/** Every edge must have exactly one triangle on each side. */
function closed(mesh: Mesh): Mesh {
  const edges = new Set<number>(), at = (i: number): number => mesh.pointId[mesh.indices[i]];
  for (let i = 0; i < mesh.indices.length; i++) {
    const key = at(i) * PAIR + at(i % 3 === 2 ? i - 2 : i + 1);
    if (edges.has(key)) throw new Misfit('the surface would branch');
    edges.add(key);
  }
  for (const key of edges) if (!edges.has((key % PAIR) * PAIR + Math.floor(key / PAIR))) throw new Misfit('the surface would have a hole');
  return mesh;
}
