// Parts on any surface of any other part, and rows of copies: valid where the checker says so, at the address they were given, and
// each copy on its own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { summarise } from '../../src/engine/numbers.ts';
import { dist, dot, sub, unit } from '../../src/math/vec.ts';
import { addressOn } from '../../src/recipe/place.ts';
import { buildRecipe, coloursOf, emptyRecipe, expandParts, planRecipe, readRecipe, type Built, type Plan, type Recipe } from '../../src/recipe/index.ts';
import { sliderIssues, vary } from '../../src/sliders/index.ts';

const recipe = (parts: Record<string, unknown>, vertices = 12000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: parts as Recipe['parts'] });
const judged = (r: Recipe): Built => { const { ok: b, issues } = buildRecipe(r); assert.ok(b, JSON.stringify(issues)); const report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped')).slice(0, 800)); return b; };
const plan = (parts: Record<string, unknown>): Plan => { const { ok, issues } = planRecipe(recipe(parts)); assert.ok(ok, JSON.stringify(issues)); return ok; };
const refused = (parts: Record<string, unknown>, code: string, ...said: RegExp[]): void => { const { ok, issues } = buildRecipe(recipe(parts)); assert.ok(!ok, `should be refused as ${code}`); const i = issues.find((x) => x.code === code); assert.ok(i, JSON.stringify(issues)); for (const s of said) assert.match(`${i.message} ${i.hint ?? ''}`, s); };

const FAN = { type: 'sheet', length: 60, width: [[0.1, 12], [0.5, 40], [0.9, 50]], outline: 'smooth', thickness: 1.2, effects: { arch: { do: 'bend', amount: 50 }, dish: { do: 'cup', amount: 25 } } };
const PEG = { type: 'tube', length: 10, radius: 1.5, angle: 90 };

for (const [name, parts, joins] of [
  ['a tube on a sheet, square to it', { a: FAN, b: { ...PEG, on: { part: 'a' } } }, 1],
  ['a tube on the back of a sheet, leaning to the side', { a: FAN, b: { ...PEG, angle: 55, on: { part: 'a', at: 0.6, across: 0.3, around: 90, face: 'back' } } }, 1],
  ['a ball on a sheet', { a: FAN, b: { type: 'solid', length: 8, sections: [{ at: 0.5, width: 9, height: 9 }], angle: 90, on: { part: 'a' } } }, 1],
  ['a tube on the edge of a sheet', { a: { ...FAN, thickness: 3 }, b: { ...PEG, radius: 0.9, on: { part: 'a', face: 'left' } } }, 1],
  ['a sheet that goes on from the edge of another', { a: { ...FAN, thickness: 3 }, b: { type: 'sheet', length: 20, width: [[0.1, 6], [0.9, 8]], outline: 'smooth', thickness: 1, angle: 90, on: { part: 'a', face: 'right' } } }, 1],
  ['a tube that only rests on a sheet', { a: FAN, b: { ...PEG, angle: 60, on: { part: 'a', join: false } } }, 0],
  ['a tube on a leaf that rests on a stem', { s: { type: 'stem', length: 120, radius: 5 }, r: { type: 'resting-leaf', on: { part: 's' } }, b: { ...PEG, length: 8, radius: 1, on: { part: 'r', at: 0.7 } } }, 1],
] as [string, Record<string, unknown>, number][]) test(`${name} is valid`, () => { assert.equal(judged(recipe(parts)).subject.joins.length, joins); });

test('a tube on the seat of a flower and one on a single petal are valid', () => {
  const b = judged(recipe({ s: { type: 'stem', length: 40, radius: 2 }, f: { type: 'flower', on: { part: 's', at: 1 }, size: 30, opening: 1, veins: 0.1 }, a: { ...PEG, length: 12, radius: 0.5, angle: 0, on: { part: 'f', at: 1 } }, b: { ...PEG, length: 8, radius: 0.8, on: { part: 'f/R0P0', at: 0.6 } } }, 30000));
  assert.deepEqual(b.subject.joins.map((j) => `${j.a} ${j.b}`), ['s f', 'f a', 'f/R0P0 b']);
});

test('what cannot stand there is refused with the reason', () => {
  refused({ a: FAN, b: { ...PEG, on: { part: 'a', face: 'left' } } }, 'thicker-than-the-edge', /'b'.*edge of 'a'/, /1\.06 mm/);
  refused({ a: FAN, b: { ...PEG, on: { part: 'a', at: 0.05, across: 0.9 } } }, 'beside-the-part', /across 0\.9.*'a'/);
  refused({ a: FAN, b: { ...PEG, on: { part: 'a', aside: 3 } } }, 'wrong-place', /across/);
  refused({ a: { type: 'tube' }, b: { ...PEG, on: { part: 'a', face: 'back' } } }, 'wrong-place', /for sheets/);
  refused({ a: FAN, b: { ...PEG, on: { part: 'a/3' } } }, 'unknown-part', /no such piece/);
  refused({ a: { type: 'tube' }, b: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 3 } }, c: { ...PEG, on: { part: 'b' } } }, 'which-copy', /b\/0/);
});

