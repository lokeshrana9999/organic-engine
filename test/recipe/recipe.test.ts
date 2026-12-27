// The recipe as an agent meets it: what is refused and how, what follows from what, and the vertex count.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { check } from '../../src/check/index.ts';
import { MARKS, type Mesh, type Vec3 } from '../../src/contract/types.ts';
import { buildRecipe, emptyRecipe, planRecipe, shapeOnly, type Built, type PartSpec, type Recipe } from '../../src/recipe/index.ts';
import { len, sub } from '../support.ts';

const recipe = (parts: Record<string, unknown>, more: Partial<Recipe> = {}): Recipe => ({ ...emptyRecipe(), ...more, parts: parts as Recipe['parts'] });
const built = (r: Recipe): Built => { const got = buildRecipe(r); assert.ok(got.ok, JSON.stringify(got.issues)); return got.ok; };
const refused = (r: unknown): string[] => { const got = planRecipe(r); assert.equal(got.ok, undefined); return got.issues.map((i) => i.code); };
const sha = (m: Mesh): string => createHash('sha256').update(new Uint8Array(m.positions.buffer)).update(new Uint8Array(m.indices.buffer)).digest('hex');
const stem = { type: 'stem', length: 80, radius: 3 };

test('faults are all reported at once, by path, and nothing is clamped', () => {
  const got = planRecipe(recipe({ stem: { ...stem, length: -4, scent: 'sweet' }, leaf: { type: 'leaf', on: { part: 'stem' }, width: 'wide' } }));
  assert.deepEqual(got.issues.map((i) => i.code).sort(), ['not-a-number', 'out-of-range', 'unknown-field']);
  assert.match(got.issues.find((i) => i.code === 'out-of-range')!.message, /parts\.stem\.length.*1 to 5000 mm, got -4/);
});

test('parts must hang together', () => {
  assert.deepEqual(refused(recipe({ leaf: { type: 'leaf' } })), ['missing']);
  assert.deepEqual(refused(recipe({ stem, leaf: { type: 'leaf', on: { part: 'stemm' } } })), ['unknown-part']);
  assert.deepEqual(refused(recipe({ stem, a: { type: 'leaf', on: { part: 'stem' } }, b: { type: 'leaf', on: { part: 'a/1' } } })), ['unknown-part']);
  assert.ok(planRecipe(recipe({ stem, a: { type: 'leaf', on: { part: 'stem' } }, b: { type: 'leaf', on: { part: 'a' } } })).ok, 'thin parts carry others too');
  assert.deepEqual(refused(recipe({ a: { type: 'stem', on: { part: 'b' } }, b: { type: 'stem', on: { part: 'a' } } })), ['grows-in-a-circle']);
  assert.deepEqual(refused(recipe({ '1st': stem })), ['bad-name']);
  assert.deepEqual(refused(recipe({ stem: { type: 'tree' } })), ['unknown-type']);
  assert.deepEqual(refused({ parts: {} }), ['not-a-recipe']);
  assert.equal(buildRecipe(recipe({})).issues[0].code, 'no-parts');
});

test('a branch that never gets out of its stem is refused by name', () => {
  const got = buildRecipe(recipe({ stem: { ...stem, radius: 20 }, twig: { type: 'stem', on: { part: 'stem' }, points: [[0, 0, 0], [5, 0, 5]], radius: 1 } }));
  assert.equal(got.issues[0].code, 'parts-do-not-cross');
  assert.deepEqual(got.issues[0].parts, ['stem', 'twig']);
  assert.ok(got.issues[0].at);
});

test('the vertex count is the agent\'s to choose, and more vertices lie closer to the same shape', () => {
  const counts = [2000, 8000, 30000].map((vertices) => {
    const b = built(recipe({ stem: { ...stem, bend: 60 } }, { detail: { vertices } }));
    assert.ok(Math.abs(b.vertices - vertices) <= 0.1 * vertices, `${vertices} asked, ${b.vertices} made`);
    assert.deepEqual(b.notes, []);
    return b;
  });
  assert.ok(counts[0].edge > counts[1].edge && counts[1].edge > counts[2].edge);
  assert.equal(built(recipe({ stem }, { detail: { edge: 1.5 } })).edge, 1.5);
  const few = built(recipe({ stem, leaf: { type: 'leaf', on: { part: 'stem' } } }, { detail: { vertices: 500 } }));
  assert.equal(few.notes[0].code, 'vertices-missed');
});

test('a finished asset is held to the count the agent chose, or to the plan\'s when it chose none', () => {
  const caps = (detail: Recipe['detail']): string => check(built(recipe({ stem }, { detail, finished: true })).subject).items.find((i) => i.name === 'caps')!.outcome;
  assert.equal(caps({ vertices: 20000 }), 'pass');
  assert.equal(caps({}), 'pass');
  assert.equal(built(recipe({ stem }, { finished: true })).subject.caps!.triangles, 30000);
});

