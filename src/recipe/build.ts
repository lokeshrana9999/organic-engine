// Turns a recipe into one mesh, its declarations, and the lookup the checker needs. Whatever it says
// about its own work, only the checker can call the result valid.
import type { Carrier, CheckItem, CheckSubject, CoarsePlace, DetailLayer, FineZone, Issue, JoinDeclaration, MaterialDeclaration, Mesh, PassageDeclaration, Vec3 } from '../contract/types.ts';
import { IssueError, nearStroke, PatchesCarrier, notClosed, openAt, type Stroked } from '../carriers/index.ts';
import type { BandCarrier } from '../solvers/band/index.ts';
import { HollowCarrier, INNER } from '../carriers/hollow.ts';
import { check, checkJoins, checkNear, distanceBetween } from '../check/index.ts';
import { layOut, patchOf, putTogether, widestReach, type Layout, type Patch } from '../join/index.ts';
import type { JoinInput } from '../join/types.ts';
import { onlyAt, unite } from '../join/union.ts';
import { faced } from './faces.ts';
import { fused, PiercedCarrier, type Hole } from '../join/fuse.ts';
import { turnedMesh } from '../join/turned.ts';
import { applyRelief, assemble, coarsePlaces, finer, lostAtJoins, lostBetween, overturned, refine, sunkThrough, surfaceLookup, wantedOn } from '../mesh/index.ts';
import { numberOf, Shelf } from '../math/remember.ts';
import { add, cross, dist, dot, len, mad, mul, sub } from '../math/vec.ts';
import { meanRadius } from './place.ts';
import { depthsOf, pocketIssue, tooShallow, wallOf } from './pocket.ts';
import { reliefLayer, type Quiet } from './relief.ts';
import { contactsOf, copiesOf } from './copies.ts';
import { atRest, materialOf } from './material.ts';
import { declaredRules } from './rules.ts';
import { shapeOf, softTogether, type Shape, type ShapeResult } from './parts.ts';
import { softGroups, yieldsTo } from './soft.ts';
import { budgetOf, GENERAL, leansOn, LIKE, readRecipe, type Filled, type FilledRecipe, type PartSpec } from './types.ts';
import { awayFrom, type Field } from '../fields/index.ts';
import { displacesOf, raisedMost, reliefsOf } from './effects.ts';
import { withZones, zoneIssues } from './zones.ts';
import { fadeIssues } from './general.ts';
import { facesAcross, wallsIn } from './walls.ts';
import { reliefOnPatches } from './patches.ts';
import { layerOfEffects } from './surface.ts';
import { declaredPlaces, layOf } from './touch.ts';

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
  /** The trial each joined part ended up with, see TRIALS. */
  trials: Record<string, number>;
  vertices: number;
  /** How many of them only strokes asked for, on top of the count to aim for. */
  added: number;
  triangles: number;
  /** Share of its length that the parent of a mesh part hides, where it hides any. */
  hidden: ReadonlyMap<string, number>;
  /** Things worth knowing that are not faults, such as a vertex count that could not be met. */
  notes: Issue[];
  /** The distances the recipe asks for, as measured on the mesh. They have no say in what is valid. */
  distances: Distance[];
}
export interface Distance { a: string; b: string; least: number; measured: number; met: boolean }
export type BuildResult = { ok: Built; issues: Issue[] } | { ok?: undefined; issues: Issue[] };

/** The exact shapes of a recipe: everything but the mesh. */
export interface Plan {
  /** With every copy of a repeated part as a part of its own. */
  recipe: FilledRecipe;
  shapes: Map<string, Shape>;
  carriers: Map<string, Carrier>;
  /** The shape each mesh part belongs to. */
  home: Map<string, Shape>;
}

/** Does a rule let this part rest on the one it grows from, between a place on each? */
const restsOnOwn = ({ rules, places }: FilledRecipe, { name, copyOf, on }: Filled): boolean => !!rules?.some((r) => {
  const sides = [r.a, r.b].map((side) => (Object.hasOwn(places ?? {}, side) ? places![side].part : undefined)), parent = on!.part.split('/')[0];
  return r.is !== 'never' && [sides, [sides[1], sides[0]]].some(([a, b]) => a !== undefined && (a === name || a === copyOf) && b?.split('/')[0] === parent);
});

class Refused extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) { super(issues[0]?.message); this.issues = issues; }
}

/** Every shape, or every reason a part has none. Parts whose parent failed are not tried. */
export function planRecipe(raw: unknown): { ok: Plan; issues: [] } | { ok?: undefined; issues: Issue[] } {
  const { ok: read, issues: wrong } = readRecipe(raw);
  if (!read) return { issues: wrong };
  const recipe = { ...read, parts: read.parts.map((p) => withZones(p, read)) }, shapes = new Map<string, Shape>(), carriers = new Map<string, Carrier>(), home = new Map<string, Shape>(), issues: Issue[] = [], parts: Filled[] = [], ofPiece = new Map<string, Filled>();
  const groups = new Map(softGroups(recipe.parts).flatMap((g) => g.map((p) => [p.name, g] as const))), solved = new Map<string, ShapeResult>();
  const make = (p: Filled, parent?: Carrier): void => {
    const group = groups.get(p.name), soft = new Set(group?.map((q) => q.name)), names = leansOn(p).filter((name) => !soft.has(name)), by = names.map((name) => carriers.get(name));
    for (const [i, c] of by.entries()) if (!c) {
      const [name] = names[i].split('/');
      failed.add(p.name);
      // One that failed has said why.
      if (!failed.has(name)) issues.push({ code: 'unknown-part', message: `'${p.name}' names '${names[i]}', and '${name}' has no such piece.`, parts: [p.name, name], hint: soft.has(name) ? `Name '${name}' itself.` : `Its pieces: ${[...carriers.keys()].filter((q) => q === name || q.startsWith(`${name}/`)).slice(0, 12).join(', ')}.` });
      return;
    }
    if (group && !solved.has(p.name)) {
      const others = group.flatMap((q) => yieldsTo(q)).filter((name) => !soft.has(name)), missing = others.find((name) => !carriers.has(name));
      // The part that names it says that it is missing.
      const got: ShapeResult[] = missing !== undefined ? group.map(() => ({ issues: [] })) : softTogether(group, recipe, new Map(others.map((name) => [name, carriers.get(name)!])));
      group.forEach((q, i) => solved.set(q.name, got[i]));
    }
    const { shape, issues: found } = solved.get(p.name) ?? shapeOf(p, parent, recipe, p.on && ofPiece.get(p.on.part), hiddenOf(home, p.on?.part), by.map((shape, i) => ({ shape: shape!, raised: raisedMost(ofPiece.get(names[i])), hidden: hiddenOf(home, names[i]) })));
    if (!shape) { failed.add(p.name); issues.push(...found.map((i) => (i.parts.includes(p.name) ? i : { ...i, parts: [p.name, ...i.parts] }))); return; }
    const raise = shape.loose.length ? [] : reliefsOf(p.f.effects), unfit = fadeIssues(p.name, [...raise, ...displacesOf(p.f.effects)]);
    if (unfit.length) { issues.push(...unfit); return; }
    // Tried here so that an effect that fits nowhere is refused together with the shapes. It is made for good when the joins are known.
    const tried = raise.length ? raisedOn(p, shape, recipe.seed) : undefined, { main } = shape;
    if (main.rest?.round) for (const [what, layer] of [['The relief', tried], ...(p.relief ?? []).map((r, i) => [`relief[${i}]`, reliefLayer(r, i, main, recipe.seed, 1, [], 0)] as const)] as const) {
      const gap = layer && openAt(main, (u, v) => { const { h, slope } = layer.height(main.charts[0].id, u, v); return [h, ...slope]; });
      if (gap) throw new IssueError(notClosed(p.name, what, main.evaluate(main.charts[0].id, gap.u, 0).point));
    }
    if (shape.joined && restsOnOwn(recipe, p)) shape.rests = true;
    shapes.set(p.name, shape);
    parts.push(p);
    for (const c of [shape.main, ...shape.loose]) { carriers.set(c.part, c); home.set(c.part, shape); ofPiece.set(c.part, p); }
  };
  const failed = new Set<string>();
  for (const p of recipe.parts) {
    const parent = p.on && carriers.get(p.on.part), before = issues.length;
    if (p.on && !parent) {
      const [name] = p.on.part.split('/'), pieces = [...carriers.keys()].filter((q) => q.startsWith(`${name}/`));
      failed.add(p.name);
      if (!failed.has(name)) issues.push({ code: 'unknown-part', message: `'${p.name}' grows on '${p.on.part}', and '${name}' has no such piece.`, parts: [p.name, name], hint: pieces.length ? `Its pieces: ${pieces.length > 12 ? `${pieces.slice(0, 6).join(', ')} ... ${pieces.at(-1)}` : pieces.join(', ')}.` : `Name '${name}' itself.` });
      continue;
    }
    const attempt = (work: () => void): void => { try { work(); } catch (error) { if (!(error instanceof IssueError)) throw error; issues.push(error.issue); } };
    if (!p.repeat) attempt(() => make(p, parent));
    else {
      const copies: Filled[] = [];
      attempt(() => { const wrong: Issue[] = []; copies.push(...copiesOf(p, parent!, hiddenOf(home, p.on!.part), ofPiece.get(p.on!.part)!.f.networks, recipe.seed, wrong)); wrong.push(...copies.flatMap((c) => zoneIssues(c, read))); issues.push(...wrong); if (!wrong.length) copies.splice(0, Infinity, ...copies.map((c) => withZones(c, read))); });
      for (const c of copies) attempt(() => make(c, parent));
      // The same fault in every copy is said once.
      const said = new Set<string>();
      for (let i = before; i < issues.length;) { const key = `${issues[i].code} ${issues[i].message.replaceAll(/\d+(\.\d+)?/g, '#')}`; if (said.has(key)) issues.splice(i, 1); else { said.add(key); i++; } }
    }
    if (issues.length > before) failed.add(p.name);
  }
  // Copies are only known now, so a contact that names one that is not there is found here.
  const rows = new Set(recipe.parts.filter((p) => p.repeat).map((p) => p.name));
  if (!issues.length) for (const c of recipe.contacts) for (const q of [c.a, c.b]) if (rows.has(q.split('/')[0]) && q.includes('/') && !carriers.has(q)) issues.push({ code: 'unknown-part', message: `A contact names '${q}', and '${q.split('/')[0]}' has no such copy.`, parts: [q.split('/')[0]] });
  return issues.length ? { issues } : { ok: { recipe: { ...recipe, parts, contacts: contactsOf(recipe.contacts, parts) }, shapes, carriers, home }, issues: [] };
}
/** What the relief effects of a part raise on it, kept off the places in `off`. */
const raisedOn = ({ f }: Filled, { main, hidden }: Shape, seed: number, off?: readonly Field[]): DetailLayer | undefined => (main instanceof PatchesCarrier ? reliefOnPatches(main, f, seed) : layerOfEffects(main.rest!, reliefsOf(f.effects), { seed, hidden, networks: f.networks, ...(off ? { off } : {}) }, main));
/** Share of a mesh part that its parent hides. Pieces that stand on a part hide nothing. */
const hiddenOf = (home: ReadonlyMap<string, Shape>, piece = ''): number => { const s = home.get(piece); return s?.main.part === piece ? s.hidden : 0; };

