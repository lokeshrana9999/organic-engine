// Networks: lines and stamps with names, on every kind of surface, and the mesh that gets finer along them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { DetailLayer, RestShape, Vec3 } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { dist } from '../../src/math/vec.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { clipIssues } from '../../src/motion/clip.ts';
import { makeNetwork, type Network, type NetworkSpec } from '../../src/networks/index.ts';
import { buildRecipe, emptyRecipe, expandParts, planRecipe, readRecipe, type Built, type PartSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (parts: Record<string, unknown>, vertices = 20_000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: parts as Recipe['parts'] });
const built = (r: Recipe): Built => { const got = buildRecipe(r); assert.ok(got.ok, JSON.stringify(got.issues).slice(0, 800)); return got.ok; };
const judged = (r: Recipe): Built => { const b = built(r), report = check(b.subject); assert.ok(report.valid, JSON.stringify(report.items.filter((i) => i.outcome !== 'pass' && i.outcome !== 'skipped')).slice(0, 800)); return b; };
const refused = (r: Recipe): string => { const { ok, issues } = buildRecipe(r); assert.ok(!ok, 'it was built'); return issues.map((i) => i.message).join(' '); };
const layer = (b: Built, part = 'a'): DetailLayer => b.layers.find((l) => l.id === `${part}:effects`)!;
const raise = (of: string, amount: number, where?: object) => ({ do: 'relief', amount, field: { make: 'network', of }, ...(where ? { where } : {}) });

const FAN = { type: 'sheet', outline: 'smooth', length: 80, width: [[0.1, 30], [0.5, 80], [0.85, 90]], thickness: 1.6 };
const BOARD = { type: 'sheet', outline: 'smooth', length: 80, width: [[0.05, 40], [0.95, 40]], thickness: 3 };
const PIPE = { type: 'tube', length: 100, radius: 8 };
const CUSHION = { type: 'solid', length: 100, base: { direction: [1, 0, 0], facing: [0, 0, 1] }, seam: [0, 1, 0], sections: [{ at: 0.12, width: 70, height: 22 }, { at: 0.5, width: 84, height: 34 }, { at: 0.88, width: 70, height: 22 }] };
const RIBS = { make: 'branches', count: 5, starts: [0.02, 0.12], angle: [[0, 75], [1, 12]], curve: 0.1, reach: 0.95, width: 3, mainWidth: 3, taper: 0.3, height: 1, edges: 2 };

/** A network of a part with its defaults filled in, on the exact shape. */
function networkOf(part: object, net: object, seed = 1): { net: Network; rest: RestShape; at(chart: string, u: number, v: number): number } {
  const r = readRecipe(recipe({ a: { ...part, networks: { n: net } } })), plan = planRecipe(recipe({ a: part })), carrier = plan.ok!.carriers.get('a')!, rest = carrier.rest!;
  assert.ok(r.ok, JSON.stringify(r.issues));
  const spec = Object.fromEntries(Object.entries(r.ok.parts[0].f.networks.n).filter(([, v]) => v !== undefined)) as unknown as NetworkSpec, made = makeNetwork(rest, 'n', spec, seed, carrier);
  return { net: made, rest, at: (chart, u, v) => made.field.at({ chart, u, v, get rest() { return rest.at(chart, u, v); }, get surface() { return carrier.evaluate(chart, u, v); } })[0] };
}

