// Parts that grow together, moved by the recipe itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_CHART, type Mesh, type Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { atTime } from '../../src/motion/clip.ts';
import { makeFilm, type Film } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';

const clip = (more: Partial<ClipSpec>): ClipSpec => ({ id: 'c', label: 'Clip', seconds: 2, loop: false, drives: [], ...more });
const filmOf = (r: Recipe, c: ClipSpec, judge = true) => { const built = buildRecipe(r), plan = planRecipe(r); assert.ok(built.ok && plan.ok, built.issues[0]?.message); return { built: built.ok, got: makeFilm(built.ok, plan.ok, r, c, { judge }) }; };
const at = (m: Mesh, v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];

/** The furthest any vertex outside the blend lies from where the recipe of that moment puts it, at five moments, and how many were looked at. */
function furthest(r: Recipe, c: ClipSpec, { times, frames }: Film): { mm: number; seen: number; between: number } {
  let mm = 0, seen = 0, between = 0;
  for (const share of [0, 0.25, 0.5, 0.75, 1]) {
    const i = times.reduce((best, t, k) => (Math.abs(t - share * c.seconds) < Math.abs(times[best] - share * c.seconds) ? k : best), 0), m = frames[i], then = planRecipe(atTime(r, c, times[i])).ok!;
    for (let v = 0; v < m.pointId.length; v++) {
      const part = m.parts[m.vertexPart[v]], shape = then.carriers.get(part.name)!;
      if (m.vertexChart[v] === NO_CHART) { between++; continue; }
      const s = shape.evaluate(part.charts[m.vertexChart[v]].id, m.uv[2 * v], m.uv[2 * v + 1]);
      mm = Math.max(mm, Math.hypot(...at(m, v).map((x, k) => x - s.point[k] - s.normal[k] * m.relief[v])));
      seen++;
    }
  }
  return { mm, seen, between };
}

const PANEL = { type: 'sheet', length: 60, width: [[0.05, 50], [0.95, 50]], thickness: 3 }, FLAP = { type: 'sheet', on: { part: 'panel', at: 0.5 }, angle: 90, length: 25, width: [[0.05, 14], [0.95, 14]], thickness: 2, effects: { hinge: { do: 'bend', amount: 0, where: { along: [0.35, 0.6] } } } };
const hinged = (more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 8000 }, parts: { panel: PANEL, flap: FLAP }, contacts: [{ a: 'flap', b: 'panel' }], ...more }) as unknown as Recipe, fold: ClipSpec['drives'] = [{ path: 'parts.flap.effects.hinge.amount', to: [[0, 0], [2, 120]] }];

test('a flap grown on a panel folds by 120 degrees just as the recipe says, certified all the way', () => {
  const r = hinged(), c = clip({ exact: true, drives: fold }), { built, got } = filmOf(r, c);
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']], JSON.stringify(got.ok.items.flatMap((i) => i.issues)));
  assert.equal(got.ok.items[0].measured.certifiedShare, 1);
  assert.equal(got.ok.skeleton, undefined);
  const { mm, seen, between } = furthest(r, c, got.ok);
  assert.ok(mm < 1e-3 && seen > 25_000 && between > 100, JSON.stringify({ mm, seen, between }));
  // What stands still keeps its bytes, and the still design is the first frame.
  const last = got.ok.frames.at(-1)!, panel = last.parts.findIndex((p) => p.name === 'panel');
  for (let v = 0; v < last.pointId.length; v++) if (last.vertexPart[v] === panel && last.vertexChart[v] !== NO_CHART) assert.deepEqual(at(last, v), at(built.mesh, v));
  assert.deepEqual(got.ok.frames[0].positions, built.mesh.positions);
});

test('a blend goes along smoothly when both of its sides move', () => {
  // The whole panel bends under the flap, so the blend is carried and bent.
  const r = hinged({ parts: { panel: { ...PANEL, effects: { arch: { do: 'bend', amount: 0 } } }, flap: FLAP } }), c = clip({ exact: true, drives: [{ path: 'parts.panel.effects.arch.amount', to: [[0, 0], [2, 60]] }] }), { got } = filmOf(r, c);
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']], JSON.stringify(got.ok.items.flatMap((i) => i.issues)));
  assert.ok(furthest(r, c, got.ok).mm < 1e-3);
});

