import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkBones } from '../../src/check/bones.ts';
import { check, withItems } from '../../src/check/index.ts';
import { atTime, clipIssues, read } from '../../src/motion/clip.ts';
import { along, controlsOf } from '../../src/motion/curve.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { meshAt, packFilm, packMesh } from '../../src/jobs/packet.ts';
import { pose, readFilm, readPacket } from '../../src/view/page/scene.ts';
import { INFLUENCES } from '../../src/motion/skeleton.ts';
import { buildRecipe, emptyRecipe, planRecipe, type ClipSpec, type Recipe } from '../../src/recipe/index.ts';

const recipe = (kind: 'plant' | 'creature', vertices: number, parts: object): Recipe => ({ ...emptyRecipe(kind), detail: { vertices }, parts }) as unknown as Recipe;
const clip = (more: Partial<ClipSpec>): ClipSpec => ({ id: 'c', label: 'Clip', seconds: 1, loop: false, drives: [], ...more });
const film = (r: Recipe, c: ClipSpec) => {
  const built = buildRecipe(r), plan = planRecipe(r);
  assert.ok(built.ok && plan.ok, built.issues[0]?.message);
  const got = makeFilm(built.ok, plan.ok, r, c);
  assert.ok(got.ok, got.issues[0]?.message);
  return { still: built.ok, film: got.ok };
};

test('values run smoothly through their rows, never past them, and round the seam of a loop', () => {
  const rows: [number, number][] = [[0, 0], [0.3, 10], [0.6, 10], [1, 0]], at = (t: number, loop: boolean): number => read(rows, t, { seconds: 1, loop });
  for (const loop of [false, true]) {
    for (const [t, v] of rows) assert.ok(Math.abs(at(t, loop) - v) < 1e-9);
    for (let t = 0; t <= 1; t += 0.01) assert.ok(at(t, loop) > -1e-9 && at(t, loop) < 10 + 1e-9);
  }
  const slope = (a: number, b: number): number => (read([[0, 5], [0.25, 9], [0.75, 1], [1, 5]], b, { seconds: 1, loop: true }) - read([[0, 5], [0.25, 9], [0.75, 1], [1, 5]], a, { seconds: 1, loop: true })) / (b - a);
  assert.ok(Math.abs(slope(0, 1e-5) - slope(1 - 1e-5, 1)) < 0.01, 'a loop has no kink at its seam');
});

test('a clip that does not fit the design is refused with a reason', () => {
  const r = recipe('plant', 5000, { stem: { type: 'stem', length: 40, joints: [{ at: 0.5 }] }, f: { type: 'flower', on: { part: 'stem', at: 1 }, opening: 0.5 } }), code = (c: Partial<ClipSpec>): string[] => clipIssues(r, [clip(c)]).map((i) => i.code);
  assert.deepEqual(code({ drives: [{ path: 'parts.f.opening', to: [[0, 0], [1, 1]] }, { path: 'parts.stem.joints.0.bend', to: [[0, 0], [1, 20]] }] }), []);
  assert.deepEqual(code({ drives: [{ path: 'parts.g.opening', to: [[0, 0], [1, 1]] }] }), ['bad-path']);
  assert.deepEqual(code({ drives: [{ path: 'parts.f.petals', to: [[0, 5], [1, 6]] }] }), ['bad-path']);
  assert.deepEqual(code({ drives: [{ path: 'parts.f.opening', to: [[0, 0], [0.9, 1]] }] }), ['bad-mapping']);
  assert.deepEqual(code({ loop: true, drives: [{ path: 'parts.f.opening', to: [[0, 0], [1, 1]] }] }), ['open-loop']);
  assert.deepEqual(code({ seconds: 0, drives: [] }), ['out-of-range']);
  const before = JSON.stringify(r), later = atTime(r, clip({ drives: [{ path: 'parts.f.opening', to: [[0, 0], [1, 1]] }] }), 1);
  assert.equal(later.parts.f.opening, 1);
  assert.equal(JSON.stringify(r), before);
  const joints = [{ at: 0.5 }], twins = recipe('plant', 5000, { a: { type: 'stem', joints }, b: { type: 'stem', joints } }), one = atTime(twins, clip({ drives: [{ path: 'parts.a.joints.0.bend', to: [[0, 0], [1, 20]] }] }), 1);
  assert.deepEqual(one.parts.b.joints, [{ at: 0.5 }], 'parts that share a list in memory still move apart');
});

