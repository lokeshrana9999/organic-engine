// A project that is closed and opened later: nothing is lost, an old job changes nothing newer, and a verdict counts only for the
// checker and the rules it was given under (#39, fixture F20).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { Studio } from '../../src/engine/studio.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { ABILITIES, buildRecipe, emptyRecipe, needsOf, PARTS, readRecipe, RECIPE, type Recipe } from '../../src/recipe/index.ts';
import { saveVariation, readVariations } from '../../src/sliders/variations.ts';
import { Project, recipeHash } from '../../src/store/index.ts';
import { addNote } from '../../src/engine/notes.ts';
import { Viewer } from '../../src/view/server.ts';

const root = mkdtempSync(join(tmpdir(), 'organic-trust-')), studio = new Studio();
after(async () => { await studio.close(); rmSync(root, { recursive: true, force: true }); });
let count = 0;
const fresh = (): Project => Project.create(join(root, `p${count++}`), 'test');
const TUBE = { op: 'add', part: 'pipe', spec: { type: 'tube', length: 40, radius: 5 } } as Op, SMALL = { op: 'set', path: 'detail.vertices', value: 2000 } as Op;
/** Gives the stored verdict another checker, as if the engine had been changed since. */
const ageing = (p: Project, id: string, what: object = { checker: 'another' }): void => { const file = join(p.folder, 'reports', `${id}.json`); writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...what })); };

test('F20: a job that ends after a newer edit leaves the head, the viewer and the last valid revision alone', async () => {
  const p = fresh(), viewer = await new Viewer(studio).start(), api = viewer.address(p.folder).replace('/a/', '/api/'), shown = async (): Promise<string> => ((await (await fetch(`${api}/state`)).json()) as { shown: string }).shown;
  try {
    const start = p.resolve(), one = p.commit(start.id, applyOps(start.recipe, [TUBE, SMALL]), []), two = p.commit(one.id, applyOps(one.recipe, [{ op: 'set', path: 'parts.pipe.length', value: 60 }]), []);
    assert.equal(await studio.check(p, two), 'valid');
    assert.equal(await studio.check(p, one), 'valid');
    assert.deepEqual([p.state().head, p.state().lastValid, await shown()], [two.id, two.id, two.id], 'the older job ended last');
    p.undo();
    assert.deepEqual([p.state().head, p.state().lastValid, await shown()], [one.id, one.id, one.id]);
    // A verdict on what has been undone stays with that revision.
    const three = p.commit(one.id, applyOps(one.recipe, [{ op: 'set', path: 'parts.pipe.length', value: 50 }]), []);
    p.undo();
    assert.equal(await studio.check(p, three), 'valid');
    assert.deepEqual([p.state().lastValid, await shown()], [one.id, one.id]);
    const back = p.restore(two.id), again = Project.open(p.folder);
    assert.equal(again.state().head, back.id);
    assert.deepEqual([one, two, three].map((r) => recipeHash(again.revision(r.id).recipe)), [one, two, three].map((r) => recipeHash(r.recipe)));
    assert.equal(recipeHash(back.recipe), recipeHash(two.recipe));
    assert.equal(again.verdict(back.id), 'unchecked', 'a copy of a valid revision is judged by itself');
  } finally { await viewer.stop(); }
});

test('a verdict of an earlier checker no longer counts, stays on record, and validate gives a new one', async () => {
  const p = fresh(), start = p.resolve(), r = p.commit(start.id, applyOps(start.recipe, [TUBE, SMALL]), []);
  assert.equal(await studio.check(p, r), 'valid');
  assert.equal(p.earlier(r.id), undefined);
  for (const what of [{ checker: 'another' }, { rules: 'others' }, { checker: undefined, rules: undefined }]) {
    ageing(p, r.id, what);
    assert.deepEqual([p.verdict(r.id), p.earlier(r.id), p.state().earlierVerdict, p.state().lastValid], ['unchecked', 'valid', 'valid', r.id], JSON.stringify(what));
    assert.ok(p.report(r.id)!.report.items.length, 'the old report is kept');
    assert.equal(await studio.check(p, r), 'valid');
    assert.equal(p.earlier(r.id), undefined);
  }
});

