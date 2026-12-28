// Irregular detail: uneven lines, directions that change, noise in layers, and detail kept to places or clear of what rests on something.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier, DetailLayer, Issue, Mesh } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { applyRelief } from '../../src/mesh/index.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { reliefsOf } from '../../src/recipe/effects.ts';
import { layerOfEffects } from '../../src/recipe/surface.ts';

type Spec = Record<string, unknown>;
const recipe = (a: Spec, more: Spec = {}, vertices = 4000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: { a }, ...more }) as unknown as Recipe;
const sheet = (effects: Spec, more: Spec = {}): Spec => ({ type: 'sheet', base: { position: [0, 0, 0] }, length: 60, width: [[0.05, 40], [0.95, 40]], thickness: 1.5, effects, ...more });
const tube = (effects: Spec, more: Spec = {}): Spec => ({ type: 'tube', base: { position: [0, 0, 0] }, length: 60, radius: 10, effects, ...more });
const refused = (r: Recipe): Issue => { const { ok, issues } = planRecipe(r); assert.ok(!ok, 'not refused'); return issues[0]; };
const built = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues).slice(0, 1500)); return ok; };
const passes = (b: Built, what: string): void => { const report = check(b.subject); assert.equal(report.valid, true, what + JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')).slice(0, 2000)); };
/** The relief of part a as its recipe describes it, with the shape under it. */
const detail = (r: Recipe): { layer: DetailLayer; on: Carrier } => {
  const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues).slice(0, 1500));
  const on = ok.carriers.get('a')!, p = ok.recipe.parts.find((q) => q.name === 'a')!;
  return { on, layer: layerOfEffects(on.rest!, reliefsOf(p.f.effects), { seed: r.seed, networks: p.f.networks }, on)! };
};
const relief = (field: Spec, more: Spec = {}): Spec => ({ d: { do: 'relief', amount: 0.6, field, ...more } });
const same = (a: Mesh, b: Mesh): void => { for (const k of ['positions', 'indices', 'relief', 'uv'] as const) assert.deepEqual(a[k], b[k], k); };

test('uneven lines keep their order, and every pattern has exact slopes and closes around a tube', () => {
  const turning = [[0, 90], [1, 45]], fields: [string, Spec][] = [
    ...['ribs', 'rings', 'waves', 'bumps'].map((make): [string, Spec] => [make, { make, spacing: 6, uneven: 1 }]),
    ['turning ribs', { make: 'ribs', spacing: 6, uneven: 0.5, direction: turning }], ['turning noise', { make: 'noise', spacing: 6, stretch: 3, direction: [[0, 0], [1, 60]] }], ['layers', { make: 'noise', spacing: 14, layers: { count: 3 } }],
  ];
  for (const [what, field] of fields) for (const part of [sheet, tube]) {
    const { layer, on } = detail(recipe(part(relief(field)))), { id } = on.charts[0], h = 1e-6;
    let most = 0;
    for (const u of [0.13, 0.37, 0.52, 0.81]) for (let v = 0.2; v < 0.8; v += 0.0531) {
      const { h: height, slope } = layer.height(id, u, v), by = [(layer.height(id, u + h, v).h - layer.height(id, u - h, v).h) / (2 * h), (layer.height(id, u, v + h).h - layer.height(id, u, v - h).h) / (2 * h)];
      most = Math.max(most, Math.abs(height));
      for (const k of [0, 1]) assert.ok(Math.abs(by[k] - slope[k]) < 1e-3 * (1 + Math.abs(slope[k])), `${what} ${by[k]} ${slope[k]}`);
      if (part === tube) assert.ok(Math.abs(layer.height(id, 0, v).h - layer.height(id, 1, v).h) < 1e-9, `${what} closes`);
    }
    assert.ok(most > 0.1 && most <= 0.6 + 1e-9, `${what} ${most}`);
  }
  // Crests of rings: as many as without, one in each stretch, and not evenly far apart.
  const crests = (uneven: number): number[] => { const { layer, on } = detail(recipe(tube(relief({ make: 'rings', spacing: 6, uneven })))), at = (v: number): number => layer.height(on.charts[0].id, 0.3, v).h, out: number[] = []; for (let v = 0.1; v < 0.9; v += 1e-4) if (at(v) > at(v - 1e-4) && at(v) >= at(v + 1e-4) && at(v) > 0.59) out.push(v); return out; };
  const even = crests(0), odd = crests(1), gaps = odd.slice(1).map((x, i) => (x - odd[i]) / (even[1] - even[0]));
  assert.ok(Math.abs(odd.length - even.length) <= 1 && Math.min(...gaps) > 0.45 && Math.max(...gaps) < 1.55 && Math.max(...gaps) - Math.min(...gaps) > 0.3, String(gaps));
});

