// Turns a recipe into one mesh, its declarations, and the lookup the checker needs. Whatever it says
// about its own work, only the checker can call the result valid.
import { createHash } from 'node:crypto';
import { CREATURE_CAPS, PLANT_CAPS, type Carrier, type CheckItem, type CheckSubject, type DetailLayer, type FineZone, type Issue, type JoinDeclaration, type Mesh } from '../contract/types.ts';
import { IssueError } from '../carriers/index.ts';
import { check } from '../check/index.ts';
import { manifoldJoin } from '../join/index.ts';
import { unite } from '../join/union.ts';
import { applyRelief, assemble, surfaceLookup } from '../mesh/index.ts';
import { add, dist, mad, mul } from '../math/vec.ts';
import { meanRadius } from './place.ts';
import { reliefLayer, type Quiet } from './relief.ts';
import { shapeOf, type Shape } from './parts.ts';
import { DEFAULT_VERTICES, readRecipe, type FilledRecipe } from './types.ts';

export interface Built {
  recipe: FilledRecipe;
  mesh: Mesh;
  /** Exact shapes by the name of their mesh part. */
  carriers: Map<string, Carrier>;
  layers: DetailLayer[];
  subject: CheckSubject;
  /** Which mesh parts each part of the recipe came to. */
  owns: Map<string, string[]>;
  edge: number;
  vertices: number;
  triangles: number;
  /** Things worth knowing that are not faults, such as a vertex count that could not be met. */
  notes: Issue[];
}
export type BuildResult = { ok: Built; issues: Issue[] } | { ok?: undefined; issues: Issue[] };

/** The exact shapes of a recipe: everything but the mesh. */
export interface Plan {
  recipe: FilledRecipe;
  shapes: Map<string, Shape>;
  carriers: Map<string, Carrier>;
}

class Refused extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) { super(issues[0]?.message); this.issues = issues; }
}

/** Every shape, or every reason a part has none. Parts whose parent failed are not tried. */
export function planRecipe(raw: unknown): { ok: Plan; issues: [] } | { ok?: undefined; issues: Issue[] } {
  const { ok: recipe, issues: wrong } = readRecipe(raw);
  if (!recipe) return { issues: wrong };
  const shapes = new Map<string, Shape>(), carriers = new Map<string, Carrier>(), issues: Issue[] = [];
  for (const p of recipe.parts) {
    const parent = p.on ? shapes.get(p.on.part) : undefined;
    if (p.on && !parent) continue;
    try {
      const { shape, issues: found } = shapeOf(p, parent?.main, recipe);
      if (!shape) { issues.push(...found.map((i) => (i.parts.includes(p.name) ? i : { ...i, parts: [p.name, ...i.parts] }))); continue; }
      shapes.set(p.name, shape);
      for (const c of [shape.main, ...shape.loose]) carriers.set(c.part, c);
    } catch (error) {
      if (!(error instanceof IssueError)) throw error;
      issues.push(error.issue);
    }
  }
  return issues.length ? { issues } : { ok: { recipe, shapes, carriers }, issues: [] };
}

/**
 * `spacing` is the edge length of a design this one is a variation of. Variations keep it, so their meshes look alike and
 * nothing has to be searched for. One that gets too many triangles with it finds its own, and so does one that gets clearly
 * fewer vertices than were asked for: on a small closed flower that spacing is too coarse, and petals cut into each other.
 */
export function buildRecipe(raw: unknown, spacing?: number): BuildResult {
  const { ok: plan, issues } = planRecipe(raw);
  if (!plan) return { issues };
  try {
    return { ok: meshPlan(plan, spacing), issues: [] };
  } catch (error) {
    if (error instanceof Refused) return { issues: error.issues };
    if (error instanceof IssueError) return { issues: [error.issue] };
    throw error;
  } finally { meshes.clear(); }
}

// ---------------------------------------------------------------- density

