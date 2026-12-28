// A clip worked out frame by frame. Every frame is solved from the recipe as it stands at that moment, on the triangles of the
// still design. Parts that stand free keep that exact motion. Parts grown together follow bones that were taken from it, or, where
// contact between them counts, the recipe itself (exact.ts).
//
// Between frames every vertex goes in a straight line, or along the curve of curve.ts. The viewer plays that very path, and the
// checker certifies it.
import { NO_CHART, type Carrier, type CheckItem, type CheckSubject, type During, type Issue, type MaterialDeclaration, type Mesh, type Vec3 } from '../contract/types.ts';
import { PatchesCarrier } from '../carriers/index.ts';
import { check, checkCurve, checkInterval, checkRules, coverOf, type Controls } from '../check/index.ts';
import { checkBones, type Track } from '../check/bones.ts';
import { dist, mad } from '../math/vec.ts';
import { repose } from '../mesh/index.ts';
import { bendTowards } from '../mesh/relief.ts';
import { budgetOf, passagesIn, planRecipe, restIn, wallsIn, type Built, type ClipSpec, type Plan, type Recipe } from '../recipe/index.ts';
import { rowsOf } from '../sliders/index.ts';
import { atTime } from './clip.ts';
import { controlsOf } from './curve.ts';
import { follower } from './exact.ts';
import { makeSkeleton, moves, poseOf, skin, stationsOf, type Skeleton } from './skeleton.ts';

/** Frames to start with: this many a second within these limits. An interval that cannot be certified is halved this often. */
const RATE = 8, LEAST = 8, MOST = 96, HALVES = 4;
const STILL = 1e-9;
/** Bones a part may get, and how close they have to follow by themselves, as a share of its length. The checker's mark is 1%. */
const CHAINS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24], CLOSE = 0.004;

export interface Film {
  clip: ClipSpec;
  times: number[];
  frames: Mesh[];
  /** For every step between frames the inner control points, when vertices follow a curve. */
  controls?: Controls[];
  skeleton?: Skeleton;
  /** For each frame the motion of every bone from its rest, 3 rows of 4. */
  bones: Float64Array[];
  items: CheckItem[];
  /** When the two sides of each rule come to lie on each other, and when they part. */
  touching: Touching[];
}
/** Each time as a stretch, s, within which it happens. */
export interface Touching { rule: string; atStart: boolean; begins: [number, number][]; ends: [number, number][] }
export type FilmResult = { ok: Film; issues: Issue[] } | { ok?: undefined; issues: Issue[] };

const lengthOf = (c: Carrier): number => Math.max(...c.charts[0].restSize);
const within = (clip: ClipSpec, t: number, issues: readonly Issue[]): Issue[] => issues.map((i) => ({ ...i, message: `Clip '${clip.id}' at ${Number(t.toFixed(3))} s: ${i.message}` }));

