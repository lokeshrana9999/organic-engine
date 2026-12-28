// Insides with a shape of their own (#37): what they measure, what is refused, and the damage the checker finds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckSubject } from '../../src/contract/types.ts';
import { placeOn, sectionOf } from '../../src/engine/numbers.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, readRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';
import { addBody, pinhole, thinWall, triangleAt } from '../kit/damage.ts';

const recipe = (spec: object, vertices = 12_000, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: { duct: { type: 'tube', ...spec }, ...more } }) as unknown as Recipe;
const made = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
/** Outline lengths at five places, as the radii of circles that long. */
const five = (around: readonly number[]): [number, number][] => around.map((p, i) => [i / 4, p / (2 * Math.PI)]);
const INSIDE = [40, 55, 35, 60, 40], OUTSIDE = [62, 77, 57, 82, 62];
const faces = (b: Built, station: number): { inner: number; outer: number } => {
  const { middle, along } = placeOn(b, 'duct', { station }), cuts = sectionOf(b, middle, along), of = (face: string): number => { const own = cuts.filter((c) => c.face === face); assert.equal(own.length, 1, `${face} at ${station}`); return own[0].perimeterMm; };
  return { inner: of('inner'), outer: of('outer') };
};
const verdict = (subject: CheckSubject) => { const report = check(subject), item = report.items.find((i) => i.name === 'passage'); return { valid: report.valid, item, codes: item?.issues.map((i) => i.code) ?? [], failing: report.items.filter((i) => i.outcome === 'fail').map((i) => i.name), report }; };

/** The profile through five places: level where it turns back, as the engine runs a radius. */
const halfway = (list: readonly number[], i: number): number => {
  // Slopes are 0 at every inner place here, because each is a highest or a lowest one; at the ends they follow the three nearest.
  const d = [0, 1, 2, 3].map((k) => list[k + 1] - list[k]), end = (a: number, b: number): number => { const m = (3 * a - b) / 2; return m * a <= 0 ? 0 : a * b < 0 && Math.abs(m) > 3 * Math.abs(a) ? 3 * a : m; }, slope = (k: number): number => (k === 0 ? end(d[0], d[1]) : k === 4 ? end(d[3], d[2]) : 0);
  return (list[i] + list[i + 1]) / 2 + (slope(i) - slope(i + 1)) / 8;
};

for (const [name, inside, outside] of [
  ['round', {}, {}], ['with one side pushed out by a quarter', { bulge: { front: 0.25 }, keep: 'outline' }, { section: 'rounded', roundness: 1, keep: 'outline' }],
] as const) test(`a straight duct, ${name}, has the inner outlines it was asked for, at five places and halfway between`, () => {
  const b = made(recipe({ length: 80, radius: five(OUTSIDE), ...outside, hollow: { open: 'both', least: 1.5, inside: { radius: five(INSIDE), ...inside } } }));
  for (let i = 0; i < 5; i++) {
    // Right at an opening the plane runs along the edge of the rim.
    const { inner, outer } = faces(b, Math.min(0.9995, Math.max(0.0005, i / 4)));
    assert.ok(Math.abs(inner / INSIDE[i] - 1) < 0.005, `inside at ${i / 4}: ${inner}`);
    assert.ok(Math.abs(outer / OUTSIDE[i] - 1) < 0.005, `outside at ${i / 4}: ${outer}`);
    if (i < 4) { const got = faces(b, (i + 0.5) / 4).inner, want = halfway(INSIDE, i); assert.ok(Math.abs(got / want - 1) < 0.005, `halfway after ${i / 4}: ${got} for ${want}`); }
  }
  const { valid, item, failing } = verdict(b.subject);
  assert.ok(valid, failing.join());
  assert.equal(item!.measured.openings, 2);
  assert.ok(item!.measured.leastWallMm >= 1.5);
});

const REDUCER = { length: 100, radius: [[0, 20], [1, 12]], effects: { turn: { do: 'bend', amount: 90, where: { along: [0.2, 0.8] } } }, hollow: { open: 'both', least: 2.5, inside: { radius: [[0, 17], [1, 9]] } } };
const HOSE = { length: 90, section: 'rounded', keep: 'outline', radius: 10, oval: [[0, 1], [0.5, 3], [1, 1]], hollow: { open: 'both', inside: { radius: 8, oval: [[0, 1], [0.5, 3.6], [1, 1]], turn: [[0, 0], [0.5, 0], [1, 25]] } } };
test('a reducer bent by 90 degrees and a hose flattened to a third are valid', () => {
  for (const spec of [REDUCER, HOSE]) { const { valid, item, report } = verdict(made(recipe(spec)).subject); assert.ok(valid, JSON.stringify(report.items.flatMap((i) => i.issues))); assert.equal(item?.outcome, 'pass'); }
  const { inner, outer } = faces(made(recipe(HOSE)), 0.5);
  assert.ok(Math.abs(inner / (16 * Math.PI) - 1) < 0.005 && Math.abs(outer / (20 * Math.PI) - 1) < 0.005);
});

