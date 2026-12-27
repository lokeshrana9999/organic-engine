// Strips that lie on other parts, rings of overlapping sheets, and distances asked for between parts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, distanceBetween } from '../../src/check/index.ts';
import { applyOps } from '../../src/engine/edits.ts';
import { buildRecipe, emptyRecipe, type Recipe } from '../../src/recipe/index.ts';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { dist } from '../../src/math/vec.ts';

type Parts = Recipe['parts'];
const recipe = (parts: object, more: Partial<Recipe> = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 12_000 }, ...more, parts: parts as Parts });
const built = (parts: object, more: Partial<Recipe> = {}) => { const { ok, issues } = buildRecipe(recipe(parts, more)); assert.ok(ok, JSON.stringify(issues.slice(0, 3))); return ok; };
const valid = (parts: object, more: Partial<Recipe> = {}) => { const ok = built(parts, more), report = check(ok.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2))); return ok; };
const refused = (parts: object, more: Partial<Recipe> = {}) => { const { ok, issues } = buildRecipe(recipe(parts, more)); assert.equal(ok, undefined); return issues[0]; };

const EVEN = [[0.1, 8], [0.9, 8]], pipe = (more: object = {}) => ({ type: 'tube', length: 90, radius: 8, ...more }), strap = (more: object = {}) => ({ type: 'strip', on: { part: 'p', at: 0.5 }, width: EVEN, length: 90, ...more });
const bentPanel = { type: 'sheet', length: 80, width: [[0.1, 50], [0.9, 50]], outline: 'smooth', thickness: 1.5, effects: { round: { do: 'bend', amount: -180 } } };
/** Places down the middle of a face. */
const line = (c: Carrier, n = 90): Vec3[] => Array.from({ length: n + 1 }, (_, i) => c.evaluate('front', 0.5, i / n).point);
const long = (points: Vec3[]): number => points.slice(1).reduce((sum, p, i) => sum + dist(p, points[i]), 0);

/** The two lie against each other by the checker's own distance: closer than a hair, and what they share is declared. */
const lies = (parts: object, on = 'p', strip = 's') => { const ok = valid(parts); assert.ok(ok.subject.contacts.some((c) => c.a === on && c.b === strip)); const { mm } = distanceBetween(ok.mesh, [on], [strip])!; assert.ok(mm < 0.05, `${mm} mm apart`); return ok; };

test('a strip rests with either face, on tubes of several sections, a solid and the outer side of a bent sheet', () => {
  const back = lies({ p: pipe(), s: strap() }), front = lies({ p: pipe(), s: strap({ face: 'front' }) }), out = (ok: typeof back): number => { const s = ok.carriers.get('s')!.evaluate('front', 0.5, 0.45); return s.point[0] * s.normal[0] + s.point[1] * s.normal[1]; };
  assert.ok(out(back) > 0 && out(front) < 0);
  lies({ p: pipe({ section: 'rounded', roundness: 0.9, bulge: { front: 0.3, back: 0.3, left: 0.3, right: 0.3 } }), s: strap({ wrap: 120 }) });
  lies({ p: { type: 'solid', length: 40, sections: [{ at: 0.5, width: 40, height: 30 }] }, s: strap() });
  lies({ p: bentPanel, s: strap({ on: { part: 'p', at: 0.4, face: 'front' }, heading: 90, wrap: 60 }) });
});

test('a strap with parallel edges goes round a flattened pipe, and a strip winds round one several times', () => {
  lies({ p: pipe({ oval: 1.8 }), s: strap({ wrap: 200 }) });
  lies({ p: pipe({ length: 140 }), s: strap({ on: { part: 'p', at: 0.25 }, heading: 18, wrap: 900, length: 210, width: [[0.1, 6], [0.9, 6]] }) });
});

test('a flat side cannot be rested on, and other refusals speak of the recipe', () => {
  const flat = refused({ p: pipe({ section: 'rounded', roundness: 0.5, oval: 1.5 }), s: strap({ wrap: 120 }) });
  assert.equal(flat.code, 'unsupported-bend');
  assert.equal(refused({ p: pipe(), s: strap({ wrap: 350, length: 50 }) }).code, 'length-shortage');
  assert.match(refused({ p: pipe(), s: strap({ approach: 1 }) }).message, /'s': approach can be no less than/);
  assert.equal(refused({ p: pipe(), s: strap({ freeEnd: 60 }) }).code, 'length-shortage');
});

test('bends add to what the support leaves free, and the build says how much of them took effect', () => {
  const plain = built({ p: pipe(), s: strap({ wrap: 60 }) }), bent = valid({ p: pipe(), s: strap({ wrap: 60, rootBend: 20, middleBend: 40, tipBend: 60, curlLeft: 40 }) });
  assert.deepEqual(plain.notes, []);
  const held = bent.notes.filter((n) => n.code === 'bend-held');
  assert.deepEqual(held.map((n) => n.message.split(' ')[0]), ['rootBend', 'middleBend']);
  for (const n of held) assert.ok(n.observed! > 0 && n.observed! < n.limit!);
  const edge = (ok: typeof plain, u: number): number => dist(ok.carriers.get('s')!.evaluate('front', u, 0.95).point, ok.carriers.get('s')!.evaluate('front', 0.5, 0.95).point);
  assert.ok(edge(bent, 0) < edge(bent, 1) - 0.05, 'only the left edge curls');
});

