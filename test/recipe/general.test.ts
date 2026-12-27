// The general parts as an agent meets them: objects from recipes that the checker calls valid, values that sliders and clips move,
// and refusals that name the part and the effect.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier } from '../../src/contract/types.ts';
import { atTime, clipIssues } from '../../src/motion/clip.ts';
import { buildRecipe, emptyRecipe, planRecipe, shapeOnly, type Built, type ClipSpec, type Recipe, type SliderSpec } from '../../src/recipe/index.ts';
import { sliderIssues, vary } from '../../src/sliders/index.ts';
import { recipeHash } from '../../src/store/index.ts';

const recipe = (parts: Record<string, unknown>, more: Partial<Recipe> = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 6000 }, ...more, parts: parts as Recipe['parts'] });
const built = (r: Recipe): Built => { const got = buildRecipe(r); assert.ok(got.ok, JSON.stringify(got.issues)); return got.ok; };
const shape = (r: Recipe, part = 'a'): Carrier => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok.carriers.get(part)!; };
const judged = (r: Recipe): Built => { const b = built(r), report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped')).slice(0, 800)); return b; };

const OBJECTS: Record<string, Record<string, unknown>> = {
  'a twisted ribbon': { type: 'sheet', length: 120, width: [[0.05, 12], [0.95, 12]], thickness: 0.8, effects: { turn: { do: 'twist', amount: 270 }, lean: { do: 'bend', amount: 60 } } },
  'a fan with uneven halves': { type: 'sheet', length: 60, width: { left: [[0.1, 4], [0.5, 17], [0.9, 34]], right: [[0.1, 4], [0.5, 12], [0.9, 20]] }, thickness: 1, effects: { dish: { do: 'cup', amount: 30 } } },
  'a lobed outline': {
    type: 'sheet', length: 60, width: [[0.06, 20], [0.15, 44], [0.4, 48], [0.7, 28], [0.9, 10]], slant: [[0.06, 8], [0.15, 16], [0.4, 8], [0.7, 0], [0.9, 0]],
    effects: { arch: { do: 'bend', amount: 50 }, tip: { do: 'bend', amount: 60, where: { along: [0.7, 1] } }, edge: { do: 'curl', amount: 40, where: { side: 'left' } } },
  },
};
for (const [name, part] of Object.entries(OBJECTS)) test(`${name} from a recipe is valid`, () => { judged(recipe({ a: part })); });

test('a sheet grows on another part, by angle or by a place of its own', () => {
  const post = { type: 'stem', length: 80, radius: 4 }, width = [[0.05, 4], [0.2, 5], [0.6, 30], [0.9, 14]];
  const grown = judged(recipe({ post, a: { type: 'sheet', on: { part: 'post', at: 0.5 }, angle: 70, width, effects: { tip: { do: 'bend', amount: -70, where: { along: [0.7, 1] } } }, relief: [{ pattern: 'bumps', height: 0.2, count: 8 }] } }));
  assert.equal(grown.subject.joins.length, 1);
  assert.equal(grown.layers.length, 1);
  judged(recipe({ post, a: { type: 'sheet', on: { part: 'post', at: 0.5 }, base: { direction: [1, 0, 1], facing: [-1, 0, 1] }, width } }));
});

test('on a parent every place along counts from the surface, and all of a turn shows', () => {
  const post = { type: 'stem', length: 120, radius: 15, wander: 0 }, on = { part: 'post', at: 0.5 }, turn = (c: Carrier, a: number, b: number): number => {
    const way = (v: number) => c.evaluate('front', 0.5, v).normal;
    let sum = 0;
    for (let i = 0; i < 100; i++) { const p = way(a + ((b - a) * i) / 100), q = way(a + ((b - a) * (i + 1)) / 100); sum += Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])); }
    return (sum * 180) / Math.PI;
  };
  // 20 mm show and about 15 are hidden, so halfway along what shows is at 25 of 35.
  for (const part of [{ effects: { a: { do: 'bend', amount: 60, where: { along: [0.5, 1] } } } }, { effects: { a: { do: 'bend', amount: 60 } } }, { bend: 60 }]) {
    const c = shape(recipe({ post, a: { type: 'sheet', on, angle: 90, length: 20, width: [[0.2, 8], [0.8, 8]], thickness: 0.4, ...part } })), from = 'bend' in part || !part.effects.a.where ? 0.42 : 0.7;
    assert.ok(turn(c, 0, from) < 0.5 && Math.abs(turn(c, 0, 1) - 60) < 0.5, `${turn(c, 0, from)} and ${turn(c, 0, 1)}`);
  }
});