/** The angle between a tube and the surface under it, and how far its line passes from the place it was given. */
function stance(p: Plan, at: number, across: number): { off: number; angle: number } {
  const a = p.carriers.get('a')!, b = p.carriers.get('b')!, [u, v] = addressOn(a, at, across * a.rest!.wide)!, s = a.evaluate('front', u, v), mid = (x: number): Vec3 => { const q = [0, 0.5].map((w) => b.evaluate(b.charts[0].id, w, x).point); return [0, 1, 2].map((k) => (q[0][k] + q[1][k]) / 2) as unknown as Vec3; };
  const from = mid(0.3), way = unit(sub(mid(0.7), from)), d = sub(s.point, from), along = dot(d, way);
  return { off: Math.sqrt(Math.max(0, dot(d, d) - along * along)), angle: (Math.asin(dot(way, s.normal)) * 180) / Math.PI };
}
test('a part keeps its address and its angle when what carries it is bent, displaced or moved by a slider', () => {
  const b = { ...PEG, angle: 65, on: { part: 'a', at: 0.6, across: 0.25, around: 40 } }, { effects } = FAN, flat = { ...FAN, effects: {} };
  for (const a of [flat, FAN, { ...FAN, effects: { ...effects, waves: { do: 'displace', amount: 1.5, field: { make: 'waves', count: 2 } } } }]) {
    const { off, angle } = stance(plan({ a, b }), 0.6, 0.25);
    assert.ok(off < 1e-6 && Math.abs(angle - 65) < 1e-6, `${off} mm off, ${angle} degrees`);
  }
  const design = { ...recipe({ a: FAN, b }), sliders: [{ id: 'arch', label: 'Arch', unit: 'degrees', group: 'Shape', min: 0, max: 120, start: 50, step: 1, drives: [{ path: 'parts.a.effects.arch.amount', to: [[0, 0], [50, 50], [120, 120]] as [number, number][] }] }] };
  assert.deepEqual(sliderIssues(design, design.sliders), []);
  const moved = planRecipe(vary(design, { arch: 120 })).ok!, { off, angle } = stance(moved, 0.6, 0.25);
  assert.ok(off < 1e-6 && Math.abs(angle - 65) < 1e-6);
});

const BALL = { type: 'solid', length: 60, sections: [{ at: 0.5, width: 60, height: 60 }] }, STUDS = { type: 'tube', length: 3, radius: 1.5, angle: 90, on: { part: 'a', blend: 0.6 }, repeat: { make: 'around', count: 20 } };
const ARCH = { type: 'tube', length: 160, radius: 7, effects: { arch: { do: 'bend', amount: 100 } } }, TWIGS = { type: 'tube', length: 14, radius: 1.5, on: { part: 'a' }, angle: 70, repeat: { make: 'along', count: 12, turn: 137.5, change: [{ path: 'length', times: [[0, 1], [1, 0.4]] }] } };