test('a mark on the seam of a sleeve is the same on both sides of it as anywhere else, and one laid on twice beside it is refused', () => {
  const sleeve = (effects: Spec, more: Spec = {}): Spec => tube(effects, { hollow: { open: 'both', wall: 2 }, ...more });
  const mark = (at: number): Recipe => recipe(sleeve({ d: { do: 'relief', amount: 0.8, where: { around: [at - 30, at + 30], along: [0.35, 0.65], soft: 0.05, softAcross: 0.03 } } }), {}, 8000), stamp = (at: number): Recipe => recipe(sleeve({ d: { do: 'relief', amount: 0.8, field: { make: 'network', of: 'mark' } } }, { networks: { mark: { make: 'stamps', points: [[0.5, at]], width: 9, shape: 'ring' } } }), {}, 8000);
  for (const make of [mark, stamp]) {
    const { layer } = detail(make(0)), other = detail(make(90)).layer;
    let most = 0;
    for (let v = 0.3; v < 0.7; v += 0.01) {
      assert.equal(layer.height('side', 0, v).h, layer.height('side', 1, v).h);
      for (const u of [0, 0.02, 0.05, 0.08, 0.95, 0.98]) { const h = layer.height('side', u, v).h; most = Math.max(most, h); assert.ok(Math.abs(h - other.height('side', (u + 0.25) % 1, v).h) < 1e-9, `${u} ${v}`); }
    }
    assert.ok(most > 0.7, String(most));
    passes(built(make(0)), 'mark ');
  }
  const { layer, on } = detail(mark(0)), bare = built(recipe(sleeve({}), {}, 8000)).subject.mesh, twice: DetailLayer = { ...layer, bound: (r) => 2 * layer.bound(r), height: (chart, u, v) => { const { h, slope } = layer.height(chart, u, v), k = chart === 'side' && u < 0.03 ? 2 : 1; return { h: k * h, slope: [k * slope[0], k * slope[1]] }; } };
  assert.equal(applyRelief(bare, layer, on).status, 'ok');
  const got = applyRelief(bare, twice, on);
  assert.ok(got.status !== 'ok' && got.issues[0].code === 'relief-seam-jump', JSON.stringify(got.issues).slice(0, 300));
});

test('detail is only in its place, not in those it is kept off, and stays below the least gap beside a clear one', () => {
  const noise = { make: 'noise', spacing: 6 }, places = { q: { part: 'a', along: [0.4, 0.6], around: [-45, 45] }, far: { part: 'a', along: [0.8, 1] } }, at = (r: Recipe) => {
    const { layer, on } = detail(r);
    // By the share of the length, which the rounded ends of a tube are part of.
    return (u: number, along: number): number => { let [a, b] = [0, 1]; for (let i = 0; i < 50; i++) { const v = (a + b) / 2; if (on.rest!.at('side', u, v).along[0] < along) a = v; else b = v; } return Math.abs(layer.height('side', u, a).h); };
  };
  const most = (h: (u: number, v: number) => number, us: number[], [from, to]: [number, number]): number => { let x = 0; for (const u of us) for (let v = from; v <= to; v += 0.002) x = Math.max(x, h(u, v)); return x; };
  const only = at(recipe(tube(relief(noise, { where: { place: 'q' } })), { places })), off = at(recipe(tube(relief(noise, { where: { except: ['q'] } })), { places }));
  assert.ok(most(only, [0.02, 0.98], [0.4, 0.6]) > 0.1 && most(only, [0.3, 0.5], [0, 1]) === 0 && most(only, [0], [0, 0.399]) === 0);
  assert.ok(most(off, [0, 0.05, 0.12, 0.9], [0.4, 0.6]) < 1e-12 && most(off, [0.5], [0.2, 0.8]) > 0.2 && most(off, [0], [0.1, 0.25]) > 0.1);
  const other = { type: 'solid', base: { position: [0, 40, 0] }, length: 5, sections: [{ at: 0.5, width: 5, height: 5 }] }, given = { parts: { a: tube(relief({ make: 'even' }, { amount: 2, clear: 3 })), b: other }, places };
  const clear = at(recipe({}, { ...given, rules: [{ name: 'r', a: 'q', b: 'b', is: 'may' }, { name: 'n', a: 'far', b: 'b', is: 'never', gap: 1 }] })), long = detail(recipe(tube(relief(noise)))).on.rest!.length, mm = (x: number): number => 0.6 + x / long;
  assert.ok(clear(0, 0.5) < 1e-12 && clear(0, mm(-0.01)) < 1e-12 && clear(0, mm(1.5)) > 0.2 && most(clear, [0], [0.6, mm(2.99)]) <= 0.9 + 1e-9 && Math.abs(clear(0, mm(6.01)) - 2) < 1e-9);
  assert.equal(refused(recipe(tube(relief(noise, { clear: 3 })), { places })).code, 'nothing-to-clear');
  assert.equal(refused(recipe(tube(relief(noise, { where: { place: 'x' } })), { places })).code, 'unknown-place');
  assert.equal(refused(recipe(tube(relief({ make: 'rings', direction: [[0, 0], [1, 45]] })))).code, 'bad-direction');
});

