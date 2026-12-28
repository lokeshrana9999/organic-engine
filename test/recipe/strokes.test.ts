// Brush strokes: they move only the material under them, stay in the recipe, and never run into a neighbour unasked.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier, Issue } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { Studio } from '../../src/engine/studio.ts';
import { dist } from '../../src/math/vec.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { Project, recipeHash } from '../../src/store/index.ts';

const root = mkdtempSync(join(tmpdir(), 'organic-strokes-')), studio = new Studio();
after(async () => { await studio.close(); rmSync(root, { recursive: true, force: true }); });
const recipe = (parts: Record<string, unknown>, vertices = 4000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts }) as unknown as Recipe;
const sheet = (z: number, more: object = {}): object => ({ type: 'sheet', base: { position: [-30, 0, z], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 60, width: [[0.05, 40], [0.95, 40]], thickness: 0.8, ...more });
const tube = (more: object = {}): object => ({ type: 'tube', base: { position: [0, 0, 0], direction: [1, 0, 0] }, length: 60, radius: 10, ...more });
const shape = (r: Recipe, name = 'a'): Carrier => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok.carriers.get(name)!; };
const refused = (r: Recipe): Issue => { const { ok, issues } = planRecipe(r); assert.ok(!ok, 'not refused'); return issues[0]; };
const built = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const passes = (b: Built): void => { const report = check(b.subject); assert.equal(report.valid, true, JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')).slice(0, 2000)); };
/** Everything the mesh holds of one part, in its order. */
const meshOf = ({ mesh: m }: Built, name: string): string => {
  const part = m.parts.findIndex((p) => p.name === name), own = [...m.vertexPart.keys()].filter((v) => m.vertexPart[v] === part), at = new Map(own.map((v, i) => [v, i])), rows: number[][] = own.map((v) => [...m.positions.slice(3 * v, 3 * v + 3), ...m.surfaceNormals.slice(3 * v, 3 * v + 3), m.uv[2 * v], m.uv[2 * v + 1]]), faces: number[] = [];
  for (let t = 0; t < m.trianglePart.length; t++) if (m.trianglePart[t] === part) for (let k = 0; k < 3; k++) faces.push(at.get(m.indices[3 * t + k])!);
  return JSON.stringify([rows, faces]);
};
const grid = (c: Carrier, each: (chart: string, u: number, v: number) => void): void => { for (const { id } of c.charts) for (let i = 0; i <= 30; i++) for (let j = 0; j <= 30; j++) each(id, i / 30, j / 30); };

test('a stroke on one of two sheets 0.2 mm apart leaves the other exactly as it is', () => {
  const before = recipe({ low: sheet(0), high: sheet(1) }), after = applyOps(before, [{ op: 'set', path: 'parts.high.strokes.lift', value: { brush: 'pull', path: [[0.5, 0]], radius: 5, amount: 2 } }]);
  assert.deepEqual(after.parts.low, before.parts.low);
  const [a, b] = [before, after].map(built);
  assert.equal(meshOf(b, 'low'), meshOf(a, 'low'));
  const note = b.notes.find((n) => n.code === 'finer-for-strokes')!;
  assert.ok(note.observed! > 0 && b.vertices === a.vertices + note.observed!, `${a.vertices} ${b.vertices} ${note.message}`);
  passes(a); passes(b);
});

test('a layer of the same sheet that is folded over the place does not move at all', () => {
  const plain = { effects: { over: { do: 'fold', amount: 180, at: 0.5, radius: 0.1 } }, length: 120 }, stroke = { brush: 'inflate', path: [[0.25, 0]], radius: 5, amount: 1.5, face: 'back' };
  const a = shape(recipe({ a: sheet(0, plain) })), b = shape(recipe({ a: sheet(0, { ...plain, strokes: { lift: stroke } }) }));
  let near = Infinity, most = 0;
  const top = a.evaluate('front', 0.5, 0.25).point;
  grid(a, (chart, u, v) => {
    const p = a.evaluate(chart, u, v).point, far = dist(p, b.evaluate(chart, u, v).point);
    if (chart !== 'rim' && v > 0.5) { near = Math.min(near, dist(p, top)); assert.equal(far, 0, `${chart} ${u} ${v}`); } else most = Math.max(most, far);
  });
  assert.ok(near < 2.5, `the other layer lies ${near} mm away`);
  assert.ok(most > 1 && most <= 1.5 + 1e-9, String(most));
  passes(built(recipe({ a: sheet(0, { ...plain, strokes: { lift: stroke } }) })));
});

test('every brush goes as far as it says, on a sheet, a tube, a hollow one and a solid, and its slopes are exact', () => {
  const ball = { type: 'solid', base: { position: [0, 0, 0], direction: [1, 0, 0] }, length: 30, sections: [{ at: 0.5, width: 30, height: 30 }] };
  for (const [name, make, place] of [['sheet', (m: object) => sheet(0, m), [0.5, 5]], ['tube', tube, [0.5, 120]], ['hollow', (m: object) => tube({ hollow: { open: 'both', inside: { radius: 8 } }, ...m }), [0.5, 120]], ['solid', (m: object) => ({ ...ball, ...m }), [0.1, 200]]] as const) {
    const plain = shape(recipe({ a: make({}) }));
    for (const [brush, how] of [['push', { amount: 1 }], ['pull', { amount: 1 }], ['inflate', { amount: 1 }], ['grab', { shift: [0.6, 0, 0.8] }]] as const) {
      const c = shape(recipe({ a: make({ strokes: { s: { brush, path: [place], radius: 6, ...how } } }) }));
      let most = 0, slope = 0;
      grid(c, (chart, u, v) => { most = Math.max(most, dist(c.evaluate(chart, u, v).point, plain.evaluate(chart, u, v).point)); });
      for (let i = 0; i < 200; i++) {
        const { id } = c.charts[0], u = 0.01 + 0.98 * ((i * 0.618034) % 1), v = 0.01 + 0.98 * ((i * 0.754878) % 1), h = 1e-5, s = c.evaluate(id, u, v);
        for (const [d, p, q] of [[s.du, c.evaluate(id, u + h, v), c.evaluate(id, u - h, v)], [s.dv, c.evaluate(id, u, v + h), c.evaluate(id, u, v - h)]] as const) slope = Math.max(slope, ...[0, 1, 2].map((k) => Math.abs((p.point[k] - q.point[k]) / (2 * h) - d[k])));
      }
      assert.ok(most > 0.75 && most <= 1 + 1e-6, `${name} ${brush} ${most}`);
      assert.ok(slope < 1e-3, `${name} ${brush} slope ${slope}`);
    }
    passes(built(recipe({ a: make({ strokes: { s: { brush: 'push', path: [place], radius: 6, amount: 1.5 } } }) })));
  }
});

test('smooth evens out what is under it, layers go on in their order, and one that is off is not there', () => {
  const bump = { brush: 'pull', path: [[0.5, 0]], radius: 6, amount: 2 }, even = { brush: 'smooth', path: [[0.5, 0]], radius: 8, amount: 1 }, height = (more: object): number => shape(recipe({ a: sheet(0, more) })).evaluate('front', 0.5, 0.5).point[2] - 0.4;
  assert.ok(Math.abs(height({ strokes: { bump } }) - 2) < 1e-9);
  const evened = height({ strokes: { bump, even } });
  assert.ok(evened > 0.2 && evened < 1.6, String(evened));
  const layers = { up: { order: 2 }, first: { order: 1 } };
  assert.ok(Math.abs(height({ layers, strokes: { bump: { ...bump, layer: 'up' }, even: { ...even, layer: 'first' } } }) - 2) < 1e-9, 'what comes later stays as it is');
  assert.ok(Math.abs(height({ layers: { up: { strength: 0.5 } }, strokes: { bump: { ...bump, layer: 'up' } } }) - 1) < 1e-9);
  const waves = { effects: { w: { do: 'displace', amount: 1, field: { make: 'waves', count: 12 } } } }, rough = (more: object): number => { const c = shape(recipe({ a: sheet(0, { ...waves, ...more }) })), z = Array.from({ length: 41 }, (_, i) => c.evaluate('front', 0.5, 0.45 + i / 400).point[2]); return Math.max(...z) - Math.min(...z); };
  assert.ok(rough({ strokes: { even } }) < 0.7 * rough({}), `${rough({ strokes: { even } })} of ${rough({})}`);
  const off = built(recipe({ a: sheet(0, { layers: { up: { on: false } }, strokes: { bump: { ...bump, layer: 'up' } } }) }));
  assert.equal(meshOf(off, 'a'), meshOf(built(recipe({ a: sheet(0) })), 'a'));
});

test('a stroke into the neighbour is refused with the amount that fits, unless it is to be kept', async () => {
  const p = Project.create(join(root, 'near'), 'near'), ops = (amount: number): Op[] => [{ op: 'set', path: 'parts.high.strokes.press', value: { brush: 'push', path: [[0.5, 0]], radius: 5, amount } }];
  const start = await studio.apply(p, { base: p.state().head, ops: [{ op: 'set', path: 'detail.vertices', value: 4000 }, { op: 'add', part: 'low', spec: sheet(0) as never }, { op: 'add', part: 'high', spec: sheet(1) as never }] });
  assert.ok(start.status === 'committed' && start.validity === 'valid', JSON.stringify(start).slice(0, 800));
  const head = p.state().head, no = await studio.apply(p, { base: head, ops: ops(1) });
  assert.ok(no.status === 'rejected');
  const [{ code, parts, observed, limit }] = no.issues;
  assert.deepEqual([code, [...parts].sort(), observed, p.state().head], ['stroke-penetrates', ['high', 'low'], 1, head]);
  assert.ok(limit! > 0.1 && limit! < 0.2, String(limit));
  const yes = await studio.apply(p, { base: head, ops: ops(limit!) });
  assert.ok(yes.status === 'committed' && yes.validity === 'valid' && yes.unmoved.includes('low'));
  const kept = await studio.apply(p, { base: p.state().head, ops: ops(1), keepInvalid: true });
  assert.ok(kept.status === 'committed' && kept.validity === 'invalid');
});

test('undo, redo, opening again and doing it over give the same bytes', () => {
  const p = Project.create(join(root, 'again'), 'again'), first = p.commit(p.state().head, applyOps(emptyRecipe(), EXAMPLES.sculpt.ops as unknown as Op[]), []), changed = p.commit(first.id, applyOps(first.recipe, [{ op: 'set', path: 'parts.panel.strokes.groove.amount', value: 2 }]), []);
  const bytes = (r: Recipe): string => { const { mesh } = built(r); return JSON.stringify([[...mesh.positions], [...mesh.indices]]); }, [one, two] = [first, changed].map((r) => bytes(r.recipe));
  assert.notEqual(one, two);
  p.undo();
  assert.equal(bytes(p.resolve().recipe), one);
  p.redo();
  assert.equal(bytes(Project.open(p.folder).resolve().recipe), two);
  assert.equal(recipeHash(applyOps(emptyRecipe(), EXAMPLES.sculpt.ops as unknown as Op[])), recipeHash(first.recipe));
  passes(built(first.recipe));
});

test('what cannot be drawn says which stroke, where and what fits', () => {
  const code = (more: object, make = (m: object) => sheet(0, m)): string => refused(recipe({ a: make(more) })).code, dab = { brush: 'push', path: [[0.5, 0]], radius: 5, amount: 1 };
  assert.equal(code({ strokes: { s: { ...dab, path: [[0.5, 60]] } } }), 'stroke-off-the-part');
  assert.equal(code({ strokes: { s: { ...dab, layer: 'none' } } }), 'unknown-layer');
  assert.equal(code({ strokes: { s: { ...dab, brush: 'grab' } } }), 'missing');
  assert.equal(code({ strokes: { s: { ...dab, brush: 'smooth', amount: 2 } } }), 'out-of-range');
  assert.equal(code({ strokes: { s: { ...dab, falloff: 9 } } }), 'out-of-range');
  const steep = refused(recipe({ a: tube({ strokes: { s: { ...dab, brush: 'grab', amount: undefined, shift: [12, 0, 0] } } }) }));
  assert.ok(steep.code === 'surface-fold' && JSON.stringify(steep).includes("'s'"), JSON.stringify(steep));
  assert.equal(refused(recipe({ low: sheet(0), a: { type: 'tube', on: { part: 'low', at: 0.5, face: 'front' }, length: 20, radius: 3, strokes: { s: { ...dab, path: [[0, 0]], radius: 2 } } } })).code, 'stroke-held');
});
