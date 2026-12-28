// Rules between places: what may, must and must not touch (#31, fixtures F04 and F06), and the room `close` leaves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../src/check/index.ts';
import type { CheckReport, CheckSubject, Issue, RuleFinding } from '../../src/contract/types.ts';
import { applyOps, type Op } from '../../src/engine/edits.ts';
import { distanceBetween } from '../../src/engine/numbers.ts';
import { EXAMPLES } from '../../src/mcp/examples.ts';
import { makeFilm } from '../../src/motion/film.ts';
import { ABILITIES, buildRecipe, closeTouch, emptyRecipe, needsOf, planRecipe, type Built, type Recipe } from '../../src/recipe/index.ts';
import { rulesHash } from '../../src/store/index.ts';
import { liftPatch } from '../kit/damage.ts';
import { expectFault, withDamage } from '../kit/outcome.ts';

type Loose = Record<string, any>;
const plate = (z: number, more: object = {}): Loose => ({ type: 'sheet', base: { position: [0, 0, z], direction: [1, 0, 0], facing: [0, 0, 1] }, length: 60, width: [[0.05, 20], [0.95, 20]], thickness: 2, ...more });
const PAIRS = [{ name: 'lower', a: 'low', b: 'mid', is: 'must' }, { name: 'upper', a: 'mid', b: 'top', is: 'must' }];
const stack = (heights: readonly number[], rules: object[] = PAIRS, more: object = {}): Recipe => ({ ...emptyRecipe(), detail: { vertices: 4000 }, parts: { low: plate(heights[0]), mid: plate(heights[1]), top: plate(heights[2]) }, rules, ...more }) as unknown as Recipe;
const made = (r: Recipe): Built => { const { ok, issues } = buildRecipe(r); assert.ok(ok, JSON.stringify(issues)); return ok; };
const refused = (r: Recipe): Issue => { const { ok, issues } = buildRecipe(r); assert.equal(ok, undefined); return issues[0]; };
const judged = (r: Recipe): CheckReport => check(made(r).subject);
const rule = (r: CheckReport, name: string): RuleFinding => r.rules!.find((f) => f.rule === name)!;
const broken = (r: CheckReport): Issue[] => r.items.find((i) => i.name === 'rules')!.issues;
const sound = (r: CheckReport): CheckReport => { assert.ok(r.valid, JSON.stringify(r.items.filter((i) => i.issues.length))); return r; };

const FOLD = 'parts.band.effects.fold.amount', ENDS = { tip: { part: 'band', along: [0.8, 1] }, root: { part: 'band', along: [0, 0.25] } }, SHUT = { name: 'shut', a: 'tip', b: 'root', is: 'must' };
const folded = (amount: number, rules: object[]): Recipe => ({ ...emptyRecipe(), detail: { edge: 3 }, places: ENDS, rules, parts: { band: { type: 'sheet', outline: 'smooth', length: 100, width: [[0.05, 20], [0.95, 20]], thickness: 2, effects: { fold: { do: 'bend', amount, where: { along: [0.4, 0.6] } } } } } }) as unknown as Recipe;
const close = (r: Recipe, gap?: number) => closeTouch(r, { a: 'tip', b: 'root', path: FOLD, from: 150, to: 200, ...(gap ? { gap } : {}) }, (x) => buildRecipe(x));

test('three stacked sheets with two required pairs are valid, and the answer has the covered area', () => {
  const r = sound(judged(stack([0, 2, 4])));
  // The flat faces are the same, so one covers all of the other: the face without the rounded rim.
  for (const name of ['lower', 'upper']) { const f = rule(r, name); assert.equal(f.state, 'kept'); assert.ok(f.coveredMm2! > 1000 && f.coveredMm2! < f.ofMm2! / 2, String(f.coveredMm2)); assert.equal(f.open, undefined); }
});

test('the same pair half a millimetre apart holds as may and not as must', () => {
  const apart = [0, 2, 4.5], must = judged(stack(apart)), [issue] = broken(must);
  sound(judged(stack(apart, PAIRS.map((r) => ({ ...r, is: 'may' })))));
  assert.equal(must.valid, false);
  assert.equal(broken(must).length, 1);
  assert.equal(issue.code, 'rule-broken');
  assert.deepEqual(issue.parts, ['mid', 'top']);
  assert.ok(Math.abs(issue.observed! - 0.5) < 1e-9 && issue.message.includes("'upper'") && issue.message.includes('0.5 mm away'), issue.message);
  // With a gap of its own the rule reaches across, and the answer says how far it looked.
  const wide = sound(judged(stack(apart, PAIRS.map((r) => ({ ...r, gap: 0.6 })))));
  assert.equal(rule(wide, 'upper').withinMm, 0.6);
});