/** The same for every mesh part of a plan. */
export const hiddenShares = ({ home }: Pick<Plan, 'home'>): ReadonlyMap<string, number> => new Map([...home.keys()].map((n) => [n, hiddenOf(home, n)]));

/** Presets of a recipe written as the general parts they come to, with a reason for each part that has no such form. */
export function expandParts(raw: unknown, names: readonly string[]): { ok: Record<string, PartSpec | string>; /** By part: what has to change on the parts that grow on it, whose places count over the length that shows. */ moved: Record<string, string>; issues: [] } | { ok?: undefined; moved?: undefined; issues: Issue[] } {
  const { ok: plan, issues } = planRecipe(raw);
  if (!plan) return { issues };
  return { ok: Object.fromEntries(names.map((name) => {
    const part = plan.recipe.parts.find((p) => p.name === name);
    if (!part) return [name, 'This stands for a row of copies. Each has a place and a shape of its own; name one of them, such as ' + `'${plan.recipe.parts.find((p) => p.copyOf === name)?.name ?? `${name}/0`}'.`];
    const { type } = part;
    return [name, plan.shapes.get(name)!.general?.(part) ?? (GENERAL.includes(type) ? 'This is a general part already.' : `A ${type} has a shape of its own that a recipe of the general kind does not give exactly. Close to it comes ${LIKE[type]}.`)];
  })), moved: Object.fromEntries(names.flatMap((name) => {
    const shape = plan.shapes.get(name), on = plan.recipe.parts.filter((p) => p.on?.part === name), laid = Object.entries(plan.recipe.places ?? {}).filter(([, p]) => p.part === name && p.along);
    if (!shape?.hidden || !shape.general || shape.main.kind !== 'sheet' || !(on.length || laid.length)) return [];
    // The general form starts inside its parent and shows all of its length there.
    const whole = (at: number): number => Number((shape.hidden + at * (1 - shape.hidden)).toPrecision(6));
    return [[name, `The general form counts its length from inside its parent. To keep their places, set ${[...on.filter((p) => !p.copyOf).map((p) => `${p.name}: on.at ${whole(p.on!.at)}`), ...laid.map(([n, p]) => `places.${n}.along ${JSON.stringify(p.along!.map((x) => (x === 0 ? 0 : whole(x))))}`), ...new Set(on.flatMap((p) => (p.copyOf ? [`${p.copyOf}: on.at, between and the places of its line to ${whole(0)} + ${whole(1) - whole(0)} times what they are`] : [])))].join(', ')}.`]];
  })), issues: [] };
}

/** What a variation takes over from the design it is made from, or makes again when it does not fit. */
export interface From { edge: number; trials: Readonly<Record<string, number>> }

/**
 * `from` is the design this one is a variation of. A variation keeps its edge length, so their meshes look alike and nothing has
 * to be searched for, and each join is first tried the way that worked there. One that gets too many triangles with it finds its own, and so does one that gets clearly
 * fewer vertices than were asked for: on a small closed flower that spacing is too coarse, and petals cut into each other.
 */
export function buildRecipe(raw: unknown, from?: From): BuildResult {
  const { ok: plan, issues } = planRecipe(raw);
  if (!plan) return { issues };
  try {
    const places = placesIn(plan);
    return { ok: measured(withRest(plan, withWalls(withPassages(plan, withRules(plan, withPlaces(meshPlan(plan, from), places)))))), issues: [] };
  } catch (error) {
    if (error instanceof Refused) return { issues: error.issues };
    if (error instanceof IssueError) return { issues: [error.issue] };
    throw error;
  }
}

/** The places the recipe names, as outlines on its shapes. */
function placesIn({ recipe, carriers, home }: Plan): Pick<CheckSubject, 'places' | 'touches'> {
  const { places = {}, touches = [] } = recipe;
  if (!Object.keys(places).length) return {};
  const rows = new Map<string, string[]>();
  for (const { name, copyOf } of recipe.parts) if (copyOf) rows.set(copyOf, [...(rows.get(copyOf) ?? []), name]);
  const got = declaredPlaces(places, touches, carriers, (part) => rows.get(part), (piece) => hiddenOf(home, piece));
  if (got.issues.length) throw new Refused(got.issues);
  return { places: got.places, touches: got.touches };
}
const withPlaces = (built: Built, places: ReturnType<typeof placesIn>): Built => (places.places ? { ...built, subject: { ...built.subject, ...places } } : built);

/** What the insides of hollow parts are held to, where the recipe asks for it. */
export function passagesIn(recipe: FilledRecipe, carriers: ReadonlyMap<string, Carrier>, home: Plan['home']): Pick<CheckSubject, 'passages'> {
  const passages: PassageDeclaration[] = recipe.parts.flatMap(({ name, f }) => {
    const whole = carriers.get(name), c = whole instanceof PiercedCarrier ? whole.own : whole, { inside, least, check: asked } = f.hollow ?? {};
    if (!(c instanceof HollowCarrier) || !(inside || asked || least !== undefined)) return [];
    const { start, end } = c.hollow, own = new Set(c.charts.map((x) => x.id)), holes = whole!.charts.map((x) => x.id).filter((id) => !own.has(id)), through = recipe.parts.filter((h) => h.type === 'hole' && h.on?.part === name && h.f.depth === undefined).length;
    return [{ part: name, inner: INNER, outer: c.charts[0].id, openings: +(start !== 'closed') + +(end !== 'closed') + through, ...(holes.length ? { holes } : {}), ...(least === undefined ? {} : { least }), ...(inside || asked ? { line: c.middle(), out: [start === 'open', end === 'open'] as const } : {}) }];
  });
  // A pocket is a way in without a way out.
  const pockets = recipe.parts.flatMap(({ name, on }) => { const line = home.get(name)?.pocket?.line, c = on && carriers.get(on.part); return line && c?.charts.some((x) => x.id === `${name}:side`) ? [{ part: on!.part, inner: `${name}:side`, outer: c.charts[0].id, openings: 0, blind: true as const, line, out: [true, false] as const }] : []; });
  passages.push(...pockets);
  return passages.length ? { passages } : {};
}
function withWalls(built: Built): Built { const got = wallsIn(built.recipe, built.carriers, built.mesh); return got.walls ? { ...built, subject: { ...built.subject, ...got } } : built; }
/** What rounding may add to the stretch and the squeeze of a band, as a share. */
const ROUNDING = 1e-6;
/** Where every place of a part with `material` lies at rest. */
function withRest(plan: Plan, built: Built): Built { const rest = restIn(plan, built.mesh); return rest.length ? { ...built, subject: { ...built.subject, rest } } : built; }
/** The same for some of the parts. */
export function restIn({ recipe, carriers, home }: Plan, mesh: Built['mesh'], only: (p: Filled) => boolean = () => true): MaterialDeclaration[] {
  const of = new Map(recipe.parts.map((p) => [p.name, p]));
  return recipe.parts.filter((p) => p.f.material && only(p)).map((p) => {
    // Laid out straight, each place where it now is on it: what slides over a support is another piece of the material.
    if (p.type === 'band') {
      const got = materialOf(p, (carriers.get(p.name) as BandCarrier).straight(p.f.length ?? (carriers.get(p.name) as BandCarrier).length), mesh);
      // It is made to reach its limit exactly, 0 as well, so rounding needs room.
      return { ...got, ...(got.stretch === undefined ? {} : { stretch: got.stretch + ROUNDING }), ...(got.squeeze === undefined ? {} : { squeeze: got.squeeze + ROUNDING }) };
    }
    const { shape, issues } = shapeOf(atRest(p), p.on && carriers.get(p.on.part), recipe, p.on && of.get(p.on.part), hiddenOf(home, p.on?.part));
    if (!shape) throw new Refused(issues.map((i) => ({ ...i, message: `At rest: ${i.message}` })));
    return materialOf(p, shape.main, mesh);
  });
}
function withPassages({ recipe, home }: Plan, built: Built): Built { const got = passagesIn(recipe, built.carriers, home); return got.passages ? { ...built, subject: { ...built.subject, ...got } } : built; }