test('when today\'s checker refuses what an earlier one passed, the last valid revision is further back', () => {
  const p = fresh(), report = (outcome: 'pass' | 'fail') => ({ valid: outcome === 'pass', items: [{ name: 'topology', outcome, measured: {}, issues: [] }], contacts: [], subjectHash: 'x', ms: 1 });
  const start = p.resolve(), one = p.commit(start.id, applyOps(start.recipe, [TUBE]), []), two = p.commit(one.id, one.recipe, []);
  p.attest(one.id, report('pass'));
  p.attest(two.id, report('pass'));
  ageing(p, two.id);
  p.undo(); p.redo();
  assert.equal(p.state().lastValid, two.id, 'until it is looked at again it counts');
  p.attest(two.id, report('fail'));
  assert.equal(p.state().lastValid, one.id);
});

test('an edit of the rules alone gives the same mesh and a revision that nobody has checked', async () => {
  const p = fresh(), start = p.resolve(), made = await studio.apply(p, { base: start.id, ops: [TUBE, { op: 'add', part: 'post', spec: { type: 'tube', length: 40, radius: 5, base: { position: [30, 0, 0] } } } as Op, SMALL] });
  assert.ok(made.status === 'committed' && made.validity === 'valid');
  const ruled = await studio.apply(p, { base: made.revision!, ops: [{ op: 'contact', a: 'pipe', b: 'post', allow: true }], check: false });
  assert.ok(ruled.status === 'committed');
  assert.deepEqual([ruled.validity, p.state().earlierVerdict, p.state().lastValid], ['unchecked', undefined, made.revision]);
  const [a, b] = [made.revision!, ruled.revision!].map((id) => meshHash(p.revision(id).recipe));
  assert.equal(a, b);
});

test('a recipe that needs what this engine does not know is refused, and a copy of it still says so', () => {
  const p = fresh(), foreign: Recipe = { ...applyOps(emptyRecipe(), [TUBE]), needs: ['time-travel'] };
  assert.equal(readRecipe(foreign).issues[0].code, 'unknown-ability');
  assert.match(buildRecipe(foreign).issues[0].message, /time-travel/);
  assert.deepEqual(p.commit(p.resolve().id, foreign, []).recipe.needs, ['time-travel']);
  assert.deepEqual(p.restore('head').recipe.needs, ['time-travel']);
});

test('needs are worked out in order, left out when there are none, and no part of the hash', () => {
  const known = { zebra: (r: Recipe) => 'pipe' in r.parts, ant: () => true, never: () => false }, recipe = applyOps(emptyRecipe(), [TUBE]);
  assert.deepEqual(needsOf(recipe, known), ['ant', 'zebra']);
  assert.equal(recipeHash({ ...recipe, needs: ['ant'] }), recipeHash(recipe));
  const p = fresh(), stored = p.commit(p.resolve().id, recipe, []).recipe;
  assert.ok(!('needs' in stored));
  // As it came out before the field existed.
  assert.equal(recipeHash(recipe), OLD_HASH);
});
const OLD_HASH = '8e4b7878f778cf0ebbf7763d';

