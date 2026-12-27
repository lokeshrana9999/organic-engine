// Finds the number at which two places of a part first rest on each other, by building the asset again and again.
//
// A step is only taken when the places cannot have met and parted on the way: they would have had to come across the gap
// before it and the gap after it. Once a step ends where they meet, the first contact lies inside it and is closed in on.
import type { CheckSubject, Issue, TouchDeclaration, Vec3 } from '../contract/types.ts';
import { MARKS, NO_CHART } from '../contract/types.ts';
import { measureTouch } from '../check/index.ts';
import type { Built, BuildResult } from './build.ts';
import { valueAt, writeAt } from './paths.ts';
import type { Recipe } from './types.ts';

export interface CloseSpec { a: string; b: string; path: string; from: number; to: number }
export type Closed = { ok: { value: number; depth: number; builds: number }; issues: Issue[] } | { ok?: undefined; issues: Issue[] };

/** Steps the way is divided into at first, and how often one may be halved. */
const STEPS = 8, HALVES = 14;
/** The most tries that close in on the contact. */
const TRIES = 60;
/** Points of each place that are followed from one step to the next. */
const FOLLOWED = 40;
/** How deep the places may lie, as a share of the mark: the rest is left for a change that moves them by a hair. */
const DEEP = 0.5;

interface Moment { x: number; built: Built; /** The closest pair of all copies that this touch stands for. */ mm: number; at: Vec3; touch: TouchDeclaration; depth?: number; rests?: boolean }

export function closeTouch(recipe: Recipe, { a, b, path, from, to }: CloseSpec, build: (r: Recipe) => BuildResult): Closed {
  const part = recipe.places?.[a]?.part ?? '', refuse = (code: string, message: string, more: Partial<Issue> = {}): Closed => ({ issues: [{ code, message, parts: part ? [part] : [], ...more }] });
  for (const name of [a, b]) if (!recipe.places || !Object.hasOwn(recipe.places, name)) return refuse('unknown-place', `there is no place '${name}'. Places: ${Object.keys(recipe.places ?? {}).join(', ') || 'none'}.`, { hint: 'Set them under `places` first, in the same edit if you like.' });
  if (!recipe.touches?.some((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a))) return refuse('not-declared', `the places '${a}' and '${b}' may not touch yet.`, { hint: "Set `touches` to a list with { a, b } first, in the same edit if you like." });
  if (typeof valueAt(recipe, path) !== 'number') return refuse('bad-path', `'${path}' holds no number in this recipe.`, { hint: 'Set it first, so that there is something to move.' });
  if (from === to) return refuse('bad-range', `from and to are both ${from}.`);
  let builds = 0;
  const wanted = (t: TouchDeclaration): boolean => { const [x, y] = [t.a, t.b].map((id) => id.split(':').at(-1)); return (x === a && y === b) || (x === b && y === a); };
  const at = (x: number): Moment | Issue[] => {
    const r = structuredClone(recipe), wrong = writeAt(r, path, x);
    if (wrong) return [{ code: 'bad-path', message: wrong, parts: [] }];
    builds++;
    const { ok, issues } = build(r);
    if (!ok) return issues.map((i) => ({ ...i, message: `At ${path} = ${x}: ${i.message}` }));
    let best: Moment | undefined;
    for (const touch of ok.subject.touches!.filter(wanted)) {
      const got = measureTouch(ok.subject, touch);
      if (got && (!best || got.mm < best.mm || (got.finding && got.finding.depth > (best.depth ?? 0)))) best = { x, built: ok, mm: got.mm, at: got.at, touch, ...(got.finding ? { depth: got.finding.depth, rests: got.finding.state === 'resting' } : {}) };
    }
    return best ?? [{ code: 'place-too-small', message: `At ${path} = ${x} no triangle lies wholly in the place '${a}' or '${b}'.`, parts: [part], hint: 'Widen the place, or ask for more vertices in detail.vertices.' }];
  };
  const place = ({ at: p }: Moment): string => `[${p.map((q) => Number(q.toFixed(2))).join(', ')}]`;

  let now = at(from);
  if (Array.isArray(now)) return { issues: now };
  if (now.mm === 0) return refuse('already-closed', `the places '${a}' and '${b}' touch already at ${path} = ${from}, near ${place(now)}.`, { at: now.at, hint: 'Start from a number at which they are apart. Two places side by side always touch: leave room between them.' });
  const most = (to - from) / STEPS;
  let step = most, least = now, met: Moment | undefined;
  while (!met && now.x !== to) {
    const x: number = Math.abs(to - now.x) <= Math.abs(step) * (1 + 1e-9) ? to : now.x + step, next: Moment | Issue[] = at(x);
    if (Array.isArray(next)) return { issues: next };
    if (next.mm > 0 && followed(now, next) > now.mm + next.mm) {
      if (Math.abs(step) <= Math.abs(most) / 2 ** HALVES) return refuse('cannot-settle', `near ${path} = ${now.x} the part moves too far at once to follow it.`, { hint: 'Try another range.' });
      step /= 2;
      continue;
    }
    if (next.mm < least.mm) least = next;
    if (next.mm === 0) met = next; else { now = next; step = Math.abs(2 * step) < Math.abs(most) ? 2 * step : most; }
  }
  if (!met) return refuse('does-not-close', `the places '${a}' and '${b}' do not meet from ${path} = ${from} to ${to}. The least gap found is ${Number(least.mm.toPrecision(4))} mm, at ${least.x}, near ${place(least)}.`, { at: least.at, observed: least.mm, limit: 0, unit: 'mm', hint: 'Widen the range, move the places to where the part meets itself, or change its shape.' });
  let last = met;
  for (let i = 0; i < TRIES; i++) {
    if (met.rests && met.depth! > 0 && met.depth! <= DEEP * MARKS.restingDepth) return { ok: { value: met.x, depth: met.depth!, builds }, issues: [] };
    const x = between(now.x, met.x);
    if (x === undefined) break;
    const next = at(x);
    if (Array.isArray(next)) return { issues: next };
    if (next.mm > 0) now = next; else last = met = next;
  }
  if (last.rests) return { ok: { value: last.x, depth: last.depth!, builds }, issues: [] };
  return refuse('cannot-settle', `the places '${a}' and '${b}' meet between ${path} = ${now.x} and ${last.x}, near ${place(last)}, but do not come to rest on each other there.`, { at: last.at, ...(last.depth === undefined ? {} : { observed: last.depth, limit: MARKS.restingDepth, unit: 'mm' as const }), hint: 'The mesh may change from one number to the next: set detail.edge instead of detail.vertices. Or let them meet more squarely.' });
}

