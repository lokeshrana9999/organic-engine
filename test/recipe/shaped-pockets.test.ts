// Pockets with a shape of their own: a funnel, a wider middle, a bend, an end of another kind, and the wall left beside them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { DEG, dist, dot, mad, sub, unit } from '../../src/math/vec.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { addBody } from '../kit/damage.ts';

const recipe = (parts: object, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, ...more, parts }) as Recipe;
const faults = ({ subject }: Built, mesh?: Mesh) => { const { resolve: _, ...s } = subject; return check(mesh ? { ...s, mesh } : subject).items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped'); };
const valid = (parts: object, more: object = {}): Built => {
  const { ok, issues } = buildRecipe(recipe(parts, more));
  assert.ok(ok, JSON.stringify(issues.slice(0, 2)));
  assert.deepEqual(faults(ok).flatMap((i) => i.issues).slice(0, 2), []);
  return ok;
};
const issueOf = (parts: object) => { const { ok, issues } = buildRecipe(recipe(parts)); assert.equal(ok, undefined, 'it should be refused'); return issues[0]; };
const slab = { type: 'sheet', length: 80, width: [[0.1, 60], [0.9, 60]], thickness: 30 }, block = { type: 'solid', length: 60, sections: [{ at: 0.5, width: 50, height: 50 }] }, bar = { type: 'tube', length: 80, radius: 20 };
const pocket = (more: object = {}, on: object = {}) => ({ type: 'hole', on: { part: 'p', at: 0.5, ...on }, radius: 6, depth: 20, ...more });

const place = (m: Mesh, i: number): Vec3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
/** Triangles on the wall and the end of the pocket 'h'. */
const lining = (m: Mesh): [Vec3, Vec3, Vec3][] => Array.from(m.trianglePart.keys()).map((t) => [0, 1, 2].map((k) => m.indices[3 * t + k])).filter((c) => c.every((v) => m.parts[m.vertexPart[v]].charts[m.vertexChart[v]]?.id === 'h:side')).map((c) => c.map((v) => place(m, v)) as [Vec3, Vec3, Vec3]);
/** Where the pocket meets the surface, and the way in. */
const wayIn = (parts: object): { at: Vec3; way: Vec3 } => { const { at, way } = planRecipe(recipe(parts)).ok!.home.get('h')!.pocket!; return { at, way }; };
/** The greatest distance from the axis at which the lining crosses the plane this deep. */
function radiusAt(m: Mesh, { at, way }: { at: Vec3; way: Vec3 }, deep: number): number {
  let most = 0;
  for (const c of lining(m)) for (let k = 0; k < 3; k++) {
    const [p, q] = [c[k], c[(k + 1) % 3]], [x, y] = [p, q].map((r) => dot(sub(r, at), way) - deep);
    if (x > 0 !== y > 0) { const s = mad(p, sub(q, p), x / (x - y)); most = Math.max(most, dist(s, mad(at, way, deep))); }
  }
  return most;
}

test('a socket with a funnel for a mouth, a wider middle and a cone for an end is valid, and measures what was asked', () => {
  const parts = { p: block, h: pocket({ depth: 22, mouth: { wider: 3, over: 6 }, sections: [{ at: 0.4, radius: 9 }, { at: 0.65, radius: 7 }], end: 'cone' }, { blend: 0.6 }) }, { mesh } = valid(parts, { detail: { edge: 1 } }), axis = wayIn(parts);
  const deep = Math.max(...lining(mesh).flat().map((p) => dot(sub(p, axis.at), axis.way)));
  assert.ok(Math.abs(deep / 22 - 1) < 0.005, `${deep} mm deep`);
  // At 6 mm the funnel has ended: on the way from 6 to 9 mm wide. At the two stations it is what they say.
  const between = (t: number): number => 6 + 3 * t * t * (3 - 2 * t);
  for (const [at, want] of [[8.8, 9], [14.3, 7], [6.5, between(6.5 / 8.8)]]) { const got = radiusAt(mesh, axis, at); assert.ok(Math.abs(got / want - 1) < 0.005, `${got} mm at ${at}, ${want} asked`); }
  assert.ok(Math.max(...Array.from({ length: 5 }, (_, i) => radiusAt(mesh, axis, 1 + i))) > between(4 / 8.8), 'the mouth is wider');
  // The cone is one of 90 degrees: 2 mm further in it is 2 mm narrower.
  const [a, b] = [18, 20].map((d) => radiusAt(mesh, axis, d));
  assert.ok(Math.abs(a - b - 2) < 0.1, `${a} and ${b}`);
});

test('a pocket that bends by 45 degrees is valid, as long as asked, and turned by that much at its floor', () => {
  for (const more of [{ bend: 45 }, { sway: -45 }]) {
    const parts = { p: slab, h: pocket({ radius: 4, ...more }) }, { mesh } = valid(parts), { line, way } = planRecipe(recipe(parts)).ok!.home.get('h')!.pocket!;
    const n = line.length, last = unit(sub(line[n - 1], line[n - 2])), turn = Math.acos(dot(last, way)) / DEG;
    assert.ok(Math.abs(turn - 45) < 0.5, `${turn} degrees`);
    // The line stops at 98% of the depth, and nothing of the lining lies further on in its last direction than the floor.
    const past = Math.max(...lining(mesh).flat().map((p) => dot(sub(p, line[n - 1]), last)));
    assert.ok(Math.abs(past - 0.4) < 0.1, `${past} mm`);
  }
});

test('round ends, sections that turn, outlines and pockets in full solids are valid', () => {
  valid({ p: slab, h: pocket({ end: 'round', depth: 15 }) });
  valid({ p: slab, h: pocket({ radius: 5, section: 'rounded', depth: 18, sections: [{ at: 0.7, oval: 1.6, roundness: 0.5, turn: 45 }] }) });
  valid({ p: slab, h: pocket({ radius: undefined, outline: [[0, 8], [6, 4], [6, -4], [0, -8], [-9, -5], [-9, 5]], depth: 16, sections: [{ at: 0.8, radius: 6 }], mouth: { wider: 2, over: 4 } }) });
  valid({ p: block, h: pocket({ bend: 30, end: 'round' }) });
});

test('a pocket too near to the side is refused with the wall that would be left', () => {
  const near = issueOf({ p: bar, h: pocket({ radius: 5, depth: 15, least: 4 }, { aside: 11 }) });
  assert.deepEqual([near.code, near.parts, near.limit], ['pocket-near-side', ['h', 'p'], 4]);
  // Its far wall lies 16 mm beside the middle of a round bar, and comes out 12 mm above it. Near that rim any wall runs out to
  // nothing, so it counts from twice what is asked for further in: there it is 4 mm above the middle.
  const left = 20 - Math.hypot(12 - 8, 16);
  assert.ok(near.observed! > 0 && near.observed! < 4 && Math.abs(near.observed! - left) < 0.1, `${near.observed} mm, ${left} mm by hand`);
  assert.match(near.message, /beside the pocket 'h'/);
  valid({ p: bar, h: pocket({ radius: 5, depth: 15, least: 2 }, { aside: 11 }) });
  // One that widens until it comes out.
  assert.match(issueOf({ p: bar, h: pocket({ radius: 4, depth: 20, sections: [{ at: 0.9, radius: 25 }] }) }).code, /pocket-(near-side|too-deep)/);
});

test('what does not go together is refused by name', () => {
  const code = (more: object) => issueOf({ p: slab, h: pocket(more) }).code;
  assert.deepEqual([code({ depth: undefined, bend: 20 }), code({ end: 'round', floor: 1 }), code({ sections: [{ at: 0.5 }, { at: 0.5 }] }), code({ mouth: { wider: 2, over: 30 } }), code({ end: 'cone', depth: 5 }), code({ end: 'cone', floor: 8 })], ['unused-field', 'unused-field', 'stations-order', 'out-of-range', 'pocket-too-shallow', 'floor-too-round']);
});

test('damage: a face across the mouth and a second lining are both found', () => {
  const b = valid({ p: slab, h: pocket({ mouth: { wider: 2, over: 6 } }) }, { detail: { vertices: 8000 } }), { at, way } = wayIn({ p: slab, h: pocket({ mouth: { wider: 2, over: 6 } }) });
  const body = (from: number, spec: object): Mesh => buildRecipe({ ...emptyRecipe(), detail: { vertices: 1500 }, parts: { x: { type: 'tube', base: { position: mad(at, way, from), direction: way }, ...spec } } } as unknown as Recipe).ok!.mesh, codes = (m: Mesh): string[] => faults(b, addBody(b.mesh, 'p', m).mesh).filter((i) => i.name === 'passage').flatMap((i) => i.issues.map((q) => q.code));
  assert.ok(codes(body(1, { length: 1, radius: 5 })).includes('passage-blocked'));
  assert.ok(codes(body(5, { length: 10, radius: 4, hollow: { wall: 0.5, open: 'both' } })).includes('second-lining'));
});

test('the worked example is valid and says what it needs, and a plain pocket needs nothing new', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.funnels.ops as unknown as Op[]);
  valid(r.parts, { detail: r.detail });
  assert.ok(needsOf(r).includes('shaped-pockets'));
  assert.ok(!needsOf(applyOps(emptyRecipe(), EXAMPLES.sockets.ops as unknown as Op[])).includes('shaped-pockets'));
});
