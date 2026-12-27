// A part that rests on itself in places the recipe names, the number at which it does, and edits of places and touches.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckReport } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { Studio, type Failure, type Success } from '../../src/engine/studio.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, closeTouch, emptyRecipe, planRecipe, type Recipe } from '../../src/recipe/index.ts';
import { areasOf } from '../../src/recipe/touch.ts';
import { Project } from '../../src/store/index.ts';

const FOLD = 'parts.band.effects.fold.amount', PLACES = { tip: { part: 'band', along: [0.8, 1] }, root: { part: 'band', along: [0, 0.25] } }, TOUCHES = [{ a: 'tip', b: 'root' }];
const band = (amount: number, more: object = {}) => ({ type: 'sheet', outline: 'smooth', length: 100, width: [[0.05, 20], [0.95, 20]], thickness: 2, effects: { fold: { do: 'bend', amount, where: { along: [0.4, 0.6] } } }, ...more });
const recipe = (amount: number, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, parts: { band: band(amount) }, places: PLACES, touches: TOUCHES, ...more }) as unknown as Recipe;
const judged = (r: Recipe): CheckReport => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return check(ok.subject); };
const refused = (r: Recipe) => { const { ok, issues } = buildRecipe(r); assert.equal(ok, undefined); return issues[0]; };
const codes = (r: CheckReport): string[] => r.items.flatMap((i) => i.issues.map((x) => x.code));
const close = (r: Recipe, from: number, to: number) => closeTouch(r, { a: 'tip', b: 'root', path: FOLD, from, to }, (x) => buildRecipe(x));

const { ok: found, issues: open } = close(recipe(150), 150, 200);

test('close finds the number at which a fold rests on itself, and there the part is valid', () => {
  assert.ok(found, JSON.stringify(open));
  const report = judged(recipe(found.value)), touch = report.contacts.find((c) => c.places)!;
  assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.issues.length)));
  assert.equal(touch.state, 'resting');
  assert.ok(touch.depth > 0 && touch.depth <= 0.02, String(touch.depth));
});

test('the same fold fails with its places elsewhere, and without touches it fails as it always did', () => {
  const aside = judged(recipe(found!.value, { places: { ...PLACES, root: { part: 'band', along: [0.3, 0.45] } } }));
  assert.equal(aside.valid, false);
  assert.ok(codes(aside).includes('outside-place'), codes(aside).join());
  const bare = judged(recipe(found!.value, { places: undefined, touches: undefined }));
  assert.equal(bare.valid, false);
  assert.ok(codes(bare).every((c) => ['self-crossing', 'self-touching', 'coplanar-overlap'].includes(c)), codes(bare).join());
});

test('a clip that folds it from open to there and back is certified, and one that goes past is not', () => {
  const film = (to: number) => { const r = recipe(found!.value), built = buildRecipe(r).ok!, got = makeFilm(built, planRecipe(r).ok!, r, { id: 'fold', label: 'Fold', seconds: 2, loop: true, drives: [{ path: FOLD, to: [[0, 0], [1, to], [2, 0]] }] }); assert.ok(got.ok, JSON.stringify(got.issues)); return got.ok.items; };
  const items = film(found!.value);
  assert.ok(items.every((i) => i.outcome === 'pass'), JSON.stringify(items));
  assert.ok(film(200).some((i) => i.outcome === 'fail'));
});

test('close says when the places never meet, with the least gap, and when they touch from the start', () => {
  const never = close(recipe(100), 100, 160).issues[0];
  assert.equal(never.code, 'does-not-close');
  assert.ok(never.observed! > 5 && never.message.includes(`${Number(never.observed!.toPrecision(4))} mm`), never.message);
  assert.equal(close(recipe(150), found!.value, 200).issues[0].code, 'already-closed');
  assert.equal(close(recipe(150, { touches: [] }), 150, 200).issues[0].code, 'not-declared');
});

test('places are refused by name, place and reason', () => {
  const with_ = (places: object, touches: object = TOUCHES) => refused(recipe(90, { places: { ...PLACES, ...places }, touches }));
  assert.equal(with_({ tip: { part: 'none' } }).code, 'unknown-part');
  assert.equal(with_({ tip: { part: 'band', along: [0.9, 0.8] } }).code, 'bad-place');
  assert.equal(with_({ tip: { part: 'band', along: [0.2, 1] } }).code, 'places-overlap');
  assert.equal(with_({ tip: { part: 'band', along: [0.8, 1], around: [0, 90] } }).code, 'bad-place');
  assert.equal(with_({}, [{ a: 'tip', b: 'tip' }]).code, 'bad-touch');
  assert.equal(with_({}, [{ a: 'tip', b: 'none' }]).code, 'unknown-place');
});

