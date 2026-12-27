// What the general sheet can do, measured on the exact surface: turns in places, halves of their own, free outlines, edges that
// curl along a stretch. And what it refuses, by the name of the effect.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { makeSheet, type SheetSpec } from '../../src/carriers/index.ts';
import { assemble, surfaceLookup } from '../../src/mesh/index.ts';
import { check } from '../../src/check/index.ts';
import { angle, dist, dot, mad, mul, unit } from '../../src/math/vec.ts';
import { GENERAL, built } from './shapes.ts';

const DEG = Math.PI / 180;
const BASE = { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } as const;
const make = (more: Partial<SheetSpec>): Carrier => built(makeSheet({ part: 'x', length: 60, width: [[0.2, 14], [0.8, 14]], thickness: 0.4, base: BASE, ...more }));
/** Which way the middle line runs at a share of its length, and the way its front faces. */
const way = (c: Carrier, t: number): Vec3 => unit(mad(c.evaluate('front', 0.5, t).dv, c.evaluate('back', 0.5, t).dv, 1)), front = (c: Carrier, t: number): Vec3 => c.evaluate('front', 0.5, t).normal;
/** Degrees the middle line turns between two places, added up over small steps. */
const turned = (c: Carrier, from: number, to: number, of = way): number => { let sum = 0; for (let i = 0; i < 200; i++) sum += angle(of(c, from + ((to - from) * i) / 200), of(c, from + ((to - from) * (i + 1)) / 200)); return sum / DEG; };
const near = (a: number, b: number, by: number, what = ''): void => assert.ok(Math.abs(a - b) <= by, `${what} ${a} against ${b}`);
const judged = (c: Carrier, edge = 1): void => {
  const whole = assemble([c.tessellate(edge)]);
  assert.ok(whole.mesh);
  const report = check({ mesh: whole.mesh, contacts: [], joins: [], resolve: surfaceLookup([c]) });
  assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')).slice(0, 600));
};

test('a bend limited to a stretch turns there by its amount and nowhere else', () => {
  const c = make({ effects: [{ name: 'tip', do: 'bend', amount: 70, where: { along: [0.75, 1], soft: 0.15 } }] });
  near(turned(c, 0, 0.75), 0, 1e-6, 'before');
  near(turned(c, 0.75, 1), 70, 1e-3, 'inside');
  near(dot(way(c, 1), [Math.cos(70 * DEG), 0, Math.sin(70 * DEG)]), 1, 1e-9, 'towards its front');
  const middle = make({ effects: [{ name: 'knee', do: 'sway', amount: -50, where: { along: [0.3, 0.5], soft: 0.05 } }, { name: 'turn', do: 'twist', amount: 90, where: { along: [0.6, 0.9] } }] });
  near(turned(middle, 0.3, 0.5), 50, 1e-3, 'sway');
  near(turned(middle, 0, 0.3) + turned(middle, 0.5, 1), 0, 1e-5, 'the rest of the line is straight');
  near(turned(middle, 0.6, 0.9, front), 90, 1e-3, 'twist');
});

test('a profile places the turn, and the total stays the amount', () => {
  const c = make({ effects: [{ name: 'grow', do: 'bend', amount: 120, profile: [[0, 0], [1, 1]] }] });
  near(turned(c, 0, 1), 120, 1e-3);
  assert.ok(turned(c, 0.5, 1) > 2.5 * turned(c, 0, 0.5));
});

test('effects of one kind add up, whatever order they are given in', () => {
  const a = { name: 'a', do: 'bend', amount: 50, where: { along: [0.1, 0.6] } } as const, b = { name: 'b', do: 'bend', amount: -20, where: { along: [0.4, 0.9] } } as const, c = { name: 'c', do: 'bend', amount: 0.1 } as const;
  const one = make({ effects: [a, b, c] }), other = make({ effects: [c, b, a] });
  for (const v of [0.2, 0.5, 0.77, 1]) assert.deepEqual(one.evaluate('back', 0.3, v), other.evaluate('back', 0.3, v));
  near(dot(way(one, 1), [Math.cos(30.1 * DEG), 0, Math.sin(30.1 * DEG)]), 1, 1e-9);
});