/** The rules of the recipe, as sides of the mesh, with what they allow. */
function withRules({ recipe, carriers, home }: Plan, built: Built): Built {
  if (!recipe.rules?.length) return built;
  const { subject, owns } = built, got = declaredRules(recipe, subject, owns);
  if (got.issues.length) throw new Refused(got.issues);
  const along = (part: string, chart: string, u: number, v: number): readonly [number, number] | undefined => {
    const c = carriers.get(part), lay = c && layOf(c), hidden = hiddenOf(home, part);
    if (c instanceof PatchesCarrier) { const at = c.placeIn(chart, u, v); return at && [at.u, at.u * c.restOf(c.patchNamed(at.patch)).length]; }
    if (!lay || !c.charts.some((x) => x.id === chart)) return undefined;
    const shown = lay.at(chart, u, v).along[0] - hidden;
    return [shown / (1 - hidden), shown * lay.length];
  };
  const seals = Object.entries(recipe.seals ?? {}).map(([name, s]) => { const during = s.during ?? recipe.rules!.find((r) => r.name === s.rule)?.during; return { name, ...s, ...(during ? { during } : {}) }; });
  return { ...built, subject: { ...subject, contacts: got.contacts, ...(got.touches.length ? { touches: got.touches } : {}), rules: got.rules, ...(seals.length ? { seals } : {}), along } };
}

/** The mesh with the distances the recipe asks for. */
function measured(built: Built): Built {
  const mesh = built.recipe.distances ? faced(built.mesh) : built.mesh, names = mesh.parts.map((p) => p.name), pieces = (name: string): string[] => names.filter((n) => n === name || n.startsWith(`${name}/`));
  const distances = (built.recipe.distances ?? []).map(({ a, b, least }): Distance => {
    const [one, two] = [a, b].map((name) => { const own = pieces(name); if (!own.length) throw new Refused([{ code: 'unknown-part', message: `A distance names '${name}', which is no part or piece of one.`, parts: [name], hint: `Pieces: ${names.slice(0, 30).join(', ')}.` }]); return own; });
    const mm = distanceBetween(mesh, one, two)!.mm;
    return { a, b, least, measured: mm, met: mm >= least };
  });
  const short = distances.filter((d) => !d.met).map(({ a, b, least, measured: mm }): Issue => ({ code: 'too-close', message: `'${a}' and '${b}' are ${Number(mm.toPrecision(4))} mm apart, and the design asks for at least ${least} mm.`, parts: [a, b], observed: mm, limit: least, unit: 'mm' }));
  return { ...built, distances, notes: [...built.notes, ...short] };
}

// ---------------------------------------------------------------- density

/** Edge lengths are taken from a ladder, so a small change to one part seldom changes the mesh of the others. */
const RUNG = 2 ** (1 / 16);
/** Share by which the vertex count may miss what was asked for before another edge length is tried. */
const NEAR = 0.08;
/** A mesh with this many times the vertices of the default is worth a word. */
const MANY = 3;
/** Vertices a join adds, before one has been made. */
const PER_JOIN = 1200;

function meshPlan(plan: Plan, from?: From): Built {
  const { recipe, carriers } = plan, { detail } = recipe;
  if (!carriers.size) throw new Refused([{ code: 'no-parts', message: 'The recipe has no parts yet.', parts: [], hint: 'Add one first, such as a tube, a sheet or a solid.' }]);
  const joints = jointsOf(plan, from?.trials);
  if (detail.error) {
    let edge = startEdge(plan), made = meshAt(plan, joints, edge);
    // An outline that curves within one edge needs a finer mesh to start from.
    for (let i = 0; i < 8 && overturned(made.mesh); i++) made = meshAt(plan, joints, (edge /= Math.SQRT2));
    return settled(plan, joints, made);
  }
  if (detail.edge) return settled(plan, joints, meshAt(plan, joints, detail.edge));
  const aim = budgetOf(recipe).vertices, counts = new Map<number, number>();
  if (from) {
    const made = meshAt(plan, joints, from.edge);
    if (made.triangles <= budgetOf(recipe).limits.triangles && made.vertices - made.added >= (1 - NEAR) * aim) return settled(plan, joints, made);
  }
  const bare = (rung: number): number => {
    if (!counts.has(rung)) counts.set(rung, [...plan.shapes].reduce((n, [name, s]) => n + (s.main instanceof PatchesCarrier && !plan.recipe.parts.some((p) => p.on?.part === name && joints.has(p.name)) ? s.main.verticesAt(RUNG ** rung) : bareMesh(plan, joints, name, RUNG ** rung).pointId.length) + s.loose.reduce((m, c) => m + meshOf(c, Math.min(RUNG ** rung, s.tight ?? Infinity)).pointId.length, 0), 0));
    return counts.get(rung)!;
  };
  let extra = [...plan.shapes.values()].filter((s) => s.joined).length * PER_JOIN, best: Built | undefined;
  let top = 128;
  while (top > -80 && roughly(plan, RUNG ** top) < aim / 3) top--;
  const tried = new Set<number>(), lines = { step: 0 };
  for (let round = 0; round < 4; round++) {
    // Longest edge that still reaches the aim; finer meshes always have more vertices, near enough.
    // With the default count no part gets coarser than it would without the others: joins alone may use the count up.
    let lo = -80, hi = detail.vertices ? 128 : top;
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (roughly(plan, RUNG ** mid) > 4 * aim || bare(mid) + extra > aim) lo = mid; else hi = mid; }
    if (tried.has(hi)) break;
    tried.add(hi);
    const built = meshAt(plan, joints, RUNG ** hi, lines), miss = (b: Built): number => Math.abs(b.vertices - b.added - aim);
    if (!best || miss(built) < miss(best)) best = built;
    if (miss(built) <= NEAR * aim) break;
    extra = built.vertices - built.added - bare(hi);
  }
  best = settled(plan, joints, best!);
  const vertices = best.vertices - best.added;
  if (detail.vertices && Math.abs(vertices - aim) > 0.15 * aim) {
    best.notes.push({
      code: 'vertices-missed', parts: [], observed: vertices, limit: aim, unit: 'count', message: `${aim} vertices were asked for and the mesh has ${vertices}.`,
      hint: vertices > aim ? 'Joins and tight bends need this many whatever the edge length. Ask for more, or use fewer parts.' : 'Give detail.edge for full control.',
    });
  }
  if (!detail.vertices && vertices > MANY * aim) {
    const { mesh, owns } = best, count = new Map<string, number>(), owner = new Map([...owns].flatMap(([name, parts]) => parts.map((q) => [q, name] as const)));
    for (const i of mesh.vertexPart) { const name = owner.get(mesh.parts[i].name)!; count.set(name, (count.get(name) ?? 0) + 1); }
    const [name, most] = [...count].sort((a, b) => b[1] - a[1])[0];
    best.notes.push({
      code: 'many-vertices', parts: [name], observed: vertices, limit: aim, unit: 'count', message: `The mesh has ${vertices.toLocaleString('en')} vertices, where a design that names no count gets about ${aim.toLocaleString('en')}. '${name}' takes ${most.toLocaleString('en')} of them.`,
      hint: `Sheets that lie close together, thin walls, sharp bends and joins need short edges whatever the count. Make '${name}' larger or simpler where it is tight, or set detail.vertices to what you want to spend, and the answer says when that is too few.`,
    });
  }
  return best!;
}

/**
 * What the checker followed on the two bare parts it may lose in the finer or coarser mesh of the whole. Those joins get their next
 * trial, until all hold or none is left. Only for parts on sheets and for copies: other joins stay as they have always been.
 */
function settled(plan: Plan, joints: Map<string, Joint>, first: Built): Built {
  const open = plan.recipe.parts.filter((p) => joints.has(p.name) && (p.copyOf || plan.shapes.get(p.name)!.frame.from)).map((p) => p.name);
  let built = first;
  for (let round = 0; open.length && round < TRIALS.length; round++) {
    const { outcome, issues } = checkJoins(built.subject);
    if (outcome === 'pass') return built;
    const lost = open.filter((name) => issues.some((i) => i.parts.includes(name)));
    if (!lost.filter((name) => nextTrial(plan, joints, name)).length) break;
    try { built = meshAt(plan, joints, built.edge); } catch (error) { if (error instanceof Refused) break; throw error; }
  }
  return first;
}

/** Vertices from areas alone, to keep the search away from edge lengths that would take minutes to try. */
function roughly({ carriers }: Plan, edge: number): number {
  let area = 0;
  for (const c of carriers.values()) for (const { restSize } of (strokedOn(c)?.from() ?? c).charts) area += restSize[0] * restSize[1];
  return (0.7 * area) / (edge * edge);
}

// ---------------------------------------------------------------- the mesh