test('a cushion with a drawn seam and a row of dimples', () => {
  const b = judged(recipe({ a: { ...CUSHION, networks: {
    seam: { make: 'lines', width: 4, lines: { one: { points: [[0, 0], [0.5, 0], [1, 0]] }, two: { points: [[0, 180], [0.5, 180], [1, 180]] } } },
    dots: { make: 'stamps', points: [[0.2, 90], [0.8, 90]], count: 5, width: 9 },
  }, effects: { seam: raise('seam', -1.5), dots: raise('dots', -1.5) } } }));
  assert.deepEqual(b.notes, []);
  assert.ok(Math.abs(layer(b).height('side', 0.25, 0.5).h + 1.5) < 0.01, 'the middle dimple is as deep as asked');
});
test('a fan with ribs that spread out', () => { judged(recipe({ a: { ...FAN, networks: { ribs: RIBS }, effects: { ribs: raise('ribs', 0.8, { face: 'front' }) } } })); });
test('a bent pipe with a groove that winds round it', () => {
  judged(recipe({ a: { ...PIPE, networks: { wind: { make: 'lines', width: 3, lines: { one: { points: [[0.1, 0], [0.9, 1080]] } } } }, effects: { bend: { do: 'bend', amount: 60 }, wind: raise('wind', -0.8) } } }));
});
test('rings stamped on a board and round a pipe, and branching lines round a pipe', () => {
  judged(recipe({
    a: { ...BOARD, networks: { eyes: { make: 'stamps', shape: 'ring', points: [[0.2, 0], [0.8, 0]], spacing: 16, width: 12 } }, effects: { eyes: raise('eyes', 0.6, { face: 'front' }) } },
    b: { ...PIPE, base: { position: [60, 0, 0] }, networks: { net: { make: 'branches', count: 4, width: 2, vary: 0.5 } }, effects: { net: raise('net', 0.6) } },
  }, 40_000));
});

test('the worked example is valid, and one line is changed by its path', () => {
  const r = applyOps(emptyRecipe(), [...EXAMPLES.cushion.ops, { op: 'set', path: 'parts.fan.networks.ribs.change.L02', value: { hide: true } }] as unknown as Op[]);
  assert.deepEqual((r.parts.fan as any).networks.ribs.change, { L02: { hide: true } });
  assert.deepEqual(judged(r).notes.filter((n) => n.code !== 'stands-alone'), []);
});

test('changing one line leaves the others where they are to the last bit', () => {
  for (const part of [FAN, PIPE]) {
    const base = { ...RIBS, vary: 0.4, starts: [0.1, 0.8], angle: 50 }, points = (change?: object) => new Map(networkOf(part, { ...base, ...(change ? { change } : {}) }).net.strands.map((s) => [s.name, JSON.stringify(s.curve)]));
    const all = points();
    assert.deepEqual([...all.keys()], ['main', 'L01', 'L02', 'L03', 'L04', 'L05', 'R01', 'R02', 'R03', 'R04', 'R05']);
    for (const [change, gone] of [[{ L02: { hide: true } }, true], [{ L02: { shift: 3 } }, false], [{ L02: { angle: 70, reach: 0.4 } }, false], [{ main: { hide: true } }, true]] as const) {
      const name = Object.keys(change)[0], now = points(change);
      assert.equal(now.has(name), !gone);
      if (!gone) assert.notEqual(now.get(name), all.get(name));
      for (const [other, curve] of all) if (other !== name) assert.equal(now.get(other), curve, `${other} moved with ${JSON.stringify(change)}`);
    }
  }
  const width = (change: object) => networkOf(FAN, { ...RIBS, change }).net.strands.find((s) => s.name === 'R03')!, own = width({ R03: { width: 5, height: 0.4 } });
  assert.ok(Math.abs(own.width(own.curve.length)[0] - 3.5) < 1e-9 && Math.abs(own.height(own.curve.length / 2)[0] - 0.4) < 1e-9);
  assert.match(refused(recipe({ a: { ...FAN, networks: { ribs: { ...RIBS, change: { L09: { hide: true } } } }, effects: { x: raise('ribs', 0.5) } } })), /no line 'L09'/);
});

