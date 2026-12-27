// A soft solid pressed between two flat sheets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/check/index.ts';
import type { Issue, Mesh, Vec3 } from '../../../src/contract/types.ts';
import { applyOps, EditError, type Op } from '../../../src/engine/edits.ts';
import { cross, dot, len, mad, sub, unit } from '../../../src/math/vec.ts';
import { EXAMPLES } from '../../../src/mcp/examples.ts';
import { makeFilm } from '../../../src/motion/film.ts';
import { buildRecipe, emptyRecipe, planRecipe, type Built, type Recipe } from '../../../src/recipe/index.ts';
import { random } from '../../support.ts';

/** A cushion 24 mm high with its middle at z = 0, and a sheet 2 mm thick with a face at z, looking up or down at it. */
const cushion = { type: 'solid', base: { position: [-30, 0, 0], direction: [1, 0, 0] }, length: 60, seam: [0, 1, 0], sections: [{ at: 0.3, width: 50, height: 24 }, { at: 0.7, width: 50, height: 24 }] };
const sheet = (z: number, more: object = {}) => ({ type: 'sheet', base: { position: [-70, 0, z + 1], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 140, width: [[0.05, 120], [0.95, 120]], thickness: 2, ...more });
/** Height of a solid at rest that lies along z = 0. */
const tall = (solid: object): number => { const { positions } = built({ ...emptyRecipe(), detail: { edge: 0.6 }, parts: { c: solid } } as unknown as Recipe).mesh; let most = 0; for (let i = 2; i < positions.length; i += 3) most = Math.max(most, Math.abs(positions[i])); return 2 * most; };
/** Pressed by a share of its height, from both sides alike. */
const pressedBy = (share: number, solid: object = cushion, height = tall(solid)): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, parts: { c: { ...solid, press: { plate: 'top', base: 'low' } }, top: sheet((height * (1 - share)) / 2), low: sheet((-height * (1 - share)) / 2 - 2) } }) as unknown as Recipe;
const built = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues.slice(0, 2))); return ok; };
const valid = (r: Recipe): Built => { const ok = built(r), report = check(ok.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues).slice(0, 2))); return ok; };
const refused = (r: Recipe): Issue => { const { ok, issues } = buildRecipe(r); assert.equal(ok, undefined); return issues[0]; };
const volume = ({ positions: p, indices }: Mesh): number => { let sum = 0; for (let i = 0; i < indices.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k): Vec3 => { const v = 3 * indices[i + k]; return [p[v], p[v + 1], p[v + 2]]; }); sum += dot(a, cross(b, c)) / 6; } return sum; };
const HIGH = tall(cushion);

test('a cushion pressed by up to 40% of its height is valid, keeps its volume and rests on both sheets', () => {
  const plain = built({ ...pressedBy(0), parts: { c: cushion } } as unknown as Recipe).carriers.get('c')!, was = volume(plain.tessellate(0.6));
  for (const share of [0, 0.1, 0.2, 0.3, 0.4]) {
    const ok = valid(pressedBy(share)), c = ok.carriers.get('c')!, now = volume(c.tessellate(0.6)), contact = check(ok.subject).items.find((i) => i.name === 'penetration')!;
    assert.ok(Math.abs(now / was - 1) < 1e-3, `${now} of ${was} mm3 at ${share}`);
    assert.equal(ok.subject.contacts.length, 2);
    assert.deepEqual([contact.outcome, contact.issues], ['pass', []]);
    const note = ok.notes.find((n) => n.code === 'pressed')!;
    assert.ok(Math.abs(note.observed! - share) < 0.01, note.message);
    if (share === 0.2) assert.ok([...note.message.matchAll(/over ([\d.]+) mm2/g)].every(([, a]) => Number(a) > 10), note.message);
  }
});

test('with the sheets no nearer than its height it is what it is without them, to the last bit', () => {
  const r = pressedBy(-0.1), apart = built(r).carriers.get('c')!, alone = built({ ...r, parts: { c: cushion } } as unknown as Recipe).carriers.get('c')!, next = random(5);
  for (let i = 0; i < 50; i++) { const u = next(), v = next(); assert.deepEqual(apart.evaluate('side', u, v).point, alone.evaluate('side', u, v).point); }
});

