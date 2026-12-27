// Presets as general parts: what they come to can be written down, and written down it builds the same shape.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier } from '../../src/contract/types.ts';
import { dist } from '../../src/math/vec.ts';
import { buildRecipe, emptyRecipe, expandParts, planRecipe, type PartSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>): Recipe => ({ ...emptyRecipe(), seed: 7, look: 0.7, detail: { edge: 2 }, parts: parts as Recipe['parts'] });
const plan = (r: Recipe) => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const expanded = (r: Recipe, name: string): Recipe => { const { ok, issues } = expandParts(r, [name]); assert.ok(ok, JSON.stringify(issues)); assert.equal(typeof ok[name], 'object'); return { ...r, parts: { ...r.parts, [name]: ok[name] as PartSpec } }; };
const EFFECTS = { knee: { do: 'bend', amount: 40, where: { along: [0.3, 0.7] } }, late: { do: 'sway', amount: 20, where: { along: [0, 0.6], soft: 0.3 } }, spin: { do: 'twist', amount: 50, profile: [[0, 0], [1, 1]] } };

const ALONE: Record<string, Record<string, unknown>> = {
  'a stem': { type: 'stem', length: 70, radius: [[0, 4], [1, 2]], bend: 40, sway: 10, wander: 0.05, oval: 0.8, relief: [{ pattern: 'ribs', height: 0.3, count: 6 }] },
  'a stem with joints, set off at a slant': { type: 'stem', base: { position: [3, 4, 5], direction: [1, 2, 3] }, length: 60, radius: 2, joints: [{ at: 0.5, bend: 50 }] },
  'a stem with effects': { type: 'stem', base: { position: [0, 0, 0], direction: [0.3, 0, 1] }, length: 80, radius: 3, bend: 20, effects: EFFECTS },
  'a body': { type: 'body', base: { position: [0, 0, 20], direction: [1, 0, 0.2] }, length: 50, sections: [{ at: 0.3, width: 20, height: 26 }, { at: 0.7, width: 24, height: 16 }] },
  'a body along points, with effects': { type: 'body', base: { position: [0, 0, 20], direction: [0, 1, 0] }, points: [[0, 0, 0], [5, 0, 30], [0, 0, 60]], up: [0, 0, 1], sections: [{ at: 0.5, width: 20, height: 16 }], effects: EFFECTS },
};
for (const [name, part] of Object.entries(ALONE)) test(`${name} that stands alone gives the same mesh when written as a general part`, () => {
  const before = recipe({ a: part }), after = expanded(before, 'a'), [p, q] = [before, after].map((r) => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; });
  assert.ok(['tube', 'solid'].includes(after.parts.a.type));
  assert.deepEqual(q.subject.mesh.positions, p.subject.mesh.positions);
  assert.deepEqual(q.subject.mesh.indices, p.subject.mesh.indices);
});

test('one that grows on another part gives the same shape to 1e-6 mm, and the same relief', () => {
  const trunk = { type: 'stem', length: 120, radius: [[0, 7], [1, 4]], bend: 25 };
  const parts: Record<string, Record<string, unknown>> = {
    branch: { type: 'stem', on: { part: 'trunk', at: 0.4, around: 70 }, angle: 60, length: 50, radius: 2, bend: 20, wander: 0, joints: [{ at: 0.5, sway: 30, soft: 0.4 }] },
    bent: { type: 'stem', on: { part: 'trunk', at: 0.5, around: 200 }, angle: 70, length: 50, radius: 2, effects: EFFECTS },
    free: { type: 'stem', on: { part: 'trunk', at: 0.6, around: 20 }, points: [[0, 0, 0], [30, 5, 10], [50, 0, 40]], radius: 2, effects: EFFECTS },
    leaf: { type: 'leaf', on: { part: 'trunk', at: 0.7, around: 120, blend: 0.5 }, length: 45, width: 16, twist: 20, roll: 15, relief: [{ pattern: 'veins', height: 0.3, count: 5 }] },
    curled: { type: 'leaf', on: { part: 'trunk', at: 0.8, around: 300 }, effects: { tip: { do: 'bend', amount: -90, where: { along: [0.7, 1] } }, edge: { do: 'curl', amount: 40, where: { side: 'left' } }, ...EFFECTS } },
    knob: { type: 'body', on: { part: 'trunk', at: 0.3, around: 250 }, angle: 80, length: 24, sections: [{ at: 0.6, width: 9, height: 9 }] },
    head: { type: 'body', on: { part: 'trunk', at: 1 }, angle: 20, length: 30, up: [1, 0, 0], sections: [{ at: 0.5, width: 20, height: 24 }], effects: { nod: { do: 'bend', amount: 30 } } },
  };
  const whole = recipe({ trunk, ...parts }), before = plan(whole), { ok: all } = expandParts(whole, Object.keys(parts)), after = plan({ ...whole, parts: { trunk, ...all } as Recipe['parts'] });
  const spots = (c: Carrier) => c.charts.flatMap(({ id }) => Array.from({ length: 60 }, (_, i) => c.evaluate(id, ((i * 7) % 60) / 59, i / 59).point));
  for (const name of Object.keys(parts)) {
    const a = spots(before.carriers.get(name)!), b = spots(after.carriers.get(name)!), far = Math.max(...a.map((p, i) => dist(p, b[i])));
    assert.ok(far < 1e-6, `${name}: ${far}`);
    assert.ok(Math.abs(before.shapes.get(name)!.stalk - after.shapes.get(name)!.stalk) < 1e-12 && Math.abs(before.shapes.get(name)!.root - after.shapes.get(name)!.root) < 1e-9, name);
  }
});

