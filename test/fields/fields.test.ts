// Fields and regions: exact slopes, exact ends, spacing in mm, a closed seam, the same numbers everywhere, and relief on
// objects that are bent, uneven and flattened.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import type { Carrier, Vec3 } from '../../src/contract/types.ts';
import { makeSheet, makeTube } from '../../src/carriers/index.ts';
import { check } from '../../src/check/index.ts';
import { applyRelief, assemble, surfaceLookup } from '../../src/mesh/index.ts';
import * as F from '../../src/fields/index.ts';
import { OBJECTS } from '../locked/objects.ts';
import { random } from '../support.ts';

const fan = OBJECTS.fan(), ribbon = OBJECTS.ribbon(), pipe = OBJECTS.pipe(), cushion = OBJECTS.cushion();
const S = F.restOf(fan), P = F.restOf(pipe);
const lumps = F.noise(S, { seed: 3, spacing: 9, stretch: 2, direction: 30 }), ripples = F.wave(S, { count: 5, direction: 20, phase: 40 });
const spin = F.noise(P, { seed: 3, spacing: 9, stretch: 3, direction: 25 }), rings = F.wave(P, { spacing: 12, direction: 30 });
const POINT = fan.evaluate('front', 0.4, 0.45).point, ELBOW = pipe.evaluate('side', 0.2, 0.5).point;

/** Every kind once, on a sheet and on a tube where it exists there. */
const FIELDS: Record<string, [Carrier, F.Field]> = {
  constant: [fan, F.constant(2)],
  'profile along a sheet': [fan, F.profile(S, 'along', [[0, 0], [0.3, 1], [0.6, -0.5], [1, 0.4]])],
  'profile across a sheet': [fan, F.profile(S, 'across', [[-1, 0], [0.2, 1], [1, 0.3]])],
  'profile along a tube': [pipe, F.profile(P, 'along', [[0, 0.2], [0.5, 1], [1, 0]])],
  'wave on a sheet': [fan, ripples], 'wave on a tube': [pipe, rings],
  'noise on a sheet': [fan, lumps], 'noise on a tube': [pipe, spin], 'noise on a solid': [cushion, F.noise(F.restOf(cushion), { seed: 8, spacing: 14 })],
  'stretch of a sheet': [fan, F.stretch(S, [0.2, 0.8], 0.2)], 'stretch of a tube': [pipe, F.stretch(P, [0.2, 1], { mm: 20 })],
  band: [fan, F.band(S, [-0.4, 0.6], 0.3)], side: [fan, F.side(S, 'right', 0.4)],
  'front face': [fan, F.face(S, 'front', 0.4)], 'both faces': [fan, F.face(S, 'both', 0.4)],
  turn: [pipe, F.turn(P, [-70, 80], 0.1)],
  'near the edge of a sheet': [fan, F.nearEdge(S, 0.5, 0.4)], 'near the ends of a tube': [pipe, F.nearEdge(P, 0.2, 0.15)],
  'away from a place on a sheet': [fan, F.awayFrom(fan, { at: POINT, clear: 5, soft: 15 })], 'away from a place on a tube': [pipe, F.awayFrom(pipe, { at: ELBOW, clear: 5, soft: 20 })],
  added: [fan, F.sum(lumps, F.strength(ripples, -0.5))], multiplied: [pipe, F.product(spin, rings, F.stretch(P, [0.1, 0.9], 0.2))],
  'the larger': [fan, F.larger(lumps, ripples)], replaced: [fan, F.replace(ripples, lumps, F.stretch(S, [0.3, 0.7], 0.2))],
};

function* addresses(c: Carrier, count: number, margin = 1e-4) {
  const next = random(20261227);
  for (let i = 0; i < count; i++) yield { chart: c.charts[i % c.charts.length].id, u: margin + next() * (1 - 2 * margin), v: margin + next() * (1 - 2 * margin) };
}

/** Largest error of a slope, as a share of the largest slope of its kind at any of the addresses (at least 1 per unit of u or v). */
const TOLERANCE = 2e-5;
const STEP = 1e-5;

