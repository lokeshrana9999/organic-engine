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
import { compiledOf, compiledStrip } from '../compiled/index.ts';
import { MARKS, NO_CHART } from '../contract/types.ts';
import type { Carrier, Issue, Mesh, Vec3 } from '../contract/types.ts';
import { add, cross, dist, dot, len, mul, sub } from '../math/vec.ts';
import { layStrip, type Node, type Strip } from './blend.ts';
import { fillRing } from './ring.ts';
import { Seam, toSegment } from './seam.ts';
import { Shape, type Spot } from './shape.ts';
import type { JoinInput, JoinMethod, JoinPart, JoinResult } from './types.ts';
import { turnedCarrier, turnedMesh } from './turned.ts';
import { onlyAt, unite, type Union } from './union.ts';

/** How far the blend reaches on each side, in shares of the furthest it may, widest first. */
const REACHES = [0.85, 0.65, 0.5, 0.35, 0.25];
/** Furthest the blend of a join of this radius goes, mm. */
export const widestReach = (radius: number): number => REACHES[0] * MARKS.bandRadii * radius;
/** Room between the strip and the old triangles, in mesh edges. */
const ROOM = 0.4;
/** A triangle lower than this many mm is as good as a line. */
const LEAST_HEIGHT = 1e-5;
/** Share of a hole's wall that each of its two roundings may take, and that the only one of a pocket may. */
const HALF = 0.47, WHOLE = 0.75;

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
  const layout = layOut(input);
  if (layout.status !== 'ok') return layout;
  const { a: { mesh: a }, b: { mesh: b } } = input, made = patchOf(input, layout.layout);
  if (made.status !== 'ok') return made;
  const whole = putTogether([a, b], [made.patch]);
  if (whole.mesh) return { status: 'ok', mesh: whole.mesh, issues: [] };
  return { status: 'infeasible', issues: [noRoom(input, layout.layout, whole.why)] };
}

/**
 * The curve where two parts cross and the strips along it, one for each width of the blend, made when asked for. They follow
 * from the exact shapes and from where the search began, so meshes of the same two parts made for other purposes can share them.
 */
export interface Layout {
  shapes: readonly [Shape, Shape]; seams: readonly Seam[]; strips(reach: number): readonly Strip[] | undefined;
  /** Radius of the rounding where it is tightest, mm, for a blend that reaches this far. */
  tightest(reach: number): number | undefined;
  /** Furthest a blend can reach, where something limits it from the start. */
  room: number;
}

/** What a join takes away from two meshes and what it puts there. It needs no other join, so each can be made and kept alone. */
export interface Patch {
  meshes: readonly [Mesh, Mesh];
  /** Triangles that go, of either mesh. */
  dropped: readonly [Uint32Array, Uint32Array];
  /** New vertices; `side` says to which part each belongs and `point` which of them are one point. */
  position: Float64Array; normal: Float64Array; uv: Float64Array; bend: Float64Array; chart: Uint16Array; side: Uint8Array; point: Uint32Array;
  points: number;
  /** Corners of the new triangles: a new vertex, or -1 - v for vertex v of the mesh on the triangle's side. */
  corners: Int32Array;
  sides: Uint8Array;
  /** The number of each part in its mesh. */
  parts: readonly [number, number];
  /** Its place in REACHES. */
  reach: number;
}
type Made<T> = ({ status: 'ok' } & T) | { status: 'invalid-input' | 'infeasible'; issues: Issue[] };

const noRoom = ({ join: j }: JoinInput, { seams }: Layout, why: string): Issue => ({
  code: 'no-room-for-blend', message: `No rounding of any width fits here: ${why}.`, parts: [j.a, j.b], at: seams[0].at(0)?.p, observed: j.radius, limit: j.radius, unit: 'mm', hint: 'Use shorter edges, or keep other joins and tight bends further away.',
});

/** How far off the exact crossing that of the meshes may lie where a part follows a line, as a share of the radius. */
const OFF_LINE = 0.75;
const partsOf = ({ a, b, join: j }: JoinInput): [number, number] => [a.mesh.parts.findIndex((p) => p.name === j.a), b.mesh.parts.findIndex((p) => p.name === j.b)];

