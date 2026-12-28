// A band that is a piece of material with a length: it hangs, stretches or is refused, and the numbers add up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Issue } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>, vertices = 6000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts }) as unknown as Recipe;
const roller = (x: number, z = 0, radius = 9.988): object => ({ type: 'tube', base: { position: [x, -10, z], direction: [0, 1, 0] }, length: 20, radius });
const built = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
/** Built, passed by the checker, with the numbers of its note. */
function sound(r: Recipe): Record<string, number> {
  const b = built(r), report = check(b.subject);
  assert.equal(report.valid, true, JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')));
  return b.notes.find((n) => n.code === 'band-length')!.numbers!;
}
const refused = (r: Recipe): Issue => { const { ok, issues } = buildRecipe(r); assert.ok(!ok); return issues[0]; };
const near = (a: number, b: number, by = 0.01): void => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
/** Rollers whose surface with half a band of 1 mm and the hair between them comes to 10.5 mm. */
const AROUND = 2 * Math.PI * 10.5;
const loop = (apart: number, more: object = {}): Recipe => recipe({ one: roller(0), two: roller(apart), belt: { type: 'band', closed: true, width: 10, thickness: 1, over: [{ part: 'one' }, { part: 'two' }], length: 120 + AROUND, slack: { span: 1 }, material: { stretch: 0.03, squeeze: 0.01 }, ...more } });

test('a closed belt of set length takes 3 mm in as slack and 2 mm out as stretch, and 3 mm out are refused', () => {
  const taut = sound(loop(60)), closer = sound(loop(57)), apart = sound(loop(62)), far = refused(loop(63));
  near(taut.now, 120 + AROUND); near(taut.slack, 0); near(taut.stretch, 0, 1e-6);
  near(closer.slack, 6); near(closer.now, 120 + AROUND); near(closer.now - closer.slack, 114 + AROUND);
  near(apart.now, 124 + AROUND); near(apart.atRest * (1 + apart.stretch), 124 + AROUND); near(apart.slack, 0);
  assert.equal(far.code, 'band-too-short');
  near(far.observed!, 126 + AROUND); near(far.limit!, 1.03 * (120 + AROUND));
});

test('a band over two rollers has the length that its way has by hand', () => {
  // Half way round either of them and straight between them.
  const n = sound(recipe({ one: roller(0), two: roller(40), belt: { type: 'band', from: [0, 0, 10.5], to: [40, 0, 10.5], width: 10, thickness: 1, length: 41, material: { stretch: 0 }, over: [], slack: { towards: [0, 0, 1] } } }));
  near(n.now, 41); near(n.slack, 1);
  // Under one, up between them and over the other, a quarter turn of each: 40 + 10.5 pi in all.
  const b = sound(recipe({ one: roller(0), two: roller(21, 20), strap: { type: 'band', from: [-10, 0, -10.5], to: [31, 0, 30.5], width: 10, thickness: 1, over: [{ part: 'one', side: 'left' }, { part: 'two', side: 'right' }], length: 40 + 10.5 * Math.PI, material: { stretch: 0 } } }));
  near(b.now, 40 + 10.5 * Math.PI); near(b.slack, 0); near(b.stretch, 0, 1e-6);
});

test('a straight strap of 100 mm with 2% reaches 101 mm and is refused at 105 with 102 as the most', () => {
  const strap = (x: number, more: object = {}): Recipe => recipe({ strap: { type: 'band', from: [0, 0, 0], to: [x, 0, 0], over: [], width: 8, thickness: 1, length: 100, material: { stretch: 0.02 }, ...more } }, 3000);
  near(sound(strap(101)).stretch, 0.01, 1e-9);
  const long = refused(strap(105));
  assert.deepEqual([long.code, long.numbers!.needed, long.numbers!.reach], ['band-too-short', 105, 102]);
  // Without slack nothing may be left over, and with it no more than has room.
  assert.equal(refused(strap(98)).code, 'band-too-long');
  const tight = refused(strap(8, { slack: {}, thickness: 5 }));
  assert.equal(tight.code, 'band-too-long');
  assert.ok(sound(strap(8, { slack: {}, thickness: 5, length: tight.numbers!.fits - 0.01 })).slack > 0);
});

test('an end that is held on a part goes with it', () => {
  const at = (x: number): Recipe => recipe({ post: roller(x), strap: { type: 'band', from: { part: 'post', at: 0.5, around: 180 }, to: [100, 0, 0], over: [], width: 8, thickness: 1, length: 100, slack: {} } }, 4000);
  const [one, two] = [0, 5].map((x) => sound(at(x)));
  near(two.slack - one.slack, 5, 1e-6);
  const gone = applyOps(at(0), [{ op: 'rename', part: 'post', to: 'mast' }] as unknown as Op[]);
  assert.equal((gone.parts.strap.from as { part: string }).part, 'mast');
  assert.throws(() => applyOps(at(0), [{ op: 'remove', part: 'post' }] as unknown as Op[]), /held by 'post'/);
});

test('the worked example is valid, and so is every moment of a clip in which it hangs, goes taut and stretches', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.drive.ops as unknown as Op[]), b = built(r), n = sound(r);
  assert.ok(n.slack > 0.3 && n.slack < 0.5, JSON.stringify(n));
  const clip: ClipSpec = { id: 'shift', seconds: 1.5, loop: false, drives: [{ path: 'parts.second.base.position.0', to: [[0, 60], [0.7, 57], [1.5, 62]] }] } as unknown as ClipSpec, got = makeFilm(b, planRecipe(r).ok!, r, clip);
  assert.ok(got.ok, JSON.stringify(got.issues).slice(0, 1500));
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass'), []);
});

test('what does not go together on a band is refused by name', () => {
  const codes = (more: object): string[] => (planRecipe(loop(60, more)).issues as Issue[]).map((i) => i.code);
  assert.deepEqual(codes({ from: [0, 0, 0] }), ['unused-field']);
  assert.deepEqual(codes({ closed: false }), ['missing', 'missing']);
  assert.deepEqual(codes({ length: undefined }), ['missing', 'missing']);
  assert.deepEqual(codes({ slack: { span: 2 } }), ['out-of-range']);
});
