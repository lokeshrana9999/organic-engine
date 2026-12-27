// Every kind of damage, on a plain box, sheet or pair of sheets: found by today's checker for the right reason and at the right
// place, or named here as not yet found, with the issue that will find it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckSubject, Mesh, Vec3 } from '../../src/contract/types.ts';
import { contact, subject, type Piece } from '../check/shapes.ts';
import { clashingEdges, deleteTriangle, flattenTriangle, liftPatch, openEdges, partEdge, pinhole, pointAt, pushPatch, slit, thinWall, triangleAt, turnTriangle, type Damaged } from './damage.ts';
import { expectFault, expectNotYetFound } from './outcome.ts';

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
const withMesh = (s: CheckSubject, { mesh }: Damaged): CheckSubject => ({ ...s, mesh });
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
  for (const [d, item, code] of cases) expectFault(withMesh(s, d), { item, code, near: { at: d.at, within: 3 } });
});

test('found today: a patch pushed through another sheet, and a wall pushed out behind itself', () => {
  const s = two(), d = pushPatch(s.mesh, { part: 'upper', at: [3, 2, 2], radius: 8, into: 'lower' }, [0, 0, -1]);
  assert.ok(d.measured.after < -0.99, String(d.measured.after));
  expectFault(withMesh(s, d), { item: 'penetration', code: 'penetration', near: { at: d.at, within: 8 } });
  const w = one(), through = thinWall(w.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, -0.2);
  expectFault(withMesh(w, through), { item: 'self-crossing', code: 'self-crossing', near: { at: through.at, within: 8 } });
});

test('not yet found: a thinned wall (#52), a lifted patch of a contact that is needed (#31), a pinhole and a slit (#54)', () => {
  const s = one(), t = triangleAt(s.mesh, 'sheet', TOP, UP), thin = thinWall(s.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, 0.1);
  assert.ok(Math.abs(thin.measured.after - 0.2) < 1e-9, String(thin.measured.after));
  expectNotYetFound(withMesh(s, thin), 52);
  const pair = two(), lifted = liftPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, off: 'lower' }, [0, 0, 0.5]);
  assert.ok(Math.abs(lifted.measured.after - 0.5) < 1e-9, String(lifted.measured.after));
  expectNotYetFound(withMesh(pair, lifted), 31);
  for (const d of [pinhole(s.mesh, t, 0.2), slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]), 0.4)]) {
    // One hole more, and still closed: that is why no check of the surface can object.
    assert.equal(d.measured.after, d.measured.before - 2);
    assert.equal(openEdges(d.mesh) + clashingEdges(d.mesh), 0);
    expectNotYetFound(withMesh(s, d), 54);
  }
});

test('damage that changes nothing is an error', () => {
  const s = one(), pair = two(), t = triangleAt(s.mesh, 'sheet', TOP, UP), flat = flattenTriangle(s.mesh, t).mesh;
  const nothing = /nothing was damaged/;
  assert.throws(() => thinWall(s.mesh, { part: 'sheet', at: TOP, radius: 8, out: UP }, 1), nothing);
  assert.throws(() => liftPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, off: 'lower' }, [0, 0, 1e-12]), nothing);
  assert.throws(() => pushPatch(pair.mesh, { part: 'upper', at: [0, 0, 2], radius: 8, into: 'lower' }, [0, 0, -1e-12]), nothing);
  assert.throws(() => flattenTriangle(flat, t), nothing);
  // These four cannot leave the mesh as it was; they refuse what they cannot do.
  assert.throws(() => partEdge(s.mesh, line(s.mesh, 2, UP).slice(0, 2)), /three points/);
  assert.throws(() => pinhole(s.mesh, t, 5), /does not fit/);
  assert.throws(() => slit(s.mesh, line(s.mesh, 2, UP), line(s.mesh, 0, [0, 0, -1]).slice(1), 1), /same number/);
});

test('a fault is not accepted for another reason or at another place', () => {
  const s = one(), d = deleteTriangle(s.mesh, triangleAt(s.mesh, 'sheet', TOP, UP)), bad = withMesh(s, d), near = { at: d.at, within: 3 };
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