// Finished work is kept from one build to the next by the shapes and numbers it was made from, never by a part's name alone or
// by what was built before: a recipe gives the same mesh whatever is on these shelves.

/** Bare meshes, by shape, edge length and fine zones. The limit is in vertices, about 150 bytes each. */
const meshes = new Shelf<Mesh>(1_200_000, (m) => m.pointId.length);
/** Curves and strips of joins, in the shapes' own objects: some megabytes each. */
const layouts = new Shelf<Layout | Issue[]>(48);
/** What each join takes away and puts there. The limit is in new vertices, about 100 bytes each. */
const patches = new Shelf<Patch | Issue[]>(800_000, (p) => ('point' in p ? p.point.length + p.dropped[0].length : 1));
const found = new Shelf<Joint | Issue[]>(2000), outcomes = new Shelf<CheckItem['outcome'] | Issue[]>(2000);

/** Where a part grows out, how wide the crossing is, and how fine both meshes have to be there. */
interface Joint extends Cut {
  /** The rounding on the inside of a part that leads through a wall. */
  inner?: Cut;
  /** What the checker is told: one join of two parts, as wide as the wider of its roundings. */
  declared: JoinDeclaration;
  /** Its place in TRIALS. */
  trial: number;
}
/** One rounding, or both of a hole. `zones` holds the fine places of the whole joint. */
interface Cut { join: JoinDeclaration; zone: FineZone; zones: readonly FineZone[]; /** The same as few round places, for shapes that lay their mesh in rows. Left out where that is `zones`. */ rounds?: readonly FineZone[]; opening?: 'hole' | 'through'; /** Asked for in mm, so it cannot give way. */ exact?: boolean; /** On the face of a sheet: where, as the part comes out on both sides. */ place?: Vec3; /** The two may meet once more further on. */ again?: boolean }

/**
 * What is tried in turn for a join: width of the rounding as a share of the one asked for, and edge length beside it in shares
 * of the radius. Which one the checker can follow depends on how the parts meet, so each is tried on the two bare parts.
 */
const TRIALS = [[1, 0.45], [0.7, 0.45], [1, 0.28], [0.5, 0.45], [0.7, 0.28]] as const;

/** What was refused comes back as the reasons; throws them. */
function orRefuse<T extends object>(x: T | Issue[]): T { if (Array.isArray(x)) throw new Refused(x as Issue[]); return x as T; }

/**
 * Measured on the two bare parts, so it does not depend on the vertex count or on other parts. The trials in `order` are made
 * until one passes.
 */
function jointOf(parent: Carrier, child: Shape, blend: number, order: readonly number[]): Joint {
  const { frame, root } = child;
  return orRefuse(found.get(JSON.stringify([numberOf(parent), numberOf(child.main), blend, frame, root, order, ...(child.pocket?.shaped ? [child.pocket.shaped.least] : []), ...(child.rests ? ['rests'] : [])]), () => {
    try { return findJoint(parent, child, blend, order); } catch (error) { if (error instanceof Refused) return error.issues; throw error; }
  }));
}

/** Share of the thickness of a sheet that a part growing out of its edge may take up, and the widest rounding there as a share of half the thickness. */
const WITHIN_EDGE = 0.88, EDGE_BLEND = 0.6;
/** Widest rounding all along a loop, as a share of its mean radius, and along the root of a sheet that follows a line, as a share of its thickness there. */
const LOOP_BLEND = 0.25, ROOT_BLEND = 0.35;
/** Places along a line are fine by themselves, this many roundings apart: one round place for all of it would make everything between fine as well. */
const ALONG_LINE = 4;

function findJoint(a: Carrier, child: Shape, blend: number, order: readonly number[]): Joint {
  const b = child.main, names = [a.part, b.part], { frame, root, opening, round, pocket } = child, hollow = !!b.rest?.open;
  const place = mad(frame.origin, frame.out, frame.depth), spot = { at: place, reach: (pocket?.shaped ? pocket.depth : 0) + 3 * root + (frame.from ? Math.min(root, frame.girth) : frame.girth) / 2, edge: 0.5 * root }, coarse = Math.max(spot.edge, frame.girth / 2);
  // A wall has to come out as one, so both its faces need a mesh about as fine as it is thick.
  const wall = frame.from === 'face' && a.rest?.open ? 4 * frame.depth : Infinity, pair = [rawMesh(a, Math.min(coarse, Math.max(wall, spot.edge / 2)), [spot]), rawMesh(b, frame.line?.closed ? spot.edge / 2 : Math.max(spot.edge, 2 * root), [spot])] as const;
  const crossing = (kind: 'hole' | 'through' | undefined, place: Vec3): { loops: Vec3[][]; more: number; again?: Vec3 } => {
    const chart = hollow ? b.charts[kind === 'through' ? 1 : 0].id : undefined, only = chart === undefined ? undefined : chartOnly(pair[1], b, chart);
    let loops, more = 0, again: Vec3 | undefined;
    try {
      const union = unite({ mesh: pair[0], lids: !!a.rest?.open }, { mesh: kind ? turnedMesh(pair[1]) : pair[1], only }, kind === 'hole');
      // What reaches through a sheet comes out behind as well, and only the near side is the join.
      more = union.loops.length - 2;
      ({ loops } = frame.from === 'face' && kind !== 'hole' ? onlyAt(union, pair, place, only, kind === 'through', child.rests) : union);
      // Of the other crossings the first one ahead, not the one behind the place it comes out of.
      const ahead = union.loops.filter((l) => !loops!.includes(l)).map((l) => mul(l.reduce(add), 1 / l.length)).filter((p) => dot(sub(p, place), frame.out) > 0);
      if (more > 0) again = ahead.sort((p, q) => dist(p, place) - dist(q, place))[0];
    } catch (error) {
      throw new Refused([{ code: 'not-a-solid', message: `'${b.part}' and '${a.part}' could not be united: ${error instanceof Error ? error.message : String(error)}`, parts: names }]);
    }
    return { loops, more, again };
  };
  const depths = pocket && depthsOf(pocket, pair[0]), unfit = pocket && pocketIssue(pocket, depths!, b.part, a.part);
  if (unfit) throw new Refused([unfit]);
  const { loops, more, again } = crossing(opening === 'hole' ? 'hole' : undefined, place);
  if (pocket && loops.length !== 1) throw new Refused([{ code: 'not-one-rim', message: `The pocket '${b.part}' does not meet the surface of '${a.part}' once and with its whole outline.`, parts: names, at: place, hint: 'Move it to where that part is wide enough, turn it with angle, or make it smaller.' }]);
  if (opening === 'hole' && !pocket && loops.length !== 2) throw new Refused([{ code: 'not-through', message: loops.length < 2 ? `The hole '${b.part}' does not go through '${a.part}' and come out again with its whole outline.` : `The hole '${b.part}' meets '${a.part}' in ${loops.length} places instead of going through once.`, parts: names, at: place, hint: 'Move it to where that part is wide enough, turn it with angle, or make it smaller.' }]);
  if (!loops.length) throw new Refused([{ code: 'parts-do-not-cross', message: `'${b.part}' does not reach the surface of '${a.part}', or never comes out of it.`, parts: names, at: spot.at, hint: 'Make it longer, or thinner than the part it grows on.' }]);
  if (frame.from === 'edge') {
    // On its rim a sheet is as round as half its thickness, and past that the part would have to go on over both faces.
    const thick = 2 * Math.max(...loops.flat().map((p) => Math.abs(dot(sub(p, frame.origin), frame.side)))), room = WITHIN_EDGE * 2 * frame.depth;
    if (thick > room) throw new Refused([{ code: 'thicker-than-the-edge', message: `'${b.part}' is too thick there to grow out of the edge of '${a.part}': it has to fit within ${Math.round(100 * WITHIN_EDGE)}% of the thickness, ${room.toFixed(2)} mm.`, parts: names, at: place, observed: thick, limit: room, unit: 'mm', hint: `Make its start thinner or '${a.part}' thicker, or let it grow out of a face.` }]);
  }
  // The way from the middle of the place to its outline has to cross the seam, or the part stands out over it.
  const beside = (far: number): Issue => ({ code: 'beside-the-part', message: `'${b.part}' reaches ${far.toFixed(2)} mm to the side where it meets '${a.part}', and there are ${frame.girth.toFixed(2)} mm ${a.rest?.open ? 'of wall to that side: up to its open end, or as far as it is wide inside' : 'up to the outline'}.`, parts: names, at: place, observed: far, limit: frame.girth, unit: 'mm', hint: `Make its start thinner, move it further in with on.at${a.rest?.open ? '' : ' and on.across'}, or stand it up with angle.` });
  const reaches = loops.flat().map((p) => dist(p, place));
  const twice = (): Refused => { const far = again && dist(again, place); return new Refused([{ code: 'crosses-again', message: `'${b.part}' comes out of '${a.part}' and then runs into it again${far ? ` at [${again!.map((x) => Number(x.toFixed(1))).join(', ')}], ${far.toFixed(1)} mm from where it grows out` : ''}, so there is no room for the rounding between them.`, parts: names, at: again ?? place, ...(far ? { observed: far, unit: 'mm' as const } : {}), hint: a.rest?.open ? 'Make it shorter, or turn it so that it stays clear of the wall across from it.' : 'Turn it away from the sheet, or make it shorter.' }]); };
  if (frame.from === 'face' && Math.min(...reaches) >= frame.girth) throw more > 0 && !opening && again ? twice() : new Refused([beside(Math.max(...reaches))]);
  const edgeMost = frame.from === 'edge' ? EDGE_BLEND * frame.depth : !frame.line ? Infinity : frame.line.closed ? LOOP_BLEND * Math.min(...loops.map(meanRadius)) : ROOT_BLEND * 2 * Math.max(...loops.flat().map((p) => Math.abs(dot(sub(p, place), frame.along)))), exact = round !== undefined;
  /** The rounding of these loops, as wide as it may get, for one of the trials. */
  const cutOf = (loops: readonly Vec3[][], kind: Cut['opening'], place: Vec3): ((trial: number) => Cut) => {
    const widest = Math.min(blend * Math.min(...loops.map(meanRadius)), edgeMost), ring = loops.flat(), at = mul(ring.reduce(add), 1 / ring.length), far = Math.max(...ring.map((p) => dist(p, at)));
    const made = (radius: number, trial: number): Cut => {
      const edge = TRIALS[trial][1] * radius, zone = { at, reach: far + 1.5 * radius + (kind === 'hole' ? 4 * edge : 0), edge };
      return { join: { a: a.part, b: b.part, radius }, zone, ...(frame.line ? { zones: alongIt(loops, radius, edge), rounds: [{ ...zone, rim: edge }] } : { zones: [zone] }), ...(kind ? { opening: kind } : {}), ...(exact || kind === 'hole' ? { exact: true } : {}), ...(frame.from === 'face' ? { place } : {}) };
    };
    if (!kind && !exact) return (trial) => made(TRIALS[trial][0] * widest, trial);
    const most = kind === 'hole' ? Math.min(widest, roomOf(a, b, made(widest, 0)) * (blend / widestReach(1))) : widest;
    if (!exact) return (trial) => made(TRIALS[trial][0] * most, trial);
    const limit = Math.min(...loops.map(meanRadius)), fitted = (b: Carrier): number => roundedTo(a, b, (r) => made(r, 0), round, kind === 'hole' ? Math.min(limit, roomOf(a, b, made(widest, 0)) / widestReach(1)) : limit);
    let radius: number;
    try { radius = fitted(b); } catch (error) {
      // In a deeper pocket it may fit: then that is what is said.
      const deepest = pocket && error instanceof Refused ? depths!.greatest() : 0, other = pocket && deepest > pocket.depth ? pocket.made(deepest) : undefined;
      if (!other) throw error;
      const room = roomOf(a, other, made(widest, 0)), wall = wallOf({ ...pocket!, depth: deepest }, depths!);
      throw new Refused([tooShallow(pocket!, b.part, a.part, Math.min(deepest, depths!.least((1.01 * widestReach(fitted(other)) * wall) / room)))]);
    }
    return (trial) => made(radius, trial);
  };
  const outer = cutOf(loops, opening === 'hole' ? 'hole' : undefined, place);
  let inner: ReturnType<typeof cutOf> | undefined;
  if (opening === 'through') {
    const slant = dot(frame.out, b.evaluate(b.charts[0].id, 0, 0).dv), ahead = b.evaluate(b.charts[0].id, 0, 0).dv, back = mad(frame.origin, frame.out, -frame.depth);
    // Where its middle line crosses the far face, as near as the line is straight there.
    const other = slant > 0 ? mad(place, ahead, (-2 * frame.depth) / slant) : back, got = crossing('through', other);
    if (!got.loops.length) throw new Refused([{ code: 'parts-do-not-cross', message: `The inside of '${b.part}' does not reach through the wall of '${a.part}'.`, parts: names, at: back, hint: 'Stand it up with angle, or make it thinner.' }]);
    inner = cutOf(got.loops, 'through', other);
  }
  let first: Joint | undefined, why: Issue[] = [];
  for (const trial of exact ? order.filter((t) => TRIALS[t][0] === 1) : order) {
    const one = outer(trial), two = inner?.(trial), zones = [...one.zones, ...(two ? two.zones : [])], rounds = one.rounds && [...one.rounds, ...(two?.rounds ?? [])], joint: Joint = { ...one, zones, ...(rounds ? { rounds } : {}), ...(child.rests && more > 0 && frame.from === 'face' && !opening ? { again: true } : {}), trial, declared: { ...one.join, radius: Math.max(one.join.radius, two?.join.radius ?? 0) }, ...(two ? { inner: { ...two, zones, ...(rounds ? { rounds } : {}) } } : {}) };
    const outcome = tryJoint(a, b, joint);
    if (outcome === 'pass') return joint;
    if (typeof outcome === 'string') first ??= joint; else why = why.length ? why : outcome;
  }
  // The checker will say what is wrong with it; that tells more than a refusal here would.
  if (first) return first;
  if (frame.from === 'face' && why.every((i) => i.code === 'no-room-for-blend')) {
    if (more > 0 && !opening && (again || !a.rest?.open)) throw twice();
    if (Math.max(...reaches) > frame.girth) throw new Refused([beside(Math.max(...reaches))]);
  }
  throw new Refused(why);
}

