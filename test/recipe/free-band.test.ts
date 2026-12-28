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
    { op: 'add', part: 'sash', spec: { type: 'band', free: true, from: [-50, 3, -10], to: [50, -6, -12], width: 8, thickness: 0.8, over: [{ part: 'ball' }] } },
    { op: 'set', path: 'rules', value: [{ name: 'rests', a: 'sash', b: 'ball', is: 'must', area: 10 }] },
  ] as unknown as Op[]);
  passes(made(recipe));
  const { runs } = bandOf(recipe, 'sash'), on = runs.find((r) => r.on === 0)!;
  // On a ball the straightest line is a great circle, here of radius 20 and half the thickness, and the way past it.
  const far = (p: readonly number[]): number => Math.hypot(...p), r = far(on.at(0.5).point), turn = Math.acos(on.at(0).point.reduce((s, x, k) => s + x * on.at(1).point[k], 0) / (far(on.at(0).point) * far(on.at(1).point)));
  assert.ok(Math.abs(r - 20.412) < 0.03, `${r}`);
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

test('it winds round a post as often as it is told, and each way is the shortest of its kind', () => {
  const post = (around?: number): Recipe => applyOps(emptyRecipe(), [
    { op: 'add', part: 'post', spec: { type: 'tube', length: 80, radius: 8 } },
    { op: 'add', part: 'cord', spec: { type: 'band', free: true, from: [-50, -9, 20], to: [50, 9, 60], across: [0, 0, 1], width: 8, thickness: 0.8, over: [{ part: 'post', side: 'left', ...(around ? { around } : {}) }] } },
  ] as unknown as Op[]);
  const [once, wound] = [post(), post(400)].map((r) => bandOf(r, 'cord').runs), R = 8 + 0.4 + 0.012;
  // Rolled out flat the way round a post is a straight line.
  for (const [runs, times] of [[once, 0], [wound, 1]] as const) {
    const a = Math.hypot(50, 9), free = 2 * Math.sqrt(a * a - R * R), turn = 2 * Math.asin(R / a) + 2 * Math.PI * times, length = runs.reduce((s, r) => s + r.length, 0);
    assert.ok(Math.abs(length - Math.hypot(free + R * turn, 40)) < 0.01, `${length} and ${Math.hypot(free + R * turn, 40)}`);
  }
  passes(made(post(400)));
});