test('an effect on a preset does there what it does on a general part, and the rest of the preset stays', () => {
  const post = { type: 'stem', length: 80, radius: 4 }, leaf = { type: 'leaf', on: { part: 'post', at: 0.5 }, length: 50, droop: 0 }, tip = { do: 'bend', amount: 80, where: { along: [0.6, 1] } };
  const [plain, bent] = [leaf, { ...leaf, effects: { tip } }].map((l) => plan(recipe({ post, l })).carriers.get('l')!);
  const at = (c: Carrier, v: number) => c.evaluate('front', 0.5, v);
  assert.ok(dist(at(plain, 0.55).point, at(bent, 0.55).point) < 1e-6);
  const [p, q] = [at(plain, 1).normal, at(bent, 1).normal];
  assert.ok(Math.abs(Math.acos(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) * 180 / Math.PI - 80) < 0.1);
});

test('colour, relief and blend are those of the recipe asked about, also when its shape is known already', () => {
  const post = { type: 'stem', length: 80, radius: 4 }, twig = { type: 'stem', on: { part: 'post', at: 0.5 }, length: 30, colour: '#112233' }, of = (t: Record<string, unknown>) => expandParts(recipe({ post, twig: t }), ['twig']).ok!.twig as any;
  assert.equal(of(twig).colour, '#112233');
  const relief = [{ pattern: 'ribs', height: 0.2, count: 6 }], late = of({ ...twig, on: { ...twig.on, blend: 0.4 }, colour: '#ff0000', relief });
  assert.deepEqual([late.colour, late.on.blend, late.relief], ['#ff0000', 0.4, relief]);
});

test('each end of a stretch may fade over a length of its own, on every part and on a parent', () => {
  const post = { type: 'stem', length: 100, radius: 6 }, k = (softEnd: number, along = [0.3, 0.7]) => ({ effects: { k: { do: 'bend', amount: 30, where: { along, soft: 0.1, softEnd } } } }), on = { part: 'post', at: 0.5 };
  const parts = { a: { type: 'stem', on }, b: { type: 'leaf', on }, c: { type: 'tube', on, radius: 2 }, d: { type: 'sheet', on, width: [[0.5, 12]] }, e: { type: 'body', on, sections: [{ at: 0.5, width: 8, height: 8 }] } };
  for (const [name, part] of Object.entries(parts)) {
    plan(recipe({ post, [name]: { ...part, ...k(0.2) } }));
    plan(recipe({ post, [name]: { ...part, ...k(0.2, [0, 0.6]) } }));
    assert.match(planRecipe(recipe({ post, [name]: { ...part, ...k(0.35) } })).issues[0].message, /'k'.*0\.45 of the length, and at most 0\.4 fits/);
  }
  assert.match(planRecipe(recipe({ a: { type: 'tube', effects: { k: { do: 'bend', amount: 3, where: { along: [0.3, 0.7], softEnd: 0.1 } } } } })).issues[0].message, /softEnd/);
});

test('an effect counts from the surface on every part that grows on another', () => {
  const post = { type: 'stem', length: 120, radius: 15, wander: 0 }, on = { part: 'post', at: 0.5 }, effects = { k: { do: 'bend', amount: 60, where: { along: [0, 0.4] } } }, sections = [{ at: 0.5, width: 8, height: 8 }];
  // A quarter of a millimetre after it comes out it still runs straight out of the parent, along +X.
  for (const part of [{ type: 'stem', radius: 2, wander: 0 }, { type: 'body', sections }, { type: 'solid', sections }, { type: 'tube', radius: 2 }]) {
    const c = plan(recipe({ post, a: { ...part, on, angle: 90, length: 40, effects } })).carriers.get('a')!, mid = (v: number) => [0, 0.5].map((u) => c.evaluate('side', u, v).point).reduce((p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2] as const);
    let v = 0; while (mid(v)[0] < 15.25) v += 0.001;
    assert.ok(Math.abs(mid(v)[2] - mid(0.01)[2]) < 0.05, `${part.type}: ${mid(v)}`);
  }
});

test('what has no general form says so', () => {
  const { ok } = expandParts(recipe({ post: { type: 'tube' }, f: { type: 'flower', on: { part: 'post', at: 1 } } }), ['post', 'f']);
  assert.match(ok!.post as string, /already/);
  assert.match(ok!.f as string, /flower/);
});