/** Fine places one after the other along the loops of a join. */
function alongIt(loops: readonly Vec3[][], radius: number, edge: number): FineZone[] {
  const step = ALONG_LINE * radius;
  return loops.flatMap((loop) => {
    const out: FineZone[] = [];
    let gone = step;
    loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length], long = dist(p, q); for (; gone <= long; gone += step) out.push({ at: mad(p, sub(q, p), gone / long), reach: 1.5 * radius + step / 2, edge }); gone -= long; });
    return out;
  });
}

const chartOnly = (mesh: Mesh, c: Carrier, chart: string): Uint8Array => { const k = c.charts.findIndex((x) => x.id === chart); return Uint8Array.from(mesh.trianglePart, (_, t) => +(mesh.vertexChart[mesh.indices[3 * t]] === k)); };

/** The curve of one rounding with its strips, or why there is none. */
function layoutOf(cut: Cut, two: readonly [Carrier, Carrier], edge: number): Layout {
  return orRefuse(layouts.get(`${both(cut, two)} ${edge}`, () => {
    const laid = layOut(inputOf(cut, two, barePair(cut, two), edge));
    return laid.status === 'ok' ? laid.layout : laid.issues;
  }));
}
const inputOf = ({ join, place: at, opening, exact, rounds, again }: Cut, [parent, child]: readonly [Carrier, Carrier], [mesh, grown]: readonly Mesh[], edge: number): JoinInput => ({
  a: { mesh, carrier: parent }, b: { mesh: grown, carrier: child, ...(child.rest?.open ? { chart: child.charts[opening === 'through' ? 1 : 0].id } : {}) }, join, edge, at, ...(opening ? { opening } : {}), ...(exact ? { exact } : {}), ...(rounds ? { along: true } : {}), ...(again ? { again } : {}),
});
/** Furthest that a rounding of a hole can reach on its wall, mm. */
const roomOf = (a: Carrier, b: Carrier, cut: Cut): number => layoutOf(cut, [a, b], cut.zone.edge).room;

/** Rounds in which a radius asked for in mm is found, and how close it gets, as a share. */
const SEARCH = 8, CLOSE_TO = 0.01;
/** The radius of a join whose blend is as round as asked for where it is tightest. */
function roundedTo(a: Carrier, b: Carrier, cut: (radius: number) => Cut, asked: number, most: number): number {
  const at = (radius: number): number | undefined => { const c = cut(radius); return layoutOf(c, [a, b], c.zone.edge).tightest(widestReach(radius)); };
  let radius = Math.min(most, 0.8 * asked), got: number | undefined, best = 0;
  for (let i = 0; i < SEARCH; i++) {
    got = at(radius);
    if (got === undefined) { most = radius; radius *= 0.75; continue; }
    if (Math.abs(got / asked - 1) <= CLOSE_TO) return radius;
    best = Math.max(best, got);
    if (got < asked && radius >= most * (1 - 1e-6)) break;
    radius = Math.min(most, radius * Math.min(3, asked / got));
  }
  throw new Refused([{ code: 'rounding-too-wide', message: `A rounding of ${asked} mm does not fit where '${b.part}' goes through '${a.part}': about ${best.toFixed(2)} mm is the most.`, parts: [b.part, a.part], observed: asked, limit: best, unit: 'mm', hint: 'Ask for less, make the wall thicker or the opening wider, or leave it out to get what fits.' }]);
}

const both = (cut: Cut, [a, b]: readonly [Carrier, Carrier]): string => JSON.stringify([numberOf(a), numberOf(b), cut.join.radius, cut.zone, cut.place, ...(cut.opening || cut.zones.length > 1 || cut.exact ? [cut.opening, cut.zones, cut.exact] : []), ...(cut.again ? ['again'] : [])]);
/** How much longer edges get with every mm away from a fine place, on shapes that are made finer afterwards. */
const LOOSER = 0.35;
/** The two bare parts, fine only where they cross. Every join is laid out on these, whatever plant it is for. */
const barePair = (cut: Cut, two: readonly [Carrier, Carrier]): Mesh[] => { const edge = Math.min(...cut.zones.map((z) => z.edge)); return two.map((c) => meshOf(c, 6 * edge, finesOn(c, cut))); };
/** The fine places of a join as one of its two parts takes them. */
const finesOn = (c: Carrier, { zones, rounds }: Cut): readonly FineZone[] => (c.even ? zones : rounds ?? zones);
/** Every rounding of a joint. */
const cutsOf = (joint: Joint): Cut[] => [joint, ...(joint.inner ? [joint.inner] : [])];