test('the least gap: 0.2 and 0.1 hold, 0.099 and 0.001 do not', () => {
  for (const [gap, holds] of [[0.2, true], [0.1, true], [0.099, false], [0.001, false]] as const) {
    const r = judged(stack([0, 2 + gap, 10], [{ name: 'free', a: 'low', b: 'mid', is: 'never', gap: 0.1 }]));
    assert.equal(r.valid, holds, String(gap));
    assert.ok(Math.abs(rule(r, 'free').apartMm! - gap) < 1e-9);
    if (!holds) { const [i] = broken(r); assert.deepEqual([i.code, i.limit, i.parts], ['rule-broken', 0.1, ['low', 'mid']]); assert.ok(Math.abs(i.observed! - gap) < 1e-9); }
  }
});

test('a lifted patch, swapped sheets and a layer pushed through name their pair, place and amount', () => {
  const places = { flat: { part: 'mid', face: 'front', along: [0.2, 0.8] } }, rules = [PAIRS[0], { name: 'upper', a: 'flat', b: 'top', is: 'must', width: 18 }], whole = made(stack([0, 2, 4], rules, { places, contacts: [{ a: 'mid', b: 'top' }] }));
  sound(check(whole.subject));
  const lifted = liftPatch(whole.mesh, { part: 'top', at: [30, 0, 3], radius: 8, off: 'mid' }, [0, 0, 0.1]), issue = expectFault(withDamage(whole.subject, lifted), { item: 'rules', code: 'rule-broken', near: { at: [30, 0, 3], within: 8 }, before: whole.subject });
  assert.ok(issue.message.includes("'upper'") && issue.message.includes("'top'") && Math.hypot(issue.at![0] - 30, issue.at![1]) < 9, issue.message);
  assert.ok(Math.abs(Number(/lies ([\d.]+) mm away/.exec(issue.message)![1]) - 0.1) < 0.02, issue.message);

  const swapped = broken(judged(stack([0, 4, 2]))), first = swapped.find((i) => i.message.includes("'lower'"))!;
  assert.ok(first.message.includes('2 mm away') && first.message.includes("'top' covers it instead"), first.message);
  const through = broken(judged(stack([0, 2, 3.5])));
  assert.ok(through.every((i) => i.message.includes("'upper'") && i.parts.join() === 'mid,top') && through.some((i) => i.message.includes('0.5 mm deep in it')), JSON.stringify(through));
});

test('two touching points of different parts made one are found', () => {
  const { subject } = made(stack([0, 2, 4])), { mesh } = subject, part = (name: string): number => mesh.parts.findIndex((p) => p.name === name), [low, mid] = [part('low'), part('mid')], at = (v: number): string => [0, 1, 2].map((k) => mesh.positions[3 * v + k].toFixed(6)).join();
  const points = new Map<string, number>();
  for (let v = 0; v < mesh.pointId.length; v++) if (mesh.vertexPart[v] === low) points.set(at(v), v);
  const v = mesh.vertexPart.findIndex((p, i) => p === mid && points.has(at(i))), one = mesh.pointId[points.get(at(v))!], two = mesh.pointId[v], welded: CheckSubject = { ...subject, mesh: { ...mesh, pointId: mesh.pointId.map((p) => (p === two ? one : p)) } };
  const r = check(welded), said = r.items.flatMap((i) => i.issues).find((i) => i.parts.includes('low') && i.parts.includes('mid') && !i.parts.includes('top'));
  assert.equal(r.valid, false);
  assert.ok(said?.at, JSON.stringify(r.items.filter((i) => i.issues.length)));
  assert.ok(Math.hypot(...[0, 1, 2].map((k) => said.at![k] - mesh.positions[3 * v + k])) < 3, JSON.stringify(said));
});

