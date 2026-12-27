// What a general tube adds: bends in places, fixed ends, a set length, wander, and sections that change shape. Measured on the surface.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { makeTube, type TubeSpec } from '../../src/carriers/index.ts';
import { DEG, add, angle, cross, dist, mul, sub, unit } from '../../src/math/vec.ts';
import { built } from './shapes.ts';

const near = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}`);
const LINE = { position: [0, 0, 0], direction: [0, 0, 1], length: 100 } as const;
const make = (more: Partial<TubeSpec>): Carrier => built(makeTube({ part: 't', line: LINE, facing: [1, 0, 0], radius: 4, ...more }));
/** Address of a share of the middle line, which may be a little beyond either end. */
const address = (c: Carrier, t: number): number => { let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (c.rest!.at('side', 0, m).along[0] < t) lo = m; else hi = m; } return (lo + hi) / 2; };
const ring = (c: Carrier, t: number, n = 720): Vec3[] => { const v = address(c, t); return Array.from({ length: n }, (_, i) => c.evaluate('side', i / n, v).point); };
const centre = (c: Carrier, t: number): Vec3 => { const v = address(c, t); return mul([0, 0.25, 0.5, 0.75].map((u) => c.evaluate('side', u, v).point).reduce(add), 1 / 4); };
/** Which way the middle line runs: square to a ring, which is flat. */
const way = (c: Carrier, t: number): Vec3 => { const v = address(c, t), [a, b, d] = [0, 0.25, 0.5].map((u) => c.evaluate('side', u, v).point); return unit(cross(sub(a, d), sub(b, d))); };
const turn = (c: Carrier, a: number, b: number): number => { let sum = 0; for (let i = 0; i < 200; i++) sum += angle(way(c, a + ((b - a) * i) / 200), way(c, a + ((b - a) * (i + 1)) / 200)); return sum / DEG; };
const length = (c: Carrier): number => { let sum = 0; for (let i = 0; i < 1000; i++) sum += dist(centre(c, i / 1000), centre(c, (i + 1) / 1000)); return sum; };
const outline = (p: Vec3[]): number => p.reduce((sum, q, i) => sum + dist(q, p[(i + 1) % p.length]), 0);
const area = (p: Vec3[]): number => { const s = p.reduce<Vec3>((sum, q, i) => add(sum, cross(sub(q, p[0]), sub(p[(i + 1) % p.length], p[0]))), [0, 0, 0]); return Math.hypot(...s) / 2; };

test('a bend limited to a stretch is a joint: all of its turn is there, and the length stays', () => {
  const c = make({ effects: [{ name: 'knee', do: 'bend', amount: 80, where: { along: [0.4, 0.6] } }] });
  near(turn(c, 0, 0.4), 0, 0.01, 'before');
  near(turn(c, 0.4, 0.6), 80, 0.01, 'there');
  near(turn(c, 0.6, 1), 0, 0.01, 'after');
  near(length(c), 100, 0.01, 'length');
  // Towards its front. A sway goes to the left, a quarter on from there.
  near(dist(way(c, 1), [Math.sin(80 * DEG), 0, Math.cos(80 * DEG)]), 0, 1e-6, 'way');
  near(dist(way(make({ effects: [{ name: 'aside', do: 'sway', amount: 80 }] }), 1), [0, Math.sin(80 * DEG), Math.cos(80 * DEG)]), 0, 1e-6, 'sideways');
});

test('a bend adds to the route a tube already has', () => {
  const points: Vec3[] = [[0, 0, 0], [20, 0, 40], [0, 0, 80]], plain = make({ line: undefined, points }), more = make({ line: undefined, points, effects: [{ name: 'on', do: 'bend', amount: 50 }] });
  near(length(more), length(plain), 1e-3, 'length');
  near(angle(way(plain, 1), way(more, 1)) / DEG, 50, 1e-4, 'turned further');
  // Without effects it is the route through the points and nothing else.
  assert.deepEqual(plain.evaluate('side', 0.3, 0.6), built(makeTube({ part: 't', points, up: [1, 0, 0], radius: 4 })).evaluate('side', 0.3, 0.6));
});

test('a twist turns the section inside its stretch', () => {
  const c = make({ oval: 0.5, effects: [{ name: 'spin', do: 'twist', amount: 90, where: { along: [0.3, 0.7] } }] }), out = (t: number): Vec3 => unit(sub(c.evaluate('side', 0, address(c, t)).point, centre(c, t)));
  near(dist(out(0.25), [1, 0, 0]), 0, 1e-9, 'before');
  near(dist(out(0.75), [0, 1, 0]), 0, 1e-9, 'after');
});

const ENDS = { from: { position: [0, 0, 0], direction: [0, 0, 1] }, to: { position: [60, 10, 50], direction: [1, 0, 0] } } as const;
test('turning the section leaves the way of a bend alone, and a twist takes it along', () => {
  const end = (more: Partial<TubeSpec>): Vec3 => centre(make({ ...more, effects: [{ name: 'arch', do: 'bend', amount: 90, where: { along: [0.5, 1] } }, ...(more.effects ?? [])] }), 1);
  near(dist(end({ oval: 0.5, twist: 90 }), end({})), 0, 1e-9, 'turned section');
  const spun = end({ effects: [{ name: 'spin', do: 'twist', amount: 90, where: { along: [0, 0.5] } }] });
  near(dist(spun, [0, end({})[0], end({})[2]]), 0, 1e-6, 'twisted');
});

test('a little more length never makes a wandering line jump', () => {
  const at = (length: number): Vec3[] => { const c = make({ line: { ...LINE, length }, radius: 1, wander: { by: 3, spacing: 30, seed: 1 } }); return Array.from({ length: 21 }, (_, i) => c.evaluate('side', 0, i / 20).point); };
  for (const L of [71.25, 75, 78.75]) { const a = at(L - 0.005), b = at(L + 0.005); near(Math.max(...a.map((p, i) => dist(p, b[i]))), 0, 0.03, `step at ${L}`); }
});

test('fixed ends keep their places and directions, with a set length and with wander', () => {
  for (const [ends, wander] of [[ENDS, undefined], [{ ...ENDS, length: 120 }, undefined], [{ ...ENDS, length: 120 }, { by: 2, spacing: 30, seed: 5 }]] as const) {
    const c = make({ line: undefined, ends, wander });
    near(dist(centre(c, 0), ENDS.from.position), 0, 1e-6, 'start');
    near(dist(centre(c, 1), ENDS.to.position), 0, 1e-6, 'end');
    near(dist(way(c, 0), [0, 0, 1]), 0, 1e-6, 'way at the start');
    near(dist(way(c, 1), [1, 0, 0]), 0, 1e-6, 'way at the end');
    if ('length' in ends) near(c.rest!.length, 120, 1e-6, 'length');
  }
  // The further an end follows its direction, the longer the line stays on it.
  const off = (follow: number): number => { const p = centre(make({ line: undefined, ends: { ...ENDS, from: { ...ENDS.from, follow } } }), 0.3); return Math.hypot(p[0], p[1]); };
  assert.ok(off(0.35) < 0.5 * off(0.1), `${off(0.35)} and ${off(0.1)}`);
});

test('wander strays by about what was asked, and a line keeps its length', () => {
  const c = make({ line: { ...LINE, length: 200 }, wander: { by: 4, spacing: 40, seed: 9 } }), far = Array.from({ length: 101 }, (_, i) => Math.hypot(...centre(c, i / 100).slice(0, 2)));
  assert.ok(Math.max(...far) > 1.5 && Math.max(...far) < 4 * Math.SQRT2, `${Math.max(...far)}`);
  near(c.rest!.length, 200, 1e-9, 'length');
  assert.deepEqual(c.evaluate('side', 0.1, 0.5), make({ line: { ...LINE, length: 200 }, wander: { by: 4, spacing: 40, seed: 9 } }).evaluate('side', 0.1, 0.5));
  assert.notDeepEqual(c.evaluate('side', 0.1, 0.5), make({ line: { ...LINE, length: 200 }, wander: { by: 4, spacing: 40, seed: 10 } }).evaluate('side', 0.1, 0.5));
});

test('a rounded section has the extents, corners and bulges it was given', () => {
  const at = (more: Partial<TubeSpec>, u: number): Vec3 => { const c = make({ section: 'rounded', ...more }); return c.evaluate('side', u, address(c, 0.5)).point; };
  near(at({ oval: 2 }, 0)[0], 4, 1e-9, 'to the front');
  near(at({ oval: 2 }, 0.25)[1], 8, 1e-9, 'to the left');
  // On the diagonal a circle has cos 45 of its radius, a square with sharp corners nearly all of it.
  near(at({}, 0.125)[0] / 4, Math.SQRT1_2, 1e-3, 'round');
  assert.ok(at({ roundness: 0.1 }, 0.125)[0] / 4 > 0.94, `${at({ roundness: 0.1 }, 0.125)[0] / 4}`);
  // Two sides pushed out at once, and the others where they were.
  const both = { bulge: { front: 0.5, left: [[0, 0], [0.5, 0.25], [1, 0]] } } as Partial<TubeSpec>;
  near(at(both, 0)[0], 6, 0.01, 'front');
  near(at(both, 0.25)[1], 5, 0.01, 'left');
  near(at(both, 0.5)[0], -4, 0.01, 'back');
});

test('the outline length or the area holds while the section changes', () => {
  const change = { section: 'rounded', radius: 6, oval: [[0, 1], [0.5, 3], [1, 1]], roundness: [[0, 1], [0.4, 0.3], [1, 1]], bulge: { front: [[0, 0], [0.7, 0.4], [1, 0]] } } as Partial<TubeSpec>;
  const long = make({ ...change, keep: 'outline' }), wide = make({ ...change, keep: 'area' }), free = make(change);
  for (const t of [0.05, 0.3, 0.42, 0.5, 0.77, 0.95]) {
    near(outline(ring(long, t)), 2 * Math.PI * 6, 0.002, `outline at ${t}`);
    near(area(ring(wide, t)), Math.PI * 36, 0.01, `area at ${t}`);
  }
  assert.ok(outline(ring(free, 0.5)) > 1.5 * 2 * Math.PI * 6);
});

test('a refusal names the part and what to change', () => {
  const refused = (code: string, words: RegExp, more: Partial<TubeSpec>): void => { const { issues } = makeTube({ part: 't', line: LINE, facing: [1, 0, 0], radius: 4, ...more }); assert.equal(issues[0]?.code, code, JSON.stringify(issues)); assert.deepEqual(issues[0].parts, ['t']); assert.match(`${issues[0].message} ${issues[0].hint}`, words); };
  refused('bend-too-tight', /'knee' adds most/, { effects: [{ name: 'knee', do: 'bend', amount: 120, where: { along: [0.5, 0.56] } }, { name: 'all', do: 'bend', amount: 90 }] });
  refused('bend-too-tight', /wander\.by/, { wander: { by: 8, spacing: 20, seed: 1 } });
  refused('fixed-ends', /'on'/, { line: undefined, ends: ENDS, effects: [{ name: 'on', do: 'bend', amount: 10 }] });
  refused('too-short', /shortest/, { line: undefined, ends: { ...ENDS, length: 80 } });
  refused('section-folds', /runs through itself/, { section: 'rounded', oval: 0.15, bulge: { left: -0.6, right: -0.6, front: -0.8, back: -0.8 } });
  refused('wrong-section', /roundness/, { roundness: 0.5 });
  refused('two-routes', /one of/, { points: [[0, 0, 0], [0, 0, 1]] });
});

test('the shortest length named in a refusal can be built', () => {
  const { issues } = makeTube({ part: 't', radius: 1, ends: { ...ENDS, length: 60 } }), least = issues[0].limit!;
  near(built(makeTube({ part: 't', radius: 1, ends: { ...ENDS, length: least + 1e-3 } })).rest!.length, least + 1e-3, 1e-6, 'length');
});
