// Surfaces that are moved as a whole: waves, ruffles, dents, lumps, and one end that moves while the other is held.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Carrier, SurfacePoint, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { add, dist, dot, len, mad, mul, sub } from '../../src/math/vec.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { atTime, clipIssues } from '../../src/motion/clip.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, expandParts, planRecipe, type Built, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';
import { vary } from '../../src/sliders/index.ts';
import { random } from '../support.ts';

const recipe = (parts: Record<string, unknown>, vertices = 12_000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: parts as Recipe['parts'] });
const built = (r: Recipe): Built => { const got = buildRecipe(r); assert.ok(got.ok, JSON.stringify(got.issues).slice(0, 800)); return got.ok; };
const judged = (r: Recipe): Built => { const b = built(r), report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped')).slice(0, 800)); return b; };
const refused = (parts: Record<string, unknown>): string => { const { ok, issues } = planRecipe(recipe(parts)); assert.ok(!ok, 'it was planned'); return issues.map((i) => i.message).join(' '); };
const shape = (part: object, name = 'a', rest: Record<string, unknown> = {}): Carrier => { const { ok, issues } = planRecipe(recipe({ a: part, ...rest })); assert.ok(ok, JSON.stringify(issues).slice(0, 800)); return ok.carriers.get(name)!; };

const mid = (a: Vec3, b: Vec3): Vec3 => mul(add(a, b), 0.5);

const RIBBON = { type: 'sheet', outline: 'smooth', length: 120, width: [[0.05, 26], [0.95, 26]], thickness: 1, base: { direction: [1, 0, 0], facing: [0, 0, 1] } };
const FAN = { type: 'sheet', outline: 'smooth', length: 80, width: [[0.1, 30], [0.5, 80], [0.85, 90]], thickness: 1.6 };
const PIPE = { type: 'tube', length: 120, radius: 8 };
const SOLID = { type: 'solid', length: 90, sections: [{ at: 0.5, width: 60, height: 50 }] };
const BEND = { do: 'bend', amount: 40 };
const RUFFLE = { do: 'displace', longer: 1.3, field: { make: 'waves', count: 7 }, where: { side: 'left', along: [0.1, 0.9] } };
const DENT = { networks: { spot: { make: 'stamps', points: [[0.55, 0]], width: 36 } }, effects: { dent: { do: 'displace', amount: -6, field: { make: 'network', of: 'spot' } } } };
const END = { do: 'move', shift: [6, 8, 0], turn: [25, 0, 20], where: { along: [0.5, 1], soft: 0.4 } };
const LUMPS = { do: 'displace', amount: 4, field: { make: 'bumps', count: 3 } };

test('a ribbon with one ruffled edge, a fan with a dimple, and a pipe with one end moved and the other held', () => {
  judged(recipe({ a: { ...RIBBON, effects: { bend: BEND, ruffle: RUFFLE } } }));
  judged(recipe({ a: { ...FAN, ...DENT } }));
  judged(recipe({ a: { ...PIPE, effects: { bend: { do: 'bend', amount: 70 }, end: END } } }));
});
test('a solid with broad lumps', () => { judged(recipe({ a: { ...SOLID, effects: { lumps: LUMPS } } })); });
test('the worked example is valid', () => { judged(applyOps(emptyRecipe(), EXAMPLES.pennant.ops as unknown as Op[])); });

test('the thickness of a moved sheet stays as asked, square to its middle surface', () => {
  const next = random(8);
  for (const effects of [{ bend: BEND, ruffle: RUFFLE }, { twist: { do: 'twist', amount: 90 }, end: { ...END, widen: 1.3 } }]) {
    const c = shape({ ...RIBBON, effects });
    for (let i = 0; i < 300; i++) {
      const u = 0.1 + 0.8 * next(), v = 0.1 + 0.8 * next(), front = c.evaluate('front', u, v), back = c.evaluate('back', u, v), across = sub(front.point, back.point);
      assert.ok(Math.abs(len(across) - 1) < 1e-6, `${len(across)} at ${u} ${v}`);
      assert.ok(Math.abs(dot(across, front.normal) - 1) < 1e-6 && Math.abs(dot(front.normal, back.normal) + 1) < 1e-6);
      // Square to the middle surface, measured on that surface itself.
      const h = 1e-5, at = (p: number, q: number): Vec3 => mid(c.evaluate('front', p, q).point, c.evaluate('back', p, q).point);
      for (const way of [sub(at(u + h, v), at(u - h, v)), sub(at(u, v + h), at(u, v - h))]) assert.ok(Math.abs(dot(across, way)) / len(way) < 1e-6);
    }
  }
});

const STEP = 1e-5;
/** How far slopes, the normal and the curvature are from differences, the worst over seeded places. Slopes and curvature as shares of their size. */
function strays(c: Carrier, count: number): { slope: number; normal: number; curvature: number } {
  const next = random(9), worst = { slope: 0, normal: 0, curvature: 0 };
  for (const chart of c.charts) {
    const places = Array.from({ length: count }, () => [0.02 + 0.96 * next(), 0.02 + 0.96 * next()] as const), points = places.map(([u, v]) => c.evaluate(chart.id, u, v));
    const most = Math.max(...points.map((p) => Math.max(...p.curvature.map(Math.abs))));
    places.forEach(([u, v], i) => {
      const p = points[i], by = (of: 'point' | 'normal', du: number, dv: number): Vec3 => mul(sub(c.evaluate(chart.id, u + du, v + dv)[of], c.evaluate(chart.id, u - du, v - dv)[of]), 1 / (2 * STEP));
      const [pu, pv, nu, nv] = [by('point', STEP, 0), by('point', 0, STEP), by('normal', STEP, 0), by('normal', 0, STEP)];
      worst.slope = Math.max(worst.slope, dist(p.du, pu) / chart.restSize[0], dist(p.dv, pv) / chart.restSize[1]);
      worst.normal = Math.max(worst.normal, Math.abs(len(p.normal) - 1), Math.abs(dot(p.normal, pu)) / chart.restSize[0], Math.abs(dot(p.normal, pv)) / chart.restSize[1]);
      const E = dot(p.du, p.du), F = dot(p.du, p.dv), G = dot(p.dv, p.dv), W = E * G - F * F;
      if (W < 1e-3 * E * G) return;
      const L = -dot(nu, p.du), M = -(dot(nu, p.dv) + dot(nv, p.du)) / 2, N = -dot(nv, p.dv), [k1, k2] = p.curvature, size = Math.max(Math.abs(k1), Math.abs(k2), 0.1 * most);
      worst.curvature = Math.max(worst.curvature, Math.abs((E * N - 2 * F * M + G * L) / W - k1 - k2) / size, Math.abs((L * N - M * M) / W - k1 * k2) / size ** 2);
    });
  }
  return worst;
}
test('slopes, normal and curvature agree with differences', () => {
  for (const [name, part] of Object.entries({
    ribbon: { ...RIBBON, effects: { bend: BEND, ruffle: RUFFLE, end: END } }, fan: { ...FAN, ...DENT },
    pipe: { ...PIPE, effects: { bend: BEND, end: { ...END, widen: 1.4 }, lumps: { ...LUMPS, amount: 1.5 } } }, solid: { ...SOLID, effects: { lumps: LUMPS } },
  })) {
    const far = strays(shape(part), 120);
    assert.ok(far.slope < 1e-4 && far.normal < 1e-4 && far.curvature < 1e-2, `${name}: ${JSON.stringify(far)}`);
  }
});

/** Length of the border of the middle surface on one half, between two shares of the length. The rim starts on one face and ends on the other. */
function border(c: Carrier, half: 1 | -1, [from, to]: readonly [number, number]): number {
  let sum = 0, last: Vec3 | undefined;
  for (let i = 0; i <= 20_000; i++) {
    const u = i / 20_000, { along, across } = c.rest!.at('rim', u, 0.5), inside = along[0] >= from && along[0] <= to && Math.sign(across[0]) === half;
    const p = inside ? mid(c.evaluate('rim', u, 0).point, c.evaluate('rim', u, 1).point) : undefined;
    if (p && last) sum += dist(last, p);
    last = p;
  }
  return sum;
}
test('an edge asked to be 1.3 times longer is, and the other one stays as it was', () => {
  for (const bend of [0, 40]) {
    const before = shape({ ...RIBBON, effects: { bend: { ...BEND, amount: bend } } }), after = shape({ ...RIBBON, effects: { bend: { ...BEND, amount: bend }, ruffle: RUFFLE } });
    const [left, right] = ([1, -1] as const).map((half) => border(after, half, [0.1, 0.9]) / border(before, half, [0.1, 0.9]));
    assert.ok(Math.abs(left / 1.3 - 1) < 0.01, `${left} times`);
    assert.equal(right, 1);
  }
});

test('beyond the held place a shape is the same to the last bit', () => {
  const next = random(10), same = (a: SurfacePoint, b: SurfacePoint): void => assert.deepEqual(a, b);
  for (const part of [RIBBON, PIPE, SOLID]) {
    const before = shape({ ...part, effects: { bend: BEND } }), after = shape({ ...part, effects: { bend: BEND, end: { ...END, shift: [2, 3, 0], turn: [8, 0, 5], widen: 1.2 } } });
    let held = 0, moved = 0;
    for (const { id } of before.charts) for (let i = 0; i < 300; i++) {
      const u = next(), v = next(), t = before.rest!.at(id, u, v).along[0];
      if (t <= 0.5) { same(after.evaluate(id, u, v), before.evaluate(id, u, v)); held++; } else if (t > 0.9 && dist(after.evaluate(id, u, v).point, before.evaluate(id, u, v).point) > 1) moved++;
    }
    assert.ok(held > 50 && moved > 10, `${held} held, ${moved} moved`);
  }
});

test('the moved end goes as one piece, by the shift and the turn that were asked', () => {
  const before = shape({ ...PIPE, effects: { bend: BEND } }), after = shape({ ...PIPE, effects: { bend: BEND, end: { do: 'move', shift: [5, 0, 0], where: { along: [0.4, 1], soft: 0.4 } } } });
  for (const v of [0.9, 0.95, 1]) for (const u of [0, 0.3, 0.7]) assert.ok(dist(after.evaluate('side', u, v).point, mad(before.evaluate('side', u, v).point, [1, 0, 0], 5)) < 1e-9);
});

test('what grows on a moved surface follows it', () => {
  const twig = { type: 'tube', on: { part: 'a', at: 0.9, around: 90 }, length: 20, radius: 2 }, end = { do: 'move', shift: [0, 6, 0], where: { along: [0.3, 1], soft: 0.4 } };
  const [before, after] = [{ bend: BEND }, { bend: BEND, end }].map((effects) => shape({ ...PIPE, effects }, 'b', { b: twig }).evaluate('side', 0.2, 0.8).point);
  assert.ok(dist(after, mad(before, [0, 1, 0], 6)) < 1e-6, `${after} from ${before}`);
  judged(recipe({ a: { ...PIPE, effects: { bend: BEND, end } }, b: twig }, 20_000));
});
test('a part that grows on another stays joined where it was, and only its far end moves', () => {
  const wing = { ...RIBBON, base: undefined, on: { part: 'a', at: 0.5 }, angle: 70, length: 60, width: [[0.05, 8], [0.9, 24]] }, waves = { do: 'displace', amount: 2, field: { make: 'waves', count: 3 } };
  const [before, after] = [{}, { waves }].map((effects) => shape(PIPE, 'b', { b: { ...wing, effects } }));
  for (const u of [0.2, 0.5, 0.8]) assert.deepEqual(after.evaluate('front', u, 0.02), before.evaluate('front', u, 0.02));
  judged(recipe({ a: PIPE, b: { ...wing, effects: { waves } } }, 20_000));
});

test('what cannot be built is refused by part and effect', () => {
  assert.match(refused({ a: { ...RIBBON, effects: { calm: BEND, wild: { do: 'displace', amount: 14, field: { make: 'waves', count: 16 } } } } }), /'wild'/);
  assert.match(refused({ a: { ...RIBBON, effects: { end: { do: 'move', shift: [1, 0, 0], where: { along: [0.2, 0.8] } } } } }), /effects.end: .*one end/);
  assert.match(refused({ a: { ...PIPE, effects: { end: { do: 'move', where: { along: [0.4, 1] } } } } }), /needs a shift, a turn or a widen/);
  assert.match(refused({ a: { ...RIBBON, effects: { w: { ...RUFFLE, amount: 2 } } } }), /both amount and longer/);
  assert.match(refused({ a: { ...RIBBON, effects: { w: { do: 'bend' } } } }), /amount is missing/);
  assert.match(refused({ a: { ...RIBBON, effects: { w: { do: 'displace', longer: 1.2 } } } }), /needs a field/);
  assert.match(refused({ a: { type: 'stem', length: 60 }, f: { type: 'flower', on: { part: 'a', at: 1 }, size: 30, effects: { w: { do: 'displace', amount: 1, field: { make: 'waves', count: 3 } } } } }), /packed/);
  assert.match(refused({ a: PIPE, b: { ...PIPE, radius: 3, length: 40, on: { part: 'a', at: 0.5 }, effects: { w: { do: 'move', shift: [1, 0, 0], where: { along: [0, 0.6] } } } } }), /joined to another part/);
});

test('the near end moves too, on a part that stands alone', () => {
  const twist = { do: 'move', turn: [0, 30, 0], where: { along: [0, 0.6] } }, before = shape(PIPE), after = shape({ ...PIPE, effects: { twist } });
  for (const v of [0.65, 0.9]) assert.deepEqual(after.evaluate('side', 0.3, v), before.evaluate('side', 0.3, v));
  assert.ok(dist(after.evaluate('side', 0, 0.05).point, before.evaluate('side', 0, 0.05).point) > 1);
  judged(recipe({ a: { ...PIPE, effects: { twist } } }, 6000));
});

test('a sheet with uneven halves takes a ruffle on both edges, without a step along the middle', () => {
  const uneven = { type: 'sheet', outline: 'smooth', length: 60, thickness: 0.6, width: { left: [[0.1, 2], [0.5, 12], [0.9, 5]], right: [[0.1, 2], [0.5, 9], [0.9, 4]] } }, tip = { ...BEND, amount: 70, where: { along: [0.75, 1], soft: 0.15 } };
  judged(recipe({ a: { ...uneven, effects: { tip, ruffle: { do: 'displace', amount: 1.2, field: { make: 'waves', count: 5 }, where: { fromEdge: 0.3 } } } } }));
  const c = shape({ ...uneven, width: { left: [[0.1, 8], [0.5, 25], [0.9, 10]], right: [[0.1, 6], [0.5, 14], [0.9, 7]] }, effects: { ruffle: { do: 'displace', longer: 1.1, field: { make: 'waves', count: 4 } } } });
  for (const v of [0.2, 0.45, 0.6]) assert.ok(dist(c.evaluate('front', 0.5 - 1e-9, v).point, c.evaluate('front', 0.5 + 1e-9, v).point) < 1e-6);
});

test('a stretch that starts at a join, or ends at a fixed end, fits beside what is held there', () => {
  const waves = (where: object) => ({ waves: { do: 'displace', amount: 0.5, field: { make: 'waves', count: 3 }, where } }), fixed = { type: 'tube', to: { position: [30, 0, 60], direction: [0, 0, 1] }, radius: 4 };
  const wing = { type: 'sheet', outline: 'smooth', on: { part: 'a', at: 0.5 }, angle: 70, length: 50, width: [[0.05, 8], [0.9, 18]] };
  for (const where of [{ along: [0, 0.25] }, { along: [0, 0.5], soft: 0.4 }]) shape(PIPE, 'b', { b: { ...wing, effects: waves(where) } });
  for (const where of [{ along: [0.8, 1] }, { along: [0.5, 1], soft: 0.3 }]) shape({ ...fixed, effects: waves(where) });
  const { ok, issues } = planRecipe(recipe({ a: PIPE, b: { ...wing, effects: waves({ along: [0, 0.05] }) } }));
  assert.ok(!ok);
  assert.match(issues[0].message, /'waves': 'b' is held where it is joined/);
});

test('a preset can be moved too, and written out it is the same shape', () => {
  const parts = { a: { type: 'stem', length: 80, radius: [[0, 4], [1, 3]], effects: { end: { do: 'move', turn: [0, 30, 0], where: { along: [0.5, 1] } } } }, b: { type: 'leaf', on: { part: 'a', at: 0.5 }, length: 45, width: 18, effects: { waves: { ...RUFFLE, longer: 1.1, where: undefined, field: { make: 'waves', count: 4 } } } } };
  const r = recipe(parts, 20_000);
  judged(r);
  const { ok: open, issues } = expandParts(r, ['b']);
  assert.ok(open, JSON.stringify(issues));
  const now = planRecipe({ ...r, parts: { ...r.parts, ...open } as Recipe['parts'] });
  assert.ok(now.ok, JSON.stringify(now.issues).slice(0, 600));
  const [one, two] = [planRecipe(r).ok!.carriers, now.ok.carriers].map((m) => m.get('b')!);
  for (const [u, v] of [[0.1, 0.3], [0.9, 0.5], [0.4, 0.8]]) assert.ok(dist(one.evaluate('front', u, v).point, two.evaluate('front', u, v).point) < 1e-6);
});

test('a slider moves the amount, and a clip in which a gentle wave grows on a ribbon is certified', () => {
  const r = recipe({ a: { ...RIBBON, length: 60, width: [[0.05, 14], [0.95, 14]], effects: { wave: { do: 'displace', amount: 0, field: { make: 'waves', count: 2 } } } } }, 4000);
  const clip: ClipSpec = { id: 'c', label: 'Wave', seconds: 0.5, loop: false, drives: [{ path: 'parts.a.effects.wave.amount', to: [[0, 0], [0.5, 1]] }] };
  assert.deepEqual(clipIssues(r, [clip]), []);
  assert.equal((atTime(r, clip, 0.5).parts.a as any).effects.wave.amount, 1);
  const slid = vary({ ...r, sliders: [{ id: 's', label: 'Wave', min: 0, max: 1, step: 0.1, drives: [{ path: 'parts.a.effects.wave.amount', to: [[0, 0], [1, 1]] }] }] } as Recipe, { s: 1 });
  assert.equal((slid.parts.a as any).effects.wave.amount, 1);
  judged(slid);
  const still = buildRecipe(r), plan = planRecipe(r);
  assert.ok(still.ok && plan.ok);
  const got = makeFilm(still.ok, plan.ok, r, clip);
  assert.ok(got.ok, JSON.stringify(got.issues));
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').map((i) => [i.outcome, i.issues]), []);
  assert.equal(got.ok.items[0].measured.certifiedShare, 1);
});
