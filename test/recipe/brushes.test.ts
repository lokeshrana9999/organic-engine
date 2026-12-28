// The brushes that draw together, crease, flatten and turn, mirrored strokes, and strokes over the seams of patches.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import type { Carrier, Issue, Vec3 } from '../../src/contract/types.ts';
import type { PatchesCarrier } from '../../src/carriers/index.ts';
import { angle, cross, dist, dot, len, sub, unit } from '../../src/math/vec.ts';
import { addressOn } from '../../src/recipe/place.ts';
import { buildRecipe, emptyRecipe, needsOf, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';

type Spec = Record<string, unknown>;
const recipe = (a: Spec, vertices = 4000): Recipe => ({ ...emptyRecipe(), detail: { vertices }, parts: { a } }) as unknown as Recipe;
const sheet = (more: Spec = {}): Spec => ({ type: 'sheet', base: { position: [-30, 0, 0], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 60, width: [[0.05, 40], [0.95, 40]], thickness: 0.8, ...more });
const tube = (more: Spec = {}): Spec => ({ type: 'tube', base: { position: [0, 0, 0], direction: [1, 0, 0] }, length: 60, radius: 10, ...more });
const shape = (a: Spec): Carrier => { const { ok, issues } = planRecipe(recipe(a)); assert.ok(ok, JSON.stringify(issues).slice(0, 1500)); return ok.carriers.get('a')!; };
const refused = (a: Spec): Issue => { const { ok, issues } = planRecipe(recipe(a)); assert.ok(!ok, 'not refused'); return issues[0]; };
const built = (a: Spec): Built => { const { ok, issues } = buildRecipe(recipe(a)); assert.ok(ok, JSON.stringify(issues).slice(0, 1500)); return ok; };
const passes = (b: Built, what: string): void => { const report = check(b.subject); assert.equal(report.valid, true, what + JSON.stringify(report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved')).slice(0, 2000)); };
/** Four patches in a square, 2 by 2, over a shallow dome; the line between left and right is smooth or a crease. */
const quilt = (join: 'smooth' | 'crease', more: Spec = {}): Spec => {
  const x = [-20, 0, 20], z = (i: number, j: number): number => (join === 'crease' ? (i === 1 ? 8 : 0) : i === 1 ? 2 : 0) + (j === 1 && join === 'smooth' ? 1 : 0), points: Spec = {}, curves: Spec = {}, patches: Spec = {};
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) points[`p${i}${j}`] = [x[i], x[j], z(i, j)];
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) curves[`h${i}${j}`] = { from: `p${i}${j}`, to: `p${i + 1}${j}`, ...(join === 'crease' ? { start: [20, 0, i ? -8 : 8], end: [20, 0, i ? -8 : 8] } : {}) };
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) curves[`v${i}${j}`] = { from: `p${i}${j}`, to: `p${i}${j + 1}`, ...(i === 1 ? { join } : {}) };
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) patches[`q${i}${j}`] = { sides: [`h${i}${j}`, `v${i + 1}${j}`, `-h${i}${j + 1}`, `-v${i}${j}`] };
  return { type: 'patches', points, curves, patches, thickness: 1, ...more };
};
const midway = (c: Carrier, along: number, across: number): Vec3 => { const at = addressOn(c, along, across)!, [p, q] = ['front', 'back'].map((f) => c.evaluate(f, ...at).point); return [0, 1, 2].map((k) => (p[k] + q[k]) / 2) as unknown as Vec3; };
const BRUSHES = { pinch: { amount: 1.2 }, crease: { amount: 1.5 }, flatten: { amount: 1 }, twist: { amount: 30 } } as const;

test('each of the four changes what it is for, and the slopes it gives are exact', () => {
  // Bent across, so that there is something to flatten.
  const bent = { effects: { arch: { do: 'cup', amount: 40 } } }, plain = shape(sheet(bent)), stroke = (brush: keyof typeof BRUSHES, more: object = {}): Spec => sheet({ ...bent, strokes: { s: { brush, path: brush === 'twist' || brush === 'flatten' ? [[0.5, 0]] : [[0.3, 0], [0.7, 0]], radius: 8, ...BRUSHES[brush], ...more } } });
  const wide = (c: Carrier): number => dist(midway(c, 0.5, 3), midway(c, 0.5, -3)), bendAt = (c: Carrier): number => { const [a, b, d] = [1.5, 0, -1.5].map((w) => midway(c, 0.5, w)); return angle(sub(b, a), sub(d, b)); };
  const pinched = shape(stroke('pinch')), creased = shape(stroke('crease')), flat = shape(stroke('flatten')), turned = shape(stroke('twist'));
  assert.ok(wide(pinched) < wide(plain) - 2, `${wide(pinched)} of ${wide(plain)}`);
  assert.ok(bendAt(creased) > bendAt(plain) + 0.4, `${bendAt(creased)} after ${bendAt(plain)}`);
  assert.ok(bendAt(shape(stroke('crease', { amount: -1.5 }))) > 0.3);
  const uneven = (c: Carrier): number => { const p = [[-1, 0], [1, 0], [0, 1], [0, -1], [0, 0]].map(([x, y]) => midway(c, 0.5 + (2 * x) / 60, 2 * y)), n = unit(cross(sub(p[1], p[0]), sub(p[2], p[3]))); return Math.max(...p.map((q) => Math.abs(dot(n, sub(q, p[4]))))); };
  assert.ok(uneven(flat) < 0.3 * uneven(plain), `${uneven(flat)} of ${uneven(plain)}`);
  const mark = (c: Carrier): Vec3 => sub(midway(c, 0.5 + 0.01 / 60, 0), midway(c, 0.5, 0)), far = (angle(mark(plain), mark(turned)) * 180) / Math.PI;
  assert.ok(Math.abs(far - 30) < 0.01, String(far));
  for (const [name, make, place] of [['sheet', sheet, 5], ['tube', tube, 120]] as const) for (const [brush, how] of Object.entries(BRUSHES)) {
    const c = shape(make({ strokes: { s: { brush, path: brush === 'twist' ? [[0.5, place]] : [[0.4, place], [0.6, place + 10]], radius: 6, ...how } } }));
    let slope = 0;
    for (let i = 0; i < 300; i++) {
      const { id } = c.charts[0], u = 0.01 + 0.98 * ((i * 0.618034) % 1), v = 0.3 + 0.4 * ((i * 0.754878) % 1), h = 1e-6, s = c.evaluate(id, u, v);
      for (const [d, p, q] of [[s.du, c.evaluate(id, u + h, v), c.evaluate(id, u - h, v)], [s.dv, c.evaluate(id, u, v + h), c.evaluate(id, u, v - h)]] as const) slope = Math.max(slope, ...[0, 1, 2].map((k) => Math.abs((p.point[k] - q.point[k]) / (2 * h) - d[k]) / len(d)));
    }
    assert.ok(slope < 1e-3, `${name} ${brush} slope ${slope}`);
  }
});

test('all four come out valid on one sheet and on one tube', () => {
  const all = (across: number, more: object = {}): Spec => ({ strokes: { a: { brush: 'pinch', path: [[0.15, -across], [0.3, across]], radius: 6, amount: 1 }, b: { brush: 'crease', path: [[0.42, -across], [0.5, across]], radius: 5, amount: 1.2 }, c: { brush: 'flatten', path: [[0.68, 0]], radius: 6, amount: 0.8 }, d: { brush: 'twist', path: [[0.86, 0]], radius: 6, amount: 40 }, e: { brush: 'crease', path: [[0.58, -across], [0.6, across]], radius: 4, amount: -0.8 } }, ...more });
  passes(built(sheet(all(8))), 'sheet '); passes(built(tube(all(50))), 'tube ');
});

test('a mirrored stroke is the same on both sides, and one that turns around a tube comes back after each turn', () => {
  for (const [brush, how] of Object.entries({ ...BRUSHES, pull: { amount: 1 }, grab: { shift: [0.4, 0.3, 0.8] } })) {
    const path = brush === 'twist' ? [[0.4, 4]] : [[0.4, 4], [0.5, 9]], c = shape(sheet({ strokes: { s: { brush, path, radius: 6, mirror: 'across', ...how } } })), t = shape(tube({ strokes: { s: { brush, path: path.map(([a, b]) => [a, 6 * b]), radius: 5, turns: 3, ...how } } }));
    let off = 0, most = 0, around = 0;
    for (let i = 0; i < 400; i++) {
      const u = (i * 0.618034) % 1, v = (i * 0.754878) % 1, p = c.evaluate('front', u, v).point, q = c.evaluate('front', 1 - u, v).point;
      // The first half of the chart lies to the left, and y goes that way.
      off = Math.max(off, dist(p, [q[0], -q[1], q[2]])); most = Math.max(most, Math.abs(p[2] - 0.4), Math.abs(p[0] - q[0]));
      const [a, b] = [t.evaluate(t.charts[0].id, u, v).point, t.evaluate(t.charts[0].id, (u + 1 / 3) % 1, v).point], g = (2 * Math.PI) / 3;
      around = Math.max(around, Math.min(...[g, -g].map((x) => dist(b, [a[0], a[1] * Math.cos(x) - a[2] * Math.sin(x), a[1] * Math.sin(x) + a[2] * Math.cos(x)]))));
    }
    assert.ok(off < 1e-9, `${brush} mirrored ${off}`); assert.ok(around < 1e-9, `${brush} around ${around}`);
    if (brush === 'pull') assert.ok(most > 0.5);
  }
});

test('a stroke runs over a smooth edge between patches as if it were not there, and ends at a crease', () => {
  const stroke = { brush: 'pull', patch: 'q00', path: [[0.9, 0.2]], radius: 7, amount: 1.5 }, edges = (a: Spec): { gap: number; moved: number; beyond: number } => {
    const plain = shape({ ...a, strokes: undefined }), c = shape(a);
    let gap = 0, moved = 0, beyond = 0;
    for (const e of (c as PatchesCarrier).edges) for (let i = 0; i <= 40; i++) {
      const at = (s: { chart: string; from: readonly number[]; to: readonly number[] }): [string, number, number] => [s.chart, s.from[0] + (i / 40) * (s.to[0] - s.from[0]), s.from[1] + (i / 40) * (s.to[1] - s.from[1])], p = c.evaluate(...at(e.a)), q = c.evaluate(...at(e.b));
      gap = Math.max(gap, dist(p.point, q.point), e.smooth ? 1e-3 * dist(p.normal, q.normal) : 0); if (e.name.startsWith('v1')) moved = Math.max(moved, dist(p.point, plain.evaluate(...at(e.a)).point));
    }
    for (let i = 0; i < 400; i++) { const u = (i * 0.618034) % 1, v = (i * 0.754878) % 1; for (const q of ['q10', 'q11']) beyond = Math.max(beyond, dist(c.evaluate(`${q}.front`, u, v).point, plain.evaluate(`${q}.front`, u, v).point)); }
    return { gap, moved, beyond };
  };
  const smooth = edges(quilt('smooth', { strokes: { s: stroke } })), stops = edges(quilt('crease', { strokes: { s: stroke } })), over = edges(quilt('crease', { strokes: { s: { ...stroke, overCreases: true } } }));
  assert.ok(smooth.gap < 1e-8 && smooth.moved > 1 && smooth.beyond > 0.5, JSON.stringify(smooth));
  assert.ok(stops.gap < 1e-8 && stops.moved < 1e-12 && stops.beyond === 0, JSON.stringify(stops));
  assert.ok(over.gap < 1e-8 && over.moved > 1 && over.beyond > 0.5, JSON.stringify(over));
  // On the seam of a tube, where its front is both 0 and 360 degrees.
  const t = shape(tube({ strokes: { s: { brush: 'crease', path: [[0.4, -20], [0.6, 30]], radius: 5, amount: 1 } } }));
  for (let v = 0; v <= 1; v += 0.01) assert.ok(dist(t.evaluate(t.charts[0].id, 0, v).point, t.evaluate(t.charts[0].id, 1, v).point) < 1e-12);
});

test('strokes on patches come out valid over a smooth edge, up to a crease and over one', () => {
  const s = (more: object = {}): Spec => ({ strokes: { s: { brush: 'pull', patch: 'q00', path: [[0.6, 0], [0.95, -0.6]], radius: 7, amount: 1.5, ...more }, line: { brush: 'crease', patch: 'q11', path: [[0.2, 0.3], [0.7, -0.4]], radius: 6, amount: 1, mirror: 'across' } } });
  passes(built(quilt('smooth', s())), 'smooth '); passes(built(quilt('crease', s())), 'crease '); passes(built(quilt('crease', s({ overCreases: true }))), 'over ');
});

test('one that would fold the surface over is refused with the most that fits, and what is wrong is named', () => {
  for (const make of [sheet, tube]) {
    const at = (amount: number): Spec => make({ strokes: { s: { brush: 'pinch', path: [[0.4, 0], [0.6, 0]], radius: 6, amount } } }), no = refused(at(4));
    assert.ok(no.code === 'surface-fold' && no.limit! > 0.5 && no.limit! < 4 && no.hint!.includes(String(no.limit)), JSON.stringify(no));
    shape(at(no.limit!)); refused(at(no.limit! * 1.1));
  }
  const code = (a: Spec): string => refused(a).code, dab = { brush: 'twist', path: [[0.5, 0]], radius: 5, amount: 10 };
  assert.equal(code(sheet({ strokes: { s: { ...dab, path: [[0.5, 0], [0.6, 0]] } } })), 'wrong-setting');
  assert.equal(code(sheet({ strokes: { s: { ...dab, brush: 'pinch', amount: -1 } } })), 'out-of-range');
  assert.equal(code(sheet({ strokes: { s: { ...dab, brush: 'flatten', amount: 1.5 } } })), 'out-of-range');
  assert.equal(code(quilt('smooth', { strokes: { s: { ...dab, patch: 'none' } } })), 'unknown-patch');
});

test('the worked example is valid and says what it needs', () => {
  const r = applyOps(emptyRecipe(), EXAMPLES.brushes.ops as unknown as Op[]);
  assert.ok(needsOf(r).includes('more-brushes'));
  const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); passes(ok, 'example ');
});

