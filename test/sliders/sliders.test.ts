import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyRecipe, type Recipe, type SliderSpec } from '../../src/recipe/index.ts';
import { MIXES, sliderIssues, testSliders, vary } from '../../src/sliders/index.ts';

const design = { ...emptyRecipe(), parts: { stem: { type: 'stem', length: 60, radius: [[0, 3], [1, 2]] }, a: { type: 'leaf', on: { part: 'stem', at: 0.4 }, length: 30 }, b: { type: 'leaf', on: { part: 'stem', at: 0.7 }, length: 20 }, f: { type: 'flower', on: { part: 'stem', at: 1 } } } } as unknown as Recipe;
const slider = (more: Partial<SliderSpec>): SliderSpec => ({ id: 's', label: 'Leaves', unit: '%', group: 'Shape', min: 50, max: 150, start: 100, step: 0, drives: [{ path: 'parts.a.length', times: [[50, 0.5], [150, 1.5]] }, { path: 'parts.b.length', times: [[50, 0.5], [150, 1.5]] }], ...more });
const with_ = (...sliders: SliderSpec[]): Recipe => ({ ...design, sliders });

test('one slider moves several values, and the design stays as it is', () => {
  const before = JSON.stringify(design), d = with_(slider({}), slider({ id: 'open', min: 0, max: 100, start: 100, drives: [{ path: 'parts.f.opening', to: [[0, 0], [100, 1]] }] }), slider({ id: 'thick', drives: [{ path: 'parts.stem.radius', times: [[50, 0.5], [150, 1.5]] }] }));
  assert.deepEqual(sliderIssues(d, d.sliders!), []);
  const v = vary(d, { s: 150, open: 25, thick: 50 });
  assert.deepEqual([v.parts.a.length, v.parts.b.length, v.parts.f.opening, v.parts.stem.radius], [45, 30, 0.25, [[0, 1.5], [1, 1]]]);
  assert.deepEqual(vary(d, {}), d);
  assert.equal(JSON.stringify(design), before);
});

test('sliders that do not fit the design are refused', () => {
  const code = (...s: SliderSpec[]): string[] => sliderIssues(design, s).map((i) => i.code);
  assert.deepEqual(code(slider({ drives: [{ path: 'parts.c.length', times: [[50, 0.5], [150, 1.5]] }] })), ['bad-path']);
  assert.deepEqual(code(slider({ drives: [{ path: 'parts.a.length', times: [[60, 0.5], [150, 1.5]] }] })), ['bad-mapping']);
  assert.deepEqual(code(slider({ drives: [{ path: 'parts.a.length', to: [[50, 10], [150, 40]] }] })), ['start-is-not-the-design']);
  assert.deepEqual(code(slider({ start: 200 })), ['bad-range']);
  const to: SliderSpec['drives'] = [{ path: 'parts.a.length', to: [[50, 20], [150, 40]] }];
  assert.deepEqual(code(slider({ drives: to }), slider({ id: 't', drives: to })), ['two-hands']);
});

test('the ends and a few mixes are tried, and only what fails is narrowed', async () => {
  const fine = await testSliders(design, [slider({}), slider({ id: 't' })], async () => undefined);
  assert.deepEqual([fine.ok, fine.tried, fine.narrowed], [true, 1 + 4 + 2 + MIXES, []]);

  const long = async (r: Recipe): Promise<string | undefined> => ((r.parts.a.length as number) > 38 ? 'too long' : undefined), one = await testSliders(design, [slider({})], long);
  assert.ok(one.ok);
  assert.deepEqual([one.sliders[0].min, one.sliders[0].max, one.narrowed[0].why], [50, 125, 'too long']);

  const both = async (r: Recipe): Promise<string | undefined> => ((r.parts.a.length as number) + (r.parts.b.length as number) > 63 ? 'too long together' : undefined);
  const set = [slider({ id: 'x', drives: [{ path: 'parts.a.length', times: [[50, 0.5], [150, 1.5]] }] }), slider({ id: 'y', drives: [{ path: 'parts.b.length', times: [[50, 0.5], [150, 1.5]] }] }), slider({ id: 'z', drives: [{ path: 'parts.stem.length', times: [[50, 0.5], [150, 1.5]] }] })];
  const three = await testSliders(design, set, both);
  assert.ok(three.ok);
  assert.ok(three.sliders.slice(0, 2).every((s) => s.min === 50 && s.max < 150 && s.max > 100));
  assert.deepEqual(three.sliders[2], set[2], 'the one that has nothing to do with it keeps its range');
  assert.deepEqual(three, await testSliders(design, set, both));
});

test('a design that fails is said at once, and a slider that cannot move is refused', async () => {
  const broken = await testSliders(design, [slider({})], async () => 'broken');
  assert.deepEqual([broken.ok, broken.tried, broken.issues[0].code], [false, 1, 'design-fails']);
  const never = await testSliders(design, [slider({})], async (r) => (r.parts.a.length === 30 ? undefined : 'no'));
  assert.deepEqual([never.ok, never.issues[0].code], [false, 'no-range']);
});
