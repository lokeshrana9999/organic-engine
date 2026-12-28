// A mesh that goes by the error the recipe allows: how far it lies off the shape, what stays the same, and what is said when the triangles run out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearest } from '../../src/check/bodies.ts';
import { check } from '../../src/check/index.ts';
import { touchesOf } from '../../src/check/places.ts';
import { prepare } from '../../src/check/prepare.ts';
import type { CheckReport, Issue, Mesh, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { writeAt } from '../../src/recipe/paths.ts';
import { buildRecipe, emptyRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { areaOf, flattenTriangle, turnTriangle } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';
import { len, sub } from '../support.ts';

const recipe = (parts: object, detail: object, more: object = {}): Recipe => ({ ...emptyRecipe(), detail, parts, ...more }) as unknown as Recipe;
const build = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const refused = (r: Recipe): Issue => { const { ok, issues } = buildRecipe(r); assert.equal(ok, undefined, 'it was built'); return issues[0]; };
const valid = (b: Built): CheckReport => { const report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.issues.length))); return report; };
/** The largest distance from points of the exact shape, the vertices of a finer mesh, to a mesh. */
function farthest(fine: Mesh, mesh: Mesh, step: number): number {
  const m = prepare(mesh);
  let most = 0;
  for (let v = 0; v < fine.pointId.length; v += step) most = Math.max(most, nearest(m, [0], [fine.positions[3 * v], fine.positions[3 * v + 1], fine.positions[3 * v + 2]]).distance);
  return most;
}
const longest = ({ mesh: m }: Built, t: number): number => { const at = (i: number): Vec3 => { const v = m.indices[3 * t + i]; return [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]]; }; return Math.max(...[0, 1, 2].map((i) => len(sub(at(i), at((i + 1) % 3))))); };

test('a strip rolled into three turns with thin, narrow ends keeps to each error asked for, and halving it never makes it worse', () => {
  const strip = { roll: { type: 'sheet', length: 235, width: [[0.02, 6], [0.5, 20], [0.98, 5]], outline: 'smooth', thickness: [[0, 1], [0.15, 2], [0.85, 2], [1, 1]], effects: { roll: { do: 'bend', amount: 1080, profile: [[0, 1], [0.1, 0.632], [0.25, 0.458], [0.5, 0.343], [0.75, 0.287], [1, 0.25]] } } } };
  const fine = build(recipe(strip, { edge: 0.7 })).mesh, off = [0.3, 0.15, 0.075].map((error) => {
    const b = build(recipe(strip, { error })), got = farthest(fine, b.mesh, 7);
    assert.ok(check(b.subject).valid);
    assert.deepEqual(b.notes, []);
    assert.ok(got < error, `${got} for ${error}`);
    return got;
  });
  assert.ok(off[1] <= off[0] && off[2] <= off[1], off.join());
});

const bent = { b: { type: 'sheet', length: 140, width: [[0.03, 40], [0.97, 40]], thickness: 3, keepWall: 0.9, effects: { f: { do: 'fold', at: 0.5, amount: 180, radius: 4 } } } };
const NAMED = { places: { one: { part: 'b', along: [0, 0.2] }, two: { part: 'b', along: [0.8, 1] } }, touches: [{ a: 'one', b: 'two' }] };

test('triangles are small where the shape curves and large where it is flat, and more so than with one length for all', () => {
  const b = build(recipe({ s: { type: 'sheet', length: 140, width: [[0.03, 60], [0.97, 60]], thickness: 3, effects: { f: { do: 'fold', at: 0.5, amount: 90, radius: 4 } } } }, { error: 0.05 })), flat: number[] = [], curved: number[] = [];
  valid(b);
  for (let t = 0; t < b.triangles; t++) { const [v] = [b.mesh.indices[3 * t]], u = b.mesh.uv[2 * v + 1]; if (b.mesh.vertexChart[v] === 0) (Math.abs(u - 0.5) < 0.02 ? curved : u > 0.2 && u < 0.3 ? flat : []).push(longest(b, t)); }
  assert.ok(curved.length && flat.length && Math.max(...flat) > 3 * Math.max(...curved), `${Math.max(...flat)} and ${Math.max(...curved)}`);
});