test('a flower opens from closed, every frame exact and the whole way certified', () => {
  const r = recipe('plant', 14000, { stem: { type: 'stem', length: 25 }, f: { type: 'flower', on: { part: 'stem', at: 1 }, size: 26, opening: 0 } });
  const { still, film: f } = film(r, clip({ seconds: 1.5, drives: [{ path: 'parts.f.opening', to: [[0, 0], [1.5, 1]] }] }));
  assert.deepEqual(f.items.map((i) => [i.name, i.outcome]), [['interval', 'pass']]);
  assert.equal(f.items[0].measured.certifiedShare, 1);
  assert.equal(f.skeleton, undefined, 'the stem does not move, so nothing needs bones');
  const last = f.frames.at(-1)!, stem = last.parts.findIndex((p) => p.name === 'stem');
  assert.equal(last.indices, still.mesh.indices);
  for (let v = 0; v < last.pointId.length; v++) if (last.vertexPart[v] === stem) for (let k = 0; k < 3; k++) assert.equal(last.positions[3 * v + k], still.mesh.positions[3 * v + k]);
  // The last frame is the open flower itself: every petal vertex lies where that recipe puts it.
  const open = planRecipe({ ...r, parts: { ...r.parts, f: { ...r.parts.f, opening: 1 } } }).ok!;
  let worst = 0;
  for (let v = 0; v < last.pointId.length; v++) {
    const part = last.parts[last.vertexPart[v]], chart = part.charts[last.vertexChart[v]];
    if (!part.name.startsWith('f/R') || last.relief[v] || !chart) continue;
    const p = open.carriers.get(part.name)!.evaluate(chart.id, last.uv[2 * v], last.uv[2 * v + 1]).point;
    worst = Math.max(worst, Math.hypot(...p.map((x, k) => x - last.positions[3 * v + k])));
  }
  assert.ok(worst < 1e-9, `off by ${worst} mm`);
});

const LIMB = { torso: { type: 'body', base: { position: [-40, 0, 60], direction: [1, 0, 0] }, length: 80, sections: [{ at: 0.3, width: 34, height: 30 }, { at: 0.7, width: 34, height: 30 }] }, leg: { type: 'stem', on: { part: 'torso', at: 0.5, around: -90, blend: 0.5 }, angle: 90, length: 55, wander: 0, radius: [[0, 7], [1, 4]], joints: [{ at: 0.3, soft: 0.25 }, { at: 0.62, soft: 0.2 }] } };

test('a limb grown on a body swings on bones, close to its exact motion', () => {
  const r = recipe('creature', 6000, LIMB), c = clip({ loop: true, drives: [{ path: 'parts.leg.joints.0.sway', to: [[0, 0], [0.25, 15], [0.75, -15], [1, 0]] }, { path: 'parts.leg.joints.1.sway', to: [[0, 0], [0.5, -25], [1, 0]] }] });
  const { film: f } = film(r, c);
  assert.deepEqual(f.items.map((i) => [i.name, i.outcome]), [['interval', 'pass'], ['bone-motion', 'pass']]);
  const { bones, weights } = f.skeleton!;
  assert.ok(bones.filter((b) => b.part === 'leg').length > 2);
  assert.equal(bones.filter((b) => b.part === 'torso').length, 1);
  for (let v = 0; v < weights.length / INFLUENCES; v++) { let sum = 0; for (let k = 0; k < INFLUENCES; k++) sum += weights[v * INFLUENCES + k]; assert.ok(Math.abs(sum - 1) < 1e-5); }
  assert.deepEqual([...f.frames.at(-1)!.positions], [...f.frames[0].positions], 'a loop ends as it began');
  assert.ok(f.frames.some((m) => m.positions.some((x, i) => Math.abs(x - f.frames[0].positions[i]) > 8)), 'the foot really moves');
});

test('two limbs that swing into each other fail, with the moment and both names', () => {
  const leg = (aside: number) => ({ ...LIMB.leg, on: { ...LIMB.leg.on, at: 0.5 + aside } }), r = recipe('creature', 6000, { ...LIMB, torso: { ...LIMB.torso, length: 130, base: { position: [-65, 0, 60], direction: [1, 0, 0] } }, leg: leg(-0.17), other: leg(0.17) });
  const { still, film: f } = film(r, clip({ drives: [{ path: 'parts.leg.joints.0.bend', to: [[0, 0], [1, 50]] }, { path: 'parts.other.joints.0.bend', to: [[0, 0], [1, -50]] }] }));
  const bad = f.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved');
  assert.ok(bad.length, 'the legs must meet somewhere');
  assert.match(bad[0].issues[0].message, /Clip 'c' at [\d.]+ s/);
  assert.deepEqual([...bad[0].issues[0].parts].sort(), ['leg', 'other']);
  const report = check(still.subject);
  assert.equal(report.valid, true);
  assert.equal(withItems(report, f.items).valid, false, 'a design with a failing clip is not valid');
});

test('bones that stray too far are found by the checker', () => {
  const exact = Float64Array.from([0, 0, 0, 10, 0, 0, 20, 0, 0]), moved = exact.slice();
  moved[7] = 0.19;
  assert.equal(checkBones([{ part: 'leg', length: 20, moved, exact }]).outcome, 'pass');
  moved[7] = 0.21;
  const item = checkBones([{ part: 'leg', length: 20, moved, exact }]);
  assert.deepEqual([item.outcome, item.issues[0].code, item.issues[0].parts], ['fail', 'bones-stray', ['leg']]);
  moved[7] = NaN;
  assert.equal(checkBones([{ part: 'leg', length: 20, moved, exact }]).outcome, 'fail');
});

