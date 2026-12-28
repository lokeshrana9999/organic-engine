// Seals as a recipe asks for them: a cup, and a lid that is brought down onto its rim.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { Studio, type Success } from '../../src/engine/studio.ts';
import { buildRecipe, closeTouch, emptyRecipe, planRecipe, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { describe } from '../../src/mcp/words.ts';
import { Project } from '../../src/store/index.ts';

const HEIGHT = 'parts.lid.base.position.2';
const recipe = (z: number, more: Partial<Recipe> = {}): Recipe => ({
  ...emptyRecipe(), detail: { vertices: 6000 },
  parts: {
    cup: { type: 'tube', base: { direction: [0, 0, 1] }, length: 20, radius: 12, hollow: { wall: 2 } },
    lid: { type: 'sheet', length: 30, width: [[0.05, 30], [0.95, 30]], thickness: 2, base: { position: [-15, 0, z], direction: [1, 0, 0], facing: [0, 0, -1] } },
  },
  places: { rim: { part: 'cup', along: [0.9, 1] }, under: { part: 'lid', face: 'front' } },
  rules: [{ name: 'on', a: 'rim', b: 'under', is: 'must', facing: 30 }],
  seals: { shut: { rule: 'on', from: [0, 0, 10], to: [0, 0, 40] } },
  ...more,
} as Recipe);

test('close brings two parts together to a depth, and there the seal is closed', () => {
  const { ok, issues } = closeTouch(recipe(22.2), { a: 'rim', b: 'under', path: HEIGHT, from: 22.2, to: 21.8, depth: 0.01 }, (r) => buildRecipe(r));
  assert.deepEqual(issues, []);
  // The rim stands half its wall beyond the length: 21, and the lid is 2 thick.
  assert.ok(ok!.depth <= 0.01 && ok!.depth >= 0.009 && Math.abs(ok!.value - 21.99) < 1e-3, JSON.stringify(ok));
  const r = check(buildRecipe(recipe(ok!.value)).ok!.subject);
  assert.equal(r.valid, true, JSON.stringify(r.items.filter((i) => i.outcome === 'fail')));
  assert.equal(r.seals![0].state, 'closed');
});

test('a lid that hangs 0.005 mm above the rim keeps its rule and leaks', () => {
  const r = check(buildRecipe(recipe(22.005)).ok!.subject), [found] = r.seals!;
  assert.equal(r.items.find((i) => i.name === 'rules')!.outcome, 'pass');
  assert.deepEqual([r.valid, found.state], [false, 'leaks']);
  assert.ok(Math.hypot(found.at![0], found.at![1]) > 9.9 && Math.hypot(found.at![0], found.at![1]) < 12.1, `${found.at}`);
  assert.ok(found.roomMm! < 0.02);
});

test('what is written wrong is refused by name', () => {
  const said = (more: Partial<Recipe>): string[] => planRecipe(recipe(22, more)).issues.map((i) => `${i.code}: ${i.message}`);
  assert.match(said({ seals: { shut: { rule: 'off', from: [0, 0, 1], to: [0, 0, 2] } } })[0], /bad-seal: Seal 'shut' names the rule 'off'/);
  assert.match(said({ rules: [{ name: 'on', a: 'rim', b: 'under', is: 'may' }] })[0], /which says 'may'/);
  const belt = recipe(22), band = { type: 'band', from: [-40, 0, 25], to: [40, 0, 25], across: [0, 1, 0], width: 14, thickness: 1.5, over: [{ part: 'lid', side: 'left' }] } as unknown as Recipe['parts'][string];
  assert.match(planRecipe({ ...belt, parts: { ...belt.parts, belt: band }, rules: [{ name: 'on', a: 'belt', b: 'lid', is: 'must' }] }).issues[0].message, /rests on 'belt', which is laid over other parts/);
  const wrong = (r: Recipe, more: object): string => closeTouch(r, { a: 'rim', b: 'under', path: HEIGHT, from: 23, to: 21, ...more }, (x) => buildRecipe(x)).issues[0].code;
  assert.equal(wrong(recipe(23, { rules: [], seals: {} }), {}), 'two-parts');
  assert.equal(wrong(recipe(23), { depth: 0.01, gap: 1 }), 'two-ways');
});

test('a seal goes with its rule when a part is removed, and follows a new name', () => {
  const ops = (o: Op[]): Recipe => applyOps(recipe(22), o);
  assert.deepEqual(ops([{ op: 'remove', part: 'lid' }]).seals, {});
  const named = ops([{ op: 'rename', part: 'lid', to: 'plate' }]);
  assert.deepEqual(planRecipe(named).issues, []);
  assert.equal(named.seals!.shut.rule, 'on');
});

const folder = mkdtempSync(join(tmpdir(), 'seals-')), studio = new Studio();
after(async () => { await studio.close(); rmSync(folder, { recursive: true, force: true }); });

test('the worked example comes out closed, and the report keeps it', async () => {
  const p = Project.create(join(folder, 'lid'), 'lid'), ops = EXAMPLES.lid.ops as unknown as Op[], got = await studio.apply(p, { base: p.state().head, ops }) as Success;
  assert.equal(got.status, 'committed', JSON.stringify(got));
  assert.equal(got.validity, 'valid', JSON.stringify(got.failing));
  assert.ok(got.closed!.depthMm <= 0.01 && got.closed!.depthMm > 0.008);
  assert.deepEqual(p.report(got.revision!)!.report.seals!.map((s) => [s.seal, s.state]), [['shut', 'closed']]);
  // Lifted by a hair it leaks, and the viewer is given the way.
  const open = await studio.apply(p, { base: got.revision!, ops: [{ op: 'set', path: HEIGHT, value: 22.004 }] }) as Success, line = p.report(open.revision!)!.report.seals![0].line!;
  assert.equal(open.validity, 'invalid');
  assert.deepEqual([line[0], line.at(-1)], [[0, 0, 10], [0, 0, 40]]);
});

test('the lid closes, is tight for the time asked and opens again, and the answer says when', async () => {
  const p = Project.create(join(folder, 'moving'), 'moving'), { ops, clip } = (describe('rules') as { seals: { moving: { ops: Op[]; clip: ClipSpec } } }).seals.moving;
  const open = await studio.apply(p, { base: p.state().head, ops: [...(EXAMPLES.lid.ops.slice(0, -1) as unknown as Op[]), { op: 'set', path: 'detail.vertices', value: 3000 }, ...ops] }) as Success;
  assert.equal(open.status, 'committed', JSON.stringify(open));
  assert.deepEqual([open.validity, open.failing[0]?.issues[0]?.code], ['unresolved', 'no-such-clip'], JSON.stringify(open));
  const got = await studio.publishClips(p, open.revision!, [{ ...clip, loop: false }]);
  assert.deepEqual([got.status, got.validity], ['published', 'valid'], JSON.stringify(got));
  const [{ touching: [on] }] = got.clips as [{ touching: { rule: string; atStart: boolean; begins: [number, number][]; ends: [number, number][] }[] }];
  assert.deepEqual([on.rule, on.atStart, on.begins.length, on.ends.length], ['on', false, 1, 1]);
  assert.ok(on.begins[0][0] > 0.9 && on.begins[0][1] < 1 && on.ends[0][0] > 2 && on.ends[0][1] < 2.1, JSON.stringify(on));
  // Lifted by 0.1 mm for a tenth of a second between two frames: the seal is lost there, and only there.
  const lift = { ...clip, loop: false, drives: [{ path: HEIGHT, to: [[0, 30], [1, 21.99], [1.4, 21.99], [1.45, 22.09], [1.5, 21.99], [2, 21.99], [3, 30]] as [number, number][] }] };
  const lost = await studio.publishClips(p, got.revision!, [lift], { dryRun: true });
  assert.equal(lost.status, 'rejected');
  assert.ok(lost.issues.some((i) => i.code === 'seal-leaks' && /at 1\.45 s/.test(i.message)), JSON.stringify(lost.issues));
});