export function makeFilm(built: Built, still: Plan, design: Recipe, clip: ClipSpec, { judge = true, progress = () => {} }: { judge?: boolean; progress?: (text: string) => void } = {}): FilmResult {
  // Plans are not kept: the petals of one moment of a plant can take 150 MB.
  const spots = new Map(design.parts ? Object.entries(design.parts).map(([n, s]) => [n, JSON.stringify(s.on)]) : []);
  const planAt = (t: number): Plan | Issue[] => {
    const now = atTime(design, clip, t), slid = exact ? Object.entries(now.parts).find(([n, s]) => pinned.has(n) && JSON.stringify(s.on) !== spots.get(n))?.[0] : undefined;
    if (slid) return within(clip, t, [{ code: 'place-moves', message: `'${slid}' grows in another place than in the design. In an exact clip a part stays where it has grown on.`, parts: [slid], hint: 'Move numbers of the parts, not of `on`, or set `exact: false` on the clip to use bones.' }]);
    const { ok, issues } = planRecipe(now);
    if (!ok) return within(clip, t, issues);
    if ([...ok.carriers.keys()].join() !== [...still.carriers.keys()].join()) return within(clip, t, [{ code: 'parts-changed', message: 'the parts are not the same as in the design.', parts: [] }]);
    return ok;
  };
  const joined = new Set(built.subject.joins.flatMap((j) => [j.a, j.b])), onPatches = built.subject.joins.find((j) => still.carriers.get(j.a) instanceof PatchesCarrier), exact = clip.exact ?? (!!onPatches || counted(built.subject).some((n) => joined.has(n))), pinned = new Set(built.subject.joins.map((j) => j.b.split('/')[0]));
  if (onPatches && !exact) return { issues: [{ code: 'no-bones', message: `'${onPatches.b}' grows on '${onPatches.a}', which is made of patches and has no bones to follow.`, parts: [onPatches.b, onPatches.a], hint: 'Leave out `exact`: the clip then goes by the recipe itself.' }] };
  const count = Math.min(MOST, Math.max(LEAST, Math.ceil(clip.seconds * RATE))), times = Array.from({ length: count + 1 }, (_, i) => (clip.seconds * i) / count);
  // Where something is asked of a contact no turn of a value may fall between two frames, and what is asked for starts and ends on one.
  const asks = built.subject.rules?.some((r) => r.is !== 'may') ?? false;
  if (asks) {
    const more = [...clip.drives.flatMap((d) => rowsOf(d).map(([t]) => t)), ...[...built.subject.rules!, ...(built.subject.seals ?? [])].flatMap((r) => (r.during?.clip === clip.id ? [r.during.from, r.during.to] : []))];
    for (const t of more) if (t >= 0 && t <= clip.seconds && !times.some((x) => Math.abs(x - t) < 1e-6 * clip.seconds)) times.push(t);
    times.sort((x, y) => x - y);
  }
  // ---- what follows bones, and how many it needs
  const joins = built.subject.joins, together = new Map<string, string>(), root = (n: string): string => { const up = together.get(n); return up === undefined ? n : root(up); };
  for (const j of joins) together.set(root(j.b), root(j.a));
  // What has a hole follows bones as well: they carry the wall of the hole along, which has no shape of its own.
  const holes = built.recipe.parts.filter((p) => p.type === 'hole'), hole = new Set(holes.map((p) => p.name)), pierced = new Set(holes.map((p) => p.on!.part));
  const grown = [...still.carriers.keys()].filter((n) => pierced.has(n) || joins.some((j) => j.a === n || j.b === n));
  const apart = (a: Carrier, b: Carrier): number => Math.max(...a.charts.flatMap(({ id }) => [0.05, 0.3, 0.55, 0.8].flatMap((u) => [0, 0.15, 0.35, 0.5, 0.65, 0.85, 1].map((v) => dist(a.evaluate(id, u, v).point, b.evaluate(id, u, v).point)))));
  const carrierAt = (p: Plan, n: string): Carrier => p.carriers.get(n)!;
  /** Of every moment only the shapes that bones have to follow. */
  const poses: Map<string, Carrier>[] = [];
  for (const t of times) { const p = planAt(t); if (Array.isArray(p)) return { issues: p }; poses.push(new Map(grown.map((n) => [n, carrierAt(p, n)]))); }
  const moving = new Set(grown.filter((n) => poses.some((p) => apart(carrierAt(still, n), p.get(n)!) > STILL)).map(root)), chained = grown.filter((n) => moving.has(root(n)));
  const follow = exact && chained.length ? follower(built.mesh, still.carriers, new Set(chained.filter((n) => !hole.has(n))), new Set(holes.filter((p) => moving.has(root(p.on!.part))).map((p) => p.name))) : undefined;
  const counts = new Map((follow ? [] : chained).map((n) => [n, chainFor(carrierAt(still, n), poses.map((p) => p.get(n)!))]));
  const skeleton = counts.size ? makeSkeleton(built.mesh, still.carriers, joins.map((j) => ({ part: j.b, on: j.a, radius: j.radius })), counts) : undefined;
  const loose = [...still.carriers.keys()].filter((n) => !grown.includes(n) && !hole.has(n));

  // ---- frames
  const tracks = new Map<string, { moved: number[]; exact: number[] }>(chained.map((n) => [n, { moved: [], exact: [] }]));
  const names = built.mesh.parts.map((p) => p.name), motion = new Map<number, Float64Array>(), frames = new Map<number, Mesh>();
  const frameAt = (t: number): Mesh | Issue[] => {
    const known = frames.get(t);
    if (known) return known;
    const plan = planAt(t);
    if (Array.isArray(plan)) return plan;
    if (built.subject.walls) walls.set(t, wallsIn(plan.recipe, plan.carriers, built.mesh));
    if (sliding.size) slid.set(t, new Map(restIn(plan, built.mesh, (p) => sliding.has(p.name)).map((r) => [r.part, r])));
    if (built.subject.passages) passages.set(t, { passages: passagesIn(plan.recipe, plan.carriers, plan.home).passages?.map((p, i) => ({ ...built.subject.passages![i], ...p })) });
    let mesh = built.mesh;
    if (skeleton) {
      const move = moves(skeleton, skeleton.bones.map((b) => poseOf(carrierAt(plan, b.part), b.station)));
      const positions = mesh.positions.slice(), surfaceNormals = mesh.surfaceNormals.slice(), bend = mesh.bend.slice();
      skin(mesh, skeleton, move, positions, surfaceNormals);
      motion.set(t, move);
      for (let v = 0; v < mesh.pointId.length; v++) {
        const part = names[mesh.vertexPart[v]], chart = mesh.vertexChart[v];
        if (!counts.has(part) || chart === NO_CHART) continue;
        const c = carrierAt(plan, part);
        if (chart >= c.charts.length) continue;
        const s = c.evaluate(c.charts[chart].id, mesh.uv[2 * v], mesh.uv[2 * v + 1]);
        bend[v] = bendTowards(mesh.relief[v], s.curvature);
        if (skeleton.soft[v]) continue;
        const track = tracks.get(part)!;
        track.moved.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]);
        track.exact.push(...mad(s.point, s.normal, mesh.relief[v]));
      }
      mesh = { ...mesh, positions, surfaceNormals, bend };
    }
    if (follow) {
      const posed = new Map(chained.filter((n) => !hole.has(n)).map((n) => [n, carrierAt(plan, n)] as const).filter(([n, c]) => apart(carrierAt(still, n), c) > STILL));
      for (const [n, c] of posed) if (c instanceof PatchesCarrier) patched.set(t, (patched.get(t) ?? new Map()).set(n, c));
      if (posed.size) mesh = follow.pose(posed);
    }
    for (const n of loose) {
      const c = plan.carriers.get(n)!, was = still.carriers.get(n)!;
      if (apart(was, c) <= STILL) continue;
      if (c instanceof PatchesCarrier) patched.set(t, (patched.get(t) ?? new Map()).set(n, c));
      const got = repose(mesh, c);
      if (got.status !== 'ok') return within(clip, t, got.issues);
      mesh = got.mesh;
    }
    frames.set(t, mesh);
    return mesh;
  };
  /** Bands with a length: they slide over what they lie on, so at every moment another piece of the material lies at a place. */
  const sliding = new Set(built.recipe.parts.filter((p) => p.type === 'band' && p.f.material).map((p) => p.name)), slid = new Map<number, Map<string, MaterialDeclaration>>();
  const patched = new Map<number, Map<string, Carrier>>(), passages = new Map<number, Pick<CheckSubject, 'passages'>>(), walls = new Map<number, Pick<CheckSubject, 'walls'>>();
  /** What shares edges says where it lies at that moment, so that a coarse mesh leaves nothing open there. */
  const beside = (t: number) => (part: string, chart: string, u: number, v: number): Vec3 | undefined => (patched.get(t)?.get(part) ?? still.carriers.get(part))?.evaluate(chart, u, v).point;
  /** What is asked for at a time, or all through a step by its middle. */
  const due = <T extends { during?: During }>(list: readonly T[], when: number): T[] => list.map((r) => { const { during: d, ...rest } = r; return d && d.clip === clip.id && when >= d.from - STILL && when <= d.to + STILL ? (rest as T) : r; });
  const subject = (mesh: Mesh, t: number, when = t): CheckSubject => {
    const { contacts, joins, places, touches, edges, rules, seals, rest, along, coarse } = built.subject;
    return { mesh, contacts, joins, ...(edges ? { edges, beside: beside(t) } : {}), ...(places ? { places, touches } : {}), ...(rules ? { rules: due(rules, when), along } : {}), ...(seals ? { seals: due(seals, when) } : {}), ...(rest ? { rest: rest.map((r) => slid.get(t)?.get(r.part) ?? r) } : {}), ...(coarse ? { coarse } : {}), ...(passages.get(t) ?? {}), ...(walls.get(t) ?? {}) };
  };

  // ---- the checker: every frame by itself, then the way from each to the next
  const items: CheckItem[] = [];
  const add = (item: CheckItem, t: number): void => { if (item.outcome === 'fail' || item.outcome === 'unresolved') items.push({ ...item, issues: within(clip, t, item.issues) }); };
  let certified = 0;
  if (judge) for (const t of times) {
    if (clip.loop && t === clip.seconds) continue;
    const mesh = frameAt(t);
    if (Array.isArray(mesh)) return { issues: mesh };
    if (mesh === built.mesh && !built.subject.rules?.some((r) => r.during?.clip === clip.id)) continue;
    for (const item of check(subject(mesh, t)).items) add(item, t);
    progress(`frame at ${t.toFixed(2)} s`);
    if (items.length) break;
  }
  /** What the checker said about a step. On a curve that depends on the frames beside it as well. */
  const judged = new Map<string, CheckItem | undefined>(), undecided: CheckItem[] = [];
  const curves = (): Controls[] | undefined => (clip.motion === 'curve' ? controlsOf(times, times.map((t) => (frameAt(t) as Mesh).positions), clip.loop) : undefined);
  for (const t of times) { const m = frameAt(t); if (Array.isArray(m)) return { issues: m }; }
  if (judge && !items.length) for (let again = true; again && !items.length;) {
    again = false; certified = 0; undecided.length = 0;
    let paths = curves();
    for (let i = 0; i + 1 < times.length;) {
      const [a, b] = [times[i], times[i + 1]], [from, to] = [frameAt(a) as Mesh, frameAt(b) as Mesh], last = times.length - 1, path = paths?.[i], key = path ? [times[i - 1] ?? (clip.loop ? times[last - 1] : times[i + 2]), a, b, times[i + 2] ?? (clip.loop ? times[1] : times[i - 1])].join() : `${a},${b}`;
      if (!judged.has(key)) {
        const still = from === to && (!path || unmoved(path, from)), ends = [subject(from, a, (a + b) / 2), subject(to, b, (a + b) / 2)] as const;
        let item = still ? undefined : path ? checkCurve(...ends, path) : checkInterval(...ends);
        if (item?.outcome === 'pass' && (ends[0].walls || ends[0].rules?.some((r) => r.is !== 'may' && !r.during))) { const more = checkRules(...ends, path); if (more.outcome !== 'pass') item = more; }
        judged.set(key, item);
        progress(`motion up to ${b.toFixed(2)} s`);
      }
      const item = judged.get(key);
      if (!item || item.outcome === 'pass') { i++; certified += b - a; continue; }
      if (b - a < (1.5 * clip.seconds) / count / 2 ** HALVES) {
        const timed = { ...item, issues: item.issues.map((q) => (q.during ? { ...q, during: q.during.map(([x, y]): [number, number] => [a + x * (b - a), a + y * (b - a)]) } : q)) };
        // A crossing ends it. What is only undecided is listed to the end, so that every such stretch is known.
        if (item.outcome === 'fail') { add(timed, a); break; }
        undecided.push({ ...timed, issues: within(clip, a, timed.issues) });
        i++;
        continue;
      }
      const middle = (a + b) / 2, half = frameAt(middle);
      if (Array.isArray(half)) return { issues: half };
      for (const q of check(subject(half, middle)).items) add(q, middle);
      if (items.length) break;
      times.splice(i + 1, 0, middle);
      // On a curve the steps beside a new frame change with it.
      if (paths) { paths = curves(); again = true; i = Math.max(0, i - 1); }
    }
  }
  items.push(...undecided);
  /** Between two frames the bodies are where the viewer shows them. */
  const touching: Touching[] = [];
  if (judge) for (const r of (built.subject.rules ?? []).filter((x) => x.is !== 'never')) {
    const paths = curves(), on = (mesh: Mesh): boolean => coverOf({ ...built.subject, mesh }, r).mm2 > 0, out: Touching = { rule: r.name, atStart: false, begins: [], ends: [] };
    let was: boolean | undefined;
    times.forEach((t, i) => {
      const mesh = frameAt(t) as Mesh, now = i && mesh === frameAt(times[i - 1]) ? was! : on(mesh);
      if (was === undefined) out.atStart = now;
      else if (was !== now) {
        const [p, q] = [(frameAt(times[i - 1]) as Mesh).positions, mesh.positions], path = paths?.[i - 1];
        let [lo, hi] = [0, 1];
        for (let k = 0; k < 10; k++) { const u = (lo + hi) / 2, v = 1 - u; if (on({ ...mesh, positions: p.map((x, j) => (path ? v ** 3 * x + 3 * v * v * u * path.second[j] + 3 * v * u * u * path.third[j] + u ** 3 * q[j] : v * x + u * q[j])) }) === now) hi = u; else lo = u; }
        out[now ? 'begins' : 'ends'].push([lo, hi].map((u) => Number((times[i - 1] + u * (t - times[i - 1])).toFixed(5))) as [number, number]);
      }
      was = now;
    });
    touching.push(out);
  }
  const made: Mesh[] = [];
  for (const t of times) { const m = frameAt(t); if (Array.isArray(m)) return { issues: m }; made.push(m); }
  if (judge) {
    if (!items.length) items.push({ name: 'interval', outcome: 'pass', measured: { certifiedShare: certified / clip.seconds, frames: times.length, seconds: clip.seconds }, issues: [] });
    if (skeleton) {
      const list: Track[] = [...tracks].filter(([, q]) => q.moved.length).map(([part, q]) => ({ part, length: lengthOf(carrierAt(still, part)), moved: Float64Array.from(q.moved), exact: Float64Array.from(q.exact) })), item = checkBones(list);
      items.push({ ...item, issues: item.issues.map((i) => ({ ...i, message: `Clip '${clip.id}': ${i.message}` })) });
      const caps = design.finished ? budgetOf(design).limits : undefined, bones = skeleton.bones.length;
      if (caps && bones > caps.bones) items.push({ name: 'caps', outcome: 'fail', measured: { bones }, issues: [{ code: 'too-many-bones', parts: [], observed: bones, limit: caps.bones, unit: 'count', message: `Clip '${clip.id}' needs ${bones} bones, the limit is ${caps.bones}.` }] });
    }
  }
  return { ok: { clip, times, frames: made, ...(clip.motion === 'curve' ? { controls: controlsOf(times, made.map((m) => m.positions), clip.loop) } : {}), ...(skeleton ? { skeleton } : {}), bones: times.map((t) => motion.get(t) ?? new Float64Array()), items, touching }, issues: [] };
}