test('its slopes, normals and bends are those of its points', () => {
  const c = built(pressedBy(0.3)).carriers.get('c')!, next = random(11), h = 1e-5;
  for (let i = 0; i < 60; i++) {
    const u = 0.05 + 0.9 * next(), v = 0.1 + 0.8 * next(), s = c.evaluate('side', u, v), at = (x: number, y: number) => c.evaluate('side', x, y);
    for (const [d, a, b] of [[s.du, at(u + h, v), at(u - h, v)], [s.dv, at(u, v + h), at(u, v - h)]] as const) assert.ok(len(sub(d, sub(a.point, b.point).map((x) => x / (2 * h)) as unknown as Vec3)) < 1e-4 * (1 + len(d)), `slope at ${u}, ${v}`);
    assert.ok(dot(s.normal, unit(cross(s.du, s.dv))) > 1 - 1e-9);
    // Twice the mean bend, from how the normals turn along two directions square to each other.
    const e = unit(s.du), g = unit(mad(s.dv, e, -dot(s.dv, e))), by = (d: Vec3): number => { const [E, F, G] = [dot(s.du, s.du), dot(s.du, s.dv), dot(s.dv, s.dv)], [p, q] = [dot(d, s.du), dot(d, s.dv)], det = E * G - F * F, x = (G * p - F * q) / det, y = (E * q - F * p) / det, k = 1e-3; return -dot(sub(at(u + k * x, v + k * y).normal, at(u - k * x, v - k * y).normal), d) / (2 * k); };
    const sum = by(e) + by(g);
    assert.ok(Math.abs(sum - s.curvature[0] - s.curvature[1]) < 0.02 * (1 + Math.abs(sum)) , `${sum} and ${s.curvature} at ${u}, ${v}`);
  }
});

test('a bent bean and a flat bar of several sections, and one pressed from one side', () => {
  const bean = { ...cushion, length: 70, sections: [{ at: 0.3, width: 26, height: 24 }, { at: 0.7, width: 26, height: 24 }], effects: { round: { do: 'bend', amount: 60 } } };
  const bar = { ...cushion, base: { position: [-40, 0, 0], direction: [1, 0, 0] }, length: 80, sections: [{ at: 0.1, width: 20, height: 14 }, { at: 0.5, width: 30, height: 18 }, { at: 0.9, width: 20, height: 14 }] };
  valid(pressedBy(0.2, bean));
  valid(pressedBy(0.2, bar));
  const r = pressedBy(0.2), ok = valid({ ...r, parts: { ...r.parts, low: sheet(-15 - 2) } } as unknown as Recipe);
  assert.match(ok.notes.find((n) => n.code === 'pressed')!.message, /'low' over 0.0 mm2/);
});

test('the sheet comes down on it and goes up again in a clip', () => {
  const r = pressedBy(0), z = HIGH / 2 + 1, ok = valid(r);
  const got = makeFilm(ok, planRecipe(r).ok!, r, { id: 'press', label: 'Press', seconds: 1, loop: true, drives: [{ path: 'parts.top.base.position.2', to: [[0, z + 1], [0.5, z - 7], [1, z + 1]] }] });
  assert.ok(got.ok, got.issues[0]?.message);
  assert.deepEqual(got.ok.items.filter((i) => i.outcome !== 'pass').flatMap((i) => i.issues), []);
});

test('pressed too far says how close the sheets may come, and that close it is valid', () => {
  const issue = refused(pressedBy(0.6));
  assert.equal(issue.code, 'pressed-too-far');
  assert.ok(Math.abs(issue.limit! - 0.6 * HIGH) < 0.02, `${issue.limit}`);
  valid(pressedBy(1 - (issue.limit! + 0.001) / HIGH));
});

test('a sheet that is too small, bent, tilted or no plain sheet is refused, and so is a solid that is not alone', () => {
  const r = pressedBy(0.2), code = (parts: object): string => refused({ ...r, parts: { ...r.parts, ...parts } } as unknown as Recipe).code, small = refused({ ...r, parts: { ...r.parts, top: sheet(9.6, { base: { position: [-25, 0, 10.6], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 50 }) } } as unknown as Recipe);
  assert.equal(small.code, 'plate-too-small');
  assert.ok(small.limit! > 60 && small.limit! < 90, small.message);
  assert.equal(code({ top: sheet(9.6, { bend: 20 }) }), 'press-not-flat');
  assert.equal(code({ top: sheet(9.6, { base: { position: [-70, 0, 10.6], direction: [1, 0, 0.01], facing: [0, 0, 1] } }) }), 'press-not-flat');
  assert.equal(code({ h: { type: 'hole', on: { part: 'top' } } }), 'press-not-flat');
  assert.equal(code({ top: cushion }), 'press-not-flat');
  assert.equal(code({ t: { type: 'tube', on: { part: 'c' } } }), 'press-not-alone');
  assert.equal(code({ c: { ...r.parts.c, hollow: { wall: 2, cut: 0.3 } } }), 'press-not-alone');
  assert.equal(code({ c: { ...r.parts.c, press: { plate: 'nobody', base: 'low' } } }), 'unknown-part');
});

test('renaming a sheet is followed, and one that presses is not taken away by itself', () => {
  const r = pressedBy(0.2), renamed = applyOps(r, [{ op: 'rename', part: 'top', to: 'lid' }] as Op[]);
  assert.deepEqual(renamed.parts.c.press, { plate: 'lid', base: 'low' });
  assert.throws(() => applyOps(r, [{ op: 'remove', part: 'top' }] as Op[]), (e) => e instanceof EditError && e.issue.code === 'still-in-use');
});

test('the worked example comes out valid', () => { valid(applyOps(emptyRecipe(), EXAMPLES.pressed.ops as unknown as Op[])); });
