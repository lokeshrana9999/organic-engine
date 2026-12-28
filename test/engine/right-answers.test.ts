// Answers that were once wrong (#78), each cut down to the least recipe that showed it. The first trial found them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { TASKS, type Question } from '../../src/jobs/tasks.ts';
import { buildRecipe, emptyRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';

const recipeOf = (ops: object[], from = emptyRecipe()): Recipe => applyOps(from, ops as Op[]);
const add = (part: string, spec: object): object => ({ op: 'add', part, spec });
const made = (ops: object[]): Built => { const got = buildRecipe(recipeOf(ops)); assert.ok(got.ok, JSON.stringify(got.issues)); return got.ok; };
const refusal = (ops: object[]) => { const { ok, issues } = buildRecipe(recipeOf(ops)); assert.equal(ok, undefined); return issues[0]; };
const ask = (ops: object[], ...questions: Question[]): any[] => { const got = TASKS.measure({ recipe: recipeOf(ops), questions }); assert.ok('answers' in got, JSON.stringify(got)); return got.answers; };
const moved = (ops: object[], then: object[]): Record<string, number> => { const before = recipeOf(ops), got = TASKS.moved({ before, after: recipeOf(then, before) }); assert.ok('moved' in got); return got.moved; };

const plate = (z: number): object => ({ type: 'sheet', base: { position: [-50, 0, z], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 90], [0.95, 90]], thickness: 4 });
const padBetween = (top: number): object[] => [add('lower', plate(0)), add('upper', plate(top)), add('pad', { type: 'solid', base: { position: [-30, 0, top / 2 - (top === 20 ? 3 : 0)], direction: [1, 0, 0] }, length: 60, seam: [0, 1, 0], sections: [{ at: 0.5, width: 50, height: 13 }], press: { plate: 'upper', base: 'lower' } })];
const TUBE = { type: 'tube', length: 80, radius: 10 };

test('distance is measured past what lies between two parts, and has a place on each', () => {
  const [d] = ask(padBetween(16), { ask: 'distance', a: 'lower', b: 'upper' });
  assert.ok(Math.abs(d.mm - 12) < 0.02, JSON.stringify(d));
  assert.ok(Math.abs(d.from[2] - 2) < 0.02 && Math.abs(d.to[2] - 14) < 0.02, JSON.stringify(d));
});

test('a solid that only one plate touches is said to be, with the gap to the other', () => {
  const said = made(padBetween(20)).notes.find((n) => n.code === 'pressed-from-one-side');
  assert.ok(said && said.parts[1] === 'upper' && said.observed! > 4 && said.observed! < 5, JSON.stringify(said));
  assert.equal(made(padBetween(16)).notes.some((n) => n.code === 'pressed-from-one-side'), false);
  // The distance looks past what lies between the plates, pressed or not.
  assert.ok(Math.abs(ask(padBetween(20), { ask: 'distance', a: 'lower', b: 'upper' })[0].mm - 16) < 0.02);
});

test('a change in a tenth of a part counts as moved, with its true height', () => {
  assert.ok(Math.abs(moved([add('t', TUBE)], [{ op: 'set', path: 'parts.t.effects', value: { d: { do: 'displace', amount: 3, where: { along: [0.45, 0.55] } } } }]).t - 3) < 0.01);
  assert.ok(Math.abs(moved([add('t', TUBE)], [{ op: 'set', path: 'parts.t.radius', value: [[0, 10], [0.45, 10], [0.5, 15], [0.55, 10], [1, 10]] }]).t - 5) < 0.01);
  assert.equal(moved([add('t', TUBE)], [{ op: 'set', path: 'detail.vertices', value: 9000 }]).t ?? 0, 0, 'a finer mesh moves nothing');
});