test('a solved pose is taken along to 1e-6 mm, and its length stays the same on the way to another', () => {
  const at = (release?: object) => built({ p: pipe(), s: strap(release ? { release } : {}) }).carriers.get('s')!, solved = line(at()), kept = line(at({ by: 1 }));
  solved.forEach((p, i) => assert.ok(dist(p, kept[i]) < 1e-6));
  const middle = (c: Carrier): Vec3[] => Array.from({ length: 1001 }, (_, i) => { const a = c.evaluate('front', 0.5, i / 1000).point, b = c.evaluate('back', 0.5, i / 1000).point; return a.map((x, k) => (x + b[k]) / 2) as unknown as Vec3; });
  for (const by of [0, 0.25, 0.5, 0.75, 1]) { const mm = long(middle(at({ by, keep: 0, tipBend: 90 }))); assert.ok(Math.abs(mm - 90) < 2e-3, `${mm} at ${by}`); }
  assert.ok(dist(line(at({ by: 1, tipBend: 90 })).at(-1)!, solved.at(-1)!) > 5);
  valid({ p: pipe(), s: strap({ release: { by: 0.5, keep: 0 } }) });
  assert.match(refused({ p: pipe(), s: strap({ release: { by: 1, middleBend: -200 } }) }).code, /clip/);
});

test('a strip much shorter or longer than the solver works at is laid the same way', () => {
  const [small, large] = [0.1, 10].map((k) => built({ p: pipe({ radius: 8 * k, length: 90 * k }), s: strap({ length: 90 * k, width: [[0.1, 8 * k], [0.9, 8 * k]], thickness: 0.6 * k, approach: 20 * k, loose: 15 * k }) }));
  const [a, b] = [small, large].map((ok) => line(ok.carriers.get('s')!));
  a.forEach((p, i) => { const d = dist(p, b[i].map((x) => x / 100) as unknown as Vec3); assert.ok(d < 0.02, `${d}`); });
});

const wide = (mm: number) => [[0.02, 0.45 * mm], [0.35, mm], [0.95, 0.5 * mm]], ring = (count: number, length: number, width: number, more: object = {}) => ({ count, length, width: wide(width), ...more });
const everywhere = (parts: (opening: number) => object): void => { for (const opening of [0, 0.5, 1]) valid(parts(opening)); };

test('a ring of 16 sheets, and overlapping plates with parallel edges on an oval core, are valid closed, half open and open', () => {
  everywhere((opening) => ({ r: { type: 'packed-rings', opening, rings: [ring(16, 40, 9)] } }));
  everywhere((opening) => ({ r: { type: 'packed-rings', opening, rings: [{ count: 8, length: 40, width: [[0.02, 6], [0.98, 12]] }], core: { width: 20, depth: 16 } } }));
});

test('four rings with what the engine chooses for them are valid closed, half open and open', () => {
  everywhere((opening) => ({ r: { type: 'packed-rings', opening, rings: [ring(5, 40, 12), ring(5, 36, 10), ring(4, 32, 7), ring(3, 28, 4)] } }));
});

test('single sheets differ, rings move in their own time, and two sheets trade order', () => {
  const plain = { type: 'packed-rings', rings: [ring(6, 40, 20)] }, places = (more: object, opening = 0.5) => { const ok = valid({ r: { ...plain, opening, ...more } }); return Array.from({ length: 6 }, (_, i) => ok.carriers.get(`r/R0P${i}`)!.evaluate('front', 0.5, 0.9).point); };
  const as = places({}), one = places({ single: { R0P2: { length: 1.2, curl: 30 } } });
  assert.ok(dist(as[2], one[2]) > 2);
  const late = places({ rings: [ring(6, 40, 20, { start: 0.5, duration: 0.5 })] }), shut = places({}, 0);
  late.forEach((p, i) => assert.ok(dist(p, shut[i]) < dist(as[i], shut[i]) / 3));
  const order = { order: [{ above: 'R0P1', below: 'R0P0' }] };
  assert.ok(dist(places(order, 0)[1], shut[1]) > 0.1);
  for (const opening of [0.5, 1]) places(order, opening);
});

test('both ends of the movement of a ring can be set', () => {
  const tip = (opening: number) => { const c = valid({ r: { type: 'packed-rings', opening, rings: [ring(5, 40, 14, { closed: { tip: 9, belly: 12 }, open: { angle: 30, curve: 0 } })] } }).carriers.get('r/R0P0')!.evaluate('front', 0.5, 1).point; return Math.hypot(c[0], c[1]); };
  assert.ok(tip(0) > 4 && tip(0) < tip(1) && tip(1) < 35);
});

