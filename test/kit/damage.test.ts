// Every kind of damage, on a plain box, sheet or pair of sheets: found by today's checker for the right reason and at the right
// place, or named here as not yet found, with the issue that will find it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { buildRecipe, emptyRecipe } from '../../src/recipe/index.ts';
import { contact, subject, type Piece } from '../check/shapes.ts';
import { clashingEdges, deleteTriangle, flattenTriangle, liftPatch, openEdges, partEdge, pinhole, pointAt, pushPatch, slit, thinWall, triangleAt, turnTriangle, wallBehind, type Damaged } from './damage.ts';
import { expectFault, expectNotYetFound, withDamage } from './outcome.ts';

/** A closed slab with its middle at x = y = 0, `n` squares along each side of its faces, one across its rim. */
function slab(name: string, size: number, low: number, high: number, n = 20): Piece {
  const points: Vec3[] = [], triangles: Piece['triangles'] = [], place = (i: number, j: number, k: number): number => k * (n + 1) ** 2 + j * (n + 1) + i;
  for (const z of [low, high]) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) points.push([size * (i / n - 0.5), size * (j / n - 0.5), z]);
  const quad = (a: number, b: number, c: number, d: number): void => { triangles.push([a, b, c], [a, c, d]); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    quad(place(i, j, 1), place(i + 1, j, 1), place(i + 1, j + 1, 1), place(i, j + 1, 1));
    quad(place(i, j, 0), place(i, j + 1, 0), place(i + 1, j + 1, 0), place(i + 1, j, 0));
  }
  for (let i = 0; i < n; i++) {
    quad(place(i, 0, 0), place(i + 1, 0, 0), place(i + 1, 0, 1), place(i, 0, 1));
    quad(place(n, i, 0), place(n, i + 1, 0), place(n, i + 1, 1), place(n, i, 1));
    quad(place(i + 1, n, 0), place(i, n, 0), place(i, n, 1), place(i + 1, n, 1));
    quad(place(0, i + 1, 0), place(0, i, 0), place(0, i, 1), place(0, i + 1, 1));
  }
  return { name, points, triangles };
}
const UP: Vec3 = [0, 0, 1], TOP: Vec3 = [0, 0, 2], one = (): CheckSubject => subject([slab('sheet', 40, 0, 2)]);
/** Two sheets, the upper resting on the lower. */
const two = (): CheckSubject => subject([slab('lower', 40, 0, 2), slab('upper', 30, 2, 4)], contact('lower', 'upper'));
/** Points along y = 0 on the face that looks along `way`. */
const line = (m: Mesh, z: number, way: Vec3): number[] => [-6, -4, -2, 0, 2, 4, 6].map((x) => pointAt(m, 'sheet', [x, 0, z], way));

test('the whole shapes pass', () => {
  for (const s of [one(), two()]) { assert.deepEqual(check(s).items.flatMap((i) => i.issues), []); assert.equal(openEdges(s.mesh) + clashingEdges(s.mesh), 0); }
});

test('found today: a turned, a flat and a missing triangle, a parted weld', () => {
  const s = one(), t = triangleAt(s.mesh, 'sheet', TOP, UP), cases: [Damaged, string, string][] = [
    [turnTriangle(s.mesh, t), 'topology', 'inconsistent-winding'], [turnTriangle(s.mesh, t), 'fold', 'turned-triangle'], [flattenTriangle(s.mesh, t), 'topology', 'degenerate-triangle'],
    [deleteTriangle(s.mesh, t), 'topology', 'open-edge'], [partEdge(s.mesh, line(s.mesh, 2, UP)), 'topology', 'open-edge'],
  ];
  for (const [d, item, code] of cases) expectFault(withDamage(s, d), { item, code, near: { at: d.at, within: 3 }, before: s });
});