test('twenty copies around a solid are one part of the recipe, and valid', () => {
  const b = judged(recipe({ a: BALL, studs: STUDS }, 40000)), { parts } = summarise(b);
  assert.equal(b.subject.joins.length, 20);
  assert.deepEqual(Object.keys(parts), ['a', 'studs']);
  assert.equal(parts.studs.meshParts, 20);
});
test('twelve copies along a bent tube are valid, and shrink as asked', () => {
  const b = judged(recipe({ a: ARCH, row: TWIGS }, 40000));
  for (let i = 0; i < 12; i++) {
    const c = b.carriers.get(`row/${i}`)!, base = b.carriers.get('row/0')!.rest!.length - 14;
    assert.ok(Math.abs(c.rest!.length - base - 14 * (1 - (0.6 * i) / 11)) < 0.05, `copy ${i}: ${c.rest!.length}`);
  }
});
test('a fan with a row of short tubes, a cushion with a ring of round studs and a bent pipe with fins along one side are valid', () => {
  assert.equal(judged(applyOps(emptyRecipe(), EXAMPLES.rack.ops as unknown as Op[])).subject.joins.length, 18);
});

const same = (a: Carrier, b: Carrier): boolean => a.charts.every(({ id }) => [0.1, 0.4, 0.7].every((u) => [0, 0.3, 0.6, 1].every((v) => { const [p, q] = [a, b].map((c) => c.evaluate(id, u, v)); return [0, 1, 2].every((k) => p.point[k] === q.point[k] && p.normal[k] === q.normal[k]); })));
test('changing or leaving out one copy leaves the others the same to the last bit', () => {
  for (const [a, row, count] of [[ARCH, TWIGS, 12], [BALL, STUDS, 20]] as [object, { repeat: object }, number][]) {
    const before = plan({ a, row }), after = plan({ a, row: { ...row, repeat: { ...row.repeat, each: { 3: { length: 6, on: { around: 10 } } }, without: [5] } } });
    for (let i = 0; i < count; i++) {
      const now = after.carriers.get(`row/${i}`), was = before.carriers.get(`row/${i}`)!;
      if (i === 5) assert.equal(now, undefined); else assert.equal(same(was, now!), i !== 3, `copy ${i}`);
    }
  }
});

test('copies stand evenly along a tube, on a line and on a circle, also on a sheet', () => {
  const heads = (p: Plan): Vec3[] => [...p.shapes].filter(([n]) => n.startsWith('row/')).map(([, s]) => [0, 1, 2].map((k) => s.frame.origin[k] + s.frame.depth * s.frame.out[k]) as unknown as Vec3);
  const straight = heads(plan({ a: { type: 'tube', length: 100, radius: [[0, 9], [1, 4]] }, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', spacing: 9 } } })).map((p) => p[2]);
  assert.equal(straight.length, 11); // the rounded ends count
  straight.forEach((z, i) => assert.ok(Math.abs(z - straight[0] - 9 * i) < 0.02, `${z}`));
  const flat = { type: 'sheet', length: 60, width: [[0.05, 40], [0.95, 40]], outline: 'smooth', thickness: 1 };
  const ring = heads(plan({ a: flat, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'around', count: 8, radius: 12 } } })), middle = plan({ a: flat }).carriers.get('a')!.evaluate('front', 0.5, 0.5).point;
  ring.forEach((p) => assert.ok(Math.abs(dist(p, middle) - 12) < 0.05));
  const line = heads(plan({ a: flat, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'line', count: 5, points: [[0.2, -0.5], [0.8, 0.5]] } } }));
  for (let i = 2; i < 5; i++) assert.ok(Math.abs(dist(line[i], line[i - 1]) - dist(line[1], line[0])) < 1e-6);
  const net = { ...flat, networks: { ribs: { make: 'branches', count: 4 } } };
  assert.equal(heads(plan({ a: net, row: { ...PEG, on: { part: 'a', face: 'back' }, repeat: { make: 'line', count: 3, network: 'ribs', line: 'L02' } } })).length, 3);
  refused({ a: net, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'line', count: 3, network: 'ribs', line: 'L09' } } }, 'no-such-line', /L09/, /L01/);
  refused({ a: flat, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 30, spacing: 9 } } }, 'row-too-long', /48\.0/);
  refused({ a: flat, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 3, each: { 7: { length: 5 } } } } }, 'no-such-copy', /0 to 2/);
  refused({ a: flat, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 3, each: { 1: { lenght: 5 } } } } }, 'unknown-field', /row\/1/);
});