test('a cup, an inside to one side, a hole and a part grown on the wall are all right', () => {
  const cup = made(recipe({ length: 40, radius: 14, hollow: { open: 'end', inside: { radius: 10, shift: { front: 2 } } } }));
  assert.deepEqual([verdict(cup.subject).valid, verdict(cup.subject).item!.measured.openings], [true, 1]);
  const more = { h: { type: 'hole', on: { part: 'duct', at: 0.3 }, radius: 3 } }, holed = made(recipe({ length: 80, radius: 14, hollow: { open: 'both', wall: 2, check: 'passage', least: 1.5 } }, 14_000, more)), got = verdict(holed.subject);
  assert.deepEqual([got.valid, got.item!.measured.openings], [true, 3], JSON.stringify(got.item));
  const arm = verdict(made(recipe({ length: 80, radius: 14, hollow: { open: 'both', inside: { radius: 12 } } }, 14_000, { arm: { type: 'tube', length: 20, radius: 4, angle: 90, on: { part: 'duct', at: 0.6 } } })).subject);
  assert.ok(arm.valid, JSON.stringify(arm.report.items.flatMap((i) => i.issues)));
});

test('a cap, a second lining, an opening and a thinned wall are each found', () => {
  const b = made(recipe({ length: 80, radius: five(OUTSIDE), hollow: { open: 'both', least: 2, inside: { radius: five(INSIDE) } } }, 6000)), { mesh } = b, of = (m: typeof mesh) => verdict({ ...b.subject, mesh: m });
  const body = (spec: object) => made({ ...emptyRecipe(), detail: { vertices: 1500 }, parts: { x: { type: 'tube', base: { position: [0, 0, 30] }, length: 20, ...spec } } } as unknown as Recipe).mesh;
  assert.ok(of(mesh).valid);
  assert.ok(of(addBody(mesh, 'duct', body({ length: 2, radius: 4 })).mesh).codes.includes('passage-blocked'));
  assert.ok(of(addBody(mesh, 'duct', body({ radius: 5, hollow: { wall: 0.5, open: 'both' } })).mesh).codes.includes('second-lining'));
  const t = triangleAt(mesh, 'duct', [9, 0, 40], [1, 0, 0]);
  assert.ok(of(pinhole(mesh, t, 0.3).mesh).codes.includes('openings'));
  const thin = of(thinWall(mesh, { part: 'duct', at: [9, 0, 40], radius: 4, out: [1, 0, 0] } as Parameters<typeof thinWall>[1], 0.4).mesh), [issue] = thin.item!.issues;
  assert.equal(issue.code, 'wall-too-thin');
  assert.ok(issue.observed! < 2 && issue.limit === 2 && issue.at);
});

test('hollow.least also holds after a groove has been cut, and a wall that cannot be there is refused at once', () => {
  const groove = (least?: number) => made(recipe({ length: 60, radius: 12, hollow: { wall: 2, open: 'both', ...(least ? { least } : {}) }, effects: { cut: { do: 'relief', amount: -1.4, field: { make: 'rings', count: 4 } } } }));
  const { item, valid } = verdict(groove(1).subject);
  assert.deepEqual([valid, item!.issues.map((i) => i.code)], [false, ['wall-too-thin']]);
  assert.equal(verdict(groove().subject).item, undefined, 'without it nothing is said about the wall');
  assert.equal(verdict(groove(0.3).subject).item!.outcome, 'pass');
  const out = buildRecipe(recipe({ length: 60, radius: 12, hollow: { open: 'both', inside: { radius: [[0, 10], [0.5, 13], [1, 10]] } } }));
  assert.deepEqual(out.issues.map((i) => i.code), ['wall-too-thin']);
  assert.ok(out.issues[0].at && / at 0\.(4|5)\d of its length/.test(out.issues[0].message), out.issues[0].message);
});

test('fields are checked, needs are said, and an inside that moves is judged in every frame', () => {
  const codes = (hollow: object): string[] => readRecipe(recipe({ hollow })).issues.map((i) => i.code);
  assert.deepEqual([codes({}), codes({ wall: 1, inside: { radius: 2 } }), codes({ wall: 1 })], [['missing'], ['unused-field'], []]);
  assert.deepEqual([needsOf(recipe({ hollow: { wall: 1 } })), needsOf(recipe({ hollow: { inside: { radius: 2 } } }))], [[], ['passages']]);
  const film = (to: number): unknown[] => {
    const r = recipe({ length: 50, radius: 12, hollow: { open: 'both', least: 1.5, inside: { radius: [[0, 9], [0.5, 9], [1, 9]] } } }, 4000), clip = { id: 'c', label: 'c', seconds: 1, loop: false, drives: [{ path: 'parts.duct.hollow.inside.radius.1.1', to: [[0, 9], [1, to]] }] } as ClipSpec;
    const { ok, issues } = makeFilm(made(r), planRecipe(r).ok!, r, clip);
    return ok ? ok.items.map((i) => [i.name, i.outcome]) : issues.map((i) => [i.code]);
  };
  assert.deepEqual(film(5), [['interval', 'pass']]);
  assert.deepEqual(film(11), [['wall-too-thin']]);
});
