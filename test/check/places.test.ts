// Two named places of one part that may rest on each other, on a clamp made by hand: a block with a slot in it, whose upper
// arm is bent down onto the lower one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkInterval } from '../../src/check/index.ts';
import type { CheckSubject, PlaceArea, Vec3 } from '../../src/contract/types.ts';
import { codes, item, map, subject, type Piece } from './shapes.ts';

const LONG = 30, SLOT = [5, 6] as const, TOP = 11, ROOT = 10;
/** The clamp at rest: the slot is 1 mm high, open at x = 30 and closed at x = 5. */
function clamp(): Piece {
  const xs = Array.from({ length: 13 }, (_, i) => (i * LONG) / 12), ys = [0, 2.5, 5, 7.5, 10], zs = [0, 2.5, 5, 6, 8.5, TOP], points: Vec3[] = [], triangles: [number, number, number][] = [];
  const full = (i: number, j: number, k: number): boolean => i >= 0 && i < 12 && j >= 0 && j < 4 && k >= 0 && k < 5 && !(k === 2 && xs[i] >= 5);
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): void => { const o = points.length; points.push(a, b, c, d); triangles.push([o, o + 1, o + 2], [o, o + 2, o + 3]); };
  for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 5; k++) if (full(i, j, k)) {
    const p = (a: number, b: number, c: number): Vec3 => [xs[i + a], ys[j + b], zs[k + c]];
    if (!full(i - 1, j, k)) quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0));
    if (!full(i + 1, j, k)) quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1));
    if (!full(i, j - 1, k)) quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1));
    if (!full(i, j + 1, k)) quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0));
    if (!full(i, j, k - 1)) quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0));
    if (!full(i, j, k + 1)) quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1));
  }
  return { name: 'clamp', points, triangles };
}
/** A place that is a stretch of an arm, on every side of it. Its address is x and z at rest. */
const place = (id: string, from: number, z: readonly [number, number]): PlaceArea => ({ id, part: 'clamp', areas: [{ chart: 'skin', outline: [[from / LONG, z[0] / TOP], [1, z[0] / TOP], [1, z[1] / TOP], [from / LONG, z[1] / TOP]] }] });
const PLACES = (from = 10): Partial<CheckSubject> => ({ places: [place('low', from, [0, SLOT[0]]), place('high', from, [SLOT[1], TOP])], touches: [{ a: 'low', b: 'high' }] });
/** The upper arm bent down by `down` at its end and to the side by `aside`. */
function bent(down: number, aside = 0, more = PLACES()): CheckSubject {
  const at = subject([clamp()], more), made = subject([map(clamp(), ([x, y, z]) => {
    const t = Math.max(0, (x - ROOT) / (LONG - ROOT));
    // The lower arm is wider and longer, so that no two sides are flush.
    return z >= SLOT[1] ? [x, y + aside * t, z - down * t * t] : [x + 3 * t, 5 + 1.3 * (y - 5), z];
  })], more);
  for (let v = 0; v < at.mesh.pointId.length; v++) made.mesh.uv.set([at.mesh.positions[3 * v] / LONG, at.mesh.positions[3 * v + 2] / TOP], 2 * v);
  return made;
}
const issues = (s: CheckSubject): string => JSON.stringify(check(s).items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped'));

test('two places of one part may rest on each other, no deeper than the mark', () => {
  const s = bent(1.012), report = check(s);
  assert.equal(item(report, 'self-crossing').outcome, 'pass', issues(s));
  const touch = report.contacts.find((c) => c.places)!;
  assert.deepEqual([touch.a, touch.b, touch.places, touch.state], ['clamp', 'clamp', ['low', 'high'], 'resting']);
  assert.equal(check(bent(0.5)).contacts.find((c) => c.places)!.state, 'apart');
});

test('an overlap of 0.1 mm in the places fails, and so does an arm that has gone right through', () => {
  for (const down of [1.1, 8]) {
    const report = check(bent(down)), found = item(report, 'self-crossing');
    assert.equal(found.outcome, 'fail', `${down}: ${issues(bent(down))}`);
    assert.ok(found.issues.some((i) => i.code === 'penetration' && i.observed! > 0.02), JSON.stringify(found.issues));
  }
});

test('contact outside the places fails, and names the place that is too small', () => {
  const s = bent(1.012, 0, { ...PLACES(), places: [place('low', 10, [0, 5]), place('high', 0, [8.5, TOP])] }), found = item(check(s), 'self-crossing');
  assert.equal(found.outcome, 'fail');
  assert.ok(found.issues.some((i) => i.code === 'outside-place' && i.message.includes("'high'") && i.hint!.includes("Widen the place 'high'")), JSON.stringify(found.issues));
  assert.ok(codes(check(bent(1.012, 0, {})), 'self-crossing').every((c) => c !== 'outside-place'));
  assert.equal(item(check(bent(1.012, 0, {})), 'self-crossing').outcome, 'fail');
});

test('a motion onto the places is certified; one that passes through on the way is not', () => {
  const closing = checkInterval(bent(0), bent(1.012));
  assert.equal(closing.outcome, 'pass', JSON.stringify(closing.issues));
  assert.equal(checkInterval(bent(0, 0, {}), bent(1.012, 0, {})).outcome, 'fail');
  assert.equal(checkInterval(bent(0), bent(1.1)).outcome, 'fail');
  // From beside the lower arm on one side to beside it on the other.
  const [from, to] = [bent(3, 26), bent(3, -26)];
  for (const s of [from, to]) assert.equal(item(check(s), 'self-crossing').outcome, 'pass', issues(s));
  const through = checkInterval(from, to);
  assert.equal(through.outcome, 'fail', JSON.stringify(through));
  assert.ok(through.issues.some((i) => i.code === 'penetration'), JSON.stringify(through.issues));
});

test('what is said about places is checked, and nothing said leaves the hash alone', () => {
  const wrong = (more: Partial<CheckSubject>): void => { const report = check(bent(0, 0, more)); assert.equal(report.valid, false); assert.ok(codes(report, 'self-crossing').includes('bad-declaration')); };
  wrong({ ...PLACES(), touches: [{ a: 'low', b: 'low' }] });
  wrong({ ...PLACES(), touches: [{ a: 'low', b: 'none' }] });
  wrong({ places: [{ id: 'low', part: 'none', areas: [] }] });
  const bare = bent(0, 0, {});
  assert.equal(check(bare).subjectHash, check({ ...bare, places: undefined, touches: undefined }).subjectHash);
  assert.notEqual(check(bare).subjectHash, check(bent(0)).subjectHash);
});