/** Unites the two meshes, or says why that cannot be. */
function united({ a, b, join: j, at, opening, again }: JoinInput): Made<{ union: Union }> {
  const parts = [j.a, j.b], only = onlyOf(b);
  let union: Union;
  try {
    // What an opening takes away is a solid once it is turned, and what it goes through is one as it stands.
    union = unite({ mesh: opening ? turnedMesh(a.mesh) : a.mesh, lids: !!a.carrier?.rest?.open }, { mesh: b.mesh, only }, opening === 'hole');
    if (at && opening !== 'hole') union = onlyAt(union, [a.mesh, b.mesh], at, only, opening === 'through', again);
  } catch (error) {
    return { status: 'invalid-input', issues: [{ code: 'not-a-solid', message: `The union could not be made: ${error instanceof Error ? error.message : String(error)}`, parts }] };
  }
  if (union.beside.some((sides) => sides.some((list, k) => list.some((t) => t >= union.whole[k].length)))) {
    return { status: 'infeasible', issues: [{ code: 'at-an-opening', message: `'${j.a}' and '${j.b}' cross where one of them is open.`, parts, hint: 'Move the place further from the open end, or make the part thinner.' }] };
  }
  if (union.loops.length) return { status: 'ok', union };
  return { status: 'infeasible', issues: [{ code: 'parts-do-not-cross', message: `'${j.a}' and '${j.b}' do not cross, so there is nothing to join.`, parts, hint: 'Move one so that it reaches into the other.' }] };
}

/** Triangles of the chart that takes part. */
function onlyOf({ mesh, carrier, chart }: JoinPart): Uint8Array | undefined {
  if (chart === undefined || !carrier) return undefined;
  const number = carrier.charts.findIndex((c) => c.id === chart);
  return Uint8Array.from(mesh.trianglePart, (_, t) => +(mesh.vertexChart[mesh.indices[3 * t]] === number));
}

/** An opening is laid out on both sides turned. */
const seen = (input: JoinInput): JoinInput => {
  if (!input.opening) return input;
  const [a, b] = [input.a, input.b].map((s): JoinPart => ({ ...s, mesh: turnedMesh(s.mesh), ...(s.carrier ? { carrier: turnedCarrier(s.carrier) } : {}) }));
  return { ...input, a, b };
};

export function layOut(asked: JoinInput): Made<{ layout: Layout }> {
  const input = seen(asked), { join: j, edge } = input, sides = [input.a, input.b], names = [j.a, j.b];
  const issues: Issue[] = [];
  const refuse = (code: string, message: string, more: Partial<Issue> = {}): void => { issues.push({ code, message, parts: names, ...more }); };
  const parts = partsOf(input);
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

  const got = united(input);
  if (got.status !== 'ok') return got;
  const shapes = sides.map(({ mesh, carrier }, i) => new Shape(carrier as NonNullable<typeof carrier>, mesh, parts[i], edge, sides[i].chart)) as [Shape, Shape];
  const seams: Seam[] = [];
  for (const loop of got.union.loops) {
    const seam = Seam.from(loop, shapes, j.radius, input.along ? Math.max(edge, OFF_LINE * j.radius) : edge);
    if (seam) seams.push(seam);
    else refuse('no-clean-crossing', 'The surfaces only graze each other here, or cross where another part is in the way.', { at: loop[0], hint: 'Let one reach deeper into the other, or meet it at a steeper angle.' });
  }
  if (issues.length) return { status: 'infeasible', issues };
  // The two roundings of a hole share its wall. In a pocket the wall ends where its floor begins to round off.
  const room = input.opening === 'hole' && shapes[1].carrier.charts[0].floor !== undefined ? WHOLE * wallTo(shapes[1].carrier, seams) : input.opening === 'hole' && seams.length === 2 ? HALF * Math.min(...Array.from({ length: 48 }, (_, i) => seams[1].distance(seams[0].at((i * seams[0].length) / 48)?.p ?? seams[1].at(0)!.p))) : Infinity;
  const known = new Map<number, Strip[] | undefined>(), compiled = shapes.map((s) => compiledOf(s.carrier));
  const lay = (seam: Seam, loop: readonly Vec3[], reach: number, i: number): Strip | undefined => {
    const [p, q] = compiled;
    const made = room < Infinity || !p || !q ? undefined : compiledStrip([{ shape: p, mesh: input.a.mesh, part: parts[0] }, { shape: q, mesh: input.b.mesh, part: parts[1] }], loop, j.radius, reach, edge);
    return made ?? layStrip(seam, shapes, reach, edge, room, input.opening === 'hole' ? shapes[1].carrier.charts.length + i : undefined);
  };
  const strips = (reach: number): Strip[] | undefined => {
    if (!known.has(reach)) {
      const made = seams.map((seam, i) => lay(seam, got.union.loops[i], reach, i));
      known.set(reach, made.every((x) => x) ? made as Strip[] : undefined);
    }
    return known.get(reach);
  };
  const tightest = (reach: number): number | undefined => {
    const made = strips(reach);
    return made && 1 / Math.max(1e-9, ...made.flatMap(({ rows, blend: [from, to] }) => rows.slice(from + 1, to).flat().map((x) => x.bend)));
  };
  return { status: 'ok', layout: { shapes, seams, strips, tightest, room } };
}