test('a place on a tube runs across the seam as two outlines and takes the end with it', () => {
  const plan = planRecipe({ ...emptyRecipe(), parts: { pipe: { type: 'tube', length: 80, radius: 8 } } }).ok!, areas = areasOf(plan.carriers.get('pipe')!, { part: 'pipe', along: [0.75, 1], around: [-45, 90] }, 0);
  assert.deepEqual(areas.map((a) => a.chart), ['side', 'side']);
  const [one, two] = areas.map((a) => a.outline!), range = (o: readonly (readonly number[])[], k: number): number[] => [Math.min(...o.map((p) => p[k])), Math.max(...o.map((p) => p[k]))].map((x) => +x.toFixed(6));
  assert.deepEqual([range(one, 0), range(two, 0)], [[0, 0.25], [0.875, 1]]);
  assert.equal(range(one, 1)[1], 1);
});

test('a place on a row stands for every copy', () => {
  const r = { ...emptyRecipe(), detail: { edge: 3 }, parts: { post: { type: 'tube', length: 120, radius: 8 }, row: { ...band(90, { length: 40, width: [[0.05, 8], [0.95, 8]], thickness: 1 }), on: { part: 'post' }, angle: 90, repeat: { make: 'along', count: 2, between: [0.25, 0.75] } } }, places: { tip: { part: 'row', along: [0.8, 1] }, root: { part: 'row', along: [0, 0.2] } }, touches: TOUCHES } as unknown as Recipe;
  const { ok, issues } = buildRecipe(r);
  assert.ok(ok, JSON.stringify(issues));
  assert.deepEqual(ok.subject.touches, [{ a: 'row/0:tip', b: 'row/0:root' }, { a: 'row/1:tip', b: 'row/1:root' }]);
  assert.equal(ok.subject.places!.length, 4);
});

test('removing, renaming and copying a part take its places along or leave them', () => {
  const r = recipe(90), ops = (list: object[]): Recipe => applyOps(r, list as Op[]);
  const gone = ops([{ op: 'remove', part: 'band' }]);
  assert.deepEqual([gone.places, gone.touches], [{}, []]);
  assert.equal(ops([{ op: 'rename', part: 'band', to: 'strap' }]).places!.tip.part, 'strap');
  assert.deepEqual(ops([{ op: 'copy', part: 'band', to: 'other' }]).places, r.places);
  assert.throws(() => ops([{ op: 'close', a: 'tip', b: 'root', path: FOLD, from: 1, to: 2 }, { op: 'set', path: 'look', value: 1 }]), /last operation/);
});

const folder = mkdtempSync(join(tmpdir(), 'organic-touch-')), studio = new Studio();
after(async () => { await studio.close(); rmSync(folder, { recursive: true, force: true }); });

test('the worked example is one edit that comes out valid, and its number is in the recipe', async () => {
  const p = Project.create(join(folder, 'clasp'), 'clasp'), ops = EXAMPLES.clasp.ops as unknown as Op[], got = await studio.apply(p, { base: p.state().head, ops }) as Success;
  assert.equal(got.status, 'committed', JSON.stringify(got));
  assert.equal(got.validity, 'valid', JSON.stringify(got.failing));
  const { recipe: made } = p.revision(got.revision!), fold = (made.parts.band.effects as { fold: { amount: number } }).fold.amount;
  assert.equal(fold, got.closed!.value);
  assert.ok(got.closed!.depthMm > 0 && got.closed!.depthMm <= 0.02);
  const again = await studio.apply(p, { base: got.revision!, ops: ops.slice(-1) }) as Success;
  assert.equal(again.closed!.value, fold);
  const never = await studio.apply(p, { base: p.state().head, ops: [{ ...ops.at(-1)!, to: 160 } as Op] }) as Failure;
  assert.deepEqual([never.status, never.issues[0].code, never.issues[0].operation], ['rejected', 'does-not-close', 0]);
});
