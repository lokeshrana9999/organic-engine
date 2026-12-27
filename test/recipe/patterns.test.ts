// Relief as an effect: every pattern on every kind of part, where it may lie, how several go together, and what is said when it cannot
// be made or the mesh cannot show it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { DetailLayer } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { clipIssues } from '../../src/motion/clip.ts';
import { budgetOf, buildRecipe, emptyRecipe, expandParts, readRecipe, type Built, type PartSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>, more: Partial<Recipe> = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 12_000 }, ...more, parts: parts as Recipe['parts'] });
const built = (r: Recipe): Built => { const got = buildRecipe(r); assert.ok(got.ok, JSON.stringify(got.issues).slice(0, 800)); return got.ok; };
const judged = (r: Recipe): Built => { const b = built(r), report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped')).slice(0, 800)); return b; };
const refused = (r: Recipe): string => { const { ok, issues } = buildRecipe(r); assert.ok(!ok, 'it was built'); return issues.map((i) => i.message).join(' '); };

const RIBBON = { type: 'sheet', outline: 'smooth', length: 120, width: [[0.05, 20], [0.95, 20]], thickness: 1.2 };
const PIPE = { type: 'tube', length: 100, radius: 7 };
const CUSHION = { type: 'solid', length: 60, sections: [{ at: 0.5, width: 50, height: 24 }] };
const POST = { type: 'tube', length: 100, radius: 5 }, on = { part: 'post', at: 0.5 };
const raise = (more: Record<string, unknown>, amount = 0.3) => ({ do: 'relief', amount, ...more });
const layer = (b: Built, part = 'a'): DetailLayer => b.layers.find((l) => l.id === `${part}:effects`)!;

const PARTS: Record<string, Record<string, unknown>> = {
  sheet: { a: RIBBON }, tube: { a: PIPE }, solid: { a: CUSHION }, stem: { a: { type: 'stem', length: 80, radius: 5 } }, body: { a: { type: 'body', sections: [{ at: 0.5, width: 24, height: 20 }] } },
  leaf: { post: POST, a: { type: 'leaf', on, length: 50, width: 24 } }, 'resting-leaf': { post: POST, a: { type: 'resting-leaf', on } },
};
const MAKES = ['even', 'ribs', 'rings', 'waves', 'bumps', 'noise'];
for (const [type, parts] of Object.entries(PARTS)) test(`every pattern works on a ${type}`, () => {
  // On the thin ones both faces are sunk where the pattern goes below 0, so it has to be shallower there.
  for (const make of MAKES) judged(recipe({ ...parts, a: { ...parts.a as object, effects: { x: raise({ field: { make }, ...(make === 'even' ? { where: { along: [0.3, 0.7] } } : {}) }, type.includes('leaf') ? 0.15 : 0.3) } } }));
});
test('every pattern works on the petals of a flower, which get room for it', () => {
  for (const make of MAKES) {
    const b = judged(recipe({ a: { type: 'flower', on: { part: 'post', at: 1 }, rings: [{ count: 3 }], opening: 0.7, effects: { x: raise({ field: { make }, where: { face: 'back' } }, 0.15) } }, post: { type: 'stem', length: 40 } }, { detail: { vertices: 16_000 } }));
    assert.equal(b.layers.length, 3);
  }
});

test('a ribbon with ribs on one half of its back, a pipe with streaks in one stretch and a cushion with rings', () => {
  const b = judged(recipe({
    a: { ...RIBBON, effects: { ribs: raise({ field: { make: 'ribs', count: 12 }, where: { face: 'back', side: 'left' } }) } },
    pipe: { ...PIPE, base: { position: [50, 0, 0] }, effects: { bark: raise({ field: { make: 'noise', spacing: 4, stretch: 4 }, where: { along: [0.3, 0.7] } }, 0.6) } },
    cushion: { ...CUSHION, base: { position: [0, 60, 0] }, effects: { rings: raise({ field: { make: 'rings', count: 12 } }, 0.6) } },
  }, { detail: { vertices: 40_000 } })), h = layer(b).height, most = (chart: string, u: number): number => Math.max(...Array.from({ length: 41 }, (_, i) => Math.abs(h(chart, u + i / 100, 0.5).h)));
  assert.ok(most('back', 0.05) > 0.29);
  assert.equal(most('back', 0.55), 0);
  assert.equal(most('front', 0.05), 0);
  const bark = layer(b, 'pipe').height, streaks = (v: number): number => Math.max(...Array.from({ length: 40 }, (_, i) => Math.abs(bark('side', i / 40, v).h)));
  assert.ok(streaks(0.5) > 0.2 && streaks(0.2) === 0 && streaks(0.8) === 0);
});

test('relief effects add up, take the larger or replace what is below, by number and then by name', () => {
  const at = (effects: Record<string, unknown>): number => layer(built(recipe({ a: { ...RIBBON, effects } }, { detail: { vertices: 1000 } }))).height('front', 0.5, 0.5).h, near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-12, `${x} is not ${y}`);
  near(at({ a: raise({}), b: raise({}, 0.2) }), 0.5);
  near(at({ a: raise({}), b: raise({ mode: 'larger' }, 0.2) }), 0.3);
  near(at({ a: raise({}), b: raise({ mode: 'replace' }, 0.2) }), 0.2);
  near(at({ b: raise({ mode: 'replace' }, 0.2), a: raise({}) }), 0.2);
  near(at({ a: raise({ order: 1 }), b: raise({ mode: 'replace' }, 0.2) }), 0.5);
});