for (const [name, [carrier, field]] of Object.entries(FIELDS)) test(`${name}: first and second derivatives match finite differences at 200 places`, () => {
  const at = (chart: string, u: number, v: number) => field.at(F.spotOn(carrier, chart, u, v)), off = [0, 0, 0, 0, 0, 0], most = [1, 1, 1, 1, 1, 1];
  for (const { chart, u, v } of addresses(carrier, 200)) {
    const j = at(chart, u, v), [u0, u1, v0, v1] = [at(chart, u - STEP, v), at(chart, u + STEP, v), at(chart, u, v - STEP), at(chart, u, v + STEP)];
    const difference = [j[0], ...[[u0, u1, 0], [v0, v1, 0], [u0, u1, 1], [v0, v1, 1], [v0, v1, 2]].map(([a, b, k]) => ((b as typeof j)[k as 0] - (a as typeof j)[k as 0]) / (2 * STEP))];
    // The larger of two has a kink where they are equal, and the distance to a place has no second derivatives.
    if (name === 'the larger' && Math.abs(lumps.at(F.spotOn(carrier, chart, u, v))[0] - ripples.at(F.spotOn(carrier, chart, u, v))[0]) < 1e-3) continue;
    const last = name.startsWith('away from') ? 2 : 5;
    for (let k = 1; k <= last; k++) { off[k] = Math.max(off[k], Math.abs(j[k] - difference[k])); most[k] = Math.max(most[k], Math.abs(j[k])); assert.ok(Number.isFinite(j[k])); }
  }
  for (let k = 1; k < 6; k++) assert.ok(off[k] <= TOLERANCE * most[k], `derivative ${['', 'u', 'v', 'uu', 'uv', 'vv'][k]} is off by ${off[k]}, the largest is ${most[k]}`);
});

test('a bound is never less than the size of its field at 10,000 places', () => {
  for (const [name, [carrier, field]] of Object.entries(FIELDS)) for (const { chart, u, v } of addresses(carrier, 10_000, 0)) {
    const [f] = field.at(F.spotOn(carrier, chart, u, v));
    assert.ok(Math.abs(f) <= field.bound, `${name}: ${f} at ${chart} (${u}, ${v}), bound ${field.bound}`);
  }
});

test('a region is exactly 0 outside, exactly 1 beyond its soft edge, and level at both ends of the fade', () => {
  // The coordinate each region goes by, from `out` (still outside) to `inside` (just past the fade).
  const cases: [string, F.Field, Carrier, (rest: ReturnType<typeof S.at>, p: Vec3) => number, number, number][] = [
    ['stretch', F.stretch(S, [0.3, 1], 0.2), fan, (r) => r.along[0], 0.3, 0.5],
    ['stretch of a tube in mm', F.stretch(P, [0, 0.6], { mm: 0.2 * P.length }), pipe, (r) => -r.along[0], -0.6, -0.4],
    ['band', F.band(S, [-1, 0.5], 0.3), fan, (r) => -r.across[0] / S.wide, -0.5, -0.2],
    ['side', F.side(S, 'left', 0.3), fan, (r) => r.across[0] / S.wide, 0, 0.3],
    ['near the edge', F.nearEdge(S, 0.4, 0.3), fan, (r) => -r.edge[0] / S.wide, -0.4, -0.1],
    ['near the ends of a tube', F.nearEdge(P, 0.3, 0.2), pipe, (r) => -Math.min(r.along[0], 1 - r.along[0]), -0.3, -0.1],
    ['turn', F.turn(P, [-90, 90], 0.1), pipe, (r) => 0.25 - Math.min(r.across[0], 1 - r.across[0]), 0, 0.1],
    ['away', F.awayFrom(pipe, { at: ELBOW, clear: 10, soft: 15 }), pipe, (_, p) => Math.hypot(p[0] - ELBOW[0], p[1] - ELBOW[1], p[2] - ELBOW[2]), 10, 25],
  ];
  for (const [name, field, carrier, where, out, inside] of cases) {
    const seen = [0, 0, 0];
    for (const { chart, u, v } of addresses(carrier, 3000, 0)) {
      const spot = F.spotOn(carrier, chart, u, v), x = where(spot.rest, spot.surface.point), [f, fu, fv] = field.at(spot), t = (x - out) / (inside - out);
      if (t < -1e-9) { seen[0]++; assert.deepEqual([f, fu, fv].map(Math.abs), [0, 0, 0], name); } else if (t > 1 + 1e-9) { seen[1]++; assert.deepEqual([f, fu + 0, fv + 0], [1, 0, 0], name); } else { seen[2]++; assert.ok(f >= 0 && f <= 1); }
    }
    assert.ok(seen.every((n) => n > 20), `${name} was seen ${seen} times`);
  }
  assert.deepEqual([0, 1].map((t) => F.fade(t).slice(1).map(Math.abs)), [[0, 0], [0, 0]]);
  for (const t of [1e-6, 1 - 1e-6]) assert.ok(Math.abs(F.fade(t)[1]) < 1e-10 && Math.abs(F.fade(t)[2]) < 1e-4);
});