/** The shortest number near the middle of two others, or none when there is no room left. */
function between(a: number, b: number): number | undefined {
  const middle = (a + b) / 2, room = Math.abs(b - a) / 4;
  for (let digits = 1; digits <= 12; digits++) { const x = Number(middle.toPrecision(digits)); if (Math.abs(x - middle) < room) return x; }
  return undefined;
}

/** The furthest that a point of one place has moved past a point of the other, mm. */
function followed(from: Moment, to: Moment): number {
  const move = (id: string): Vec3[] => {
    const part = from.built.subject.places!.find((p) => p.id === id)!, spots = spotsOf(from.built.subject, part), on = [from, to].map((m) => m.built.carriers.get(part.part)!);
    return spots.map(([chart, u, v]) => { const [p, q] = on.map((c) => c.evaluate(chart, u, v).point); return [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; });
  };
  const [one, two] = [move(from.touch.a), move(from.touch.b)];
  return one.reduce((most, p) => two.reduce((m, q) => Math.max(m, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])), most), 0);
}

/** Places on the outlines of an area and within them, spread evenly over what the mesh has there. */
function spotsOf({ mesh }: CheckSubject, { part, areas }: NonNullable<CheckSubject['places']>[number]): [string, number, number][] {
  const k = mesh.parts.findIndex((p) => p.name === part), { charts } = mesh.parts[k], out = areas.flatMap(({ chart, outline = [] }) => outline.map(([u, v]): [string, number, number] => [chart, u, v]));
  if (!out.length) for (let v = 0; v < mesh.pointId.length; v++) if (mesh.vertexPart[v] === k && mesh.vertexChart[v] !== NO_CHART) out.push([charts[mesh.vertexChart[v]].id, mesh.uv[2 * v], mesh.uv[2 * v + 1]]);
  const every = Math.max(1, Math.ceil(out.length / FOLLOWED));
  return out.filter((_, i) => i % every === 0);
}