test('detail in a seal makes it leak, and kept clear of it the seal holds', () => {
  const lid = (effects: Spec): Recipe => recipe({}, {
    parts: { cup: { type: 'tube', base: { position: [0, 0, 0], direction: [0, 0, 1] }, length: 20, radius: 12, hollow: { wall: 2 } }, lid: { type: 'sheet', base: { position: [-20, 0, 21.99], direction: [1, 0, 0], facing: [0, 0, -1] }, length: 40, width: [[0.05, 40], [0.95, 40]], thickness: 2, effects } },
    places: { rim: { part: 'cup', along: [0.9, 1] }, under: { part: 'lid', face: 'front', along: [0.15, 0.85], across: [-0.7, 0.7] } }, rules: [{ name: 'on', a: 'rim', b: 'under', is: 'must', facing: 30 }], seals: { shut: { rule: 'on', from: [0, 0, 10], to: [0, 0, 40] } },
  }, 8000), wrinkles = { make: 'noise', spacing: 10, layers: { count: 2 } };
  const leaks = check(built(lid({ w: { do: 'relief', amount: 0.3, field: wrinkles } })).subject), holds = built(lid({ w: { do: 'relief', amount: 0.3, field: wrinkles, clear: 3 } }));
  assert.ok(!leaks.valid && leaks.seals?.[0].state === 'leaks', JSON.stringify(leaks.seals).slice(0, 300));
  passes(holds, 'clear ');
  assert.ok(holds.subject.mesh.relief.some((h) => Math.abs(h) > 0.1));
});

test('another seed and back gives the same bytes, and bent or finer the same height at the same address', () => {
  const make = (more: Spec = {}, turn: Spec = {}, vertices = 4000): Recipe => recipe(tube({ ...relief({ make: 'noise', spacing: 8, layers: { count: 2 }, ...more }), ...turn }), {}, vertices);
  const first = built(make({ seed: 7 })).subject.mesh, other = built(make({ seed: 8 })).subject.mesh;
  same(first, built(make({ seed: 7 })).subject.mesh);
  assert.ok(first.relief.some((h, i) => Math.abs(h - other.relief[i]) > 0.05));
  const { layer } = detail(make({ seed: 7 }));
  for (const mesh of [built(make({ seed: 7 }, { turn: { do: 'bend', amount: 70 } })).subject.mesh, built(make({ seed: 7 }, {}, 9000)).subject.mesh]) for (let i = 0; i < mesh.pointId.length; i += 7) if (mesh.uv[2 * i + 1] > 0.1 && mesh.uv[2 * i + 1] < 0.9) assert.ok(Math.abs(mesh.relief[i] - layer.height('side', mesh.uv[2 * i], mesh.uv[2 * i + 1]).h) < 1e-9);
});

test('the worked example, a pad with wrinkles clamped between two plates, is valid and says what it needs', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.wrinkled.ops as Op[]), needs = needsOf(r);
  assert.ok(needs.includes('uneven-detail') && needs.includes('relief-on-soft'), String(needs));
  const b = built(r); passes(b, 'pad ');
  assert.ok(b.subject.mesh.relief.some((h) => Math.abs(h) > 0.2));
});