test('a region on one face is 0 all around the rim, one on both holds the rim too', () => {
  const front = F.face(S, 'front', 0.3), both = F.face(S, 'both', 0.3);
  for (let i = 0; i <= 64; i++) {
    for (const [u, v] of [[i / 64, 0], [i / 64, 1], [0, i / 64], [1, i / 64]]) assert.equal(Math.abs(front.at(F.spotOn(fan, 'front', u, v))[0]), 0);
    for (const v of [0, 0.5, 1]) { assert.equal(front.at(F.spotOn(fan, 'rim', i / 64, v))[0], 0); assert.equal(both.at(F.spotOn(fan, 'rim', i / 64, v))[0], 1); }
  }
  assert.equal(front.at(F.spotOn(fan, 'front', 0.5, 0.6))[0], 1);
  assert.equal(front.at(F.spotOn(fan, 'back', 0.5, 0.6))[0], 0);
});

test('the distance from the edge is right beside it', () => {
  // On a strip with nearly straight sides the way to the edge runs along the row.
  const rest = F.restOf(ribbon);
  for (const v of [0.3, 0.5, 0.7]) for (const u of [0.01, 0.03, 0.97]) {
    const p = rest.at('front', u, v), end = rest.at('rim', Math.acos(1 - 2 * p.along[0]) / (2 * Math.PI), 0.5);
    assert.ok(Math.abs(end.along[0] - p.along[0]) < 1e-12);
    const row = end.across[0] - Math.abs(p.across[0]);
    assert.ok(Math.abs(p.edge[0] - row) < 0.03 * row, `${p.edge[0]} against ${row}`);
  }
});

test('on a fan the distance from the edge is the lesser of the ways along the row and along the length, and half the row in the middle', () => {
  for (const v of [0.2, 0.5, 0.85, 0.95]) for (const u of [0.001, 0.999]) {
    const { along: [t], across: [w], edge: [d] } = S.at('front', u, v), row = S.at('rim', Math.acos(1 - 2 * t) / (2 * Math.PI), 0.5).across[0];
    const inside = 4 * t * (1 - t) * (1 - (w / row) ** 2);
    const lengthwise = (inside * S.length) / (4 * Math.abs(2 * t - 1) || 1e-9), lesser = 1 / Math.hypot(1 / (row - Math.abs(w)), 1 / lengthwise);
    assert.ok(Math.abs(d - lesser) < 0.02 * lesser, `${d} against ${lesser} at ${v}`);
  }
  const neck = makeSheet({ part: 'neck', length: 60, width: [[0.15, 30], [0.5, 4], [0.85, 30]], thickness: 0.5, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } }).carrier!;
  const N = F.restOf(neck), [d] = N.at('front', 0.5, 0.5).edge;
  assert.ok(Math.abs(d - 2) < 1e-9, `${d}`);
  assert.equal(F.nearEdge(N, 5 / N.wide, 2 / N.wide).at(F.spotOn(neck, 'front', 0.5, 0.5))[0], 1);
});

test('rounding never carries a region past 1 or a replaced field past its bound', () => {
  for (let i = 0; i <= 200_000; i++) assert.ok(F.fade(i / 200_000)[0] <= 1);
  const tall = F.replace(F.constant(0.6), F.constant(1.8), F.stretch(S, [0.2, 0.8], 0.2));
  for (const { chart, u, v } of addresses(fan, 20_000, 0)) assert.ok(tall.at(F.spotOn(fan, chart, u, v))[0] <= tall.bound);
});