test('seeded irregularity stays within its bounds and does not depend on the other copies', () => {
  const row = { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 10, change: [{ path: 'on.around', plus: 0, vary: 8 }] } }, wide = plan({ a: ARCH, row }), fewer = plan({ a: ARCH, row: { ...row, repeat: { ...row.repeat, without: [0, 1, 2] } } });
  const turns = wide.recipe.parts.filter((p) => p.copyOf).map((p) => p.on!.around);
  assert.ok(turns.every((t) => Math.abs(t) <= 8) && new Set(turns).size === 10);
  assert.ok(same(wide.carriers.get('row/6')!, fewer.carriers.get('row/6')!));
});

test('colours go by row, by single copy and by ring', () => {
  const parts = { a: ARCH, row: { ...PEG, colour: '#112233', on: { part: 'a' }, repeat: { make: 'along', count: 4, each: { 2: { colour: '#ff0000' } } } }, f: { type: 'flower', on: { part: 'a', at: 1 }, colour: '#010203', rings: [{ count: 3, colour: '#aa0000' }, { count: 2, colour: '#00aa00' }] } };
  const owns = new Map([['a', ['a']], ['row', ['row/0', 'row/1', 'row/2', 'row/3']], ['f', ['f', 'f/R0P0', 'f/R0P1', 'f/R0P2', 'f/R1P0', 'f/R1P1']]]);
  assert.deepEqual(coloursOf(readRecipe(recipe(parts)).ok!, owns), { a: '#8f9aa3', 'row/0': '#112233', 'row/1': '#112233', 'row/2': '#ff0000', 'row/3': '#112233', f: '#010203', 'f/R0P0': '#aa0000', 'f/R0P1': '#aa0000', 'f/R0P2': '#aa0000', 'f/R1P0': '#00aa00', 'f/R1P1': '#00aa00' });
});

test('edits keep up with the names of copies, and a contact with a row counts for all of it', () => {
  const parts = { a: ARCH, row: { ...TWIGS, repeat: { make: 'along', count: 3 } }, cap: { ...PEG, on: { part: 'row/1', at: 1 }, angle: 0, radius: 1 }, post: { type: 'tube', base: { position: [80, 80, 0] } } };
  const r = applyOps(recipe(parts), [{ op: 'contact', a: 'row/2', b: 'post', allow: true }, { op: 'contact', a: 'row', b: 'a', allow: true }, { op: 'rename', part: 'row', to: 'arms' }]);
  assert.equal((r.parts.cap.on as { part: string }).part, 'arms/1');
  assert.deepEqual(r.contacts, [{ a: 'arms/2', b: 'post' }, { a: 'arms', b: 'a' }]);
  assert.deepEqual(planRecipe(r).ok!.recipe.contacts, [{ a: 'arms/2', b: 'post' }, { a: 'arms/0', b: 'a' }, { a: 'arms/1', b: 'a' }, { a: 'arms/2', b: 'a' }]);
  assert.throws(() => applyOps(r, [{ op: 'remove', part: 'arms' }]), /cap grows on 'arms'/);
  const less = applyOps(r, [{ op: 'remove', part: 'arms', withGrowth: true }]);
  assert.deepEqual([Object.keys(less.parts), less.contacts], [['a', 'post'], []]);
});

const FLAT = { type: 'sheet', length: 60, width: [[0.05, 40], [0.95, 40]], outline: 'smooth', thickness: 1.2 }, POLE = { type: 'tube', length: 100, radius: 8 };
test('a solid and a sheet rest on a sheet, and a row of balls on a tube', () => {
  const ball = { type: 'solid', length: 8, sections: [{ at: 0.5, width: 9, height: 9 }], angle: 90, on: { part: 'a', join: false } };
  assert.equal(judged(recipe({ a: FLAT, b: ball, c: { type: 'sheet', length: 12, width: [[0.1, 8], [0.9, 8]], outline: 'smooth', thickness: 1, angle: 90, on: { part: 'a', at: 0.85, join: false } } })).subject.joins.length, 0);
  assert.equal(judged(recipe({ a: POLE, b: { ...ball, repeat: { make: 'along', count: 3 } } })).subject.contacts.length, 3);
});