/** Edge lengths are taken from a ladder, so a small change to one part seldom changes the mesh of the others. */
const RUNG = 2 ** (1 / 16);
/** Share by which the vertex count may miss what was asked for before another edge length is tried. */
const NEAR = 0.08;
/** Vertices a join adds, before one has been made. */
const PER_JOIN = 1200;

function meshPlan(plan: Plan, spacing?: number): Built {
  const { recipe, carriers } = plan, { detail } = recipe;
  if (!carriers.size) throw new Refused([{ code: 'no-parts', message: 'The recipe has no parts yet.', parts: [], hint: 'Add a stem first.' }]);
  const joints = jointsOf(plan);
  if (detail.edge) return meshAt(plan, joints, detail.edge);
  const aim = detail.vertices || DEFAULT_VERTICES[recipe.kind], counts = new Map<number, number>();
  if (spacing) {
    const made = meshAt(plan, joints, spacing);
    if (made.triangles <= mostTriangles(recipe) && made.vertices >= (1 - NEAR) * aim) return made;
  }
  const bare = (rung: number): number => {
    if (!counts.has(rung)) counts.set(rung, [...plan.shapes].reduce((n, [name, s]) => n + bareMesh(plan, joints, name, RUNG ** rung).pointId.length + s.loose.reduce((m, c) => m + meshOf(c, Math.min(RUNG ** rung, s.tight ?? Infinity)).pointId.length, 0), 0));
    return counts.get(rung)!;
  };
  let extra = [...plan.shapes.values()].filter((s) => s.joined).length * PER_JOIN, best: Built | undefined;
  let top = 128;
  while (top > -80 && roughly(plan, RUNG ** top) < aim / 3) top--;
  const tried = new Set<number>();
  for (let round = 0; round < 4; round++) {
    // Longest edge that still reaches the aim; finer meshes always have more vertices, near enough.
    // With the default count no part gets coarser than it would without the others: joins alone may use the count up.
    let lo = -80, hi = detail.vertices ? 128 : top;
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (roughly(plan, RUNG ** mid) > 4 * aim || bare(mid) + extra > aim) lo = mid; else hi = mid; }
    if (tried.has(hi)) break;
    tried.add(hi);
    const built = meshAt(plan, joints, RUNG ** hi), miss = (b: Built): number => Math.abs(b.vertices - aim);
    if (!best || miss(built) < miss(best)) best = built;
    if (miss(built) <= NEAR * aim) break;
    extra = built.vertices - bare(hi);
  }
  const { vertices } = best!;
  if (detail.vertices && Math.abs(vertices - aim) > 0.15 * aim) {
    best!.notes.push({
      code: 'vertices-missed', parts: [], observed: vertices, limit: aim, unit: 'count', message: `${aim} vertices were asked for and the mesh has ${vertices}.`,
      hint: vertices > aim ? 'Joins and tight bends need this many whatever the edge length. Ask for more, or use fewer parts.' : 'Give detail.edge for full control.',
    });
  }
  return best!;
}

/** An agent that sets its own vertex count sets the limit too; a closed surface has about two triangles a vertex. */
function mostTriangles({ kind, detail }: FilledRecipe): number {
  if (detail.edge) return Infinity;
  return detail.vertices ? Math.round(2.3 * detail.vertices) : (kind === 'plant' ? PLANT_CAPS : CREATURE_CAPS).triangles;
}

/** Vertices from areas alone, to keep the search away from edge lengths that would take minutes to try. */
function roughly({ carriers }: Plan, edge: number): number {
  let area = 0;
  for (const c of carriers.values()) for (const { restSize } of c.charts) area += restSize[0] * restSize[1];
  return (0.7 * area) / (edge * edge);
}

// ---------------------------------------------------------------- the mesh

/** Joined meshes by everything that went into them, so an edit only redoes the joins after it. */
const joinCache = new Map<string, Mesh>();
const CACHED = 64;
const digest = (mesh: Mesh): string => {
  const h = createHash('sha256');
  for (const a of [mesh.positions, mesh.indices, mesh.vertexPart, mesh.vertexChart, mesh.uv, mesh.surfaceNormals]) h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  return h.update(mesh.parts.map((p) => p.name).join('\n')).digest('hex');
};