/** A full box of six patches. */
const box = ([a, b, c]: Vec3, more: Spec = {}): Spec => {
  const at = (i: number): Vec3 => [i & 1 ? a : 0, i & 2 ? b : 0, i & 4 ? c : 0], points = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`p${i}`, at(i)])), curves: Record<string, Spec> = {}, line = (i: number, j: number): string => { const [x, y] = i < j ? [i, j] : [j, i], name = `c${x}${y}`; curves[name] ??= { from: `p${x}`, to: `p${y}`, join: 'crease' }; return i < j ? name : `-${name}`; };
  const faces = { bottom: [0, 2, 3, 1], top: [4, 5, 7, 6], front: [0, 1, 5, 4], back: [2, 6, 7, 3], left: [0, 4, 6, 2], right: [1, 3, 7, 5] };
  return { type: 'patches', points, patches: Object.fromEntries(Object.entries(faces).map(([n, f]) => [n, { sides: f.map((p, i) => line(p, f[(i + 1) % 4])) }])), curves, ...more };
};

test('patches of unequal shape stay closed under every brush, and a full solid takes strokes too', () => {
  const uneven = quilt('smooth'); Object.assign(uneven.points as Spec, { p11: [4, 0, 4], p10: [-2, -20, 3], p20: [26, -22, 0] });
  let gap = 0;
  for (const [brush, how] of Object.entries({ ...BRUSHES, inflate: { amount: 1 }, pull: { amount: 1 } })) {
    const c = shape({ ...uneven, strokes: { s: { brush, patch: 'q00', path: [[0.9, 0]], radius: 7, ...how, ...(brush === 'crease' ? { amount: 0.5 } : {}) } } }) as PatchesCarrier;
    for (const e of c.edges) for (let i = 0; i <= 40; i++) { const [p, q] = [e.a, e.b].map((x) => c.evaluate(x.chart, x.from[0] + (i / 40) * (x.to[0] - x.from[0]), x.from[1] + (i / 40) * (x.to[1] - x.from[1])).point); gap = Math.max(gap, dist(p, q)); }
  }
  assert.ok(gap < 1e-9, String(gap));
  // Flattened on the ridge between two patches, the plane goes by both sides and lies level.
  const ridge = shape({ ...quilt('smooth'), strokes: { s: { brush: 'flatten', patch: 'q00', path: [[1, 0]], radius: 8, amount: 1 } } }) as PatchesCarrier;
  const tilt = ridge.evaluate(ridge.edges.find((e) => e.a.chart.startsWith('q00') && e.b.chart.startsWith('q10') || e.a.chart.startsWith('q10') && e.b.chart.startsWith('q00'))!.a.chart, 0.999, 0.5).normal[0];
  assert.ok(Math.abs(tilt) < 0.02, String(tilt));
  const flat = shape(box([40, 40, 5], { strokes: { s: { brush: 'pull', patch: 'top', path: [[0.5, 0]], radius: 12, amount: 2, overCreases: true } } }));
  assert.ok(Math.abs(flat.evaluate('top', 0.5, 0.5).point[2] - 7) < 1e-9 && flat.evaluate('bottom', 0.5, 0.5).point[2] === 0, 'it goes over the edges and not through the body');
  passes(built(box([40, 40, 20], { strokes: { s: { brush: 'inflate', patch: 'top', path: [[0.5, 0]], radius: 12, amount: 2 } } })), 'box ');
});