test('the order effects are written in changes neither the shape nor the key it is kept under', () => {
  const x = { do: 'bend', amount: 30.1 }, y = { do: 'bend', amount: 0.7, where: { along: [0.2, 0.9] } }, part = (effects: unknown): Recipe => recipe({ a: { type: 'sheet', width: [[0.5, 20]], effects } });
  const one = part({ x, y }), other = part({ y, x });
  assert.equal(recipeHash(shapeOnly(one)), recipeHash(shapeOnly(other)));
  assert.deepEqual(shape(one).evaluate('front', 0.3, 0.7), shape(other).evaluate('front', 0.3, 0.7));
  // An effect may be called what it likes, also like a field that has nothing to do with the shape.
  assert.notEqual(recipeHash(shapeOnly(part({ colour: x }))), recipeHash(shapeOnly(part({}))));
});

test('sliders and clips move the amount of an effect and a width', () => {
  const design = recipe({ a: { type: 'sheet', width: { left: [[0.5, 10]], right: [[0.3, 8], [0.7, 12]] }, effects: { tip: { do: 'bend', amount: 40, where: { along: [0.6, 1] } } } } });
  const slider: SliderSpec = {
    id: 's', label: 'Tip', unit: '%', group: 'Shape', min: 0, max: 200, start: 100, step: 1, drives: [
      { path: 'parts.a.effects.tip.amount', times: [[0, 0], [200, 2]] }, { path: 'parts.a.width.left.0.1', plus: [[0, -5], [100, 0], [200, 5]] }, { path: 'parts.a.width.right', times: [[0, 0.5], [100, 1], [200, 1.5]] },
    ],
  };
  assert.deepEqual(sliderIssues(design, [slider]), []);
  const moved = vary({ ...design, sliders: [slider] }, { s: 200 }).parts.a as any;
  assert.deepEqual([moved.effects.tip.amount, moved.width.left, moved.width.right], [80, [[0.5, 15]], [[0.3, 12], [0.7, 18]]]);
  const clip: ClipSpec = { id: 'c', label: 'Roll', seconds: 2, loop: false, drives: [{ path: 'parts.a.effects.tip.amount', to: [[0, 0], [2, 90]] }, { path: 'parts.a.width.left.0.1', times: [[0, 1], [2, 1.2]] }] };
  assert.deepEqual(clipIssues(design, [clip]), []);
  const late = atTime(design, clip, 2);
  assert.deepEqual([(late.parts.a as any).effects.tip.amount, (late.parts.a as any).width.left[0][1]], [90, 12]);
  assert.notDeepEqual(shape(late).evaluate('front', 0.5, 1).point, shape(design).evaluate('front', 0.5, 1).point);
  assert.deepEqual(sliderIssues(design, [{ ...slider, drives: [{ path: 'parts.a.effects.none.amount', times: [[0, 0], [200, 2]] }] }]).map((i) => i.code), ['bad-path']);
});

test('what cannot be built is refused by part, field and effect', () => {
  const issues = (part: Record<string, unknown>) => planRecipe(recipe({ panel: { type: 'sheet', width: [[0.5, 20]], ...part } })).issues;
  const [thick] = issues({ thickness: 4, effects: { knee: { do: 'bend', amount: 200, where: { along: [0.4, 0.6] } } } });
  assert.equal(thick.code, 'too-thick-for-bend');
  assert.deepEqual(thick.parts, ['panel']);
  assert.match(thick.message, /'knee'/);
  assert.match(issues({ effects: { knee: { do: 'bent', amount: 1 } } })[0].message, /parts\.panel\.effects\.knee\.do/);
  assert.match(issues({ width: [[0, 4], [0.5, 9]] })[0].message, /parts\.panel\.width/);
  assert.match(issues({ effects: { '2nd': { do: 'bend', amount: 1 } } })[0].message, /'2nd' is no name/);
});