/** Where a part grows out, how wide the crossing is, and how fine both meshes have to be there. */
interface Joint { join: JoinDeclaration; zone: FineZone; /** Its place in TRIALS. */ trial: number }

/**
 * What is tried in turn for a join: width of the rounding as a share of the one asked for, and edge length beside it in shares
 * of the radius. Which one the checker can follow depends on how the parts meet, so each is tried on the two bare parts.
 */
const TRIALS = [[1, 0.45], [0.7, 0.45], [1, 0.28], [0.5, 0.45], [0.7, 0.28]] as const;

/** Measured on the two bare parts, so it does not depend on the vertex count or on other parts. `from`: the first trial to make. */
function jointOf(parent: Shape, child: Shape, blend: number, from = 0): Joint {
  const a = parent.main, b = child.main, names = [a.part, b.part], { frame, root } = child;
  const spot = { at: mad(frame.origin, frame.out, frame.depth), reach: 3 * root + frame.girth / 2, edge: 0.5 * root }, coarse = Math.max(spot.edge, frame.girth / 2);
  let loops;
  try {
    ({ loops } = unite(a.tessellate(coarse, [spot]), b.tessellate(Math.max(spot.edge, 2 * root), [spot])));
  } catch (error) {
    throw new Refused([{ code: 'not-a-solid', message: `'${b.part}' and '${a.part}' could not be united: ${error instanceof Error ? error.message : String(error)}`, parts: names }]);
  }
  if (!loops.length) throw new Refused([{ code: 'parts-do-not-cross', message: `'${b.part}' does not reach the surface of '${a.part}', or never leaves it.`, parts: names, at: spot.at, hint: 'Make it longer, or thinner than the part it grows on.' }]);
  const widest = blend * Math.min(...loops.map(meanRadius)), ring = loops.flat(), at = mul(ring.reduce(add), 1 / ring.length), far = Math.max(...ring.map((p) => dist(p, at)));
  let first: Joint | undefined, why: Issue[] = [];
  for (let trial = from; trial < TRIALS.length; trial++) {
    const [share, edge] = TRIALS[trial], radius = share * widest, joint = { join: { a: a.part, b: b.part, radius }, zone: { at, reach: far + 1.5 * radius, edge: edge * radius }, trial };
    const outcome = tryJoint(a, b, joint);
    if (outcome === 'pass') return joint;
    if (typeof outcome === 'string') first ??= joint; else why = why.length ? why : outcome;
  }
  // The checker will say what is wrong with it; that tells more than a refusal here would.
  if (first) return first;
  throw new Refused(why);
}

const trialCache = new Map<string, CheckItem['outcome'] | Issue[]>();

/** What the checker makes of a join when there is nothing else in the way, or why there is none. */
function tryJoint(a: Carrier, b: Carrier, joint: Joint): CheckItem['outcome'] | Issue[] {
  const { join: declared, zone } = joint, coarse = 6 * zone.edge, meshes = [a, b].map((c) => meshOf(c, coarse, [zone]));
  const key = [...meshes.map(digest), JSON.stringify(joint)].join(':'), known = trialCache.get(key);
  if (known) return known;
  let out: CheckItem['outcome'] | Issue[];
  try {
    const mesh = join(meshes[0], a, meshes[1], b, joint, coarse), { items } = check({ mesh, contacts: [], joins: [declared] });
    const got = items.map((i) => i.outcome);
    out = got.includes('fail') ? 'fail' : got.includes('unresolved') ? 'unresolved' : 'pass';
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    out = error.issues;
  }
  trialCache.set(key, out);
  if (trialCache.size > 8 * CACHED) trialCache.delete(trialCache.keys().next().value!);
  return out;
}