/** Least way along the wall of a pocket from where it comes out to the rounding of its floor. */
function wallTo(c: Carrier, seams: readonly Seam[]): number {
  const { id, floor = 0 } = c.charts[0], { point, dv } = c.evaluate(id, 0, floor), way = mul(dv, 1 / len(dv));
  const places = seams.flatMap((seam) => Array.from({ length: 48 }, (_, i) => seam.at((i * seam.length) / 48)?.p ?? [])) as Vec3[];
  // One that bends or widens has no one way: there the nearest place of the ring where its end begins counts, which on a straight one is right below.
  const plain = [0, 0.25, 0.5, 0.75].every((u) => [floor, (floor + 1) / 2].every((v) => { const s = c.evaluate(id, u, v).dv; return dot(s, way) >= (1 - 1e-12) * len(s); }));
  if (plain) return Math.max(0, Math.min(...seams.flatMap((seam) => Array.from({ length: 48 }, (_, i) => { const at = seam.at((i * seam.length) / 48); return at ? dot(sub(at.p, point), way) : Infinity; }))));
  const ring = Array.from({ length: 256 }, (_, i) => c.evaluate(id, i / 256, floor).point);
  return Math.min(...places.map((p) => Math.min(...ring.map((q) => dist(p, q)))));
}

/** The widest patch that fits, at the reach numbered `from` or a narrower one. */
export function patchOf(asked: JoinInput, layout: Layout, from = 0): Made<{ patch: Patch }> {
  const input = seen(asked);
  const got = united(input);
  if (got.status !== 'ok') return got;
  let why = 'the ones beside it are in the way';
  for (let reach = from; reach < (input.exact ? 1 : REACHES.length); reach++) {
    try {
      const patch = build(input, got.union, layout, reach);
      return { status: 'ok', patch: input.opening ? { ...patch, meshes: [asked.a.mesh, asked.b.mesh] } : patch };
    } catch (error) {
      if (!(error instanceof Misfit)) throw error;
      why = error.message;
    }
  }
  return { status: 'infeasible', issues: [noRoom(input, layout, why)] };
}

