// Sheets that are thick in one place and thin in another, and the thickness between places across from each other (#49).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { wallsOf } from '../../src/engine/numbers.ts';
import { steady } from '../../src/math/interpolate.ts';
import { ABILITIES, buildRecipe, emptyRecipe, needsOf, type Built, type Recipe } from '../../src/recipe/index.ts';
import { dist } from '../../src/math/vec.ts';
import { thinWall } from '../kit/damage.ts';

const WIDTH = [[0.05, 30], [0.95, 30]];
const recipeOf = (spec: object, vertices = 6000, more: object[] = []): Recipe => applyOps(emptyRecipe(), [{ op: 'add', part: 'blade', spec: { type: 'sheet', length: 80, width: WIDTH, ...spec } }, ...more, { op: 'set', path: 'detail.vertices', value: vertices }] as Op[]);
const made = (recipe: Recipe): Built => { const { ok, issues } = buildRecipe(recipe); assert.ok(ok, JSON.stringify(issues)); return ok; };
const sound = (recipe: Recipe): Built => { const b = made(recipe), r = check(b.subject); assert.ok(r.valid, JSON.stringify(r.items.filter((i) => i.outcome !== 'pass').map((i) => i.issues.slice(0, 2)))); return b; };
const refusal = (recipe: Recipe) => { const { ok, issues } = buildRecipe(recipe); assert.equal(ok, undefined); return issues[0]; };

test('a sheet that tapers from 2 to 0.3 mm is valid, and its pairs are as thick as asked at the rows and halfway between', () => {
  const rows = [[0, 2], [0.8, 2], [1, 0.3]] as const, b = sound(recipeOf({ thickness: rows })), asked = steady(rows.map(([x]) => x), rows.map(([, y]) => y)), c = b.carriers.get('blade')!, { mesh: m } = b;
  // The mesh gives both faces the same addresses, so a pair is two of its vertices.
  const back = new Map<string, number>(), pairs: { at: number; mm: number }[] = [], point = (i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]], key = (i: number): string => `${m.uv[2 * i]} ${m.uv[2 * i + 1]}`;
  for (let i = 0; i < m.pointId.length; i++) if (m.vertexChart[i] === 1) back.set(key(i), i);
  for (let i = 0; i < m.pointId.length; i++) if (m.vertexChart[i] === 0) pairs.push({ at: c.rest!.at('front', m.uv[2 * i], m.uv[2 * i + 1]).along[0], mm: dist(point(i), point(back.get(key(i))!)) });
  for (const at of [0, 0.4, 0.8, 0.9, 1]) { const { at: here, mm } = pairs.reduce((a, p) => (Math.abs(p.at - at) < Math.abs(a.at - at) ? p : a)); assert.ok(Math.abs(here - at) < 0.02 && Math.abs(mm / asked(here)[0] - 1) < 0.01, `${mm} at ${here}`); }
  const walls = wallsOf(b, 'blade');
  assert.ok(Math.abs(walls.leastMm - 0.3) < 0.003 && Math.abs(walls.mostMm - 2) < 0.02 && walls.station > 0.99, JSON.stringify(walls));
  assert.deepEqual(walls.rows.map((r) => r.station), [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95]);
  for (const r of walls.rows.slice(0, 8)) assert.ok(Math.abs(r.middleMm / asked(r.station)[0] - 1) < 0.01, JSON.stringify(r));
});

test('a sheet thicker in its middle than at its sides is valid when bent by 120 degrees', () => {
  const b = sound(recipeOf({ thickness: 3, thicknessAcross: [[1, 0.3], [0, 1], [-1, 0.3]], effects: { arch: { do: 'bend', amount: 120 } } })), walls = wallsOf(b, 'blade');
  assert.ok(walls.leastMm < 1 && Math.abs(walls.across!) > 0.9 && Math.abs(walls.mostMm - 3) < 0.03, JSON.stringify(walls));
});