test('found today: a patch pushed through another sheet, and a wall pushed out behind itself', () => {
  const s = two(), d = pushPatch(s.mesh, { part: 'upper', at: [3, 2, 2], radius: 8, into: 'lower' }, [0, 0, -1]);
  assert.ok(d.measured.after < -0.99, String(d.measured.after));
  expectFault(withDamage(s, d), { item: 'penetration', code: 'penetration', near: { at: d.at, within: 8 } });
  const w = one(), through = thinWall(w.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, -0.2);
  expectFault(withDamage(w, through), { item: 'self-crossing', code: 'self-crossing', near: { at: through.at, within: 8 } });
});

test('not yet found: a thinned wall (#52), a lifted patch of a contact that is needed (#31), a pinhole and a slit (#54)', () => {
  const s = one(), t = triangleAt(s.mesh, 'sheet', TOP, UP), thin = thinWall(s.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, 0.1);
  assert.ok(Math.abs(thin.measured.after - 0.2) < 1e-9, String(thin.measured.after));
  expectNotYetFound(withDamage(s, thin), 52);
  const pair = two(), lifted = liftPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, off: 'lower' }, [0, 0, 0.5]);
  assert.ok(Math.abs(lifted.measured.after - 0.5) < 1e-9, String(lifted.measured.after));
  expectNotYetFound(withDamage(pair, lifted), 31);
  for (const d of [pinhole(s.mesh, t, 0.2), slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]), 0.4)]) {
    // One hole more, and still closed: that is why no check of the surface can object.
    assert.equal(d.measured.after, d.measured.before - 2);
    assert.equal(openEdges(d.mesh) + clashingEdges(d.mesh), 0);
    expectNotYetFound(withDamage(s, d), 54);
  }
});

test('damage that changes nothing is an error', () => {
  const s = one(), pair = two(), t = triangleAt(s.mesh, 'sheet', TOP, UP), flat = flattenTriangle(s.mesh, t).mesh;
  const nothing = /nothing was damaged/;
  assert.throws(() => thinWall(s.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, 1), nothing);
  assert.throws(() => liftPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, off: 'lower' }, [0, 0, 1e-12]), nothing);
  assert.throws(() => pushPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, into: 'lower' }, [0, 0, -1e-12]), nothing);
  assert.throws(() => flattenTriangle(flat, t), nothing);
  // These cannot leave the mesh as it was; they refuse what they cannot do.
  assert.throws(() => partEdge(s.mesh, line(s.mesh, 2, UP).slice(0, 2)), /three points/);
  assert.throws(() => pinhole(s.mesh, t, 5), /does not fit/);
  assert.throws(() => slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]), 0), /width above 0/);
  assert.throws(() => slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]).slice(1), 1), /same number/);
});

test('a fault is not accepted for another reason or at another place', () => {
  const s = one(), d = deleteTriangle(s.mesh, triangleAt(s.mesh, 'sheet', TOP, UP)), bad = withDamage(s, d), near = { at: d.at, within: 3 };
  assert.throws(() => expectFault(bad, { item: 'topology', code: 'inside-out', near }), /not with 'inside-out'/);
  assert.throws(() => expectFault(bad, { item: 'self-crossing', code: 'self-crossing', near }), /did not fail/);
  assert.throws(() => expectFault(bad, { item: 'topology', code: 'open-edge', near: { at: [15, 15, 2], within: 3 } }), /nearest is/);
  assert.throws(() => expectFault(s, { item: 'topology', code: 'open-edge', near }), /valid/);
  assert.throws(() => expectNotYetFound(bad, 54), /use expectFault/);
});

test('damage leaves the mesh it was given alone', () => {
  const s = one(), before = check(s).subjectHash, t = triangleAt(s.mesh, 'sheet', TOP, UP);
  turnTriangle(s.mesh, t); flattenTriangle(s.mesh, t); deleteTriangle(s.mesh, t); pinhole(s.mesh, t, 0.2);
  slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]), 0.4); thinWall(s.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, 0.5);
  assert.equal(check(s).subjectHash, before);
});

// ---------------------------------------------------------------- the same on what the engine makes