test('sheets with effects or uneven halves are in the compiled code, and an older curled one keeps its own formulas', () => {
  const compiled = (more: Partial<SheetSpec>): boolean => !!(make({ baseRadius: 4, tipRadius: 4, ...more }) as { compiled?: unknown }).compiled;
  const one = { name: 'a', do: 'bend', amount: 50, where: { along: [0.1, 0.5] } } as const;
  assert.deepEqual([compiled({}), compiled({ effects: [one] }), compiled({ effects: [one, { ...one, name: 'b', where: { along: [0.6, 0.9] } }] })], [true, true, true]);
  assert.deepEqual([compiled({ effects: [one, { ...one, name: 'b', where: { along: [0.45, 0.9] } }] }), compiled({ effects: [{ name: 'c', do: 'curl', amount: 30 }] }), compiled({ width: { left: [[0.5, 6]], right: [[0.5, 9]] } })], [true, true, true]);
  assert.equal(compiled({ baseRadius: 0.5, tipRadius: 0.5, curl: { left: 40 } }), false);
  // Both ways give the same shape.
  const lone = make({ baseRadius: 4, tipRadius: 4, effects: [one] }), split = make({ baseRadius: 4, tipRadius: 4, effects: [{ ...one, amount: 20 }, { ...one, name: 'b', amount: 30 }, { name: 'c', do: 'curl', amount: 1e-12 }] });
  for (const u of [0.1, 0.6]) for (const v of [0.05, 0.3, 0.9]) near(dist(lone.evaluate('front', u, v).point, split.evaluate('front', u, v).point), 0, 1e-9);
});

test('each half has the width it was given, and the middle line and both ends stay smooth', () => {
  const left: [number, number][] = [[0.1, 4], [0.5, 18], [0.9, 26]], right: [number, number][] = [[0.1, 4], [0.5, 11], [0.9, 15]], c = make({ width: { left, right } });
  for (const [side, rows] of [['left', left], ['right', right]] as const) for (const [t, half] of rows) {
    const u = Math.acos(1 - 2 * t) / (2 * Math.PI), p = c.rest!.at('rim', side === 'left' ? u : 1 - u, 0.5);
    near(p.along[0], t, 1e-12);
    near(p.across[0], side === 'left' ? half : -half, 1e-9, `${side} at ${t}`);
    // And in space: the sheet is flat, so there a point lies as far from the middle line as on the pattern.
    const q = c.evaluate('front', side === 'left' ? 0 : 1, 0.5);
    near(Math.abs(q.point[1]), Math.abs(c.rest!.at('front', side === 'left' ? 0 : 1, 0.5).across[0]), 1e-9);
  }
  const bent = GENERAL['fan with uneven halves']();
  for (const v of [0.1, 0.4, 0.8]) {
    const a = bent.evaluate('front', 0.5 - 1e-7, v), b = bent.evaluate('front', 0.5 + 1e-7, v);
    near(dist(a.normal, b.normal), 0, 1e-6);
    near(dist([...a.curvature, 0], [...b.curvature, 0]), 0, 1e-6);
  }
  for (const u of [0, 0.5]) {
    const a = bent.evaluate('rim', (u + 1 - 1e-7) % 1, 0.5), b = bent.evaluate('rim', u + 1e-7, 0.5);
    near(dist(a.normal, b.normal), 0, 1e-5, 'at an end');
    near(a.curvature[0], b.curvature[0], 1e-4, 'at an end');
  }
  judged(bent);
});

test('a free outline goes through the points it was given, also behind the base', () => {
  const width: [number, number][] = [[0.06, 20], [0.15, 44], [0.4, 48], [0.7, 28], [0.9, 10]], slant: [number, number][] = [[0.06, 8], [0.15, 16], [0.4, 8], [0.7, 0], [0.9, 0]], c = make({ width, slant, thickness: 0.8 });
  width.forEach(([t, full], i) => {
    const p = c.rest!.at('rim', Math.acos(1 - 2 * t) / (2 * Math.PI), 0.5);
    near(p.across[0], full / 2, 1e-9);
    near(p.along[0] * 60, 60 * t - slant[i][1], 1e-9);
  });
  let back = Infinity;
  for (let i = 0; i < 400; i++) back = Math.min(back, c.evaluate('rim', i / 400, 0.5).point[0]);
  assert.ok(back < -7, `reaches ${back}`);
  // The slant starts level at the middle line: rows cross it square.
  const { du, dv } = c.evaluate('front', 0.5, 0.2);
  near(dot(unit(du), unit(dv)), 0, 1e-12);
  judged(GENERAL['lobes behind the base'](), 0.8);
});