test('with a displaced surface, slanted rows, and on a parent it is valid too', () => {
  const thickness = [[0, 2], [1, 0.6]];
  sound(recipeOf({ thickness, effects: { waves: { do: 'displace', amount: 1.5, field: { make: 'waves', count: 2 } } } }, 4000));
  sound(recipeOf({ thickness, slant: [[0.2, 10], [0.8, -10]] }, 4000));
  const grown = sound(recipeOf({ thickness, width: [[0.05, 8], [0.5, 24], [0.95, 14]], on: { part: 'post', at: 0.5 }, angle: 80 }, 9000, [{ op: 'add', part: 'post', spec: { type: 'tube', length: 60, radius: 8 } }]));
  assert.ok(Math.abs(wallsOf(grown, 'blade').mostMm - 2) < 0.03, 'rows count from where it comes out');
});

test('a thick place in a tight curve is refused with its own thickness and the radius', () => {
  const no = refusal(recipeOf({ thickness: [[0, 1], [0.5, 6], [1, 1]], effects: { fold: { do: 'bend', amount: 180, where: { along: [0.4, 0.6] } } } }));
  assert.equal(no.code, 'too-thick-for-bend');
  const [, thick, radius] = no.message.match(/([\d.]+) mm thick and the radius is ([\d.]+) mm/)!;
  assert.ok(Number(thick) > 5 && Number(radius) < 6, no.message);
  // The same curve where the sheet is thin is fine.
  made(recipeOf({ thickness: [[0, 6], [0.3, 1], [0.7, 1], [1, 6]], effects: { fold: { do: 'bend', amount: 180, where: { along: [0.4, 0.6] } } } }));
  assert.equal(refusal(recipeOf({ thickness: [[0, 10], [0.5, 10], [0.52, 1], [1, 1]] })).code, 'thickness-too-steep');
});

test('one number and rows that all say the same give the same mesh', () => {
  const [a, b, c] = [2, [[0, 2], [1, 2]], [[0, 1], [1, 1]]].map((thickness, i) => made(recipeOf({ thickness, ...(i === 2 ? { thicknessAcross: [[1, 2], [-1, 2]] } : {}), bend: 40 }, 3000)).mesh);
  for (const m of [b, c]) { assert.deepEqual(m.positions, a.positions); assert.deepEqual(m.indices, a.indices); }
});

test('a patch that is pushed in shows up in walls at its place', () => {
  const b = made(recipeOf({ thickness: 2 })), before = wallsOf(b, 'blade'), { point: at, normal: out } = b.carriers.get('blade')!.evaluate('front', 0.5, 0.3);
  const { mesh } = thinWall(b.mesh, { part: 'blade', at, radius: 5, out }, 0.6), after = wallsOf({ ...b, mesh }, 'blade');
  assert.ok(before.leastMm > 1.98 && Math.abs(after.leastMm - 1.2) < 0.1 && dist(after.at, at) < 5, JSON.stringify({ before: before.leastMm, after: after.leastMm, at: after.at, wanted: at }));
});

test('walls of hollow parts, open at both ends or at one, and no walls where there are none', () => {
  const hollow = (open: string): Built => made(applyOps(emptyRecipe(), [{ op: 'add', part: 'pipe', spec: { type: 'tube', length: 60, radius: 10, hollow: { wall: [[0, 3], [1, 1.5]], open } } }, { op: 'set', path: 'detail.vertices', value: 6000 }] as Op[]));
  for (const open of ['both', 'end']) { const w = wallsOf(hollow(open), 'pipe'); assert.ok(Math.abs(w.leastMm - 1.5) < 0.08 && w.station > 0.9 && w.mostMm < 3.2, `${open} ${JSON.stringify(w)}`); }
  assert.throws(() => wallsOf(made(applyOps(emptyRecipe(), [{ op: 'add', part: 'bar', spec: { type: 'tube', length: 30, radius: 5 } }] as Op[])), 'bar'), /no two faces/);
});

test('a recipe says that it needs changing thickness only when it does', () => {
  assert.ok('changing-thickness' in ABILITIES);
  assert.deepEqual(needsOf(recipeOf({ thickness: 2 })), []);
  assert.deepEqual(needsOf(recipeOf({ thickness: [[0, 2], [1, 1]] })), ['changing-thickness']);
});
