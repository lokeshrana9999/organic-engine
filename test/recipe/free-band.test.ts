// E06, first part: a band whose supports don't lie in one plane (#62).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import type { WoundBand } from '../../src/solvers/band/wound.ts';

const ribbon = (...more: object[]): Recipe => applyOps(applyOps(emptyRecipe(), EXAMPLES.ribbon.ops as unknown as Op[]), more as unknown as Op[]);
const made = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const passes = (b: Built): ReturnType<typeof check> => { const got = check(b.subject); assert.ok(got.valid, JSON.stringify(got.items.filter((i) => !['pass', 'skipped'].includes(i.outcome)).map((i) => i.issues[0]))); return got; };
const bandOf = (r: Recipe, name: string): WoundBand => planRecipe(r).ok!.carriers.get(name) as WoundBand;

test('a ribbon through three guides, each 30 degrees from the next, is valid and keeps its length', () => {
  const got = passes(made(ribbon())), { area } = got.material!.find((m) => m.part === 'ribbon')!, { runs } = bandOf(ribbon(), 'ribbon'), total = runs.reduce((s, r) => s + r.length, 0);
  assert.ok(Math.abs(total / 207 - 1) < 0.01, `${total}`);
  assert.ok(Math.abs(area.now / area.rest - total / 207) < 0.002, 'the mesh is stretched by as much');
  // The shortest way: straight stretches that go over into the supports without a corner, or it could be shorter.
  for (let i = 0; i + 1 < runs.length; i++) { const [a, b] = [runs[i].at(1), runs[i + 1].at(0)]; for (const k of ['point', 'way', 'across'] as const) assert.ok(Math.hypot(...a[k].map((x, d) => x - b[k][d])) < 1e-6, `${k} after stretch ${i}`); }
});

test('what it says of its surface agrees with where its surface is', () => {
  const band = bandOf(ribbon(), 'ribbon'), e = 1e-5;
  for (const chart of ['front', 'back', 'left', 'right']) for (const u of [0.2, 0.7]) for (const v of [0.05, 0.2, 0.36, 0.5, 0.64, 0.9]) {
    const at = band.evaluate(chart, u, v), by = (du: number, dv: number): number[] => { const [a, b] = [band.evaluate(chart, u + du, v + dv).point, band.evaluate(chart, u - du, v - dv).point]; return a.map((x, k) => (x - b[k]) / (2 * e)); };
    for (const [own, seen] of [[at.du, by(e, 0)], [at.dv, by(0, e)]]) assert.ok(Math.hypot(...own.map((x, k) => x - seen[k])) < 0.003 * Math.hypot(...own) + 1e-6, `${chart} ${u} ${v}: ${own} and ${seen}`);
  }
});

test('a band over a ball is valid and lies on it along its middle', () => {
  const sections = [2, 6, 15, 30, 50, 70, 85, 94, 98].map((a) => { const width = Number((40 * Math.sqrt(1 - (a / 50 - 1) ** 2)).toFixed(3)); return { at: a / 100, width, height: width }; });
  const recipe = applyOps(emptyRecipe(), [
    { op: 'add', part: 'ball', spec: { type: 'solid', base: { position: [0, 0, -20] }, length: 40, sections } },
    { op: 'add', part: 'sash', spec: { type: 'band', free: true, from: [-50, 3, 4], to: [50, -6, 6], width: 8, thickness: 0.8, over: [{ part: 'ball' }] } },
    { op: 'set', path: 'rules', value: [{ name: 'rests', a: 'sash', b: 'ball', is: 'must', area: 5 }] },
  ] as unknown as Op[]);
  passes(made(recipe));
  const { runs } = bandOf(recipe, 'sash'), on = runs.find((r) => r.on === 0)!;
  // On a ball the straightest line is a great circle, here of radius 20 and half the thickness, and the way past it.
  const far = (p: readonly number[]): number => Math.hypot(...p), r = far(on.at(0.5).point), turn = Math.acos(on.at(0).point.reduce((s, x, k) => s + x * on.at(1).point[k], 0) / (far(on.at(0).point) * far(on.at(1).point)));
  assert.ok(Math.abs(r - 20.412) < 0.03, `${r}`);
  assert.ok(on.at(0.5).point[2] > 15, 'it runs over the ball, as its side says');
  assert.ok(Math.abs(on.length - r * turn) < 0.01 * on.length, `${on.length} and ${r * turn}`);
});

test('a turn that is too sudden is refused with the free length that would do, and that length does', () => {
  const tight = [{ op: 'set', path: 'parts.ribbon.length', value: null }, { op: 'set', path: 'parts.ribbon.material.stretch', value: 0.0005 }], { ok, issues } = buildRecipe(ribbon(...tight));
  assert.ok(!ok);
  assert.equal(issues[0].code, 'turns-too-suddenly');
  const { free, needed } = issues[0].numbers!, [first] = bandOf(ribbon(), 'ribbon').runs, way = first.at(0).way;
  assert.ok(needed > free && Math.abs(first.length - free) < 1e-6);
  // Room for the first turn: its end moves back along the stretch. The next one is then what is named.
  const next = buildRecipe(ribbon(...tight, { op: 'set', path: 'parts.ribbon.from', value: way.map((x) => -x * (needed - free)) })).issues[0];
  assert.match(issues[0].message, /free stretch 0/);
  assert.match(next.message, /free stretch 1/);
});