test('places, walls and touches keep the same material at every error', () => {
  const made = [0.2, 0.05].map((error) => build(recipe(bent, { error }, NAMED)));
  const seen = made.map((b) => {
    const report = valid(b), m = b.mesh, [x] = touchesOf(b.subject), area = (inside: Uint8Array): number => { let sum = 0; inside.forEach((n, t) => { if (n === 3) sum += areaOf(m, t); }); return sum; };
    assert.ok((report.items.find((i) => i.name === 'walls')!.measured.leastShare as number) > 0.9);
    return [area(x.inA), area(x.inB)];
  });
  // What lies in a place but for the triangles on its border, which are finer there.
  for (const k of [0, 1]) assert.ok(Math.abs(seen[0][k] - seen[1][k]) < 0.15 * seen[1][k], JSON.stringify(seen));
});

test('raised patterns get the triangles they need', () => {
  const b = build(recipe({ s: { type: 'sheet', length: 60, width: [[0.03, 40], [0.97, 40]], thickness: 3, effects: { r: { do: 'relief', amount: 0.6, field: { make: 'bumps', count: 3 }, where: { along: [0.3, 0.6], face: 'front' } } } } }, { error: 0.05 }));
  valid(b);
  const exact = b.subject.resolve!, m = prepare(b.mesh), id = b.mesh.parts[0].charts[0].id;
  let most = 0;
  for (let i = 0; i < 1500; i++) most = Math.max(most, nearest(m, [0], exact('s', id, (i * 0.618034) % 1, 0.3 + 0.3 * (i / 1500))!).distance);
  assert.ok(most < 0.05, String(most));
});

test('too few triangles are said with place and error, and nothing that depends on it comes out valid', () => {
  const short = build(recipe(bent, { error: 0.02, triangles: 6000 }, NAMED)), report = check(short.subject), note = short.notes.find((n) => n.code === 'too-coarse');
  assert.ok(short.triangles <= 6000, String(short.triangles));
  assert.ok(note && note.at && note.observed! > 0.02 && note.limit === 0.02, JSON.stringify(short.notes));
  assert.equal(report.valid, false);
  const item = report.items.find((i) => i.name === 'fineness')!;
  assert.equal(item.outcome, 'unresolved');
  assert.ok(item.issues.some((i) => i.code === 'too-coarse' && i.message.includes("the wall of 'b'")), JSON.stringify(item));
  // With nothing claimed about it the mesh is what it is, and the note stays.
  const plain = build(recipe({ b: { ...bent.b, keepWall: undefined } }, { error: 0.02, triangles: 6000 }));
  valid(plain);
  assert.ok(plain.notes.some((n) => n.code === 'too-coarse'));
});

test('a turned face and one without area are found at their place', () => {
  const b = build(recipe(bent, { error: 0.1 })), t = b.triangles >> 1;
  valid(b);
  for (const [damage, item, code] of [[turnTriangle(b.mesh, t), 'topology', 'inconsistent-winding'], [flattenTriangle(b.mesh, t), 'topology', 'degenerate-triangle']] as const) expectFault(withDamage(b.subject, damage), { item, code, near: { at: damage.at, within: 6 }, before: b.subject });
});

test('the ways to say how fine a mesh is exclude each other, and an edit takes the last one', () => {
  assert.equal(refused(recipe(bent, { error: 0.1, vertices: 3000 })).code, 'two-ways');
  assert.equal(refused(recipe(bent, { vertices: 3000, triangles: 5000 })).code, 'unused-field');
  const r = recipe(bent, { vertices: 3000 });
  writeAt(r, 'detail.error', 0.1); writeAt(r, 'detail.triangles', 9000);
  assert.deepEqual(r.detail, { error: 0.1, triangles: 9000 });
  writeAt(r, 'detail.edge', 2);
  assert.deepEqual(r.detail, { edge: 2 });
});

test('joined and pierced parts are made by their error as well', () => {
  const b = build(recipe({ p: { type: 'tube', radius: 8, length: 80, effects: { b: { do: 'bend', amount: 70 } } }, q: { type: 'tube', radius: 4, length: 40, on: { part: 'p', at: 0.5 }, angle: 80 }, h: { type: 'hole', on: { part: 'p', at: 0.8 }, radius: 2 } }, { error: 0.08 }));
  valid(b);
});

test('the worked example comes out valid', () => {
  const b = build(applyOps(emptyRecipe(), EXAMPLES.scroll.ops as unknown as Op[]));
  valid(b);
  assert.deepEqual(b.notes.filter((n) => n.code === 'too-coarse'), []);
});