const made = (parts: object, contacts: object[] = []): CheckSubject => {
  const { ok, issues } = buildRecipe({ ...emptyRecipe(), detail: { vertices: 3000 }, parts, contacts });
  assert.ok(ok, JSON.stringify(issues));
  assert.ok(check(ok.subject).valid);
  return ok.subject;
};
const pipe = { type: 'tube', length: 40, radius: 8, hollow: { wall: 1.5, open: 'both' } };

test('pinholes in a round wall, also beside the seam, and in one of two joined parts: closed, and without another fault', () => {
  const s = made({ pipe }), joined = made({ post: { type: 'tube', length: 40, radius: 6 }, sheet: { type: 'sheet', on: { part: 'post', at: 0.5 }, angle: 80, length: 40, width: [[0.05, 6], [0.95, 6]], thickness: 1.5 } });
  const holes = (s: CheckSubject, part: string, places: Vec3[], way?: Vec3): number => places.filter((p) => {
    let d: Damaged;
    // Where an edge lies behind the place, it says so.
    try { d = pinhole(s.mesh, triangleAt(s.mesh, part, p, way), 0.05); } catch (error) { assert.match(String(error), /does not fit/); return false; }
    expectNotYetFound(withDamage(s, d), 54);
    return true;
  }).length;
  const round = holes(s, 'pipe', Array.from({ length: 24 }, (_, i) => { const a = (i * Math.PI) / 12; return [8 * Math.cos(a), 8 * Math.sin(a), 12 + i / 2]; })), flat = holes(joined, 'sheet', Array.from({ length: 10 }, (_, i) => [-14 - 2 * i, 0, 24]), UP);
  assert.ok(round >= 12 && flat >= 5, `${round} of 24 and ${flat} of 10 fitted`);
});

test('a slit in a round wall', () => {
  const s = made({ pipe }), row = (r: number, way: number): number[] => { const out: number[] = []; for (let z = 14; z <= 26; z += 0.25) { const p = pointAt(s.mesh, 'pipe', [r, 0, z], [way, 0, 0]); if (!out.includes(p)) out.push(p); } return out; };
  const d = slit(s.mesh, row(8, 1), row(6.5, -1), 0.3);
  assert.deepEqual([openEdges(d.mesh), clashingEdges(d.mesh)], [0, 0]);
  expectNotYetFound(withDamage(s, d), 54);
});

test('thinning a round wall leaves the wall across from it alone', () => {
  const s = made({ pipe }), wall = (m: Mesh, x: number): number => wallBehind(m, triangleAt(m, 'pipe', [x, 0, 20], [Math.sign(x), 0, 0])), far = wall(s.mesh, -8), d = thinWall(s.mesh, { part: 'pipe', at: [8, 0, 20], radius: 4, out: [1, 0, 0] }, 0.1);
  assert.equal(wall(d.mesh, -8), far);
  assert.ok(Math.abs(d.measured.before - 1.5) < 0.05 && d.measured.after < 0.2 && d.measured.after > 0, JSON.stringify(d.measured));
  assert.ok(wall(d.mesh, 8) < 0.3);
  expectNotYetFound(withDamage(s, d), 52);
});

test('a rod in a sleeve: the gap is the one on the side it is pushed to', () => {
  const s = made({ sleeve: { ...pipe, radius: 10 }, rod: { type: 'tube', length: 30, radius: 7, base: { position: [0, 0, 5] } } }), push = (mm: number): Damaged => pushPatch(s.mesh, { part: 'rod', at: [7, 0, 20], radius: 4, into: 'sleeve' }, [mm, 0, 0]);
  const near = push(1), through = push(2);
  assert.ok(Math.abs(near.measured.before - 1.5) < 0.1 && Math.abs(near.measured.after - 0.5) < 0.1, JSON.stringify(near.measured));
  assert.ok(check(withDamage(s, near)).valid);
  assert.ok(Math.abs(through.measured.after + 0.5) < 0.1, JSON.stringify(through.measured));
  expectFault(withDamage(s, through), { item: 'penetration', code: 'undeclared-contact', near: { at: through.at, within: 4 }, before: s });
});