test('a crease follows a path with corners, on a sheet, on a tube and on a hollow one', () => {
  const bent = (corner: number, end: number, amount: number): Spec => ({ strokes: { s: { brush: 'crease', path: [[0.3, 0], [0.5, corner], [0.7, end]], radius: 6, amount } } });
  passes(built(sheet(bent(3, 0, 1))), 'sheet '); passes(built(tube(bent(40, 0, 1))), 'tube ');
  passes(built(tube({ hollow: { open: 'both', wall: 1.5 }, ...bent(20, 40, 0.6) })), 'hollow ');
  // The line is smooth where its two halves meet: the way out doesn't jump beside the corner.
  const c = shape(tube(bent(40, 0, 1))), { id } = c.charts[0];
  let most = 0; for (let i = 0; i < 400; i++) most = Math.max(most, angle(c.evaluate(id, 0.0555, 0.3 + i / 1000).normal, c.evaluate(id, 0.0555, 0.301 + i / 1000).normal));
  assert.ok(most < 0.09, String(most));
});

test('a stroke runs on over the seam where a ring closes', () => {
  const ring = (strokes: Spec): Spec => ({ type: 'tube', closed: true, points: Array.from({ length: 8 }, (_, i) => [30 * Math.cos((i * Math.PI) / 4), 30 * Math.sin((i * Math.PI) / 4), 0].map((x) => +x.toFixed(6))), radius: 8, strokes });
  for (const [brush, how] of Object.entries({ pull: { amount: 1.5 }, crease: { amount: 1.2 }, twist: { amount: 30 } })) {
    const c = shape(ring({ s: { brush, path: [[0.99, 90]], radius: 6, ...how } })), { id } = c.charts[0];
    for (const u of [0.2, 0.25, 0.3]) assert.ok(dist(c.evaluate(id, u, 1 - 1e-9).point, c.evaluate(id, u, 1e-9).point) < 1e-5, `${brush} ${u}`);
  }
});