test('lines run on across the seam of a tube and over the rim of a sheet without a jump', () => {
  const wind = networkOf(PIPE, { make: 'lines', width: 4, lines: { one: { points: [[0.1, 90], [0.9, 810]] } } });
  let most = 0;
  for (let i = 0; i <= 400; i++) { const v = i / 400, h = wind.at('side', 0, v); most = Math.max(most, h); assert.equal(h, wind.at('side', 1, v)); assert.ok(Math.abs(h - wind.at('side', 1 - 1e-7, v)) < 1e-5); }
  assert.ok(most > 0.99, 'the line does cross there');
  const over = networkOf(BOARD, { make: 'lines', width: 4, lines: { one: { points: [[0.3, 0], [0.4, 0.5]], onward: [[0.6, 0.5], [0.7, 0]] } } }), { rest } = over;
  // The rim starts where the front ends and ends where the back does: the same place of the outline in both charts.
  const onFace = (chart: string, at: readonly [number, number]): number => {
    let best = [0, 0, Infinity];
    for (let i = 0; i <= 2000; i++) for (const [u, v] of [[0, i / 2000], [i / 2000, 0], [i / 2000, 1], [1, i / 2000]]) { const p = rest.at(chart, u, v), d = Math.hypot(p.along[0] * rest.length - at[0], p.across[0] - at[1]); if (d < best[2]) best = [u, v, d]; }
    assert.ok(best[2] < 0.1);
    return over.at(chart, best[0], best[1]);
  };
  let top = 0, middle = 0;
  for (let i = 0; i < 128; i++) {
    const u = i / 128, p = rest.at('rim', u, 0), at = [p.along[0] * rest.length, p.across[0]] as const, front = over.at('rim', u, 0);
    middle = Math.max(middle, over.at('rim', u, 0.5));
    if (front > 0) top = Math.max(top, front);
    if (front > 0 || over.at('rim', u, 1) > 0) { assert.ok(Math.abs(front - onFace('front', at)) < 0.05); assert.ok(Math.abs(over.at('rim', u, 1) - onFace('back', at)) < 0.05); }
  }
  assert.ok(top > 0.9 && middle > 0.9, `${top} ${middle}`);
  judged(recipe({ a: { ...BOARD, networks: { n: { make: 'lines', width: 3, lines: { one: { points: [[0.3, 0], [0.4, 0.5]], onward: [[0.6, 0.5], [0.7, 0]] } } } }, effects: { x: raise('n', -0.6) } } }));
});

test('the slope of the height is that of the height', () => {
  for (const [part, chart, net] of [[FAN, 'front', RIBS], [PIPE, 'side', { ...RIBS, starts: [0.1, 0.8], angle: 50 }], [CUSHION, 'side', { make: 'stamps', shape: 'ring', points: [[0.2, 90], [0.8, 90]], count: 4, width: 16 }]] as const) {
    const { net: n, rest } = networkOf(part, net), carrier = planRecipe(recipe({ a: part })).ok!.carriers.get('a')!;
    const at = (u: number, v: number) => n.field.at({ chart, u, v, get rest() { return rest.at(chart, u, v); }, get surface() { return carrier.evaluate(chart, u, v); } });
    let seen = 0;
    for (let i = 0; i < 4000; i++) {
      const u = 0.05 + 0.9 * ((i * 0.6180339887) % 1), v = 0.05 + 0.9 * ((i * 0.7548776662) % 1), [h, hu, hv] = at(u, v), e = 1e-6;
      if (!(h > 0.05)) continue;
      seen++;
      for (const [slope, d] of [[hu, (at(u + e, v)[0] - at(u - e, v)[0]) / (2 * e)], [hv, (at(u, v + e)[0] - at(u, v - e)[0]) / (2 * e)]]) assert.ok(Math.abs(slope - d) < 1e-3 * (1 + Math.abs(d)), `${chart} ${u} ${v}: ${slope} is not ${d}`);
    }
    assert.ok(seen > 10, `${seen} places on lines`);
  }
});