test('a place with no room, a slant too flat and a way back through the sheet are refused by what is in the way', () => {
  refused({ a: FLAT, b: { ...PEG, on: { part: 'a', across: 0.95 } } }, 'beside-the-part', /'b' reaches .* up to the outline/);
  refused({ a: FLAT, b: { ...PEG, angle: 5, on: { part: 'a' } } }, 'too-shallow', /'b'.*'a'/);
  refused({ a: FLAT, b: { ...PEG, length: 40, on: { part: 'a', at: 0.2 }, effects: { c: { do: 'bend', amount: 200 } } } }, 'crosses-again', /'b'.*'a'/);
});

test('a ring close to the end of a tube stands, and one past it is refused with the length there is', () => {
  for (const at of [0, 0.9, 1]) assert.equal(plan({ a: POLE, row: { ...PEG, on: { part: 'a', at }, repeat: { make: 'around', count: 5 } } }).shapes.size, 6);
  const { issues } = planRecipe(recipe({ a: POLE, row: { ...PEG, on: { part: 'a', at: 0.9 }, repeat: { make: 'around', count: 5, rows: 3, gap: 12 } } }));
  assert.ok(issues[0].code === 'row-too-long' && issues[0].limit! > 0 && issues[0].limit! < 12, JSON.stringify(issues));
});

test('one copy stays on the part of its row, and a slider moves it from where the row has it', () => {
  for (const on of [null, { part: 'post' }, { part: 'nothing' }]) refused({ a: POLE, post: { type: 'tube', base: { position: [80, 0, 0] } }, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 3, each: { 1: { on } } } } }, 'bad-path', /copy 1/);
  refused({ a: POLE, row: { ...PEG, on: { part: 'a' }, repeat: { make: 'along', count: 3 } }, contacts: { type: 'tube', base: { position: [80, 0, 0] }, on: { part: 'row/7' } } }, 'unknown-part', /row\/7/);
  const row = { ...PEG, on: { part: 'a', around: 180 }, repeat: { make: 'along', count: 3, each: { 1: { colour: '#ff0000' } }, change: [{ path: 'radius', times: [[0, 1], [1, 0.5]] }] } }, base = recipe({ a: POLE, row });
  const slider = (path: string): Parameters<typeof sliderIssues>[1] => [{ id: 's', label: 'S', unit: 'mm', group: 'g', min: 0, max: 10, start: 5, step: 1, drives: [{ path, plus: [[0, -5], [10, 5]] }] }];
  for (const path of ['angle', 'length']) {
    const sliders = [...slider(`parts.row.repeat.each.1.${path}`)], now = { ...base, sliders };
    assert.deepEqual(sliderIssues(now, sliders), []);
    assert.equal((vary(now, { s: 7 }).parts.row.repeat as any).each[1][path], (PEG as any)[path] + 2);
  }
  // What the row itself gives a copy has no number in the recipe to start from.
  for (const path of ['on.around', 'radius']) assert.equal(sliderIssues(base, slider(`parts.row.repeat.each.1.${path}`))[0]?.code, 'bad-path');
  assert.match(planRecipe({ ...base, contacts: [{ a: 'row/9', b: 'a' }] }).issues[0].message, /no such copy/);
});

test('a preset written out says how the places on it change', () => {
  const r = recipe({ s: { type: 'stem', length: 80, radius: 4 }, l: { type: 'leaf', on: { part: 's' }, length: 40, width: 20 }, peg: { ...PEG, on: { part: 'l', at: 0.6 } } }), { ok, moved } = expandParts(r, ['l']);
  const at = Number(/peg: on\.at (\d\.\d+)/.exec(moved!.l)![1]), general = { ...r.parts, l: ok!.l as Recipe['parts'][string] };
  const [was, now] = [r, { ...r, parts: { ...general, peg: { ...r.parts.peg, on: { part: 'l', at } } } }].map((x) => planRecipe(x).ok!.shapes.get('peg')!.frame.origin);
  assert.ok(dist(was, now) < 1e-3, `${dist(was, now)} mm`);
});
