// A soft part among rigid ones: it is dented, bulges and keeps its volume, or is refused with what fits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier, Issue, Vec3 } from '../../src/contract/types.ts';
import { dist } from '../../src/math/vec.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>, vertices = 5000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts }) as unknown as Recipe;
const table = { type: 'sheet', base: { position: [-50, 0, -2], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 };
/** A ball whose lowest place is `low` over the table. */
const ball = (x: number, low: number, radius = 15): object => ({ type: 'solid', base: { position: [x - radius, 0, low + radius], direction: [1, 0, 0] }, length: 2 * radius, sections: [{ at: 0.5, width: 2 * radius, height: 2 * radius }] });
/** 20 mm high and 40 mm wide, about its middle. */
const block = (soft: object, more: object = {}): object => ({ type: 'tube', base: { position: [-10, 0, 10], direction: [1, 0, 0], facing: [0, 1, 0] }, length: 20, radius: 20, oval: 0.5, section: 'rounded', roundness: 0.3, soft, ...more });
const planned = (r: Recipe) => { const { ok, issues } = planRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const refused = (r: Recipe): Issue => { const { ok, issues } = planRecipe(r); assert.ok(!ok, 'not refused'); return issues[0]; };
/** The lowest place that the top of the block comes to near x. */
function dentAt(r: Recipe, x: number): number {
  const c = planned(r).carriers.get('block')!, { id } = c.charts[0];
  let low = Infinity;
  for (let i = 0; i < 90; i++) for (let j = 0; j <= 90; j++) { const { point: p, normal } = c.evaluate(id, i / 90, j / 90); if (Math.abs(p[0] - x) < 3 && normal[2] > 0.5) low = Math.min(low, p[2]); }
  return low;
}

test('the worked example: a dent of the shape of the ball, sides that bulge, and the volume kept', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.dent.ops as unknown as Op[]), { ok, issues } = buildRecipe(r);
  assert.ok(ok, JSON.stringify(issues));
  const report = check(ok.subject), [{ volume }] = report.material!, m = ok.mesh, part = m.parts.findIndex((p) => p.name === 'block');
  assert.equal(report.valid, true, JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')).slice(0, 2000));
  assert.ok(Math.abs(volume!.now / volume!.rest - 1) < 0.005, JSON.stringify(volume));
  let wide = 0, lying = 0;
  for (let v = 0; v < m.pointId.length; v++) if (m.vertexPart[v] === part) {
    const p: Vec3 = [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]], off = Math.hypot(p[0], p[1], p[2] - 31) - 15;
    wide = Math.max(wide, Math.abs(p[1]));
    assert.ok(off > -1e-3);
    if (Math.hypot(p[0], p[1]) < 4 && p[2] > 10) { lying++; assert.ok(off < 0.02, `${off} at ${p}`); }
  }
  assert.ok(lying > 20 && wide > 20.2, `${lying} ${wide}`);
});

test('two balls at once make two dents, and what is stiffer gives less', () => {
  const two = (more: object = {}): Recipe => recipe({ table, left: ball(-11, 17, 9), right: ball(11, 17, 9), block: block({ by: ['left', 'right'], on: ['table'], ...more }) }), r = two();
  assert.ok(Math.abs(dentAt(r, -11) - 17) < 0.12 && Math.abs(dentAt(r, 11) - 17) < 0.12 && dentAt(r, 0) > 17.5, `${[-11, 0, 11].map((x) => dentAt(r, x))}`);
  // One ball in the middle, and one half stiffer than the other: its surface changes less.
  const middle = { table, ball: ball(0, 16) }, on = ['table'], still = planned(recipe({ block: { ...block({}), soft: undefined } })).carriers.get('block')!, soft = planned(recipe({ ...middle, block: block({ by: ['ball'], on, stiffness: [[0, 6], [0.45, 6], [0.55, 1], [1, 1]] }) })).carriers.get('block')!, { id } = soft.charts[0], sum = [0, 0], count = [0, 0];
  for (let i = 0; i < 60; i++) for (let j = 6; j < 54; j++) {
    const long = (c: Carrier): number => dist(c.evaluate(id, i / 60, j / 60).point, c.evaluate(id, i / 60, (j + 1) / 60).point), half = +(still.evaluate(id, i / 60, j / 60).point[0] > 0);
    sum[half] += Math.abs(long(soft) / long(still) - 1); count[half]++;
  }
  assert.ok(sum[1] / count[1] > 1.2 * (sum[0] / count[0]), `${sum[0] / count[0]} ${sum[1] / count[1]}`);
});

test('pressed further than its limit, or with nowhere to go, it is refused with what fits', () => {
  const far = refused(recipe({ table, ball: ball(0, 12), block: block({ by: ['ball'], on: ['table'], limit: 0.25 }) }));
  assert.equal(far.code, 'pressed-too-far');
  assert.ok(far.limit! > 1 && far.limit! < far.observed! && Math.abs(far.observed! - 8) < 0.1, JSON.stringify(far));
  // Between four walls, under a plate that covers all of it and leaves less room than it has volume.
  const wall = (at: Vec3, direction: Vec3, facing: Vec3): object => ({ type: 'sheet', base: { position: at, direction, facing }, length: 100, width: [[0.05, 80], [0.95, 80]], thickness: 4 });
  const held = refused(recipe({
    table, plate: wall([-50, 0, 14], [1, 0, 0], [0, 0, 1]), front: wall([-50, 22.02, 10], [1, 0, 0], [0, 1, 0]), back: wall([-50, -22.02, 10], [1, 0, 0], [0, 1, 0]),
    near: wall([-32.02, -50, 10], [0, 1, 0], [1, 0, 0]), far: wall([32.02, -50, 10], [0, 1, 0], [1, 0, 0]), block: block({ by: ['plate'], on: ['table', 'front', 'back', 'near', 'far'], limit: 0.9 }),
  }));
  assert.equal(held.code, 'soft-not-solved', JSON.stringify(held));
});

test('what does not go with it is refused by name, and names follow', () => {
  const codes = (soft: object, more: object = {}): string[] => planRecipe(recipe({ table, ball: ball(0, 22), block: block(soft, more) })).issues.map((i) => i.code);
  assert.deepEqual(codes({ by: ['ball'], on: ['ball'] }), ['bad-name']);
  assert.deepEqual(codes({ by: ['block'] }), ['grows-in-a-circle']);
  assert.deepEqual(codes({ by: ['nothing'] }), ['unknown-part']);
  assert.deepEqual(codes({ by: ['ball'] }, { hollow: { wall: 2, open: 'both' } }), ['soft-not-alone']);
  const r = applyOps(recipe({ table, ball: ball(0, 22), block: block({ by: ['ball'], on: ['table'] }) }), [{ op: 'rename', part: 'ball', to: 'knob' }] as unknown as Op[]);
  assert.deepEqual((r.parts.block.soft as { by: string[] }).by, ['knob']);
});

test('a clip that presses and lifts off is certified', () => {
  // The design is the pressed state, so that its mesh is fine where the ball comes to lie.
  const r = recipe({ table, ball: ball(0, 18.5), block: block({ by: ['ball'], on: ['table'] }) }, 4000), built: Built = buildRecipe(r).ok!;
  const clip = { id: 'press', seconds: 0.4, loop: false, drives: [{ path: 'parts.ball.base.position.2', to: [[0, 36], [0.2, 33.5], [0.4, 36]] }] } as unknown as ClipSpec, got = makeFilm(built, planned(r), r, clip);
  assert.ok(got.ok, JSON.stringify(got.issues).slice(0, 1500));
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').map((i) => [i.name, i.issues[0]]), []);
});