test('with 4 edges asked for, 4 lie across every line, and its crest keeps its height', () => {
  const net = { ...RIBS, edges: 4 }, b = built({ ...recipe({ a: { ...FAN, networks: { ribs: net }, effects: { x: raise('ribs', 1, { face: 'front' }) } } }, 90_000) }), { mesh } = b, carrier = b.carriers.get('a')!, rest = carrier.rest!;
  assert.deepEqual(b.notes, []);
  // The front of the mesh, on the flat pattern.
  const flat = new Map<number, [number, number, number]>(), triangles: number[][] = [];
  for (let t = 0; t < mesh.trianglePart.length; t++) { const three = [0, 1, 2].map((k) => mesh.indices[3 * t + k]); if (three.every((i) => mesh.vertexChart[i] === 0)) triangles.push(three); }
  for (const i of new Set(triangles.flat())) { const p = rest.at('front', mesh.uv[2 * i], mesh.uv[2 * i + 1]); flat.set(i, [p.along[0] * rest.length, p.across[0], mesh.relief[i]]); }
  const { net: { strands } } = networkOf(FAN, net), field = layer(b);
  for (const s of strands) {
    const n = s.curve.at.length, heights: number[] = [], wanted: number[] = [];
    for (const f of [0.25, 0.4, 0.55, 0.65]) {
      const k = Math.floor(f * (n - 1)), [x, y] = s.curve.at[k], [tx, ty] = s.curve.way[k], w = s.width(s.curve.s[k])[0], a = [x - (ty * w) / 2, y + (tx * w) / 2], c = [x + (ty * w) / 2, y - (tx * w) / 2];
      // Edges of the mesh that a cut square across the line crosses, from one border to the other.
      const crossed = new Set<string>();
      for (const three of triangles) {
        const p = three.map((i) => flat.get(i)!), side = (q: readonly number[], r: readonly number[], z: readonly number[]): number => (r[0] - q[0]) * (z[1] - q[1]) - (r[1] - q[1]) * (z[0] - q[0]);
        for (let e = 0; e < 3; e++) { const q = p[e], r = p[(e + 1) % 3]; if (side(a, c, q) * side(a, c, r) < 0 && side(q, r, a) * side(q, r, c) < 0) crossed.add([three[e], three[(e + 1) % 3]].sort().join()); }
        const u = side(p[1], p[2], [x, y]), v = side(p[2], p[0], [x, y]), z = side(p[0], p[1], [x, y]);
        if ((u >= 0 && v >= 0 && z >= 0) || (u <= 0 && v <= 0 && z <= 0)) { const all = u + v + z; heights.push((u * p[0][2] + v * p[1][2] + z * p[2][2]) / all); wanted.push(field.height('front', ...([0, 1].map((d) => (u * mesh.uv[2 * three[0] + d] + v * mesh.uv[2 * three[1] + d] + z * mesh.uv[2 * three[2] + d]) / all) as [number, number])).h); }
      }
      assert.ok(crossed.size >= 4, `${s.name} at ${f}: ${crossed.size} edges across`);
    }
    const mean = (x: number[]): number => x.reduce((p, q) => p + q, 0) / x.length;
    assert.ok(mean(heights) >= 0.85 * mean(wanted), `${s.name}: ${mean(heights)} of ${mean(wanted)}`);
  }
  assert.ok(field.finer);
});

test('the field knows nothing of the mesh, and a finer mesh lies on the exact shape', () => {
  const make = (vertices: number) => built(recipe({ a: { ...PIPE, networks: { n: { ...RIBS, starts: [0.1, 0.8], angle: 50 } }, effects: { x: raise('n', 0.5) } } }, vertices)), few = make(4000), many = make(16_000);
  for (let i = 0; i < 200; i++) { const u = (i * 0.6180339887) % 1, v = (i * 0.7548776662) % 1; assert.equal(layer(few).height('side', u, v).h, layer(many).height('side', u, v).h); }
  const { mesh } = many, c = many.carriers.get('a')!;
  for (let i = 0; i < mesh.pointId.length; i += 7) { const s = c.evaluate(c.charts[mesh.vertexChart[i]].id, mesh.uv[2 * i], mesh.uv[2 * i + 1]), at: Vec3 = [0, 1, 2].map((d) => mesh.positions[3 * i + d] - s.normal[d] * mesh.relief[i]) as unknown as Vec3; assert.ok(dist(at, s.point) < 1e-5); }
});