test('near lists the sheets of one part and the copies of one row, the closest first', () => {
  const rings = [add('r', { type: 'packed-rings', opening: 0, rings: [{ count: 5, length: 30, width: [[0.1, 8], [0.5, 18], [0.9, 4]] }] })], [near, one] = ask(rings, { ask: 'near', within: 1 }, { ask: 'distance', a: 'r/R0P0', b: 'r/R0P1' });
  const pair = near.pairs.find((p: any) => p.a === 'r/R0P0' && p.b === 'r/R0P1');
  assert.equal(pair.mm, one.mm);
  assert.deepEqual(near.pairs.map((p: any) => p.mm), near.pairs.map((p: any) => p.mm).toSorted((a: number, b: number) => a - b));
  const row = [add('t', TUBE), add('row', { type: 'tube', length: 14, radius: 3, on: { part: 't', join: false }, repeat: { make: 'along', count: 3, between: [0.2, 0.8] } })], [close] = ask(row, { ask: 'near', within: 40 });
  assert.ok(close.pairs.some((p: any) => p.a === 'row/0' && p.b === 'row/1'), JSON.stringify(close));
});

test('a part asked for its distance to itself is told why that means nothing', () => {
  const [self] = ask([add('t', TUBE)], { ask: 'distance', a: 't', b: 't' });
  assert.match(self.error, /to itself/);
});

test('a loose part stands off as far as it is told to, and not inside', () => {
  const loose = (off: number): object[] => [add('t', TUBE), add('s', { type: 'sheet', on: { part: 't', at: 0.5, join: false }, base: { position: [off, 0, 0], direction: [1, 0, 0] }, length: 30, width: [[0.1, 6], [0.9, 6]] })];
  assert.ok(Math.abs(ask(loose(5), { ask: 'distance', a: 't', b: 's' })[0].mm - 5) < 0.05);
  assert.ok(ask(loose(0), { ask: 'distance', a: 't', b: 's' })[0].mm < 0.05);
  assert.equal(refusal(loose(-1)).code, 'rests-inside');
});

test('a place can be asked for as stations count it, and the answer gives both numbers', () => {
  const [at, station] = ask([add('t', TUBE)], { ask: 'place', part: 't', at: 0.25 }, { ask: 'place', part: 't', station: 0.25 });
  assert.ok(Math.abs(station.middle[2] - 20) < 0.01 && Math.abs(station.station - 0.25) < 1e-4, JSON.stringify(station));
  assert.ok(Math.abs(at.middle[2] / 80 - at.station) < 1e-3 && at.at === 0.25, JSON.stringify(at));
});

test('a part that runs into its parent a second time is refused with the place', () => {
  const flap = (length: number): object[] => [add('body', { type: 'tube', length: 80, radius: 18, hollow: { wall: 2.5, open: 'end' } }), add('flap', { type: 'sheet', on: { part: 'body', at: 0.5, face: 'inner' }, angle: 90, length, width: [[0.05, 10], [0.95, 10]], thickness: 2 })];
  const no = refusal(flap(34));
  assert.equal(no.code, 'crosses-again');
  assert.ok(no.observed! > 28 && no.observed! < 33, JSON.stringify(no));
  made(flap(28));
});

test('a groove through a hollow wall is refused as in a sheet', () => {
  const pipe = (amount: number): object[] => [add('t', { ...TUBE, hollow: { wall: 2, open: 'both' }, effects: { g: { do: 'relief', amount, field: { make: 'rings', count: 4 } } } })], no = refusal(pipe(-1.99));
  assert.equal(no.code, 'relief-through');
  assert.ok(no.observed! < 0.02, JSON.stringify(no));
  made(pipe(-1.2));
});

test('a mesh far larger than the default says which part takes it, and a count that was asked for says nothing', () => {
  const wire = [add('thin', { type: 'tube', length: 5000, radius: 0.1 })], note = (ops: object[]) => made(ops).notes.find((n) => n.code === 'many-vertices');
  const said = note(wire);
  assert.ok(said && said.observed! > 45_000 && said.parts[0] === 'thin', JSON.stringify(said));
  assert.equal(note([...wire, { op: 'set', path: 'detail.vertices', value: 60_000 }]), undefined);
});

test('a curl for which closed sheets leave no room is said', () => {
  const rings = (curl: number): object[] => [add('r', { type: 'packed-rings', opening: 0, rings: [{ count: 5, length: 30, width: [[0.1, 8], [0.5, 18], [0.9, 4]] }], single: { R0P0: { curl } } })];
  const said = made(rings(60)).notes.find((n) => n.code === 'curl-held-back');
  assert.ok(said && said.limit === 60 && said.observed! < 48, JSON.stringify(said));
  assert.equal(made(rings(0)).notes.some((n) => n.code === 'curl-held-back'), false);
});