function join(mesh: Mesh, parent: Carrier, grown: Mesh, child: Carrier, { join: declared, zone }: Joint, edge: number): Mesh {
  const key = [digest(mesh), digest(grown), JSON.stringify(declared), Math.min(edge, zone.edge)].join(':'), known = joinCache.get(key);
  if (known) return known;
  const made = manifoldJoin.join({ a: { mesh, carrier: parent }, b: { mesh: grown, carrier: child }, join: declared, edge: Math.min(edge, zone.edge) });
  if (made instanceof Promise) throw new Error('the join method answered later');
  if (made.status !== 'ok') throw new Refused(made.issues);
  joinCache.set(key, made.mesh);
  if (joinCache.size > CACHED) joinCache.delete(joinCache.keys().next().value!);
  return made.mesh;
}

/** Every joint of the plan by the name of the part that grows, or all reasons some cannot be made. */
function jointsOf({ recipe, shapes }: Plan): Map<string, Joint> {
  const out = new Map<string, Joint>(), issues: Issue[] = [];
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!;
    if (!s.joined) continue;
    try { out.set(p.name, jointOf(shapes.get(p.on!.part)!, s, p.on!.blend)); } catch (error) {
      if (!(error instanceof Refused)) throw error;
      issues.push(...error.issues);
    }
  }
  if (issues.length) throw new Refused(issues);
  return out;
}

/** Bare meshes of the plant being built: the search for the edge length and the mesh itself ask for the same ones. */
const meshes = new Map<Carrier, Map<string, Mesh>>();
function meshOf(c: Carrier, edge: number, fine: readonly FineZone[] = []): Mesh {
  let own = meshes.get(c);
  if (!own) meshes.set(c, own = new Map());
  const key = JSON.stringify([edge, fine]);
  let m = own.get(key);
  if (!m) own.set(key, m = c.tessellate(edge, fine));
  return m;
}

/** The mesh of one part by itself, fine wherever something is joined to it. */
function bareMesh(plan: Plan, joints: ReadonlyMap<string, Joint>, name: string, edge: number): Mesh {
  const shape = plan.shapes.get(name)!, own = joints.get(name);
  const zones = plan.recipe.parts.filter((p) => p.on?.part === name && joints.has(p.name)).map((p) => joints.get(p.name)!.zone);
  const touched = plan.recipe.parts.filter((p) => p.on?.part === name).flatMap((p) => plan.shapes.get(p.name)!.touch ?? []);
  return meshOf(shape.main, shape.joined ? edge : Math.min(edge, shape.tight ?? Infinity), [...(own ? [own.zone] : []), ...zones, ...touched]);
}

/** What fits the two bare parts may miss by a hair in the plant's own mesh. Then the next trial of that join is taken, for good. */
function nextTrial(plan: Plan, joints: Map<string, Joint>, name: string): boolean {
  const p = plan.recipe.parts.find((q) => q.name === name)!, from = joints.get(name)!.trial + 1;
  if (from >= TRIALS.length) return false;
  try { joints.set(name, jointOf(plan.shapes.get(p.on!.part)!, plan.shapes.get(name)!, p.on!.blend, from)); return true; } catch (error) {
    if (error instanceof Refused) return false;
    throw error;
  }
}