test('what the packing does not take is refused in the fields and mm of the recipe', () => {
  const said = refused({ r: { type: 'packed-rings', rings: [ring(5, 40, 14, { thickness: 5 })] } });
  assert.equal(said.code, 'out-of-range');
  assert.match(said.message, /'r': rings\[0\]\.thickness can be 0\.19 to 0\.952 mm/);
  assert.equal(refused({ r: { type: 'packed-rings', rings: [ring(5, 40, 14)], single: { R0P9: { cup: 5 } } } }).code, 'no-such-sheet');
  assert.equal(refused({ p: pipe(), r: { type: 'packed-rings', on: { part: 'p', at: 1 }, base: {}, rings: [ring(5, 40, 14)] } }).code, 'two-places');
  assert.equal(refused({ r: { type: 'packed-rings', rings: [ring(5, 40, 14)], effects: { a: { do: 'displace', amount: 1, field: { make: 'waves', count: 3 } } } } }).code, 'packed');
  assert.equal(refused({ p: pipe(), s: strap({ effects: { a: { do: 'displace', amount: 1, field: { make: 'waves', count: 3 } } } }) }).code, 'packed');
});

test('packed rings grow on a part, and a strip takes raised lines', () => {
  assert.equal(valid({ p: pipe({ radius: 2 }), r: { type: 'packed-rings', on: { part: 'p', at: 1 }, rings: [ring(5, 30, 14)] } }).subject.joins.length, 1);
  lies({ p: pipe(), s: strap({ effects: { a: { do: 'relief', amount: 0.15, field: { make: 'ribs', count: 3 } } } }) });
});

test('a distance asked for is measured, reported on both sides of the limit, and leaves the verdict alone', () => {
  const two = { a: pipe({ length: 40, radius: 5 }), b: pipe({ length: 40, radius: 5, base: { position: [12, 0, 0] } }) };
  const near = valid(two, { distances: [{ a: 'a', b: 'b', least: 2.01 }] }), far = valid(two, { distances: [{ a: 'a', b: 'b', least: 1.99 }] });
  assert.deepEqual([near.distances[0].met, far.distances[0].met], [false, true]);
  assert.ok(Math.abs(near.distances[0].measured - 2) < 0.005);
  const said = near.notes.find((n) => n.code === 'too-close')!;
  assert.deepEqual([said.parts, said.limit, said.observed], [['a', 'b'], 2.01, near.distances[0].measured]);
  assert.equal(far.notes.some((n) => n.code === 'too-close'), false);
  assert.equal(refused(two, { distances: [{ a: 'a', b: 'c', least: 1 }] }).code, 'unknown-part');
  const renamed = applyOps(recipe(two, { distances: [{ a: 'a', b: 'b', least: 1 }] }), [{ op: 'rename', part: 'b', to: 'c' }]);
  assert.equal(renamed.distances![0].b, 'c');
  assert.deepEqual(applyOps(renamed, [{ op: 'remove', part: 'a' }]).distances, []);
});

test('the distance between two meshes is the least over faces, edges and corners', () => {
  const at = (x: number, turn: number) => built({ a: pipe({ length: 20, radius: 3 }), b: pipe({ length: 20, radius: 3, base: { position: [x, 0, 10], direction: [0, Math.sin(turn), Math.cos(turn)] } }) });
  for (const [x, turn, want] of [[10, 0, 4], [10, Math.PI / 2, 4], [5, 0.3, 0]] as const) { const { mm } = distanceBetween(at(x, turn).mesh, ['a'], ['b'])!; assert.ok(Math.abs(mm - want) < 0.03, `${mm}`); }
});

test('what the solvers refuse is said in the fields and millimetres of the recipe', () => {
  const large = (closed: object) => ({ r: { type: 'packed-rings', opening: 0.5, rings: [{ count: 6, length: 300, width: [[0.02, 60], [0.5, 120], [0.95, 50]], closed }] } });
  const wide = refused(large({ belly: 125 }));
  assert.match(wide.message, /closed\.belly of 125 mm/);
  assert.ok(wide.observed === 125 && wide.limit! < 125 && wide.limit! > 100, `${wide.limit}`);
  valid(large({ belly: Math.floor(wide.limit!) }));
  assert.match(refused({ p: pipe(), s: strap({ wrap: 700 }) }).message, /needs .* mm more length/);
  assert.equal(refused({ p: pipe(), s: strap(), t: strap({ on: { part: 's', at: 0.5 }, length: 40 }) }).code, 'cannot-rest-here');
  const order = (more: object) => refused({ r: { type: 'packed-rings', rings: [ring(5, 40, 14)], order: [{ above: 'R0P0', below: 'R0P1', ...more }] } });
  assert.match(order({ from: 0.6, to: 0.4 }).message, /from must be below to/);
  assert.equal(order({ below: 'R0P0' }).code, 'same-sheet');
});

test('a strip that winds twice lies as well when all of it is much larger', () => {
  for (const k of [1, 5]) valid({ p: pipe({ length: 240 * k, radius: 16 * k }), s: strap({ on: { part: 'p', at: 0.3 }, heading: 15, length: 400 * k, width: [[0.1, 16 * k], [0.9, 16 * k]], thickness: 0.8 * k, wrap: 720 }) });
});