test('a direction of 90 degrees runs exactly around, and noise on a thin tube states the bumps it has', () => {
  const thin = rod(100, 5), T = F.restOf(thin);
  assert.equal(Math.abs(F.wave(T, { spacing: 10, direction: 90 }).at(F.spotOn(thin, 'side', 0.1, 0.4))[2]), 0);
  const { feature } = F.noise(T, { seed: 1, spacing: 200 });
  assert.ok(feature < 70, `${feature}`);
});

/** Hills of a field along lines: sign changes from below to above, for each mm. */
function hills(carrier: Carrier, field: F.Field, way: 'along' | 'across'): number {
  let n = 0;
  for (let k = 0; k < 40; k++) for (let i = 1, last = NaN; i <= 2000; i++) {
    // On a straight round tube without caps in the way: v runs along, u around.
    const a = 0.1 + (0.8 * i) / 2000, b = (k + 0.5) / 40, [f] = field.at(way === 'along' ? F.spotOn(carrier, 'side', b, a) : F.spotOn(carrier, 'side', i / 2000, 0.1 + 0.8 * b));
    if (last <= 0 && f > 0) n++;
    last = f;
  }
  return n / 40;
}
const rod = (length: number, radius: number): Carrier => { const m = makeTube({ part: 'rod', points: [[0, 0, 0], [0, 0, length]], radius }); assert.ok(m.carrier); return m.carrier; };

test('with a spacing in mm a surface twice as long gets about twice as many bumps', () => {
  // Counted as rises through 0 along 40 lines from 0.1 to 0.9 of the length.
  const [short, long] = [400, 800].map((l) => { const c = rod(l, 5); return hills(c, F.noise(F.restOf(c), { seed: 5, spacing: 10 }), 'along'); });
  assert.ok(Math.abs(long / short - 2) < 0.2, `${short} against ${long}`);
  const waves = [400, 800].map((l) => { const c = rod(l, 5); return hills(c, F.wave(F.restOf(c), { spacing: 10 }), 'along'); });
  assert.ok(Math.abs(waves[1] / waves[0] - 2) < 0.1, `${waves}`);
});

test('a stretch of 3 makes bumps about three times as long along the direction as across it', () => {
  // Measured as zero crossings for each mm along lines in both directions.
  const c = rod(600, 20), rest = F.restOf(c), field = F.noise(rest, { seed: 5, spacing: 8, stretch: 3 });
  const along = hills(c, field, 'along') / (0.8 * c.charts[0].restSize[1]), around = hills(c, field, 'across') / rest.wide;
  assert.ok(around / along > 2.5 && around / along < 3.5, `${around / along}`);
});

test('a field on a tube is the same at u = 0 and u = 1', () => {
  for (const [name, [carrier, field]] of Object.entries(FIELDS)) if (carrier !== fan) for (let i = 0; i <= 50; i++) {
    const [a, b, before] = [0, 1, 1 - 1e-9].map((u) => field.at(F.spotOn(carrier, 'side', u, i / 50)));
    assert.deepEqual(a, b, name);
    assert.ok(Math.abs(before[0] - a[0]) < 1e-6 && Math.abs(before[1] - a[1]) < 1e-4 && Math.abs(before[2] - a[2]) < 1e-4, `${name} jumps at the seam`);
  }
});

test('the same seed gives the same values in another process, another seed others', () => {
  const values = (seed: number): number[] => { const f = F.noise(P, { seed, spacing: 7, stretch: 2, direction: 50 }); return Array.from({ length: 50 }, (_, i) => f.at(F.spotOn(pipe, 'side', i / 50, ((i * 7) % 50) / 50))[0]); };
  const code = `import * as F from ${JSON.stringify(new URL('../../src/fields/index.ts', import.meta.url).href)}; import { OBJECTS } from ${JSON.stringify(new URL('../locked/objects.ts', import.meta.url).href)};
    const pipe = OBJECTS.pipe(), P = F.restOf(pipe), f = F.noise(P, { seed: 12, spacing: 7, stretch: 2, direction: 50 });
    console.log(JSON.stringify(Array.from({ length: 50 }, (_, i) => f.at(F.spotOn(pipe, 'side', i / 50, ((i * 7) % 50) / 50))[0])));`;
  assert.deepEqual(values(12), JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })));
  assert.notDeepEqual(values(12), values(13));
});