test('places along count from the surface of the parent, and a preset written out keeps its relief', () => {
  const effects = { rings: raise({ field: { make: 'rings', count: 5 }, where: { along: [0.4, 0.9] } }), dots: raise({ field: { make: 'bumps' }, order: 2, profile: [[0, 0], [1, 1]] }, 0.1), turn: { do: 'bend', amount: 20 } };
  const r = recipe({ post: { ...POST, radius: 12 }, a: { type: 'stem', on, angle: 90, length: 40, radius: 3, wander: 0, effects } }), one = built(r);
  const { ok } = expandParts(r, ['a']), other = built(recipe({ post: { ...POST, radius: 12 }, a: ok!.a as PartSpec }));
  // Fine rings behind a wide hidden start: the phase has to stay one that a recipe may hold.
  const fine = recipe({ post: { ...POST, radius: 30 }, a: { type: 'stem', on, angle: 90, length: 40, radius: 6, wander: 0, effects: { rings: raise({ field: { make: 'rings', spacing: 2 } }, 0.1), dots: raise({ field: { make: 'bumps', spacing: 4 } }, 0.1) } } });
  const wide = built(fine), again = built({ ...fine, parts: { ...fine.parts, a: expandParts(fine, ['a']).ok!.a as PartSpec } });
  for (const v of [0.7, 0.85, 0.95]) for (const u of [0.1, 0.6]) assert.ok(Math.abs(layer(wide).height('side', u, v).h - layer(again).height('side', u, v).h) < 1e-7, `${u}, ${v}`);
  for (const v of [0.35, 0.5, 0.6, 0.75, 0.9]) for (const u of [0, 0.3, 0.7]) assert.ok(Math.abs(layer(one).height('side', u, v).h - layer(other).height('side', u, v).h) < 1e-9, `${u}, ${v}`);
});

test('what does not fit is refused by part and effect', () => {
  const pipe = (e: Record<string, unknown>) => recipe({ a: { ...PIPE, effects: { x: e } } });
  assert.match(refused(pipe(raise({ field: { make: 'ribs', stretch: 3 } }))), /parts\.a\.effects\.x: field\.stretch means nothing for ribs/);
  assert.match(refused(pipe({ do: 'bend', amount: 5, field: { make: 'ribs' } })), /field is for relief, and this is a bend/);
  assert.match(refused(pipe(raise({}, 80))), /at most 50 mm/);
  assert.match(refused(recipe({ a: { ...RIBBON, effects: { deep: raise({ where: { along: [0.4, 0.6], softAcross: undefined, across: [-0.5, 0.5] } }, -0.7) } } })), /two faces of 'a' has nothing left of its 1\.200 mm .*'deep'/);
  const one = refused(recipe({ a: { ...RIBBON, effects: { accent: raise({ where: { face: 'front', along: [0, 0.3] } }, 0.2), deep: raise({ where: { face: 'back', along: [0.5, 0.9] } }, -1.3) } } }));
  assert.match(one, /sunk into 'a' has nothing left .*'deep'/);
  assert.match(refused(pipe(raise({ field: { make: 'rings', count: 3, spacing: 4 } }))), /both count and spacing/);
  assert.match(refused(pipe(raise({ where: { around: [0, 60], softAcross: 0.3 } }))), /Effect 'x': The soft edge/);
  assert.match(refused(recipe({ a: { ...PIPE, radius: 2, effects: { flat: raise({}, -0.1), deep: raise({ field: { make: 'waves', count: 4 } }, -2.5) } } })), /Relief of .* at side .*Effect 'deep' adds most there/);
});