test('lines too narrow for the vertices are reported with what they get', () => {
  const [note] = built(recipe({ a: { ...FAN, networks: { fine: { make: 'branches', count: 12, width: 0.4 } }, effects: { x: raise('fine', 0.1) } } }, 3000)).notes;
  assert.equal(note.code, 'lines-too-fine');
  const [some] = built(recipe({ a: { ...PIPE, networks: { n: { make: 'lines', width: 1.5, lines: { one: { points: [[0.1, 0], [0.9, 360]] } } } }, effects: { x: raise('n', 0.4) } } }, 3000)).notes;
  assert.match(`${some?.code} ${some?.message}`, /lines-too-fine The vertex count allows about [12]\.\d mesh edges across the lines of 'a', and 3 were asked for\. The narrowest, 'n\.one'/);
  assert.match(note.message, /too few vertices .* lines of 'a'.* The narrowest, 'fine\.[LR]\d\d', is 0\.2 mm wide/);
});

test('lines on parts that grow count from the surface, and a preset written out keeps them', () => {
  const post = { type: 'tube', length: 100, radius: 12 }, on = { part: 'post', at: 0.5 };
  const r = recipe({ post, a: { type: 'stem', on, angle: 90, length: 60, radius: 5, wander: 0, networks: { n: { make: 'branches', count: 3, width: 1.5, along: [0.3, 0.95], edges: 0 } }, effects: { x: raise('n', 0.4) } } }), one = built(r);
  const other = built(recipe({ post, a: expandParts(r, ['a']).ok!.a as PartSpec }));
  let seen = 0;
  for (let i = 0; i < 300; i++) { const u = (i * 0.6180339887) % 1, v = 0.3 + 0.7 * ((i * 0.7548776662) % 1), h = layer(one).height('side', u, v).h; seen += +(h > 0.1); assert.ok(Math.abs(h - layer(other).height('side', u, v).h) < 1e-6, `${u}, ${v}`); }
  assert.ok(seen > 10);
});

test('a leaf, a strip and petals take lines like any sheet', () => {
  const post = { type: 'stem', length: 80, radius: 4 }, on = { part: 'post', at: 0.5 }, n = { make: 'branches', count: 4, width: 1.6, edges: 2 };
  judged(recipe({ post, a: { type: 'leaf', on, length: 50, width: 24, networks: { n }, effects: { x: raise('n', 0.15, { face: 'back' }) } } }));
  judged(recipe({ post, a: { type: 'resting-leaf', on, networks: { n }, effects: { x: raise('n', 0.15, { face: 'front' }) } } }));
  judged(recipe({ post: { type: 'stem', length: 40 }, a: { type: 'flower', on: { part: 'post', at: 1 }, rings: [{ count: 3 }], opening: 0.7, networks: { n }, effects: { x: raise('n', 0.15, { face: 'back' }) } } }));
});

test('the count and the face of the lines on petals can be chosen, and are what they were otherwise', () => {
  const made = (more: object) => built(recipe({ post: { type: 'stem', length: 40 }, a: { type: 'flower', on: { part: 'post', at: 1 }, rings: [{ count: 3 }], opening: 0.7, veins: 0.15, ...more } })).layers.find((l) => l.id === 'a/R0P0:veins')!;
  const old = made({}), same = made({ veinCount: 6, veinFace: 'back' }), own = made({ veinCount: 3, veinFace: 'both' });
  assert.equal(old.height('front', 0.5, 0.6).h, 0);
  assert.ok(old.height('back', 0.5, 0.6).h > 0.1);
  for (let v = 0.3; v < 0.9; v += 0.05) { assert.equal(old.height('back', 0.3, v).h, same.height('back', 0.3, v).h); assert.equal(own.height('front', 0.3, v).h, own.height('back', 0.3, v).h); }
  const lines = (l: DetailLayer): number => { let count = 0, up = false; for (let v = 0.3; v < 0.9; v += 0.002) { const now = l.height('back', 0.3, v).h > 0.02; count += +(now && !up); up = now; } return count; };
  assert.ok(lines(old) > lines(own), `${lines(old)} and ${lines(own)}`);
});