test('a row of copies on the face of a sheet goes with it when the sheet bends', () => {
  const sheet = { type: 'sheet', length: 60, width: [[0.05, 24], [0.95, 24]], outline: 'smooth', thickness: 1.2, effects: { arch: { do: 'bend', amount: 0 } } }, row = { type: 'tube', length: 8, radius: 1.5, angle: 90, on: { part: 'a' }, repeat: { make: 'along', count: 2, between: [0.3, 0.7] } };
  const { film: f } = film(recipe('plant', 6000, { a: sheet, row }), clip({ drives: [{ path: 'parts.a.effects.arch.amount', to: [[0, 0], [1, 40]] }] }));
  assert.deepEqual(f.items.map((i) => [i.name, i.outcome]), [['interval', 'pass'], ['bone-motion', 'pass']], JSON.stringify(f.items.flatMap((i) => i.issues)));
  assert.deepEqual([...new Set(f.skeleton!.bones.map((b) => b.part))], ['a', 'row/0', 'row/1']);
});

test('a curve runs through its frames, keeps a parabola exact, and a loop has no kink', () => {
  const times = [0, 0.2, 0.5, 1], parabola = (t: number): number => 3 - 4 * t + 7 * t * t, at = (loop: boolean, values: (t: number) => number) => {
    const frames = times.map((t) => Float64Array.from([values(t)])), inner = controlsOf(times, frames, loop);
    return (t: number): number => { const k = Math.min(2, times.findLastIndex((x) => x <= t)); return along(frames[k][0], inner[k].second[0], inner[k].third[0], frames[k + 1][0], (t - times[k]) / (times[k + 1] - times[k])); };
  };
  const open = at(false, parabola), round = at(true, (t) => Math.sin(2 * Math.PI * t) * (t < 1 ? 1 : 0));
  for (let t = 0; t <= 1; t += 0.05) assert.ok(Math.abs(open(t) - parabola(t)) < 1e-12);
  const slope = (f: (t: number) => number, a: number, b: number): number => (f(b) - f(a)) / (b - a);
  assert.ok(Math.abs(slope(round, 0, 1e-6) - slope(round, 1 - 1e-6, 1)) < 1e-3);
  assert.ok(Math.abs(slope(round, 0.2 - 1e-6, 0.2) - slope(round, 0.2, 0.2 + 1e-6)) < 1e-3);
  assert.deepEqual([...controlsOf([0, 3], [Float64Array.from([0]), Float64Array.from([3])], false)[0].second], [1]);
});

test('a clip on a curve is certified, and the viewer shows the very places the engine reads', () => {
  const r = recipe('plant', 6000, { base: { type: 'tube', length: 30, radius: 6, base: { position: [0, 40, 0] } }, arm: { type: 'tube', length: 70, radius: 5, effects: { low: { do: 'bend', amount: 0, where: { along: [0.2, 0.4] } }, high: { do: 'bend', amount: 0, where: { along: [0.5, 0.7] } } } } });
  const { still, film: f } = film(r, clip({ motion: 'curve', loop: true, drives: [{ path: 'parts.arm.effects.low.amount', to: [[0, 0], [0.3, 40], [0.7, -40], [1, 0]] }, { path: 'parts.arm.effects.high.amount', to: [[0, 0], [0.5, 60], [1, 0]] }] }));
  assert.deepEqual([f.items[0].outcome, f.items[0].measured.certifiedShare, f.controls?.length], ['pass', 1, f.times.length - 1], JSON.stringify(f.items));
  const packed = Uint8Array.from(packFilm(still.mesh, f)), shown = readPacket('x', Uint8Array.from(packMesh(still.mesh, new Map())).buffer), played = readFilm(packed.buffer), n = still.mesh.positions.length;
  let far = 0;
  for (const t of [0.03, 0.31, 0.55, 0.98]) {
    pose(shown, played, t);
    const there = meshAt(still.mesh, packed, t).positions, seen = shown.geometry.getAttribute('position').array, k = f.times.findLastIndex((x) => x <= t), s = (t - f.times[k]) / (f.times[k + 1] - f.times[k]);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(there[i] - seen[i]) < 1e-4);
      const a = f.frames[k].positions[i], b = f.frames[k + 1].positions[i], path = along(a, f.controls![k].second[i], f.controls![k].third[i], b, s);
      assert.ok(Math.abs(path - there[i]) < 1e-4);
      far = Math.max(far, Math.abs(path - a - s * (b - a)));
    }
  }
  assert.ok(far > 0.02, `the curve should leave the straight way, by ${far} mm`);
});