const rimmed = new WeakMap<Carrier, Carrier>();
/** What the checker makes of a join when there is nothing else in the way, or why there is none. */
const tryJoint = (a: Carrier, b: Carrier, joint: Joint): CheckItem['outcome'] | Issue[] => outcomes.get(both(joint, [a, b]), () => {
  // By itself a parent whose start runs on into a third part would be open there, so here it gets a rim.
  if (a instanceof HollowCarrier && a.hollow.start === 'joined') a = rimmed.get(a) ?? rimmed.set(a, new HollowCarrier(a.outside, { ...a.hollow, start: 'open' })).get(a)!;
  const pair = barePair(joint, [a, b]);
  try {
    const { mesh, why } = putTogether(pair, cutsOf(joint).map((cut) => patchFor(cut, [a, b], pair, cut.zone.edge)));
    if (!mesh) return [{ code: 'no-room-for-blend', message: `No rounding fits here: ${why}.`, parts: [a.part, b.part] }];
    // Further on the two may lie against each other, which is for the check of the finished mesh.
    const subject = joint.opening === 'hole' ? { mesh: fused(mesh, new Map([[b.part, a.part]])), contacts: [], joins: [] } : { mesh, contacts: [], joins: [joint.declared] }, got = joint.again ? checkNear(subject, joint.zones) : check(subject).items.map((i) => i.outcome);
    return got.includes('fail') ? 'fail' : got.includes('unresolved') ? 'unresolved' : 'pass';
  } catch (error) {
    if (error instanceof Refused) return error.issues;
    throw error;
  }
});

/** The join of two bare meshes, with the blend at the reach numbered `from` or narrower. */
function patchFor(cut: Cut, two: readonly [Carrier, Carrier], pair: readonly Mesh[], wanted: number, from = 0): Patch {
  const { join, zone, place: at } = cut, edge = Math.min(wanted, zone.edge);
  return orRefuse(patches.get(JSON.stringify([numberOf(pair[0]), numberOf(pair[1]), join.radius, edge, from, at, ...(cut.opening || cut.exact ? [cut.opening, cut.exact] : []), ...(cut.again ? ['again'] : [])]), () => {
    try {
      const made = patchOf(inputOf(cut, two, pair, edge), layoutOf(cut, two, edge), from);
      return made.status === 'ok' ? made.patch : made.issues;
    } catch (error) { if (error instanceof Refused) return error.issues; throw error; }
  }));
}

/** All trials, one of them first. */
const startingWith = (first: number): number[] => [first, ...[...TRIALS.keys()].filter((n) => n !== first)];

/** Every joint of the plan by the name of the part that grows, or all reasons some cannot be made. */
function jointsOf({ recipe, shapes, carriers }: Plan, before: Readonly<Record<string, number>> = {}): Map<string, Joint> {
  const out = new Map<string, Joint>(), issues: Issue[] = [];
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!;
    if (!s.joined) continue;
    try { out.set(p.name, jointOf(carriers.get(p.on!.part)!, s, p.on!.blend, startingWith(before[p.name] ?? 0))); } catch (error) {
      if (!(error instanceof Refused)) throw error;
      issues.push(...error.issues);
    }
  }
  if (issues.length) throw new Refused(issues);
  return out;
}

/** Longest edge along a rim that is made finer afterwards, in thicknesses. */
const RIM_START = 1;
const meshOf = (c: Carrier, edge: number, fine: readonly FineZone[] = []): Mesh => meshes.get(JSON.stringify([numberOf(c), edge, fine]), () => rawMesh(c, edge, fine));
/** The mesh of a shape, finer near the places given. Shapes that make even meshes only are made finer there afterwards. */
function rawMesh(c: Carrier, edge: number, fine: readonly FineZone[]): Mesh {
  // With strokes it is the mesh of the shape without them, moved: so they change nothing about the vertices beside them, nor about
  // how fine other parts come out. Where a stroke moved the place of a join, that place counts as it is now.
  const by = strokedOn(c);
  if (by && !fine.some((z) => nearStroke(by.strokes, z.at, z.reach))) return laidOn(meshOf(by.from(), edge, fine), c);
  if (!c.even || !fine.length) return c.tessellate(edge, fine);
  const wanted = (chart: string, u: number, v: number): number => { const { point } = c.evaluate(chart, u, v); return Math.min(...fine.map((z) => z.edge + LOOSER * Math.max(0, dist(point, z.at) - z.reach))); };
  // Cutting long narrow triangles across a round rim turns some of them over, so it starts from ones not much longer than the rim is thick.
  const start = c instanceof PatchesCarrier && c.wall ? Math.min(edge, RIM_START * c.wall) : edge;
  return refine(c.tessellate(start), c, wanted, Math.min(...fine.map((z) => z.reach)) / 2, Infinity)!.mesh;
}

/** What strokes made of a shape, for those that can be drawn on. */
const strokedOn = (c: Carrier): Stroked<Carrier> | undefined => (c instanceof PiercedCarrier ? undefined : (c as Carrier & { stroked?: Stroked<Carrier> }).stroked);
/** The same mesh at the same addresses of another shape. */
function laidOn(mesh: Mesh, c: Carrier): Mesh {
  const positions = mesh.positions.slice(), surfaceNormals = mesh.surfaceNormals.slice();
  for (let i = 0; i < mesh.pointId.length; i++) {
    const { point, normal } = c.evaluate(c.charts[mesh.vertexChart[i]].id, mesh.uv[2 * i], mesh.uv[2 * i + 1]);
    for (let d = 0; d < 3; d++) { positions[3 * i + d] = point[d]; surfaceNormals[3 * i + d] = normal[d]; }
  }
  return { ...mesh, positions, surfaceNormals, parts: [{ ...mesh.parts[0], charts: c.charts }] };
}
/** Makes the mesh fine enough for the strokes where they are, on top of the vertices asked for, and says how many that took. */
function finerStrokes(mesh: Mesh, carriers: ReadonlyMap<string, Carrier>): { mesh: Mesh; added: number; notes: Issue[] } {
  let added = 0;
  const notes: Issue[] = [];
  for (const c of carriers.values()) {
    const by = strokedOn(c);
    if (!by) continue;
    const asked = { wanted: by.edgeAt, probe: Math.min(...by.strokes.map((s) => s.falloff)) / 2 };
    let got = finer(mesh, c, asked, Infinity)!;
    if (got.added && overturned(got.mesh)) got = finer(mesh, c, asked, Infinity, 1, true)!;
    if (!got.added) continue;
    ({ mesh } = got);
    added += got.added;
    notes.push({ code: 'finer-for-strokes', parts: [c.part], observed: got.added, unit: 'count', message: `The strokes on '${c.part}' took ${got.added} vertices on top of those asked for, so that the mesh shows them.` });
  }
  return { mesh, added, notes };
}

/** The mesh of one part by itself, fine wherever something is joined to it. */
function bareMesh(plan: Plan, joints: ReadonlyMap<string, Joint>, name: string, edge: number): Mesh {
  const shape = plan.home.get(name)!, main = shape.main.part === name, own = joints.get(name);
  const zones = plan.recipe.parts.filter((p) => p.on?.part === name && joints.has(p.name)).flatMap((p) => finesOn(plan.carriers.get(name)!, joints.get(p.name)!));
  // A mesh of patches is made finer from what it is, so only a join is worth that.
  const touched = shape.main instanceof PatchesCarrier ? [] : plan.recipe.parts.filter((p) => p.on?.part === name).flatMap((p) => plan.shapes.get(p.name)!.touch ?? []).concat([...plan.shapes.values()].flatMap((s) => (s.touches ?? []).filter((t) => t.part === name).map((t) => t.zone)));
  return meshOf(plan.carriers.get(name)!, main && shape.joined ? edge : Math.min(edge, shape.tight ?? Infinity), [...(own ? finesOn(plan.carriers.get(name)!, own) : []), ...zones, ...touched]);
}

/** What fits the two bare parts may miss by a hair in the plant's own mesh. Then the next trial of that join is taken, for good. */
function nextTrial(plan: Plan, joints: Map<string, Joint>, name: string): boolean {
  const p = plan.recipe.parts.find((q) => q.name === name)!, left = [...TRIALS.keys()].slice(joints.get(name)!.trial + 1);
  if (!left.length) return false;
  try { joints.set(name, jointOf(plan.carriers.get(p.on!.part)!, plan.shapes.get(name)!, p.on!.blend, left)); return true; } catch (error) {
    if (error instanceof Refused) return false;
    throw error;
  }
}