/** The patch for one width of the blend. Throws a Misfit when that width does not work out. */
function build(input: JoinInput, united: Union, { shapes, seams, strips: laid }: Layout, reach: number): Patch {
  const { a, b, edge } = input, meshes = [a.mesh, b.mesh] as const, parts = partsOf(input), points: Point[] = [], triangles: Triangle[] = [];
  const strips = laid(REACHES[reach] * MARKS.bandRadii * input.join.radius);
  if (!strips) throw new Misfit('the strip along the seam folds');
  const grids = strips.map((strip) => addStrip(strip, points, triangles));

  /** A wall too thin for triangles of its own between two roundings: those meet. */
  const bridged = (mesh: Mesh): Uint8Array => {
    const [row, other] = grids.map((g) => g.at(-1) as number[]), ids = [...row, ...other], ring = fillRing(row.map((v) => points[v]), other.map((v) => points[v]), 1, (x, y) => !shared(points[ids[x]], points[ids[y]], shapes[1]));
    if (!ring) throw new Misfit('the two roundings of the hole cannot be led into each other');
    for (let i = 0; i < ring.length; i += 3) triangles.push({ side: 1, v: [ids[ring[i]], ids[ring[i + 1]], ids[ring[i + 2]]] });
    return new Uint8Array(mesh.trianglePart.length);
  };
  const sides = [input.a, input.b], kept = meshes.map((mesh, side) => {
    const only = onlyOf(sides[side]), bare = sides[side].carrier?.rest?.open ? looseEnds(mesh) : undefined;
    let keep: Uint8Array;
    try { keep = clear(mesh, united.whole[side], parts[side], strips, side, ROOM * edge, !!input.at, only, bare); } catch (error) {
      if (side && input.opening === 'hole' && grids.length === 2 && error instanceof Misfit) return bridged(mesh);
      throw error;
    }
    if (side && input.opening === 'hole' && grids.length === 2 && (keep.every((k) => !k) || holesOf(mesh, keep, bare).length !== 2)) return bridged(mesh);
    const old = oldPoints(mesh, parts[side]);
    const known = new Map<number, number>(), holes = holesOf(mesh, keep, bare);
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
          points.push(oldPoint(mesh, old.get(id), side, shapes[side]));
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
  return packed(meshes, parts, kept, points, split, shapes, reach, !!input.opening);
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

const BESIDE = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((k) => [i, j, k])));

/** Which triangles stay: those outside the other side that are clear of the strips and beyond them. */
function clear(mesh: Mesh, whole: Uint8Array, part: number, strips: readonly Strip[], side: number, room: number, /** Whether what faces the other way is another face of a thin part, and none of this. */ thin: boolean, only?: Uint8Array, bare?: ReadonlySet<number>): Uint8Array {
  const keep = whole.slice(), nt = keep.length;
  // The rows on this side's own surface make a belt. What lies inside it goes too, as it hangs on to the cut.
  const belts = strips.map(({ rows, blend }) => {
    const own = side ? rows.slice(blend[1]) : rows.slice(0, blend[0] + 1), all = own.flat().map((x) => x.p);
    const middle = mul(all.reduce(add), 1 / all.length);
    // Pieces of the rows by the box their start lies in. Whatever comes within `room` of a place starts in its box or one beside it.
    const pieces = own.flatMap((row) => row.map((x, i) => ({ a: x.p, b: row[(i + 1) % row.length].p, normal: x.normal }))), box = room + pieces.reduce((m, { a, b }) => Math.max(m, dist(a, b)), 0), boxes = new Map<string, typeof pieces>();
    for (const x of pieces) { const key = x.a.map((c) => Math.floor(c / box)).join(), list = boxes.get(key); if (list) list.push(x); else boxes.set(key, [x]); }
    const beside = (p: Vec3): typeof pieces => { const [x, y, z] = p.map((c) => Math.floor(c / box)); return BESIDE.flatMap(([i, j, k]) => boxes.get(`${x + i},${y + j},${z + k}`) ?? []); };
    return { beside, middle, radius: Math.max(...all.map((p) => dist(p, middle))) + room };
  });
  const near = new Map<number, boolean>();
  const facing = (v: number): Vec3 => [mesh.surfaceNormals[3 * v], mesh.surfaceNormals[3 * v + 1], mesh.surfaceNormals[3 * v + 2]];
  const isNear = (p: Vec3, v: number): boolean => belts.some(({ beside, middle, radius }) => dist(p, middle) < radius
    && beside(p).some((x) => toSegment(p, x.a, x.b).distance < room && !(thin && dot(x.normal, facing(v)) < -0.5)));
  const drop = (t: number): void => {
    const corners = [0, 1, 2].map((k) => mesh.indices[3 * t + k]);
    if (mesh.trianglePart[t] !== part || corners.some((v) => mesh.vertexChart[v] === NO_CHART)) throw new Misfit('another join is too near');
    keep[t] = 0;
  };
  for (let t = 0; t < nt; t++) {
    if (!keep[t] || (only && !only[t])) continue;
    const ids = [0, 1, 2].map((k) => mesh.indices[3 * t + k]), p = ids.map((v) => placeOf(mesh, v));
    const corner = ids.some((v, k) => {
      if (!near.has(v)) near.set(v, isNear(p[k], v));
      return near.get(v);
    });
    // A long triangle may pass close by with all its corners further off.
    const passes = (): boolean => [0, 1, 2].some((k) => {
      const q = p[(k + 1) % 3], n = Math.ceil(dist(p[k], q) / (room || 1));
      return n > 1 && Array.from({ length: n - 1 }, (_, i) => (i + 1) / n).some((s) => isNear([0, 1, 2].map((d) => p[k][d] + s * (q[d] - p[k][d])) as unknown as Vec3, ids[k]));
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
    for (const [x] of borderOf(mesh, keep, bare)) {
      out.set(mesh.pointId[x], (out.get(mesh.pointId[x]) ?? 0) + 1);
      if (out.get(mesh.pointId[x]) as number > 1) pinched.add(mesh.pointId[x]);
    }
    if (!pinched.size) return keep;
    for (let t = 0; t < nt; t++) if (keep[t] && [0, 1, 2].some((k) => pinched.has(mesh.pointId[mesh.indices[3 * t + k]]))) drop(t);
  }
}

/** Two point numbers as one: a * PAIR + b. Exact for up to 67 million points. */
const PAIR = 2 ** 26;

const edgeOf = (mesh: Mesh, x: number, y: number): number => mesh.pointId[x] * PAIR + mesh.pointId[y];
/** Edges where a mesh ends before anything is taken from it: an end that runs on into another part. */
const looseEnds = (mesh: Mesh): ReadonlySet<number> => new Set(borderOf(mesh, new Uint8Array(mesh.trianglePart.length).fill(1)).map(([x, y]) => edgeOf(mesh, x, y)));

/** Edges of the kept triangles with nothing kept on their other side, as two vertices each. `bare`: those to leave out. */
function borderOf(mesh: Mesh, keep: Uint8Array, bare?: ReadonlySet<number>): [number, number][] {
  const edges = new Map<number, [number, number]>();
  for (let i = 0; i < mesh.indices.length; i++) if (keep[Math.floor(i / 3)]) {
    const x = mesh.indices[i], y = mesh.indices[i % 3 === 2 ? i - 2 : i + 1];
    edges.set(mesh.pointId[x] * PAIR + mesh.pointId[y], [x, y]);
  }
  return [...edges.values()].filter(([x, y]) => !edges.has(edgeOf(mesh, y, x)) && !bare?.has(edgeOf(mesh, x, y)));
}

function holesOf(mesh: Mesh, keep: Uint8Array, bare?: ReadonlySet<number>): number[][] {
  const next = new Map(borderOf(mesh, keep, bare).map(([x, y]) => [mesh.pointId[x], { x, y }])), out: number[][] = [];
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

/** The vertices at each point of a mesh that lie on the part itself. */
function oldPoints(mesh: Mesh, part: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (let v = 0; v < mesh.pointId.length; v++) {
    if (mesh.vertexPart[v] !== part || mesh.vertexChart[v] === NO_CHART) continue;
    const here = out.get(mesh.pointId[v]);
    if (here) here.push(v); else out.set(mesh.pointId[v], [v]);
  }
  return out;
}

function oldPoint(mesh: Mesh, old: number[] | undefined, side: number, shape: Shape): Point {
  if (!old) throw new Misfit('another join is too near');
  const spots = old.map((v): Spot => {
    const chart = mesh.vertexChart[v], u = mesh.uv[2 * v], w = mesh.uv[2 * v + 1];
    return { chart, u, v: w, s: shape.carrier.evaluate(shape.carrier.charts[chart].id, u, w) };
  });
  return { p: placeOf(mesh, old[0]), normal: spots[0].s.normal, spots, bend: 0, old, side };
}

// ---------------------------------------------------------------- charts

/** Roundings with addresses have charts of their own, past those of the part, and end where the part's begin. */
const onRound = (x: Point, shape: Shape): boolean => x.spots.some((s) => s.chart >= shape.carrier.charts.length);
const shared = (x: Point, y: Point, shape: Shape): boolean => !x.spots.length || !y.spots.length || onRound(x, shape) || onRound(y, shape) || x.spots.some((s) => y.spots.some((t) => shape.sameSheet(s, t)));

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

/** The patch as plain arrays, which take a tenth of the memory of the points and hold on to no shapes. */
function packed(meshes: Patch['meshes'], parts: Patch['parts'], kept: readonly Uint8Array[], points: readonly Point[], triangles: readonly Triangle[], shapes: readonly [Shape, Shape], reach: number, /** Made on turned sides, and turned back here. */ turned: boolean): Patch {
  const sign = turned ? -1 : 1;
  const position: number[] = [], normal: number[] = [], uv: number[] = [], bend: number[] = [], chart: number[] = [], sides: number[] = [], point: number[] = [];
  const own = new Map<number, number>(), made = new Map<string, number>();
  const vertex = (i: number, spot: number): number => {
    const { p, normal: n, spots, bend: k, back = 0, old, side } = points[i], key = `${i},${spot}`, at = spots[spot], known = made.get(key);
    if (old) return -1 - old[spot];
    if (known !== undefined) return known;
    if (!own.has(i)) own.set(i, own.size);
    position.push(...p);
    normal.push(...mul(at?.s.normal ?? n, sign));
    uv.push(at?.u ?? 0, at?.v ?? 0);
    bend.push(turned ? (at ? Math.max(0, -at.s.curvature[1]) : back) : at ? Math.max(0, at.s.curvature[0]) : k);
    chart.push(at?.chart ?? NO_CHART);
    sides.push(side);
    made.set(key, point.length);
    return point.push(own.get(i) as number) - 1;
  };
  const corners = triangles.flatMap(({ v }) => {
    const pick = oneSheet(v.map((i) => points[i].spots), shapes[points[v[0]].side]);
    const own = v.map((i, k) => vertex(i, pick[k]));
    return turned ? [own[0], own[2], own[1]] : own;
  });
  const gone = (keep: Uint8Array): Uint32Array => Uint32Array.from(Array.from(keep.keys()).filter((t) => !keep[t]));
  return {
    meshes, parts, reach, dropped: [gone(kept[0]), gone(kept[1])], points: own.size,
    position: Float64Array.from(position), normal: Float64Array.from(normal), uv: Float64Array.from(uv), bend: Float64Array.from(bend), chart: Uint16Array.from(chart), side: Uint8Array.from(sides), point: Uint32Array.from(point),
    corners: Int32Array.from(corners), sides: Uint8Array.from(triangles, (t) => t.side),
  };
}

/**
 * All meshes with every patch put in: old vertices first, in their old order and with their old bytes, then the new ones.
 * Two patches that want the same triangle do not fit; `clash` is the later one, `with` the other.
 */
export function putTogether(meshes: readonly Mesh[], patches: readonly Patch[]): { mesh: Mesh; why?: undefined; clash?: undefined; with?: undefined } | { mesh?: undefined; why: string; clash?: number; with?: number } {
  const place = new Map(meshes.map((m, i) => [m, i])), at = patches.map((p) => p.meshes.map((m) => place.get(m) as number)), gone = meshes.map((m) => new Uint16Array(m.trianglePart.length)), used = meshes.map((m) => new Uint8Array(m.pointId.length));
  for (const [n, { dropped }] of patches.entries()) for (const side of [0, 1]) for (const t of dropped[side]) {
    if (gone[at[n][side]][t]) return { why: 'another join is too near', clash: n, with: gone[at[n][side]][t] - 1 };
    gone[at[n][side]][t] = n + 1;
  }
  meshes.forEach(({ indices }, k) => { for (let i = 0; i < indices.length; i++) if (!gone[k][Math.floor(i / 3)]) used[k][indices[i]] = 1; });
  for (const [n, { corners, sides }] of patches.entries()) corners.forEach((c, i) => { if (c < 0) used[at[n][sides[Math.floor(i / 3)]]][-1 - c] = 1; });

  const sum = (of: number[]): number => of.reduce((x, y) => x + y, 0);
  const nv = sum(used.map((u) => u.reduce((x, y) => x + y, 0))) + sum(patches.map((p) => p.point.length)), nt = sum(gone.map((g) => g.reduce((n, x) => n + (x ? 0 : 1), 0))) + sum(patches.map((p) => p.sides.length));
  const parts = meshes.flatMap((m) => m.parts), first = meshes.map((_, k) => sum(meshes.slice(0, k).map((m) => m.parts.length)));
  const mesh: Mesh = {
    units: 'mm', parts, positions: new Float64Array(3 * nv), indices: new Uint32Array(3 * nt), trianglePart: new Uint16Array(nt), vertexPart: new Uint16Array(nv), vertexChart: new Uint16Array(nv),
    uv: new Float64Array(2 * nv), pointId: new Uint32Array(nv), surfaceNormals: new Float64Array(3 * nv), relief: new Float64Array(nv), bend: new Float64Array(nv),
  };
  let v = 0, t = 0, ids = 0;
  const to = meshes.map((m, k) => {
    const mine = new Int32Array(m.pointId.length), welded = new Map<number, number>();
    for (let i = 0; i < mine.length; i++) {
      if (!used[k][i]) continue;
      const id = welded.get(m.pointId[i]) ?? ids++;
      welded.set(m.pointId[i], id);
      for (let d = 0; d < 3; d++) { mesh.positions[3 * v + d] = m.positions[3 * i + d]; mesh.surfaceNormals[3 * v + d] = m.surfaceNormals[3 * i + d]; }
      mesh.uv[2 * v] = m.uv[2 * i];
      mesh.uv[2 * v + 1] = m.uv[2 * i + 1];
      mesh.bend[v] = m.bend[i];
      mesh.vertexChart[v] = m.vertexChart[i];
      mesh.vertexPart[v] = first[k] + m.vertexPart[i];
      mesh.pointId[v] = id;
      mine[i] = v++;
    }
    for (let i = 0; i < gone[k].length; i++) {
      if (gone[k][i]) continue;
      for (let c = 0; c < 3; c++) mesh.indices[3 * t + c] = mine[m.indices[3 * i + c]];
      mesh.trianglePart[t++] = first[k] + m.trianglePart[i];
    }
    return mine;
  });
  for (const [n, p] of patches.entries()) {
    const start = v, part = [0, 1].map((side) => first[at[n][side]] + p.parts[side]);
    mesh.positions.set(p.position, 3 * v);
    mesh.surfaceNormals.set(p.normal, 3 * v);
    mesh.uv.set(p.uv, 2 * v);
    mesh.bend.set(p.bend, v);
    mesh.vertexChart.set(p.chart, v);
    for (let i = 0; i < p.point.length; i++, v++) { mesh.vertexPart[v] = part[p.side[i]]; mesh.pointId[v] = ids + p.point[i]; }
    ids += p.points;
    for (let i = 0; i < p.sides.length; i++) {
      for (let c = 0; c < 3; c++) { const x = p.corners[3 * i + c]; mesh.indices[3 * t + c] = x < 0 ? to[at[n][p.sides[i]]][-1 - x] : start + x; }
      mesh.trianglePart[t++] = part[p.sides[i]];
    }
  }
  const why = leak(mesh, ids);
  return why ? { why } : { mesh };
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

/** Every edge must have exactly one triangle on each side; says what is wrong where one has not. Edges are listed by their first point. */
function leak({ indices, pointId }: Mesh, points: number): string | undefined {
  const start = new Uint32Array(points + 1), to = new Uint32Array(indices.length), at = (i: number): number => pointId[indices[i]], after = (i: number): number => at(i % 3 === 2 ? i - 2 : i + 1);
  for (let i = 0; i < indices.length; i++) start[at(i) + 1]++;
  for (let i = 0; i < points; i++) start[i + 1] += start[i];
  const end = start.slice(), has = (x: number, y: number): boolean => { for (let k = start[x]; k < end[x]; k++) if (to[k] === y) return true; return false; };
  for (let i = 0; i < indices.length; i++) {
    const x = at(i), y = after(i);
    if (has(x, y)) return 'the surface would branch';
    to[end[x]++] = y;
  }
  for (let i = 0; i < indices.length; i++) if (!has(after(i), at(i))) return 'the surface would have a hole';
  return undefined;
}