/** One recipe with every field a recipe can have, small enough to build. */
const FULL: Recipe = {
  ...applyOps({ ...emptyRecipe('plant'), seed: 7, look: 0.4, finished: true, limits: { triangles: 90_000 } }, [
    { op: 'add', part: 'band', spec: { type: 'sheet', length: 100, width: [[0.05, 20], [0.95, 20]], thickness: 1, effects: { fold: { do: 'bend', amount: 200, where: { along: [0.4, 0.6] } } } } },
    { op: 'add', part: 'post', spec: { type: 'tube', length: 40, radius: 5, base: { position: [80, 0, 0] }, colour: '#336699' } },
    { op: 'contact', a: 'band', b: 'post', allow: true },
    { op: 'set', path: 'places', value: { tip: { part: 'band', along: [0.85, 1] }, root: { part: 'band', along: [0, 0.2] } } },
    { op: 'set', path: 'touches', value: [{ a: 'tip', b: 'root' }] },
    { op: 'set', path: 'rules', value: [{ name: 'meets', a: 'band', b: 'post', is: 'must', during: { clip: 'sway', from: 0.2, to: 0.6 } }] },
    { op: 'set', path: 'distances', value: [{ a: 'band', b: 'post', least: 2 }] },
    { op: 'set', path: 'detail.vertices', value: 4000 },
  ] as Op[]),
  sliders: [{ id: 'height', label: 'Height', unit: '%', group: 'Post', min: 50, max: 150, start: 100, step: 1, drives: [{ path: 'parts.post.length', times: [[50, 0.5], [150, 1.5]] }] }],
  clips: [{ id: 'sway', label: 'Sway', seconds: 1, loop: true, motion: 'curve', exact: true, drives: [{ path: 'parts.post.bend', to: [[0, 0], [0.5, 20], [1, 0]] }] }],
};
/** Fields and kinds of part of this engine that `written` below has to hold. A new one makes the test fail until it is added. */
const KNOWN = { fields: [...Object.keys(RECIPE), 'format', 'parts', 'contacts', 'sliders', 'clips'].sort(), kinds: Object.keys(PARTS).sort(), abilities: Object.keys(ABILITIES).sort() };
function meshHash(recipe: Recipe): string { const { mesh } = buildRecipe(recipe).ok!, hash = createHash('sha256'); for (const a of [mesh.positions, mesh.indices]) hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); return hash.digest('hex'); }

test('a project with every kind of field comes back the same in a new process', () => {
  const p = fresh();
  p.commit(p.resolve().id, FULL, [{ op: 'all' }]);
  p.save('full');
  const note = addNote(p.folder, { revision: p.resolve().id, text: 'Make it wider here', part: 'band', point: [1, 2, 3] });
  saveVariation(p.folder, { name: 'Tall', revision: p.resolve().id, values: { height: 130 }, by: 'person', recipe: FULL } as never);
  for (const [name, { ops }] of Object.entries(EXAMPLES)) { p.commit(p.resolve().id, applyOps(emptyRecipe(), ops.filter((o) => o.op !== 'close') as unknown as Op[]), [{ op: 'example' }]); p.save(name); }
  const { saves } = p.state(), written = Object.values(saves).map((id) => p.revision(id).recipe);
  assert.deepEqual([...new Set(written.flatMap((r) => Object.keys(r)))].filter((k) => k !== 'needs').sort(), KNOWN.fields);
  assert.deepEqual([...new Set([...written.flatMap((r) => Object.values(r.parts).map((s) => s.type)), 'resting-leaf'])].sort(), KNOWN.kinds);
  assert.deepEqual([...new Set(written.flatMap((r) => r.needs ?? []))].sort(), KNOWN.abilities);

  const script = join(root, 'reader.ts'), at = (f: string): string => JSON.stringify(new URL(`../../src/${f}`, import.meta.url).href);
  writeFileSync(script, `import { createHash } from 'node:crypto';
    import { Project, recipeHash } from ${at('store/index.ts')};
    import { buildRecipe } from ${at('recipe/index.ts')};
    import { readNotes } from ${at('engine/notes.ts')};
    import { readVariations } from ${at('sliders/variations.ts')};
    ${meshHash.toString()}
    const p = Project.open(process.argv[2]), { saves } = p.state();
    process.stdout.write(JSON.stringify({ recipes: Object.values(saves).map((id) => p.revision(id).recipe), hashes: Object.values(saves).map((id) => recipeHash(p.revision(id).recipe)), notes: readNotes(p.folder), variations: readVariations(p.folder), mesh: meshHash(p.resolve('full').recipe) }));`);
  const got = JSON.parse(execFileSync(process.execPath, [script, p.folder], { encoding: 'utf8', maxBuffer: 1e8 })) as Record<string, any>;
  assert.deepEqual(got.recipes, JSON.parse(JSON.stringify(written)));
  assert.deepEqual(got.hashes, written.map(recipeHash));
  assert.deepEqual(got.notes, [note]);
  assert.deepEqual(got.variations, JSON.parse(JSON.stringify(readVariations(p.folder))));
  assert.equal(got.mesh, meshHash(FULL));
});
