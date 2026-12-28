// Soft parts that press each other: both give way, the softer one more, and what pushes the two sides is the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Mesh } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>, vertices = 5000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts }) as unknown as Recipe;
/** Its lower face is at z - 2 and its upper one at z + 2. */
const plate = (z: number): object => ({ type: 'sheet', base: { position: [-60, 0, z], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 120, width: [[0.05, 120], [0.95, 120]], thickness: 4 });
/** 20 mm high and 40 wide, about its middle. */
const pad = (z: number, soft: object): object => ({ type: 'tube', base: { position: [-10, 0, z], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, material: { keepVolume: 0.03 }, soft });
/** Two of them, one on the other, with 6 mm less room than they need. */
const pads = (low: number, high: number, more: object = {}): Recipe => recipe({ table: plate(-2), lid: plate(36), low: pad(10, { by: ['high'], on: ['table'], stiffness: low, ...more }), high: pad(30, { by: ['lid', 'low'], stiffness: high }) });
const notes = (r: Recipe): Record<string, number> => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return [...ok.shapes.values()].flatMap((s) => s.notes ?? []).filter((n) => n.code === 'gave-way').map((n) => ({ ...n.numbers!, [n.parts[0]]: n.numbers!.first, [n.parts[1]]: n.numbers!.second }))[0]; };
const sound = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); const got = check(ok.subject); assert.ok(got.valid, JSON.stringify(got.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => i.issues[0]))); return ok; };
const near = (a: number, b: number, share: number): void => assert.ok(Math.abs(a / b - 1) < share, `${a} ${b}`);

test('two equal pads give way alike, and with one side put back to rest the checker finds the overlap', () => {
  const r = pads(1, 1), { low, high, unbalanced } = notes(r), built = sound(r);
  near(low, high, 0.01);
  assert.ok(low > 2.5 && low < 3.1 && unbalanced < 0.01, `${low} ${unbalanced}`);
  // The two faces meet halfway, 0.03 mm being 1% of what each gives.
  const { mesh } = built.subject, faces = ['low', 'high'].map((name, k) => { const part = mesh.parts.findIndex((p) => p.name === name), z = [...mesh.vertexPart.keys()].filter((v) => mesh.vertexPart[v] === part && Math.hypot(mesh.positions[3 * v], mesh.positions[3 * v + 1]) < 6 && mesh.surfaceNormals[3 * v + 2] * (k ? -1 : 1) > 0.9).map((v) => mesh.positions[3 * v + 2]); return z.reduce((s, x) => s + x, 0) / z.length; });
  assert.ok(faces.every((z) => Math.abs(z - 17) < 0.05), `${faces}`);
  const at = built.subject.rest!.find((q) => q.part === 'low')!, positions = mesh.positions.slice(), points = new Map<number, number>();
  for (let i = 0; i < at.at.length; i++) points.set(mesh.pointId[at.at[i]], i);
  for (let v = 0; v < mesh.pointId.length; v++) { const i = points.get(mesh.pointId[v]); if (i !== undefined) positions.set(at.places.subarray(3 * i, 3 * i + 3), 3 * v); }
  const back = check({ ...built.subject, mesh: { ...mesh, positions } as Mesh }), found = back.items.find((i) => i.name === 'penetration')!;
  assert.equal(found.outcome, 'fail');
  assert.deepEqual(found.issues[0].parts, ['low', 'high']);
});

test('the stiffer one gives less, and the numbers change places with the stiffness', () => {
  const one = notes(pads(3, 1)), two = notes(pads(1, 3));
  assert.ok(one.low < 0.6 * one.high, JSON.stringify(one));
  near(one.low, two.high, 0.01);
  near(one.high, two.low, 0.01);
  assert.ok(one.unbalanced < 0.01 && two.unbalanced < 0.01);
});

test('two that are off centre, just touch or stand clear come to rest as well', () => {
  const two = (lid: number, high: number, aside = 0): Record<string, number> => notes(recipe({ table: plate(-2), lid: plate(lid), low: pad(10, { by: ['high'], on: ['table'] }), high: { ...pad(high, { by: ['lid'] }), base: { position: [-10, aside, high], direction: [1, 0, 0], facing: [0, 1, 0] } } }));
  const aside = two(37, 30, 8), light = two(41.8, 30), clear = two(46, 33);
  near(aside.low, aside.high, 0.02);
  assert.ok(aside.low > 2 && aside.unbalanced < 0.01, JSON.stringify(aside));
  near(light.low, 0.1, 0.1);
  assert.deepEqual([clear.low, clear.high, clear.area], [0, 0, 0]);
});

test('a full tube between two plates is squeezed alike along its length', () => {
  const { subject: { mesh } } = sound(recipe({ table: plate(-2), lid: plate(18), pipe: { type: 'tube', base: { position: [-30, 0, 10], direction: [1, 0, 0] }, length: 60, radius: 10, material: { keepVolume: 0.03 }, soft: { by: ['lid'], on: ['table'] } } })), part = mesh.parts.findIndex((p) => p.name === 'pipe'), wide = new Array<number>(8).fill(0);
  for (let v = 0; v < mesh.pointId.length; v++) if (mesh.vertexPart[v] === part) { const k = Math.floor((mesh.positions[3 * v] + 20) / 5); if (k >= 0 && k < 8) wide[k] = Math.max(wide[k], Math.abs(mesh.positions[3 * v + 1])); }
  // Away from its ends, where it can swell lengthwise too.
  assert.ok(Math.min(...wide) > 10.5 && Math.max(...wide) - Math.min(...wide) < 0.03 * Math.max(...wide), `${wide}`);
});

test('a ring can be soft', () => {
  const points = Array.from({ length: 12 }, (_, i) => [24 * Math.cos((i * Math.PI) / 6), 24 * Math.sin((i * Math.PI) / 6), 5]), r = recipe({ table: plate(-2), lid: plate(10.8), ring: { type: 'tube', points, closed: true, radius: 5, material: { keepVolume: 0.03 }, soft: { by: ['lid'], on: ['table'] } } });
  sound(r);
  assert.ok(needsOf(r).includes('soft-together'));
});

test('one that can go nowhere is refused, and one name for both sides is enough', () => {
  assert.equal(planRecipe(pads(1, 1, { limit: 0.05 })).issues[0].code, 'pressed-too-far');
  const { issues } = planRecipe(recipe({ low: pad(10, { by: ['high'], on: ['gone'] }), high: pad(30, { by: ['low'] }) }));
  assert.deepEqual(issues.map((i) => i.code), ['unknown-part']);
});

test('the worked example is valid', () => { sound(applyOps(emptyRecipe(), EXAMPLES.pads.ops as unknown as Op[])); });