test('halves that differ a lot and no other settings are built, without a dip on the narrow side', () => {
  for (const [l, r] of [[20, 11], [20, 8], [12, 4]]) make({ width: { left: [[0.1, l], [0.9, l]], right: [[0.1, r], [0.9, r]] } });
  const c = make({ width: { left: [[0.1, 20], [0.5, 20], [0.9, 20]], right: [[0.1, 8], [0.5, 8], [0.9, 8]] } });
  for (let t = 0.1; t < 0.9; t += 0.02) assert.ok(-c.rest!.at('rim', 1 - Math.acos(1 - 2 * t) / (2 * Math.PI), 0.5).across[0] > 7);
});

test('the roundness of an end is the one asked for, also where rows slant', () => {
  const curve = (c: Carrier, u: number): number => { const [a, b, d] = [-1e-3, 0, 1e-3].map((x) => c.rest!.at('rim', (u + x + 1) % 1, 0.5)); const p = [a, b, d].map((q) => [q.along[0] * 60, q.across[0]]); return ((p[2][1] - p[0][1]) / 2) ** 2 / Math.abs(p[0][0] - 2 * p[1][0] + p[2][0]); };
  for (const slant of [undefined, [[0.2, 3], [0.8, 0]], [[0.2, 8], [0.8, -4]]] as SheetSpec['slant'][]) {
    const c = make({ width: [[0.2, 20], [0.8, 20]], baseRadius: 6, tipRadius: 3, ...(slant ? { slant } : {}) });
    near(curve(c, 0), 6, 0.01, 'base');
    near(curve(c, 0.5), 3, 0.01, 'tip');
  }
  assert.equal(makeSheet({ part: 'x', length: 60, width: [[0.2, 20]], slant: [[0.2, 14]], baseRadius: 6, thickness: 0.4, base: BASE }).issues[0].code, 'hollow-end');
});

test('one edge curls along a stretch, by its amount, and the other stays flat', () => {
  // Turn of the front across a half, where the curl is at full strength.
  const c = make({ width: [[0.2, 20], [0.8, 20]], effects: [{ name: 'roll', do: 'curl', amount: 110, where: { along: [0.2, 0.8], side: 'left', soft: 0.2 } }] });
  const across = (v: number, u: number): number => angle(c.evaluate('front', 0.5, v).normal, c.evaluate('front', u, v).normal) / DEG;
  near(across(0.5, 0), 110, 1e-6, 'left');
  near(across(0.5, 1), 0, 1e-9, 'right');
  near(turned(c, 0, 1), 0, 1e-9, 'along');
  for (const u of [0, 1]) { near(c.rest!.at('front', u, 0.02).across[0] * (1 - 2 * u) > 0 ? 1 : 0, 1, 0); near(across(0.02, u), 0, 1e-9, 'outside its stretch'); }
  judged(c, 0.7);
});

test('one side cups by its amount, the other stays flat, and the middle line stays smooth', () => {
  const c = make({ width: [[0.2, 20], [0.8, 20]], outline: 'smooth', effects: [{ name: 'rise', do: 'cup', amount: 70, where: { side: 'left' } }] });
  const across = (v: number, u: number): number => angle(c.evaluate('front', 0.5, v).normal, c.evaluate('front', u, v).normal) / DEG;
  near(across(0.5, 0), 70, 1e-6, 'left');
  near(across(0.5, 1), 0, 1e-9, 'right');
  assert.ok(c.evaluate('front', 0, 0.5).point[2] > 3, 'towards its front');
  const a = c.evaluate('front', 0.5 - 1e-6, 0.4), b = c.evaluate('front', 0.5 + 1e-6, 0.4);
  near(dist(a.normal, b.normal), 0, 1e-6);
  near(dist([...a.curvature, 0], [...b.curvature, 0]), 0, 1e-6);
  // The same amount on each side in turn makes both sides alike, and it adds to a cup of both.
  const both = make({ width: [[0.2, 20], [0.8, 20]], effects: [{ name: 'l', do: 'cup', amount: 40, where: { side: 'left' } }, { name: 'r', do: 'cup', amount: 40, where: { side: 'right' } }, { name: 'dish', do: 'cup', amount: 20 }] });
  for (const u of [0, 1]) near(angle(both.evaluate('front', 0.5, 0.5).normal, both.evaluate('front', u, 0.5).normal) / DEG, 60, 1e-6);
  // A cup of both sides goes by the widest place, so a narrow side has room left for one of its own.
  make({ thickness: 0.1, width: { left: [[0.5, 20]], right: [[0.5, 5]] }, effects: [{ name: 'dish', do: 'cup', amount: 100 }, { name: 'rise', do: 'cup', amount: 80, where: { side: 'right' } }] });
  judged(GENERAL['one side turned up'](), 0.8);
});