function meshAt(plan: Plan, joints: Map<string, Joint>, edge: number, from = { step: 0 }): Built {
  const { recipe, shapes, carriers } = plan, joins: JoinDeclaration[] = [], contacts = [...recipe.contacts], owns = new Map<string, string[]>();
  const bodies = new Map<string, Mesh>(), made: { name: string; cut: number; patch: Patch }[] = [], quiet = new Map<string, Quiet[]>(), /** The same for what effects raise, which only keeps off the join itself, not the far side. */ bare = new Map<string, (Quiet & { soft: number })[]>(), loose: Mesh[] = [], issues: Issue[] = [], tight: string[] = [];
  /** Joins do not need each other, so each is made on the bare meshes of its two parts. */
  const joined = (name: string, cut: number, from = 0): Patch | undefined => {
    const s = shapes.get(name)!, on = recipe.parts.find((p) => p.name === name)!.on!.part;
    try { return patchFor(cutsOf(joints.get(name)!)[cut], [carriers.get(on)!, s.main], [bodies.get(on)!, bodies.get(name)!], edge, from); } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const why = error.issues.map((i) => (i.code === 'no-room-for-blend' ? crowded(recipe, joints, name, i) : i));
      issues.push(...why);
      if (error.issues.every((i) => i.code === 'no-room-for-blend')) tight.push(name);
      return undefined;
    }
  };
  const carry = new Set(recipe.parts.filter((p) => joints.has(p.name)).map((p) => p.on!.part));
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!;
    owns.set(p.copyOf ?? p.name, [...(owns.get(p.copyOf ?? p.name) ?? []), ...[s.main, ...s.loose].map((c) => c.part)]);
    contacts.push(...s.contacts);
    bodies.set(p.name, bareMesh(plan, joints, p.name, p.type === 'hole' && recipe.detail.error ? Math.min(edge, Math.sqrt(6 * recipe.detail.error * p.f.radius)) : edge));
    // A piece that stands free is a body of its own once something grows out of it.
    for (const c of s.loose) if (carry.has(c.part)) bodies.set(c.part, bareMesh(plan, joints, c.part, edge)); else loose.push(meshOf(c, Math.min(edge, s.tight ?? Infinity)));
    if (!s.joined) continue;
    const joint = joints.get(p.name)!, cuts = cutsOf(joint), got = cuts.map((_, cut) => joined(p.name, cut));
    if (got.some((patch) => !patch)) continue;
    got.forEach((patch, cut) => { made.push({ name: p.name, cut, patch: patch! }); });
    if (s.opening !== 'hole') joins.push(joint.declared);
    const near = { at: s.frame.origin, clear: dist(joint.zone.at, s.frame.origin) + joint.zone.reach + edge }, off = cuts.map(({ zone }) => { const clear = zone.reach + edge; return { at: zone.at, clear, soft: SOFTER * clear }; });
    for (const name of [p.on!.part, s.main.part]) { quiet.set(name, [...(quiet.get(name) ?? []), near]); bare.set(name, [...(bare.get(name) ?? []), ...off]); }
  }
  let body: Mesh | undefined;
  while (!body && !issues.length) {
    const { mesh, why, clash, with: other } = putTogether([...bodies.values()], made.map((m) => m.patch));
    if (mesh) { body = mesh; break; }
    if (clash === undefined) throw new Error(`The joins do not close: ${why}.`);
    // Two joins want the same place: the later one gets a narrower blend.
    const later = made[clash], patch = joined(later.name, later.cut, later.patch.reach + 1);
    if (patch) later.patch = patch;
    // The rounding of a hole has one width at a time, so of two holes side by side both have to give way.
    else if ([later, made[other!]].every(({ name }) => shapes.get(name)!.opening === 'hole')) tight.push(made[other!].name);
  }
  if (!body) {
    if (issues.every((i) => i.code === 'no-room-for-blend' || i.code === 'joins-too-close') && tight.length >= issues.length && tight.every((name) => nextTrial(plan, joints, name))) return meshAt(plan, joints, edge, from);
    throw new Refused(issues);
  }
  const whole = assemble([body, ...loose]);
  if (whole.status !== 'ok') throw new Refused(whole.issues);

  let { mesh } = whole;
  const layers: DetailLayer[] = [];
  for (const p of recipe.parts) {
    const s = shapes.get(p.name)!;
    const near = bare.get(s.main.part) ?? [], effects = s.loose.length ? undefined : raisedOn(p, s, recipe.seed, near.map((q) => awayFrom(s.main, q)));
    layers.push(...s.layers.map((l) => clearOf(l, carriers.get(l.part)!, bare.get(l.part))), ...(p.relief ?? []).filter((r) => r.height && recipe.look).map((r, i) => reliefLayer(r, i, s.main, recipe.seed, 2 * recipe.look, quiet.get(p.name) ?? [], s.stalk)), ...(effects ? [effects] : []));
  }
  const drawn = recipe.detail.error ? byError(plan, mesh, layers, owns) : { places: [], ...finerLines(mesh, layers, carriers, owns, budgetOf(recipe).vertices, !!recipe.detail.edge, from) };
  const forStrokes = finerStrokes(drawn.mesh, carriers);
  ({ mesh } = forStrokes);
  // Only what effects raise is looked at: the older lists stay on one face, or are as they were.
  for (const layer of layers) if (layer.names) {
    const through = sunkThrough(mesh, layers.filter((l) => l.part === layer.part), carriers.get(layer.part)!);
    if (through) throw new Refused([through]);
  }
  for (const layer of layers) {
    const raised = applyRelief(mesh, layer, carriers.get(layer.part)!);
    if (raised.status !== 'ok') throw new Refused(raised.issues);
    mesh = raised.mesh;
  }

  const lost = tooFine(mesh, layers.filter((l) => !drawn.coarse.has(l)), owns, edge);
  // The walls of holes become faces of what they go through, which nothing raised on it reaches.
  const holes = new Map<string, Hole[]>(), into = new Map<string, string>(), finished = new Map(carriers);
  for (const p of recipe.parts) if (p.type === 'hole') {
    const cut = joints.get(p.name)!, on = p.on!.part, wall = carriers.get(p.name)!, strips = layoutOf(cut, [carriers.get(on)!, wall], Math.min(edge, cut.zone.edge)).strips(widestReach(cut.join.radius))!;
    into.set(p.name, on);
    holes.set(on, [...(holes.get(on) ?? []), { name: p.name, wall, rounds: strips.map((x) => x.place!) }]);
  }
  for (const [name, list] of holes) finished.set(name, new PiercedCarrier(carriers.get(name)!, list));
  mesh = fused(mesh, into);
  const known = layers.map((l): DetailLayer => (holes.has(l.part) ? { ...l, height: (chart, u, v) => (carriers.get(l.part)!.charts.some((c) => c.id === chart) ? l.height(chart, u, v) : { h: 0, slope: [0, 0] }) } : l));

  const vertices = mesh.pointId.length;
  const edges = [...finished.values()].flatMap((c) => (c instanceof PatchesCarrier ? c.edges : []));
  const subject: CheckSubject = {
    mesh, contacts, joins, ...(edges.length ? { edges } : {}), ...(drawn.places.length ? { coarse: drawn.places.map((c) => ({ ...c, part: into.get(c.part) ?? c.part })) } : {}), resolve: surfaceLookup([...finished.values()], known),
    ...(recipe.finished ? { caps: budgetOf(recipe).limits } : {}),
  };
  return { recipe, mesh, carriers: finished, layers: known, subject, owns, edge, trials: Object.fromEntries([...joints].map(([name, j]) => [name, j.trial])), distances: [], vertices, added: forStrokes.added, triangles: mesh.indices.length / 3, hidden: hiddenShares(plan), notes: [...[...plan.shapes.values()].flatMap((s) => [...(s.notes ?? []), ...(s.asides?.() ?? [])]), ...apart(recipe, contacts), ...drawn.notes, ...forStrokes.notes, ...lost] };
}

/** A layer that keeps off the joins on its part. */
function clearOf(layer: DetailLayer, on: Carrier, near: readonly (Quiet & { soft: number })[] = []): DetailLayer {
  if (!near.length) return layer;
  const share = (chart: string, u: number, v: number): readonly [number, number, number] => {
    const surface = on.evaluate(chart, u, v);
    return near.map((q) => awayFrom(on, q).at({ chart, u, v, surface, rest: on.rest?.at(chart, u, v)! })).reduce<readonly [number, number, number]>(([f, a, b], [g, c, d]) => [f * g, a * g + f * c, b * g + f * d], [1, 0, 0]);
  };
  return { ...layer, height: (chart, u, v) => { const { h, slope } = layer.height(chart, u, v), [f, a, b] = share(chart, u, v); return { h: h * f, slope: [slope[0] * f + h * a, slope[1] * f + h * b] }; } };
}