test('a strap lies on its roller over the width asked for, and not where it has left it', () => {
  const belt = (along: [number, number]): Recipe => { const r = applyOps(emptyRecipe(), EXAMPLES.belt.ops as Op[]) as Loose; return { ...r, detail: { vertices: 8000 }, places: { arc: { part: 'belt', face: 'back', along } }, rules: [{ name: 'lies', a: 'arc', b: 'first', is: 'must', width: 10 }] } as unknown as Recipe; };
  const r = sound(judged(belt([0.236, 0.264])));
  assert.ok(rule(r, 'lies').leastWidth!.mm > 12, JSON.stringify(rule(r, 'lies')));
  const far = judged(belt([0.236, 0.29])), [open] = rule(far, 'lies').open!, [issue] = broken(far);
  assert.ok(open.from > 0.264 && Math.abs(open.to - 0.29) < 1e-3 && open.mm > 4, JSON.stringify(open));
  assert.deepEqual([issue.observed, issue.limit], [0, 10]);
});

test('a folded strip holds a required place at the number close finds, and close says what stays open', () => {
  const { ok, issues } = close(folded(150, [SHUT]));
  assert.ok(ok, JSON.stringify(issues));
  assert.equal(rule(sound(judged(folded(ok.value, [SHUT]))), 'shut').state, 'kept');
  assert.ok(ok.coveredMm2 > 0 && ok.open.length && ok.open[0].mm > 10, JSON.stringify(ok));
  // Held to more than the one spot it touches at, it says how much is missing.
  const [issue] = broken(judged(folded(ok.value, [{ ...SHUT, area: 100 }])));
  assert.ok(issue.observed! < 100 && issue.limit === 100, JSON.stringify(issue));
  assert.equal(judged(folded(150, [SHUT])).valid, false);
});

test('two layers of one sheet are brought to 0.2 mm, and measure gives that distance', () => {
  const { ok, issues } = close(folded(150, []), 0.2);
  assert.ok(ok, JSON.stringify(issues));
  const r = folded(ok.value, [{ name: 'room', a: 'tip', b: 'root', is: 'never', gap: 0.2 }]), b = made(r), { mm } = distanceBetween(b, 'tip', 'root');
  assert.ok(mm >= 0.2 && mm < 0.2003 && Math.abs(ok.gapMm! - mm) < 1e-6, `${mm} ${ok.gapMm}`);
  sound(check(b.subject));
});

test('places on two parts can be measured, and a wall is no room', () => {
  const places = { up: { part: 'low', face: 'front' }, under: { part: 'low', face: 'back' }, end: { part: 'mid', along: [0.9, 1] } }, b = made(stack([0, 5, 20], [], { places }));
  assert.ok(Math.abs(distanceBetween(b, 'up', 'end').mm - 3) < 1e-6);
  assert.ok(Math.abs(distanceBetween(b, 'end', 'low').mm - 3) < 1e-6);
  assert.throws(() => distanceBetween(b, 'up', 'under'), /no room to measure/);
});

test('on two parts that only a rule lets touch, they may do so in its places alone', () => {
  const r = judged(stack([0, 2, 10], [{ name: 'half', a: 'left', b: 'mid', is: 'may' }], { places: { left: { part: 'low', along: [0, 0.5] } } })), [issue] = broken(r);
  assert.ok(issue.message.includes("touch outside 'left'") && issue.at![0] > 28, issue.message);
});

test('rules that cannot hold are refused before anything is built', () => {
  const places = { a: { part: 'low', along: [0, 0.4] }, b: { part: 'low', along: [0.6, 1] }, c: { part: 'low', along: [0.3, 0.7] } }, with_ = (rules: object[], more: object = {}): Issue => refused(stack([0, 2, 4], rules, { places, ...more }));
  const never = { name: 'off', a: 'low', b: 'mid', is: 'never' };
  assert.equal(with_([never, PAIRS[0]]).code, 'rules-disagree');
  assert.match(with_([never, { name: 'on', a: 'a', b: 'mid', is: 'may' }]).message, /'off'.*'on'/);
  assert.equal(with_([never], { contacts: [{ a: 'mid', b: 'low' }] }).code, 'rules-disagree');
  assert.equal(with_([{ name: 'x', a: 'a', b: 'b', is: 'never' }], { touches: [{ a: 'b', b: 'a' }] }).code, 'rules-disagree');
  assert.equal(with_([{ name: 'x', a: 'a', b: 'c', is: 'must' }]).code, 'places-overlap');
  assert.equal(with_([{ name: 'x', a: 'nothing', b: 'c', is: 'must' }]).code, 'unknown-place');
  for (const bad of [{ name: 'x', a: 'a', b: 'low', is: 'may' }, { name: 'x', a: 'a', b: 'a', is: 'may' }, { name: 'x', a: 'a', b: 'mid', is: 'may', gap: 1 }, { name: 'x', a: 'a', b: 'mid', is: 'never', width: 1 }]) assert.equal(with_([bad]).code, 'bad-rule', JSON.stringify(bad));
  assert.equal(with_([never, never]).code, 'bad-rule');
  // Near each other without touching is no contradiction.
  sound(judged(stack([0, 2.2, 10], [{ ...never, gap: 0.1 }, { ...PAIRS[0], gap: 0.3 }])));
});