/** Half width of a sheet on its left at a share of the length. */
const half = (c: Carrier, t: number): number => c.rest!.at('rim', Math.acos(1 - 2 * t) / (2 * Math.PI), 0.5).across[0];
test('a smooth outline runs evenly from width to width, also close to an end', () => {
  const rows: [number, number][] = [[0.05, 3], [0.3, 11], [0.6, 25], [0.8, 33], [0.95, 40]], fan = (outline: 'smooth' | 'loose'): Carrier => make({ outline, length: 70, width: { left: rows, right: rows.map(([t, y]) => [t, 0.6 * y]) } });
  const turns = (c: Carrier): number => { let n = 0, last = 1; for (let t = 0.01; t < 0.95; t += 0.005) { const way = Math.sign(half(c, t + 0.005) - half(c, t)); if (way !== last) n++; last = way; } return n; };
  const c = fan('smooth');
  for (const [t, y] of rows) near(half(c, t), y, 1e-9);
  assert.equal(turns(c), 0, 'it only gets wider');
  assert.ok(turns(fan('loose')) > 0, 'what the older curve does');
  // Even widths make even sides.
  const strap = make({ outline: 'smooth', width: [[0.03, 14], [0.97, 14]] });
  for (let t = 0.03; t <= 0.97; t += 0.01) near(half(strap, t), 7, 1e-9);
  // Also when they are only given very close to both ends.
  near(half(make({ outline: 'smooth', length: 80, width: [[0.01, 10], [0.99, 10]] }), 0.5), 5, 1e-9);
  // A neck stays a neck, where the older curve has no outline at all.
  const step = { width: [[0.1, 8], [0.4, 8], [0.5, 30], [0.95, 30]] as [number, number][] };
  assert.equal(makeSheet({ part: 'x', length: 60, thickness: 0.4, base: BASE, ...step }).issues[0].code, 'outline-pinch');
  const neck = make({ outline: 'smooth', ...step });
  for (let t = 0.1; t <= 0.95; t += 0.01) { const y = half(neck, t); assert.ok(t <= 0.4 ? y > 3.5 && y < 4.5 : t >= 0.5 ? y > 13.4 && y < 16.6 : y > 3.5 && y < 16.6, `${t}: ${y}`); }
  judged(GENERAL['fan that is widest close to its end'](), 0.8);
});

test('a smooth outline is as round at its ends as asked, and its curvature has no jump at a station', () => {
  const round = (c: Carrier, u: number): number => { const h = 1e-3, [p, q] = [0, h].map((x) => c.rest!.at('rim', u + x, 0.5)); return q.across[0] ** 2 / 2 / (Math.abs(q.along[0] - p.along[0]) * 60); };
  const c = make({ outline: 'smooth', width: [[0.2, 20], [0.5, 26], [0.8, 20]], baseRadius: 6, tipRadius: 3 });
  near(round(c, 0), 6, 0.02, 'base');
  near(round(c, 0.5), 3, 0.02, 'tip');
  for (const t of [0.2, 0.5, 0.8]) {
    const [p, q] = [-1e-7, 1e-7].map((d) => c.rest!.at('rim', Math.acos(1 - 2 * (t + d)) / (2 * Math.PI), 0.5).across);
    for (const k of [0, 1, 3]) near(p[k], q[k], 2e-3, `order ${k} at ${t}`);
  }
});