test('the same recipe gives the same bytes, another seed another shape', () => {
  const r = recipe({ stem: { ...stem, wander: 0.05, relief: [{ pattern: 'bumps', height: 0.2, count: 40 }] } }, { detail: { edge: 2 } });
  assert.equal(sha(built(r).mesh), sha(built(structuredClone(r)).mesh));
  assert.notEqual(sha(built(r).mesh), sha(built({ ...r, seed: 2 }).mesh));
});

test('changing one leaf leaves every part it is not attached to where it was', () => {
  const parts = { stem: { ...stem, wander: 0.03 }, a: { type: 'leaf', on: { part: 'stem', at: 0.3 } }, b: { type: 'leaf', on: { part: 'stem', at: 0.7, around: 180 } } };
  const before = planRecipe(recipe(parts)).ok!, after = planRecipe(recipe({ ...parts, a: { ...parts.a, length: 55, droop: 80 } })).ok!;
  const moved = (part: string): number => {
    const [p, q] = [before, after].map((x) => x.carriers.get(part)!);
    let most = 0;
    for (const { id } of p.charts) for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) most = Math.max(most, len(sub(p.evaluate(id, i / 8, j / 8).point as Vec3, q.evaluate(id, i / 8, j / 8).point as Vec3)));
    return most;
  };
  assert.ok(moved('stem') <= MARKS.unmoved && moved('b') <= MARKS.unmoved);
  assert.ok(moved('a') > 5);
});

test('look runs from smooth to detailed', () => {
  const with_ = (look: number): number => built(recipe({ stem: { ...stem, relief: [{ pattern: 'ribs', height: 0.2, count: 6 }] } }, { look, detail: { edge: 2 } })).mesh.relief.reduce((m, h) => Math.max(m, Math.abs(h)), 0);
  assert.equal(with_(0), 0);
  assert.ok(with_(0.5) > 0.15 && with_(1) > 1.8 * with_(0.5));
});

test('petals that crowd each other give way, so the flower closes and stays clear', () => {
  // Refused before petals could give way: the outer rings needed more room than allowed, the inner petals were too thick for their curl.
  const flower = { type: 'flower', on: { part: 'stem', at: 1 }, size: 32, opening: 0, rings: [{ count: 5, length: 0.9, width: 0.26, spread: 92, recurve: 40, cup: 12 }, { count: 6, length: 1, width: 0.5, spread: 74, recurve: 24, cup: 16 }, { count: 5, length: 0.85, width: 0.45, spread: 50, recurve: 20, cup: 20 }] };
  const { ok, issues } = buildRecipe({ ...emptyRecipe(), detail: { vertices: 45000 }, parts: { stem: { type: 'stem', length: 30, radius: 2 }, flower } });
  assert.ok(ok, JSON.stringify(issues));
  assert.equal(check(ok.subject).valid, true);
});

test('a part called like a field still counts as a part', () => {
  const part = { type: 'stem', colour: '#112233' } as PartSpec, recipe: Recipe = { ...emptyRecipe(), parts: { stem: part, clips: part, sliders: part, colour: part }, sliders: [], clips: [] }, bare = shapeOnly(recipe);
  assert.deepEqual(Object.keys(bare.parts), ['stem', 'clips', 'sliders', 'colour']);
  assert.ok(Object.values(bare.parts).every((p) => !('colour' in p)) && !('sliders' in bare) && !('clips' in bare));
});

test('what was built before never changes a mesh, and a small edit leaves the joins of other parts as they were', () => {
  const leaf = (at: number, length: number): PartSpec => ({ type: 'leaf', on: { part: 'stem', at, around: at * 400 }, length, width: 9 });
  const plant = (long: number): Recipe => ({ ...emptyRecipe(), detail: { edge: 2 }, parts: { stem: { type: 'stem', length: 70, radius: 2.5 }, low: leaf(0.3, 24), high: leaf(0.75, long) } });
  const fresh = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `import { buildRecipe } from ${JSON.stringify(new URL('../../src/recipe/index.ts', import.meta.url).href)}; const m = buildRecipe(JSON.parse(process.argv[1])).ok.mesh; console.log(JSON.stringify([...m.positions]));`, JSON.stringify(plant(22))], { encoding: 'utf8', maxBuffer: 2 ** 28 })) as number[];
  const before = built(plant(18)), after = built(plant(22));
  assert.deepEqual([...after.mesh.positions], fresh);
  assert.equal(after.carriers.get('low'), before.carriers.get('low'));
  assert.notEqual(after.carriers.get('high'), before.carriers.get('high'));
  assert.ok(check(after.subject).valid);
  // A variation starts from the join trials of its design; asking for one that is not the first still gives a join that passes.
  const varied = buildRecipe(plant(22), { edge: 2, trials: { low: 3, high: 3 } }).ok!;
  assert.deepEqual(varied.trials, { low: 3, high: 3 });
  assert.ok(check(varied.subject).valid);
});