function meshAt(plan: Plan, joints: Map<string, Joint>, edge: number): Built {
  const { recipe, shapes, carriers } = plan, joins: JoinDeclaration[] = [], contacts = [...recipe.contacts], owns = new Map<string, string[]>();
  /** The mesh each part ended up in, by the part at its root. */
  const root = new Map<string, string>(), bodies = new Map<string, Mesh>(), quiet = new Map<string, Quiet[]>(), loose: Mesh[] = [], issues: Issue[] = [], tight: string[] = [];
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!, home = s.joined ? root.get(p.on!.part)! : p.name;
    root.set(p.name, home);
    owns.set(p.name, [s.main, ...s.loose].map((c) => c.part));
    contacts.push(...s.contacts);
    loose.push(...s.loose.map((c) => meshOf(c, Math.min(edge, s.tight ?? Infinity))));
    if (!s.joined) { bodies.set(p.name, bareMesh(plan, joints, p.name, edge)); continue; }
    const parent = shapes.get(p.on!.part)!.main;
    try {
      const joint = joints.get(p.name)!;
      bodies.set(home, join(bodies.get(home)!, parent, bareMesh(plan, joints, p.name, edge), s.main, joint, edge));
      joins.push(joint.join);
      const near = { at: s.frame.origin, clear: dist(joint.zone.at, s.frame.origin) + joint.zone.reach + edge };
      for (const name of [parent.part, s.main.part]) quiet.set(name, [...(quiet.get(name) ?? []), near]);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const found = error.issues.map((i) => (i.code === 'no-room-for-blend' ? crowded(recipe, joints, p.name, i) : i));
      issues.push(...found);
      if (found.every((i) => i.code === 'no-room-for-blend')) tight.push(p.name);
    }
  }
  if (issues.length) {
    if (issues.length === tight.length && tight.every((name) => nextTrial(plan, joints, name))) return meshAt(plan, joints, edge);
    throw new Refused(issues);
  }
  const whole = assemble([...bodies.values(), ...loose]);
  if (whole.status !== 'ok') throw new Refused(whole.issues);

  let { mesh } = whole;
  const layers: DetailLayer[] = [];
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!;
    layers.push(...s.layers, ...(p.relief ?? []).filter((r) => r.height && recipe.look).map((r, i) => reliefLayer(r, i, s.main, recipe.seed, 2 * recipe.look, quiet.get(p.name) ?? [], s.stalk)));
  }
  for (const layer of layers) {
    const raised = applyRelief(mesh, layer, carriers.get(layer.part)!);
    if (raised.status !== 'ok') throw new Refused(raised.issues);
    mesh = raised.mesh;
  }

  const vertices = mesh.pointId.length, caps = recipe.kind === 'plant' ? PLANT_CAPS : CREATURE_CAPS;
  const subject: CheckSubject = {
    mesh, contacts, joins, resolve: surfaceLookup([...carriers.values()], layers),
    ...(recipe.finished ? { caps: { ...caps, triangles: mostTriangles(recipe) } } : {}),
  };
  return { recipe, mesh, carriers, layers, subject, owns, edge, vertices, triangles: mesh.indices.length / 3, notes: apart(recipe, contacts) };
}

/** Two joins too close together: which other part is in the way, and how much further apart they have to be. */
function crowded(recipe: FilledRecipe, joints: ReadonlyMap<string, Joint>, name: string, issue: Issue): Issue {
  const mine = joints.get(name)!, on = recipe.parts.find((p) => p.name === name)!.on!.part, band = ({ join, zone }: Joint): number => zone.reach - 0.5 * join.radius;
  const others = recipe.parts.filter((p) => p.name !== name && p.on?.part === on && joints.has(p.name)).map((p) => { const j = joints.get(p.name)!; return { name: p.name, gap: dist(j.zone.at, mine.zone.at), need: band(j) + band(mine) }; });
  const worst = others.sort((a, b) => a.gap - a.need - (b.gap - b.need))[0];
  if (!worst || worst.gap >= worst.need) return issue;
  return {
    ...issue, code: 'joins-too-close', parts: [name, worst.name, on], observed: worst.gap, limit: worst.need, unit: 'mm',
    message: `'${name}' and '${worst.name}' grow out of '${on}' ${worst.gap.toFixed(1)} mm apart; they need about ${worst.need.toFixed(1)} mm.`, hint: 'Move one with on.at or on.around, make them thinner, or lower on.blend.',
  };
}

/** Parts that hang in the air: joined to nothing and declared to touch nothing. */
function apart(recipe: FilledRecipe, contacts: readonly { a: string; b: string }[]): Issue[] {
  const free = recipe.parts.filter((p) => !p.on && !contacts.some((c) => c.a === p.name || c.b === p.name));
  return free.slice(1).map((p) => ({ code: 'stands-alone', message: `'${p.name}' is not attached to anything.`, parts: [p.name], hint: "Give it 'on' if it should grow out of another part." }));
}