/** Triangles that an average part starts from when the mesh goes by its error, and most of them when the recipe sets no limit. */
const START = 300, MOST = 4_000_000;
/** Edge length of the mesh that is then made finer where it has to be. */
function startEdge({ recipe, carriers }: Plan): number {
  let area = 0;
  for (const c of carriers.values()) for (const { restSize } of c.charts) area += restSize[0] * restSize[1];
  return RUNG ** Math.round(Math.log(Math.sqrt(area / Math.min(START * carriers.size, (recipe.detail.triangles ?? MOST) / 4) / 0.43)) / Math.log(RUNG));
}
/** Steps by which the wishes are loosened together until the triangles suffice. */
const LOOSENINGS = 48;
/** Makes the mesh as fine as the error asked for needs, or as far as the triangles go, with a word about where that is not enough. */
function byError(plan: Plan, start: Mesh, layers: readonly DetailLayer[], owns: ReadonlyMap<string, readonly string[]>): { mesh: Mesh; notes: Issue[]; coarse: Set<DetailLayer>; places: CoarsePlace[] } {
  const { recipe, carriers } = plan, error = recipe.detail.error!, most = recipe.detail.triangles ?? MOST, { places = [] } = placesIn(plan);
  // The walls of holes are cylinders or nearly so, and were made fine enough to start with.
  const holes = new Set(recipe.parts.filter((p) => p.type === 'hole').map((p) => p.name)), parts = [...carriers.values()].filter((c) => !holes.has(c.part)).map((c) => {
    const to = facesAcross(c), across = (chart: string, u: number, v: number): Vec3 | undefined => { const other = to.get(chart); return other === undefined ? undefined : c.evaluate(other, u, v).point; };
    return { c, wishes: wantedOn(c, { error, layers, places, ...(to.size ? { across } : {}) }) };
  });
  // About how many triangles it takes at each step, from the wish in the middle of each one there is.
  const each: [number, number][] = [], index = new Map(parts.map(({ c, wishes }) => [start.parts.findIndex((p) => p.name === c.part), { c, wishes }]));
  for (let t = 0; t < start.trianglePart.length; t++) {
    const v = [0, 1, 2].map((k) => start.indices[3 * t + k]), of = index.get(start.trianglePart[t]), chart = start.vertexChart[v[0]];
    if (!of || v.some((i) => start.vertexChart[i] !== chart) || !of.c.charts[chart]) continue;
    const [a, b, d] = v.map((i): Vec3 => [start.positions[3 * i], start.positions[3 * i + 1], start.positions[3 * i + 2]]), [x, y] = [0, 1].map((k) => (start.uv[2 * v[0] + k] + start.uv[2 * v[1] + k] + start.uv[2 * v[2] + k]) / 3);
    each.push([len(cross(sub(b, a), sub(d, a))) / 2, of.wishes.wanted(of.c.charts[chart].id, x, y)]);
  }
  const about = (k: number): number => each.reduce((n, [area, w]) => n + Math.max(1, area / (0.43 * (k * w) ** 2)), 0);
  const at = (k: number): Mesh | undefined => {
    let mesh = start, room = (most - start.trianglePart.length) / 2;
    for (const { c, wishes } of parts) { const got = room >= 0 ? finer(mesh, c, wishes, room, k) : undefined; if (!got) return undefined; mesh = got.mesh; room -= got.added; }
    return mesh;
  };
  let step = 0, mesh: Mesh | undefined;
  while (step < LOOSENINGS && about(LONGER ** step) > most) step++;
  while (!(mesh = at(LONGER ** step)) && step < LOOSENINGS) step++;
  mesh ??= start;
  const left = parts.flatMap(({ c, wishes }) => coarsePlaces(mesh, c, wishes.wanted, error)).sort((a, b) => b.mm - a.mm), name = (part: string): string => [...owns].find(([, q]) => q.includes(part))![0];
  const notes = left.slice(0, SAID).map(({ part, at: p, mm }): Issue => ({
    code: 'too-coarse', parts: [name(part)], at: p, observed: Number(mm.toPrecision(3)), limit: error, unit: 'mm', message: `The mesh of '${name(part)}' may lie ${Number(mm.toPrecision(3))} mm off the shape near [${p.map((x) => x.toFixed(1)).join(', ')}], and ${error} mm was asked for.${step ? ` ${mesh.trianglePart.length.toLocaleString('en')} triangles are used up.` : ' The border of a join holds its edges there.'}`,
    hint: step ? `Allow about ${Math.ceil(about(1) * 1.3 / 1000) * 1000} in detail.triangles, or a larger detail.error.` : 'Give the join a narrower rounding with on.blend, or go by detail.vertices.',
  }));
  return { mesh, notes, coarse: new Set(), places: left };
}
/** Places named in the notes about a mesh that is too coarse. */
const SAID = 6;

/** Share of the vertex count that lines may take for a finer mesh along them, and how much longer their edges may get in steps to keep to it. */
const FOR_LINES = 0.6, LONGER = 2 ** 0.25, STEPS = 16;
/** Makes the mesh finer along lines and stamps, or as fine as the vertex count allows, with a word about it. */
function finerLines(start: Mesh, layers: readonly DetailLayer[], carriers: ReadonlyMap<string, Carrier>, owns: ReadonlyMap<string, readonly string[]>, aim: number, free: boolean, /** Where the last mesh of the same search ended up. */ from: { step: number }): { mesh: Mesh; notes: Issue[]; coarse: Set<DetailLayer> } {
  const wanting = layers.filter((l) => l.finer), room = free ? Infinity : FOR_LINES * aim, coarse = new Set<DetailLayer>();
  if (!wanting.length) return { mesh: start, notes: [], coarse };
  const at = (step: number): Mesh | undefined => {
    const k = LONGER ** step;
    let mesh = start, added = 0;
    for (const { part, finer, height } of wanting) {
      const got: ReturnType<typeof refine> = refine(mesh, carriers.get(part)!, (chart, u, v) => k * finer!.edgeAt(chart, u, v), finer!.probe, room - added, (chart, u, v) => height(chart, u, v).h);
      if (!got) return undefined;
      mesh = got.mesh; added += got.added;
    }
    return mesh;
  };
  // The least coarsening that keeps to the room there is.
  let step = Math.max(0, from.step - 1), mesh = at(step);
  if (from.step > STEPS) step = STEPS;
  while (!mesh && step < STEPS) mesh = at(++step);
  from.step = step;
  if (step) for (const l of wanting) coarse.add(l);
  if (mesh) {
    const k = LONGER ** step, worst = new Map<string, DetailLayer>();
    if (step) for (const l of wanting) { const name = [...owns].find(([, parts]) => parts.includes(l.part))![0], known = worst.get(name); if (!known || l.finer!.narrowest.width < known.finer!.narrowest.width) worst.set(name, l); }
    return { mesh, coarse, notes: [...worst].map(([name, { finer }]) => {
      const { name: line, width, edges } = finer!.narrowest, got = edges / k;
      return {
        code: 'lines-too-fine', parts: [name], observed: Number(got.toFixed(2)), limit: edges, unit: 'count' as const,
        message: `The vertex count allows about ${got.toFixed(1)} mesh edges across the lines of '${name}', and ${edges} were asked for. The narrowest, '${line}', is ${Number(width.toFixed(3))} mm wide${got < 2 ? ', so it may look broken or be missing' : ''}.`,
        hint: `Ask for about ${Math.ceil((aim * k ** 1.6) / 1000) * 1000} vertices in detail.vertices, make the lines wider, or lower \`edges\`.`,
      };
    }) };
  }
  from.step = STEPS + 1;
  const { narrowest: { name, width } } = wanting[0].finer!, part = [...owns].find(([, parts]) => parts.includes(wanting[0].part))![0];
  return { mesh: start, coarse: new Set(), notes: [{ code: 'lines-too-fine', parts: [part], message: `There are too few vertices to make the mesh finer along the lines of '${part}', so they may look broken or be missing. The narrowest, '${name}', is ${Number(width.toFixed(3))} mm wide.`, hint: 'Ask for many more vertices in detail.vertices, or make the lines fewer or wider.' }] };
}

/** Share of a pattern that may be lost between the vertices before it is said. A wave drawn with about three edges loses this much. */
const LOST = 0.4;
/** Share of a layer that joins may take before it is said, and how wide the fade next to one is against the bare place around it. */
const FADED = 0.5, SOFTER = 0.5;
/** Edges that the smallest feature of a pattern takes to be seen. */
const LEAST_EDGES = 1.5;
/** Patterns finer than the mesh can carry. They would be missing without a word: the mesh by itself is sound. */
function tooFine(mesh: Mesh, layers: readonly DetailLayer[], owns: ReadonlyMap<string, readonly string[]>, edge: number): Issue[] {
  const worst = new Map<string, { layer: DetailLayer; lost: number }>(), faded: Issue[] = [], named = (layer: DetailLayer): string => (layer.names ? `effect${layer.names.length > 1 ? 's' : ''} ${layer.names.map((n) => `'${n}'`).join(', ')}` : `its ${layer.id.slice(layer.part.length + 1).split(':')[0]}`);
  for (const layer of layers) {
    const name = [...owns].find(([, parts]) => parts.includes(layer.part))![0], key = `${name}:${layer.id.slice(layer.part.length)}`, gone = lostAtJoins(mesh, layer), lost = lostBetween(mesh, layer);
    if (gone > FADED) faded.push({ code: 'relief-faded', parts: [name], observed: gone, limit: FADED, unit: 'ratio', message: `About ${Math.round(100 * gone)}% of the relief of '${name}' (${named(layer)}) is lost in the fade next to a join.`, hint: 'Keep it further away from the join, or make the join smaller with on.blend. The fade also gets a little narrower with more vertices in detail.vertices.' });
    else if (lost > (worst.get(key)?.lost ?? LOST)) worst.set(key, { layer, lost });
  }
  return [...faded, ...[...worst].map(([key, { layer, lost }]) => {
    const name = key.split(':')[0], more = Math.max(lost / LOST, layer.names ? (LEAST_EDGES * edge / layer.wavelength) ** 2 : 0);
    return {
      code: 'pattern-too-fine', parts: [name], observed: lost, limit: LOST, unit: 'ratio' as const, message: `The mesh is too coarse for the relief of '${name}' (${named(layer)}): about ${Math.round(100 * Math.min(1, lost))}% of it is lost between the vertices, so lines may be broken or missing.`,
      hint: `Ask for at least ${Math.ceil((1.1 * mesh.pointId.length * more) / 500) * 500} vertices in detail.vertices, or make the pattern wider or its lines fewer.`,
    };
  })];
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
  return free.slice(1).map((p) => ({ code: 'stands-alone', message: `'${p.name}' is not attached to anything.`, parts: [p.name], hint: "Separate objects are fine. Give it 'on' if it should grow out of another part." }));
}