/** Parts that a rule, a touch or a seal is about. */
function counted({ places = [], touches = [], rules = [] }: CheckSubject): string[] {
  const sides = rules.flatMap((r) => [r.a, r.b]), named = new Set([...touches.flatMap((t) => [t.a, t.b]), ...sides.flatMap((s) => s.places ?? [])]);
  return [...sides.flatMap((s) => s.parts ?? []), ...places.filter((p) => named.has(p.id)).map((p) => p.part)];
}

/** Two frames may be the same while the curve between them swings out and back. */
const unmoved = ({ second, third }: Controls, mesh: Mesh): boolean => [second, third].every((c) => c.every((x, i) => Math.abs(x - mesh.positions[i]) <= STILL));

/** The fewest bones with which a part by itself follows its exact motion closely. */
function chainFor(rest: Carrier, posed: readonly Carrier[]): number {
  const spots = rest.charts.slice(0, rest.kind === 'sheet' ? 2 : 1).flatMap(({ id }) => [0, 0.25, 0.5, 0.75].flatMap((u) => Array.from({ length: 33 }, (_, i) => ({ id, u, v: i / 32, p: rest.evaluate(id, u, i / 32).point })))), limit = CLOSE * lengthOf(rest);
  // A mesh of nothing but these spots goes through the same skinning as the real one.
  const mesh = { positions: Float64Array.from(spots.flatMap((s) => s.p)), surfaceNormals: Float64Array.from(spots.flatMap((): Vec3 => [0, 0, 1])), pointId: Uint32Array.from(spots, (_, i) => i), indices: new Uint32Array(), vertexPart: new Uint16Array(spots.length), vertexChart: Uint16Array.from(spots, (s) => rest.charts.findIndex((c) => c.id === s.id)), uv: Float64Array.from(spots.flatMap((s) => [s.u, s.v])), trianglePart: new Uint16Array(), parts: [{ name: rest.part, kind: rest.kind, charts: rest.charts, closed: false }], relief: new Float64Array(spots.length), bend: new Float64Array(spots.length), units: 'mm' } as Mesh;
  const shapes = new Map([[rest.part, rest]]), out = new Float64Array(3 * spots.length), normals = out.slice();
  for (const n of CHAINS) {
    const s = makeSkeleton(mesh, shapes, [], new Map([[rest.part, n]]));
    if (posed.every((c) => { skin(mesh, s, moves(s, stationsOf(n).map((v) => poseOf(c, v))), out, normals); return spots.every((q, i) => dist([out[3 * i], out[3 * i + 1], out[3 * i + 2]], c.evaluate(q.id, q.u, q.v).point) <= limit); })) return n;
  }
  return CHAINS.at(-1)!;
}