test('generated lines are sound up to a pointed end', () => {
  for (const [length, width, face] of [[40, 16, 'front'], [60, 24, 'back']] as const) judged(recipe({ post: { type: 'tube', length: 100, radius: 8 }, a: { type: 'leaf', on: { part: 'post', at: 0.6 }, length, width, networks: { n: { make: 'branches', count: 3, width: length / 25, edges: 2 } }, effects: { x: raise('n', 0.15, { face }) } } }, 9000));
});

test('a groove opposite a join keeps its depth, and closed lines run on smoothly round a tube', () => {
  const tube = { type: 'tube', length: 100, radius: 10 }, arm = { type: 'tube', on: { part: 'a', at: 0.5, around: 180 }, angle: 80, length: 40, radius: 4 };
  const b = judged(recipe({ a: { ...tube, networks: { n: { make: 'lines', width: 3, lines: { one: { points: [[0.1, 0], [0.9, 0]] } } } }, effects: { x: raise('n', -0.6) } }, arm }));
  assert.ok(Math.abs(layer(b).height('side', 0, 0.5).h + 0.6) < 1e-6);
  for (const points of [[[0.3, 0], [0.5, 60], [0.7, 0], [0.5, -60]], [[0.5, 0], [0.5, -180]]]) {
    const { curve: { at, length } } = networkOf(tube, { make: 'lines', width: 2, lines: { one: { points, closed: true } } }).net.strands[0], way = (i: number) => at[i + 1].map((x, d) => x - at[i][d]), [p, q] = [way(at.length - 2), way(0)];
    assert.ok(p.reduce((h, x, d) => h + x * q[d], 0) > 0.95 * Math.hypot(...p) * Math.hypot(...q));
    if (points.length === 2) assert.ok(Math.abs(length - 20 * Math.PI) < 0.1, `${length}`);
  }
});

test('what cannot be drawn is refused by name, and clips leave lines alone', () => {
  const pipe = (net: object, effects: object = { x: raise('n', 0.4) }) => recipe({ a: { ...PIPE, networks: { n: net }, effects } });
  assert.match(refused(pipe({ make: 'lines', lines: { one: { points: [[0.1, 0], [0.9, 0]] } } }, { x: raise('m', 0.4) })), /effects\.x\.field: there is no network 'm'/);
  assert.match(refused(pipe({ make: 'lines', points: [[0.5, 0]], lines: { one: { points: [[0.1, 0], [0.9, 0]] } } })), /networks\.n: points means nothing for lines/);
  assert.match(refused(pipe({ make: 'lines', lines: { one: { points: [[0.1, 0]] } } })), /lines\.one: a line needs at least 2 points/);
  assert.match(refused(pipe({ make: 'lines', lines: { one: { points: [[0.1, 0], [1.2, 0]] } } })), /Line 'one' of network 'n': \[1\.2, 0\] lies off 'a'/);
  assert.match(refused(recipe({ a: { ...FAN, networks: { n: { make: 'stamps', points: [[0.05, 0.95]], width: 3 } }, effects: { x: raise('n', 0.4) } } })), /Stamp 'S01' of network 'n' lies beside the outline of 'a'/);
  assert.match(refused(pipe({ make: 'stamps', points: [[0.2, 0], [0.8, 0]], count: 3, spacing: 9 })), /both count and spacing/);
  const design = pipe({ make: 'branches', width: 2 }), clip = { id: 'c', label: 'c', seconds: 1, loop: false, drives: [{ path: 'parts.a.networks.n.width', to: [[0, 2], [1, 3]] as [number, number][] }] };
  assert.match(clipIssues(design, [clip])[0].message, /cannot move smoothly/);
});