test('rows of a smooth outline are set back as far as asked, and moderate slants near an end fold nothing', () => {
  const at = (c: Carrier, t: number, u = Math.acos(1 - 2 * t) / (2 * Math.PI)): number => 60 * (t - c.rest!.at('rim', u, 0.5).along[0]);
  for (const [width, slant] of [[[[0.2, 20], [0.5, 30], [0.8, 20]], [[0.2, 0], [0.5, 0], [0.8, 5]]], [[[0.1, 20], [0.5, 34], [0.9, 20]], [[0.1, 5], [0.5, 0], [0.9, 5]]], [[[0.2, 20], [0.8, 20]], [[0.1, -4], [0.3, 0], [0.9, 3]]]] as [number, number][][][]) {
    const c = make({ outline: 'smooth', width, slant, baseRadius: 5, tipRadius: 4 });
    for (const [t, by] of slant) near(at(c, t), by, 1e-9, `at ${t}`);
    const round = (u: number): number => { const [p, q] = [0, 1e-3].map((x) => c.rest!.at('rim', u + x, 0.5)); return q.across[0] ** 2 / 2 / (Math.abs(q.along[0] - p.along[0]) * 60); };
    near(round(0), 5, 0.02, 'base');
    near(round(0.5), 4, 0.02, 'tip');
  }
  // Rows set back alike along even sides stay alike.
  const swept = make({ outline: 'smooth', width: [[0.1, 20], [0.9, 20]], slant: [[0.1, 4], [0.9, 4]] });
  for (let t = 0.1; t < 0.9; t += 0.05) near(at(swept, t), 4, 1e-9);
});

test('a refusal names the part and the effect that adds most', () => {
  const refused = (code: string, effect: string, more: Partial<SheetSpec>): void => {
    const { issues, carrier } = makeSheet({ part: 'panel', length: 60, width: [[0.5, 20]], thickness: 0.4, base: BASE, ...more });
    assert.equal(carrier, undefined);
    const issue = issues.find((i) => i.code === code);
    assert.ok(issue, JSON.stringify(issues));
    assert.deepEqual(issue.parts, ['panel']);
    assert.match(issue.message, new RegExp(`['']${effect}['']`));
  };
  const even = { name: 'even', do: 'bend', amount: 40 } as const;
  refused('too-thick-for-bend', 'tight', { thickness: 3, effects: [even, { name: 'tight', do: 'bend', amount: 230, where: { along: [0.4, 0.55] } }] });
  // A twist carries a place round the middle line, but never folds it, and a sway only folds the side it turns to.
  refused('sheet-fold', 'side', { width: [[0.5, 60]], effects: [{ name: 'arch', do: 'bend', amount: 130 }, { name: 'side', do: 'sway', amount: 115 }] });
  refused('sheet-fold', 'tight', { width: [[0.5, 50]], effects: [{ name: 'dish', do: 'cup', amount: 90 }, even, { name: 'tight', do: 'bend', amount: 300, where: { along: [0.4, 0.6] } }] });
  refused('out-of-range', 'more', { effects: [{ name: 'dish', do: 'cup', amount: 70 }, { name: 'more', do: 'cup', amount: 100 }] });
  // One that works against the others is not to blame, however large it is.
  refused('out-of-range', 'more', { effects: [{ name: 'back', do: 'cup', amount: -140 }, { name: 'more', do: 'cup', amount: 135 }, { name: 'other', do: 'cup', amount: 130 }, { name: 'some', do: 'cup', amount: 60 }] });
  refused('bad-region', 'knee', { effects: [{ name: 'knee', do: 'bend', amount: 20, where: { along: [0.4, 0.5], soft: 0.2 } }] });
  for (const way of ['bend', 'sway', 'twist'] as const) refused('bad-region', 'half', { effects: [{ name: 'half', do: way, amount: 20, where: { side: 'left' } }] });
  // What both sides cup by counts on the side that has a cup of its own.
  refused('out-of-range', 'rise', { effects: [{ name: 'dish', do: 'cup', amount: 70 }, { name: 'rise', do: 'cup', amount: 90, where: { side: 'left' } }] });
  refused('bad-profile', 'none', { effects: [{ name: 'none', do: 'bend', amount: 20, profile: [[0, 0], [1, 0]] }] });
  const crossed = makeSheet({ part: 'panel', length: 60, width: [[0.1, 30], [0.5, 40], [0.9, 10]], slant: [[0.1, 0], [0.3, 40], [0.5, 0], [0.9, 0]], thickness: 0.8, base: BASE });
  assert.deepEqual([crossed.status, crossed.issues[0].code, crossed.issues[0].parts], ['infeasible', 'outline-crosses', ['panel']]);
});

test('the middle line keeps its length under every effect', () => {
  const c = GENERAL['sheet with effects that overlap'](), middle = (t: number): Vec3 => mul(mad(c.evaluate('front', 0.5, t).point, c.evaluate('back', 0.5, t).point, 1), 0.5);
  let sum = 0;
  for (let i = 0; i < 4000; i++) sum += dist(middle(i / 4000), middle((i + 1) / 4000));
  near(sum, 80, 1e-4);
  judged(c);
});