const roller = { type: 'tube', base: { position: [0, -30, 0], direction: [0, 1, 0] }, length: 60, radius: 8 };
const strap = (more: object, others: object = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 4000 }, parts: { a: roller, ...others, cord: { type: 'band', free: true, width: 8, thickness: 0.8, over: [{ part: 'a' }], ...more } } }) as unknown as Recipe;
const R = 8 + 0.4 + 0.012, longOf = (r: Recipe): number => bandOf(r, 'cord').runs.reduce((s, q) => s + q.length, 0), codeOf = (r: Recipe): string => planRecipe(r).issues[0].code;

test('a strap hangs over a tube however low its ends are, and wherever along the tube it is', () => {
  for (const [x, z, y] of [[50, -10, 0], [50, -20, 0], [50, -60, 0], [9, -60, 0], [50, -5, 25]]) {
    const d = Math.hypot(x, z), length = 2 * Math.sqrt(d * d - R * R) + 2 * R * (Math.atan2(x, z) - Math.acos(R / d));
    assert.ok(Math.abs(longOf(strap({ from: [-x, y, z], to: [x, y, z] })) - length) < 1e-3, `${x} ${z} ${y}`);
  }
  const far = strap({ from: [-50, 450, -5], to: [50, 450, -5] }, { a: { ...roller, base: { position: [0, -500, 0], direction: [0, 1, 0] }, length: 1000 } });
  assert.ok(Math.abs(longOf(far) - 103.5871) < 1e-3);
  passes(made(strap({ from: [-9, 0, -60], to: [9, 0, -60] })));
});

test('on the other side than asked for, or with a side that cannot be told, it is refused', () => {
  const ball = { a: { type: 'solid', base: { position: [0, 0, -20] }, length: 40, sections: [2, 6, 15, 30, 50, 70, 85, 94, 98].map((a) => { const width = Number((40 * Math.sqrt(1 - (a / 50 - 1) ** 2)).toFixed(3)); return { at: a / 100, width, height: width }; }) } };
  assert.equal(codeOf(strap({ from: [-50, 8, -8], to: [50, 8, -8] }, ball)), 'slips-round');
  // The second tube stands square to the first one, and so to the width of the band.
  const post = { b: { type: 'tube', base: { position: [60, 0, -40] }, length: 80, radius: 6 } }, over = (more: object): Recipe => strap({ from: [-50, 0, -10], to: [110, -20, -10], over: [{ part: 'a' }, { part: 'b', side: 'left', ...more }] }, post);
  assert.equal(codeOf(over({})), 'side-unclear');
  const { runs } = bandOf(over({ past: [0, 1, 0] }), 'cord');
  assert.ok(runs[3].at(0.5).point[1] > 6 && Math.abs(runs[3].at(0.5).point[2]) < 10);
  passes(made(over({ past: [0, 1, 0] })));
  assert.equal(codeOf(strap({ from: [-50, 0, 0], to: [50, 0, 0], across: [1, 0, 0] })), 'end-outside-plane');
  assert.equal(codeOf(strap({ from: [-50, 0, -10], to: [50, 0, -10], over: [{ part: 'a' }, { part: 'a' }] })), 'route-blocked');
});

test('it winds round a post as often as it is told, and each way is the shortest of its kind', () => {
  const post = (around?: number): Recipe => applyOps(emptyRecipe(), [
    { op: 'add', part: 'post', spec: { type: 'tube', length: 80, radius: 8 } },
    { op: 'add', part: 'cord', spec: { type: 'band', free: true, from: [-50, -9, 20], to: [50, 9, 60], across: [0, 0, 1], width: 8, thickness: 0.8, over: [{ part: 'post', side: 'left', ...(around ? { around } : {}) }] } },
  ] as unknown as Op[]);
  const [once, wound, thrice] = [post(), post(400), post(1120)].map((r) => bandOf(r, 'cord').runs);
  // Rolled out flat the way round a post is a straight line.
  for (const [runs, times] of [[once, 0], [wound, 1], [thrice, 3]] as const) {
    for (let i = 0; i + 1 < runs.length; i++) assert.ok(Math.hypot(...runs[i].at(1).way.map((x, d) => x - runs[i + 1].at(0).way[d])) < 1e-6, `a corner after stretch ${i} with ${times} turns`);
    const a = Math.hypot(50, 9), free = 2 * Math.sqrt(a * a - R * R), turn = 2 * Math.asin(R / a) + 2 * Math.PI * times, length = runs.reduce((s, r) => s + r.length, 0);
    assert.ok(Math.abs(length - Math.hypot(free + R * turn, 40)) < 0.01, `${length} and ${Math.hypot(free + R * turn, 40)}`);
  }
  passes(made(post(400)));
});