test('a rule on a row holds for each copy, and names the one that breaks it', () => {
  const r = applyOps(emptyRecipe(), [
    { op: 'add', part: 'plate', spec: plate(0) }, { op: 'add', part: 'pegs', spec: { type: 'tube', on: { part: 'plate', at: 0.5 }, angle: 90, length: 10, radius: 1.5, repeat: { make: 'along', count: 3, between: [0.2, 0.8], each: { 1: { length: 14 } } } } },
    { op: 'add', part: 'lid', spec: plate(16) }, { op: 'set', path: 'detail.vertices', value: 6000 }, { op: 'set', path: 'rules', value: [{ name: 'room', a: 'pegs', b: 'lid', is: 'never', gap: 2 }] },
  ] as Op[]), report = judged(r);
  assert.deepEqual(report.rules!.map((f) => [f.a, f.state]), [['pegs/0', 'kept'], ['pegs/1', 'broken'], ['pegs/2', 'kept']]);
});

test('edits keep rules in step, stored verdicts depend on them, and older engines are told', () => {
  const r = stack([0, 2, 4], [...PAIRS, { name: 'spot', a: 'edge', b: 'top', is: 'may' }], { places: { edge: { part: 'mid', along: [0, 0.2] } } });
  const renamed = applyOps(r, [{ op: 'rename', part: 'mid', to: 'core' }] as Op[]);
  assert.deepEqual(renamed.rules!.map((q) => [q.a, q.b]), [['low', 'core'], ['core', 'top'], ['edge', 'top']]);
  assert.deepEqual(applyOps(r, [{ op: 'remove', part: 'mid' }] as Op[]).rules, []);
  assert.deepEqual(needsOf(r), ['rules']);
  assert.ok(Object.hasOwn(ABILITIES, 'rules'));
  assert.notEqual(rulesHash(r), rulesHash({ ...r, rules: PAIRS as Recipe['rules'] }));
});

test('what is asked for during a clip is let be at other times, and refused where it makes no sense', () => {
  const at = { clip: 'lift', from: 0.2, to: 0.4 }, r = stack([0, 2.5, 10], [{ ...PAIRS[0], during: at }, { name: 'free', a: 'low', b: 'top', is: 'never', gap: 20, during: at }]), still = judged(r);
  assert.deepEqual(still.rules!.map((f) => [f.rule, f.is, f.state]), [['lower', 'may', 'kept']]);
  assert.ok(needsOf(r).includes('rules-in-time') && still.valid);
  const wrong = (rule: object, seals = {}): string => planRecipe({ ...stack([0, 2.5, 10], [rule]), seals } as Recipe).issues[0].message;
  assert.match(wrong({ ...PAIRS[0], is: 'may', during: at }), /'may', which takes no during/);
  assert.match(wrong({ ...PAIRS[0], during: { ...at, to: 0.1 } }), /must end after it starts/);
  assert.match(wrong({ ...PAIRS[0], during: at }, { shut: { rule: 'lower', from: [0, 0, 0], to: [1, 1, 1], during: { ...at, to: 0.5 } } }), /at times at which its rule/);
});

test('in a clip a required pair is held to it at every frame', () => {
  const r = stack([0, 2, 10], [PAIRS[0]]), clip = (to: number) => { const got = makeFilm(made(r), planRecipe(r).ok!, r, { id: 'lift', label: 'Lift', seconds: 1, loop: true, drives: [{ path: 'parts.mid.base.position.2', to: [[0, 2], [0.5, to], [1, 2]] }] }); assert.ok(got.ok, JSON.stringify(got.issues)); return got.ok.items; };
  assert.ok(clip(2.01).every((i) => i.outcome === 'pass'));
  const failed = clip(3).find((i) => i.name === 'rules');
  assert.equal(failed?.outcome, 'fail');
  assert.match(failed!.issues[0].message, /'lower'.*away from it/);
});

test('the example layers is valid and every rule of it is kept', () => {
  const r = sound(judged(applyOps(emptyRecipe(), EXAMPLES.layers.ops as Op[])));
  assert.deepEqual(r.rules!.map((f) => f.state), ['kept', 'kept', 'kept', 'kept']);
});