test('a rule about a joined part makes a clip exact, nothing else does, and `exact` decides when it is given', () => {
  const rules = { rules: [{ name: 'clear', a: 'flap', b: 'post', is: 'never', gap: 1 }], parts: { panel: PANEL, flap: FLAP, post: { type: 'tube', base: { position: [60, 0, 0] }, length: 20, radius: 4 } } };
  const bones = (more: object, c: Partial<ClipSpec> = {}): boolean => { const { got } = filmOf(hinged(more), clip({ seconds: 1, drives: [{ path: 'parts.flap.effects.hinge.amount', to: [[0, 0], [1, 20]] }], ...c }), false); assert.ok(got.ok, got.issues[0]?.message); return !!got.ok.skeleton; };
  assert.deepEqual([bones({}), bones(rules), bones(rules, { exact: false }), bones({}, { exact: true })], [true, false, true, false]);
});

test('an exact clip that moves where a part grows is refused with the moment', () => {
  const { got } = filmOf(hinged(), clip({ exact: true, drives: [{ path: 'parts.flap.on.at', to: [[0, 0.5], [2, 0.6]] }] }), false);
  assert.equal(got.ok, undefined);
  assert.deepEqual([got.issues[0].code, got.issues[0].parts], ['place-moves', ['flap']]);
  assert.match(got.issues[0].message, /Clip 'c' at [\d.]+ s: 'flap' grows in another place/);
});

test('the wall of an opening goes along with the sheet it is in', () => {
  const r = { ...emptyRecipe(), detail: { vertices: 8000 }, contacts: [], parts: { panel: { ...PANEL, effects: { arch: { do: 'bend', amount: 0 } } }, gap: { type: 'hole', on: { part: 'panel', at: 0.5 }, radius: 6 } } } as unknown as Recipe;
  const { got } = filmOf(r, clip({ exact: true, drives: [{ path: 'parts.panel.effects.arch.amount', to: [[0, 0], [2, 50]] }] }));
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']], JSON.stringify(got.ok.items.flatMap((i) => i.issues)));
});

test('a surface of patches is where the recipe says at every moment', () => {
  const shell = { type: 'patches', thickness: 2, points: { a: [-30, -30, 0], b: [30, -30, 0], c: [30, 30, 0], d: [-30, 30, 0] }, curves: { ab: { from: 'a', to: 'b' }, bc: { from: 'b', to: 'c' }, cd: { from: 'c', to: 'd' }, da: { from: 'd', to: 'a' } }, patches: { top: { sides: ['ab', 'bc', 'cd', 'da'] } }, axis: { from: [-30, 0, 0], to: [30, 0, 0] }, effects: { arch: { do: 'bend', amount: 0 } } };
  const r = { ...emptyRecipe(), detail: { vertices: 8000 }, contacts: [], parts: { shell } } as unknown as Recipe, c = clip({ exact: true, drives: [{ path: 'parts.shell.effects.arch.amount', to: [[0, 0], [2, 40]] }] }), { got } = filmOf(r, c);
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']], JSON.stringify(got.ok.items.flatMap((i) => i.issues)));
  assert.ok(furthest(r, c, got.ok).mm < 1e-3);
});

test('the worked example: a tongue on the inner wall of a pipe unrolls from 180 to 0 degrees, certified', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.tongue.ops as unknown as Op[]), c = clip({ exact: true, drives: [{ path: 'parts.tongue.effects.roll.amount', to: [[0, 180], [2, 0]] }] }), { got } = filmOf(r, c);
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']], JSON.stringify(got.ok.items.flatMap((i) => i.issues)));
  assert.equal(got.ok.items[0].measured.certifiedShare, 1);
  const { mm, seen } = furthest(r, c, got.ok);
  assert.ok(mm < 1e-3 && seen > 50_000, JSON.stringify({ mm, seen }));
});