test('relief from fields in regions on a ribbon, a fan and a flattened, bent pipe is valid', () => {
  const R = F.restOf(ribbon), cases: [Carrier, F.Field, number][] = [
    // Noise stretched along the ribbon, on its front only.
    [ribbon, F.product(F.noise(R, { seed: 4, spacing: 7, stretch: 3 }), F.face(R, 'front', 0.4), F.stretch(R, [0.1, 0.9], 0.1)), 0.25],
    // Two fields added, on both faces of one side.
    [fan, F.product(F.sum(F.wave(S, { spacing: 9 }), F.strength(F.noise(S, { seed: 4, spacing: 11 }), 0.6)), F.side(S, 'left', 0.3), F.stretch(S, [0.15, 0.85], 0.15)), 0.3],
    // The larger of two, around half the pipe.
    [pipe, F.product(F.larger(F.wave(P, { spacing: 10 }), F.wave(P, { spacing: 10, direction: 90 })), F.turn(P, [-90, 90], 0.12), F.stretch(P, [0.05, 0.95], 0.1)), 0.3],
  ];
  for (const [carrier, field, height] of cases) {
    const bare = assemble([carrier.tessellate(1)]), layer = F.layerOf(carrier, 'relief', field, height);
    assert.ok(bare.mesh);
    const { mesh, issues } = applyRelief(bare.mesh, layer, carrier);
    assert.ok(mesh, JSON.stringify(issues));
    const highest = mesh.relief.reduce((m, h) => Math.max(m, Math.abs(h)), 0);
    assert.ok(highest > 0.6 * height, `${carrier.part} rises only ${highest} mm`);
    const report = check({ mesh, contacts: [], joins: [], resolve: surfaceLookup([carrier], [layer]) });
    assert.ok(report.valid, `${carrier.part}: ${JSON.stringify(report.items.filter((i) => i.outcome !== 'pass'))}`);
  }
});

test('settings that no field or region can have are refused by name', () => {
  const code = (make: () => unknown): string => { try { make(); return 'none'; } catch (error) { return (error as { issue: { code: string; parts: string[] } }).issue.code; } };
  assert.equal(code(() => F.stretch(S, [0.6, 0.2], 0.1)), 'bad-region');
  assert.equal(code(() => F.stretch(S, [0.2, 0.6], 0)), 'bad-region');
  assert.equal(code(() => F.stretch(S, [0.4, 0.6], 0.2)), 'bad-region');
  assert.equal(code(() => F.turn(P, [0, 60], 0.15)), 'bad-region');
  assert.equal(code(() => F.nearEdge(S, 0.1, 0.3)), 'bad-region');
  assert.equal(code(() => F.nearEdge(P, 0.6, 0.1)), 'bad-region');
  assert.equal(code(() => F.face(S, 'front', 1.5)), 'bad-region');
  assert.equal(code(() => F.awayFrom(fan, { at: POINT, clear: 5, soft: -3 })), 'bad-region');
  assert.equal(code(() => F.wave(P, { spacing: 1000, direction: 90 })), 'bad-wave');
  assert.equal(code(() => F.turn(S, [0, 90], 0.1)), 'no-turn');
  assert.equal(code(() => F.band(P, [0, 1], 0.1)), 'no-width');
  assert.equal(code(() => F.wave(P, {})), 'bad-wave');
  assert.equal(code(() => F.noise(P, { seed: 1, spacing: 0 })), 'bad-noise');
  const bent = makeSheet({ part: 'x', length: 10, width: [[0.5, 4]], thickness: 0.2, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] } }).carrier!;
  assert.equal(code(() => F.restOf({ ...bent, part: 'x', rest: undefined } as Carrier)), 'no-rest-shape');
});
