// Creases at the rims of holes, whose walls are faces of the part they go through and no declared join.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckItem, CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, combine, mul } from '../../src/math/vec.ts';
import { buildRecipe, emptyRecipe, type Recipe } from '../../src/recipe/index.ts';

const panel = { type: 'sheet', length: 80, width: [[0.1, 50], [0.9, 50]], thickness: 3 }, pipe = { type: 'tube', length: 80, radius: 14, hollow: { wall: 3, open: 'both' } };
const pierced = (p: object, hole: object = {}): CheckSubject => {
  const { ok, issues } = buildRecipe({ ...emptyRecipe(), detail: { edge: 3 }, parts: { p, h: { type: 'hole', on: { part: 'p' }, radius: 6, ...hole } } } as unknown as Recipe);
  assert.ok(ok, JSON.stringify(issues));
  return ok.subject;
};
const joinOf = (s: CheckSubject): CheckItem => check(s).items.find((i) => i.name === 'join')!;

/** The same mesh with the places on the roundings moved: `to` gets the two ends of the way across, the place itself, and how far over it is. */
function reshaped(s: CheckSubject, to: (from: Vec3, end: Vec3, p: Vec3, v: number) => Vec3): CheckSubject {
  const { mesh } = s, positions = mesh.positions.slice(), moved = new Map<number, Vec3>();
  mesh.vertexChart.forEach((c, v) => {
    const { name, charts } = mesh.parts[mesh.vertexPart[v]], id = charts[c]?.id;
    if (!id?.includes(':rim')) return;
    const [u, over] = [mesh.uv[2 * v], mesh.uv[2 * v + 1]], end = (at: number): Vec3 => s.resolve!(name, id, u, at)!;
    moved.set(mesh.pointId[v], to(end(0), end(1), [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]], over));
  });
  mesh.pointId.forEach((id, v) => { const p = moved.get(id); if (p) positions.set(p, 3 * v); });
  return { ...s, mesh: { ...mesh, positions } };
}

test('round rims are smooth, also tight ones, wide holes in thin walls and holes through a pipe', () => {
  for (const s of [pierced(panel), pierced(panel, { round: 0.5 }), pierced({ ...panel, length: 100, width: [[0.1, 80], [0.9, 80]] }, { radius: 20 }), pierced(pipe, { radius: 5 })]) {
    const { outcome, measured, issues } = joinOf(s);
    assert.equal(outcome, 'pass', JSON.stringify(issues));
    assert.equal(measured.holes, 1);
  }
});

test('a rim cut off flat is a crease, whoever vouches for its places', () => {
  for (const [p, hole] of [[panel, {}], [panel, { round: 0.5 }], [pipe, { radius: 5 }]] as const) {
    const flat = reshaped(pierced(p, hole), (a, b, _, v) => combine(1 - v, a, v, b, 0, a));
    for (const s of [flat, { ...flat, resolve: undefined }]) {
      const { outcome, issues } = joinOf(s);
      assert.equal(outcome, 'fail');
      assert.deepEqual([issues[0].code, issues[0].parts], ['rim-crease', ['p']]);
      assert.ok(issues[0].observed! > 30 && issues[0].message.includes("'h'"), JSON.stringify(issues[0]));
    }
  }
});

test('the one rim of a pocket is looked at too: round it passes, cut off flat it is a crease', () => {
  for (const [p, hole] of [[{ ...panel, thickness: 12 }, { depth: 5 }], [panel, { radius: 15, depth: 2 }]] as const) {
    const s = pierced(p, hole), { outcome, measured, issues } = joinOf(s);
    assert.equal(outcome, 'pass', JSON.stringify(issues));
    assert.equal(measured.holes, 1);
    const flat = joinOf(reshaped(s, (a, b, _, v) => combine(1 - v, a, v, b, 0, a)));
    assert.equal(flat.outcome, 'fail');
    assert.deepEqual([flat.issues[0].code, flat.issues[0].parts], ['rim-crease', ['p']]);
  }
});

test('a rounding that is a little too flat to run on into the faces does not pass', () => {
  // Between the round and the flat cut: a kink of about a third of the flat one's at both ends.
  const { outcome, issues } = joinOf(reshaped(pierced(panel), (a, b, p, v) => add(mul(p, 0.7), mul(combine(1 - v, a, v, b, 0, a), 0.3))));
  assert.notEqual(outcome, 'pass');
  assert.ok(issues[0].code.startsWith('rim-'));
});

test('a hole with no rounding at all is a crease', () => {
  const s = pierced(panel), { mesh } = s, charts = mesh.parts[0].charts.map((c) => c.id);
  // Cut off square, with the flat half of each rounding called the panel's and the other the wall's.
  const wall = charts.indexOf('h:side'), renamed: Mesh = { ...mesh, vertexChart: mesh.vertexChart.map((c, v) => (!charts[c]?.includes(':rim') ? c : mesh.uv[2 * v + 1] < 0.5 - 1e-6 ? 0 : wall)) };
  // The corner lies on the last row that is called the panel's, or it would be cut off by the row after it.
  const corner = Math.max(...Array.from(mesh.vertexChart, (c, v) => (charts[c]?.includes(':rim') && mesh.uv[2 * v + 1] < 0.5 - 1e-6 ? mesh.uv[2 * v + 1] : 0)));
  const square = reshaped(s, (a, b, p, v) => [a[0], b[1], b[2]].map((x, i) => (v <= corner ? a[i] + (v / corner) * (x - a[i]) : x + ((v - corner) / (1 - corner)) * (b[i] - x))) as unknown as Vec3);
  for (const resolve of [s.resolve, undefined]) {
    const { outcome, issues } = joinOf({ ...s, resolve, mesh: { ...renamed, positions: square.mesh.positions } });
    assert.equal(outcome, 'fail');
    assert.equal(issues[0].code, 'rim-crease');
  }
});