test('the most that fits is said as the recipe has it, and a pinch goes as far as it says', () => {
  const pinch = (amount: number, more: object = {}): Spec => ({ layers: { half: { strength: 0.5 } }, strokes: { s: { brush: 'pinch', path: [[0.4, 0], [0.6, 0]], radius: 6, amount, layer: 'half', ...more } } }), no = refused(sheet(pinch(8)));
  assert.equal(no.observed, 8); shape(sheet(pinch(no.limit!))); refused(sheet(pinch(no.limit! * 1.1)));
  const plain = shape(sheet());
  for (const falloff of [6, 3, 1.5]) {
    const c = shape(sheet({ strokes: { s: { brush: 'pinch', path: [[0.5, 0]], radius: 6, falloff, amount: 0.3 } } }));
    let most = 0; for (let w = 0; w < 6; w += 0.02) most = Math.max(most, dist(midway(c, 0.5, w), midway(plain, 0.5, w)));
    assert.ok(Math.abs(most - 0.3) < 1e-3, `${falloff} ${most}`);
  }
  const raised = refused(tube({ hollow: { open: 'both', wall: 1.5 }, strokes: { s: { brush: 'crease', path: [[0.4, 0], [0.6, 40]], radius: 4, amount: 12 } } }));
  assert.ok(raised.limit! > 0 && raised.hint!.includes("'s'"), JSON.stringify(raised));
});
