// Holes that stop inside a part: their depth, their floor, and what is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { Mesh, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { summarise } from '../../src/engine/numbers.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { dot, sub } from '../../src/math/vec.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { buildRecipe, coloursOf, emptyRecipe, planRecipe, readRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: object, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, ...more, parts }) as Recipe;
const valid = (parts: object, more: object = {}): Built => {
  const { ok, issues } = buildRecipe(recipe(parts, more));
  assert.ok(ok, JSON.stringify(issues.slice(0, 2)));
  const report = check(ok.subject);
  assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2)));
  return ok;
};
const refused = (parts: object) => { const { ok, issues } = buildRecipe(recipe(parts)); assert.equal(ok, undefined); return issues[0]; };

const slab = (more: object = {}) => ({ type: 'sheet', length: 80, width: [[0.1, 50], [0.9, 50]], thickness: 12, ...more });
const thin = { type: 'sheet', length: 80, width: [[0.1, 50], [0.9, 50]], thickness: 3 };
const pocket = (more: object = {}, on: object = {}) => ({ type: 'hole', on: { part: 'p', ...on }, radius: 6, depth: 5, ...more });

/** Points minus edges plus triangles: 2 for a ball, 0 for a ring. */
const euler = ({ mesh: m }: Built): number => {
  const points = new Set<number>(), edges = new Set<string>();
  for (let i = 0; i < m.indices.length; i++) { const a = m.pointId[m.indices[i]], b = m.pointId[m.indices[i % 3 === 2 ? i - 2 : i + 1]]; points.add(a); edges.add(a < b ? `${a},${b}` : `${b},${a}`); }
  return points.size - edges.size + m.indices.length / 3;
};
/** Corners on the wall and the floor of the pocket 'h'. */
const onWall = (m: Mesh): Vec3[] => Array.from(m.vertexChart, (c, v): Vec3 | undefined => (m.parts[m.vertexPart[v]].charts[c]?.id === 'h:side' ? [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]] : undefined)).filter((p) => p !== undefined);

test('a pocket in a thick sheet, in a full solid and in the wall of a pipe adds no way through', () => {
  for (const [p, h] of [
    [slab(), pocket()],
    [{ type: 'solid', length: 60, sections: [{ at: 0.5, width: 40, height: 40 }] }, pocket({ depth: 12 })],
    [{ type: 'tube', length: 80, radius: 20, hollow: { wall: 6, open: 'both' } }, pocket({ radius: 4, depth: 4 })],
    [thin, pocket({ radius: 15, depth: 2 })],
  ] as const) assert.equal(euler(valid({ p, h })), euler(valid({ p })), JSON.stringify(h));
});

test('it is as deep as asked, square to its axis, with a flat floor', () => {
  const ok = valid({ p: slab(), h: pocket() }), c = ok.carriers.get('p')!, face = c.evaluate('front', 0.5, 0.5), other = c.evaluate('back', 0.5, 0.5), floor = c.evaluate('h:side', 0, 0);
  const up = Math.abs(dot(sub(floor.point, face.point), face.normal)) < Math.abs(dot(sub(floor.point, other.point), face.normal)) ? face : other, deep = onWall(ok.mesh).map((p) => dot(sub(up.point, p), up.normal));
  assert.ok(Math.abs(Math.max(...deep) - 5) < 0.01, `${Math.max(...deep)} mm`);
  assert.ok(deep.filter((d) => Math.abs(d - 5) < 1e-6).length > 5);
});

test('the wall runs over into the floor without a kink, however tight the rounding', () => {
  for (const floor of [0.02, 0.5, 6]) {
    const c = valid({ p: slab(), h: pocket({ floor, depth: 8 }) }).carriers.get('p')!, turn = c.charts.find((x) => x.id === 'h:side')!.floor!;
    for (const at of [turn, ...(floor < 6 ? [turn - (floor * Math.PI) / 2 / ((6 - floor + (floor * Math.PI) / 2) / turn)] : [])]) for (const u of [0, 0.3, 0.7]) {
      assert.ok(dot(c.evaluate('h:side', u, at - 1e-7).normal, c.evaluate('h:side', u, at + 1e-7).normal) > 1 - 1e-6, `${floor} mm at ${at}`);
    }
  }
});

test('oval, rounded, outlined, slanted and round-ended pockets', () => {
  const outline = [[0, 8], [6, 4], [6, -4], [0, -8], [-9, -5], [-9, 5]];
  for (const more of [{ oval: 1.6 }, { section: 'rounded', roundness: 0.4 }, { radius: undefined, outline }, { angle: 70 }, { floor: 6, depth: 8 }, { round: 1 }]) valid({ p: slab(), h: pocket(more) });
});

test('a pocket that is too deep says how deep it can be, and that deep it is valid', () => {
  const issue = refused({ p: slab(), h: pocket({ depth: 11.5 }) });
  assert.equal(issue.code, 'pocket-too-deep');
  assert.ok(Math.abs(issue.limit! - 10.8) < 0.01, `${issue.limit}`);
  valid({ p: slab(), h: pocket({ depth: issue.limit }) });
  assert.equal(refused({ p: slab(), h: pocket({ depth: 30 }) }).code, 'pocket-too-deep');
});

test('a pocket too shallow for its roundings says how deep it has to be, and that deep it is valid', () => {
  for (const more of [{ depth: 2, floor: 2 }, { depth: 1.5, floor: 1, round: 1.5 }]) {
    const issue = refused({ p: slab(), h: pocket(more) });
    assert.equal(issue.code, 'pocket-too-shallow', issue.message);
    assert.ok(issue.limit! > more.depth && /round.*floor/.test(issue.hint!));
    valid({ p: slab(), h: pocket({ ...more, depth: issue.limit }) });
  }
});

test('a floor without a depth, and one rounder than the pocket is wide, are refused', () => {
  assert.equal(refused({ p: slab(), h: pocket({ depth: undefined, floor: 1 }) }).code, 'unused-field');
  const issue = refused({ p: slab(), h: pocket({ floor: 7, depth: 9 }) });
  assert.deepEqual([issue.code, Math.round(issue.limit!)], ['floor-too-round', 6]);
});

test('its floor goes by its name in colours and numbers, and it bends along in a clip', () => {
  const r = recipe({ p: slab({ thickness: 6, effects: { round: { do: 'bend', amount: 5 } } }), h: pocket({ depth: 3, colour: '#112233' }) }), ok = valid(r.parts);
  assert.equal(coloursOf(readRecipe(r).ok!, ok.owns).h, '#112233');
  assert.ok(summarise(ok).parts.h.areaMm2 > Math.PI * 36);
  const got = makeFilm(ok, planRecipe(r).ok!, r, { id: 'c', label: 'Bend', seconds: 0.5, loop: false, drives: [{ path: 'parts.p.effects.round.amount', to: [[0, 5], [0.5, 25]] }] });
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues), []);
});

test('the worked example comes out valid, with every pocket on its own', () => {
  const { ok, issues } = buildRecipe(applyOps(emptyRecipe(), EXAMPLES.sockets.ops as unknown as Op[]));
  assert.ok(ok, JSON.stringify(issues.slice(0, 2)));
  const report = check(ok.subject);
  assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2)));
  assert.equal(ok.mesh.parts.flatMap((p) => p.charts).filter((c) => c.id.endsWith(':rim')).length, 5);
});