test('a pattern finer than the mesh is reported with the part, the effect and a count that shows it', () => {
  const r = (vertices: number) => recipe({ a: { ...RIBBON, effects: { fine: raise({ field: { make: 'ribs', count: 16 } }, 0.1) } } }, { detail: { vertices } });
  const [note] = built(r(1500)).notes;
  assert.equal(note.code, 'pattern-too-fine');
  assert.match(note.message, /'a' \(effect 'fine'\)/);
  const enough = Number(/at least (\d+)/.exec(note.hint!)![1]);
  assert.ok(enough > 1500, note.hint);
  assert.deepEqual(built(r(enough)).notes, [], note.hint);
  // The older list says so too.
  assert.match(built(recipe({ a: { ...RIBBON, relief: [{ pattern: 'veins', height: 0.2, count: 60, side: 'back' }] } }, { detail: { vertices: 2000 } })).notes[0].message, /its veins/);
});

test('relief that the fade at a join swallows whole is reported', () => {
  const r = (vertices: number) => recipe({ post: { type: 'stem', length: 80, radius: 5 }, a: { type: 'leaf', on, length: 50, width: 20, effects: { fine: raise({ field: { make: 'ribs' } }, 0.2) } } }, { detail: { vertices } });
  const [note] = built(r(5000)).notes;
  assert.match(`${note?.code} ${note?.message}`, /pattern-too-fine .*'a' \(effect 'fine'\).*next to a join/);
  assert.deepEqual(built(r(Number(/at least (\d+)/.exec(note.hint!)![1]))).notes, []);
});

test('bumps stay bumps on a slim tube', () => {
  const h = layer(built(recipe({ a: { type: 'tube', length: 200, radius: 2.5, effects: { x: raise({ field: { make: 'bumps' } }) } } }))).height, around = (v: number) => Array.from({ length: 24 }, (_, i) => h('side', i / 24, v).h);
  assert.ok([0.3, 0.4, 0.5, 0.6].some((v) => Math.max(...around(v)) - Math.min(...around(v)) > 0.1));
});

test('one number as the profile of relief is its strength everywhere', () => {
  assert.ok(Math.abs(layer(built(recipe({ a: { ...RIBBON, effects: { x: raise({ profile: 0.5 }) } } }))).height('front', 0.5, 0.5).h - 0.15) < 1e-12);
});

test('an older kind keeps its count and limits, a recipe without one gets the defaults, and its own numbers win', () => {
  const budget = (more: Partial<Recipe>) => { const { ok } = readRecipe({ ...emptyRecipe(), ...more }), { vertices, limits } = budgetOf(ok!); return [vertices, limits.triangles, limits.bones, limits.textureSize]; };
  assert.deepEqual(budget({ kind: 'plant' }), [15_000, 30_000, 75, 2048]);
  assert.deepEqual(budget({ kind: 'creature' }), [25_000, 50_000, 75, 2048]);
  assert.deepEqual(budget({}), [15_000, 30_000, 75, 2048]);
  assert.deepEqual(budget({ kind: 'creature', detail: { vertices: 1000 } }), [1000, 2300, 75, 2048]);
  assert.deepEqual(budget({ detail: { vertices: 1000 }, limits: { triangles: 1500, bones: 10 } }), [1000, 1500, 10, 2048]);
  const made = built(recipe({ a: PIPE }, { finished: true, limits: { triangles: 5000 } })), caps = check(made.subject).items.find((i) => i.name === 'caps')!;
  assert.equal(caps.outcome, 'fail');
  assert.equal(caps.issues[0].limit, 5000);
});

test('front and back mean on the older list what upper and lower do', () => {
  for (const [now, before] of [['front', 'upper'], ['back', 'lower']]) {
    const mesh = (side: string) => built(recipe({ a: { ...RIBBON, relief: [{ pattern: 'veins', height: 0.2, side }, { pattern: 'bumps', height: 0.1, side }] } }, { detail: { vertices: 3000 } })).mesh.positions;
    assert.deepEqual(mesh(now), mesh(before));
  }
});

test('clips move what turns, whatever it is called, and never relief', () => {
  const design = recipe({ a: { ...PIPE, effects: { relief: { do: 'bend', amount: 10 }, bend: raise({}) } } }), clip = (effect: string) => ({ id: 'c', label: 'c', seconds: 1, loop: false, drives: [{ path: `parts.a.effects.${effect}.amount`, plus: [[0, 0], [1, 0.1]] as [number, number][] }] });
  assert.deepEqual(clipIssues(design, [clip('relief')]), []);
  assert.match(clipIssues(design, [clip('bend')])[0].message, /cannot move smoothly/);
});

test('the worked examples are valid', () => {
  for (const name of ['vase', 'limbed-body']) judged(applyOps({ ...emptyRecipe() }, EXAMPLES[name].ops as unknown as Op[]));
  // Built for real by the tests of the presets it uses.
  assert.ok(readRecipe(applyOps(emptyRecipe(), EXAMPLES.plant.ops as unknown as Op[])).ok);
});
