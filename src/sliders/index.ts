// Sliders an agent publishes for the person (D34 to D37). A slider only names recipe values and how they follow its position,
// so a variation is worked out from the design each time and the design itself is never touched.
import type { Issue } from '../contract/types.ts';
import { steps, valueAt, writeAt } from '../engine/edits.ts';
import { PARTS, RECIPE, type Drive, type Recipe, type SliderSpec } from '../recipe/index.ts';
import type { Field, Fields } from '../recipe/schema.ts';

export type Values = Record<string, number>;

/** The field a path leads to. Steps into a profile end at one of its numbers. */
export function fieldAt(recipe: Recipe, path: string): Field | undefined {
  const way = steps(path);
  let fields: Fields = RECIPE, rest = way;
  if (way[0] === 'parts') { const type = recipe.parts[way[1]]?.type; if (!type || !Object.hasOwn(PARTS, type)) return undefined; fields = PARTS[type].fields; rest = way.slice(2); }
  let at: Field = { is: 'group', help: '', fields };
  for (const key of rest) {
    if (at.is === 'group') { if (!Object.hasOwn(at.fields, key)) return undefined; at = at.fields[key]; }
    else if (at.is === 'list' || at.is === 'named') at = at.of;
    else if (at.is === 'stations' && at.sides && (key === 'left' || key === 'right')) { const { sides, ...one }: Extract<Field, { is: 'stations' }> = at; at = { ...one, min: sides!.min, max: sides!.max }; }
    else if (at.is === 'stations' && !/^\d+$/.test(key)) return undefined;
    else if (at.is === 'vector') at = { is: 'number', help: '', min: -1e6, max: 1e6 };
    else if (at.is !== 'profile' && at.is !== 'stations') return undefined;
  }
  return at;
}

/** Whether a field holds numbers that a slider or a clip can move. */
export const isMovable = (f: Field): boolean => f.is === 'number' || f.is === 'profile' || f.is === 'stations';
export const isRows = (x: unknown): x is [number, number][] => Array.isArray(x) && x.every((r) => Array.isArray(r) && r.length === 2);
export const rowsOf = (d: Drive): [number, number][] => ('to' in d ? d.to : 'times' in d ? d.times : d.plus);
/** The design's own value, or the default that holds there. */
export const designed = (recipe: Recipe, path: string): unknown => { const f = fieldAt(recipe, path); return valueAt(recipe, path) ?? (f && 'fallback' in f ? f.fallback : undefined); };

function along(rows: readonly [number, number][], x: number): number {
  const i = Math.min(rows.length - 1, Math.max(1, rows.findIndex(([p]) => p >= x) < 0 ? rows.length - 1 : rows.findIndex(([p]) => p >= x))), [a, b] = [rows[i - 1], rows[i]];
  return a[1] + ((b[1] - a[1]) * (Math.min(b[0], Math.max(a[0], x)) - a[0])) / (b[0] - a[0]);
}

/** Moves every value the drives name, each to what `read` makes of its rows. Changes the recipe it is given. */
export function drive(r: Recipe, drives: readonly Drive[], read: (rows: readonly [number, number][]) => number): void {
  for (const d of drives) {
    const now = designed(r, d.path), y = read(rowsOf(d)), f = fieldAt(r, d.path), whole = f?.is === 'number' && f.whole;
    const move = (v: number): number => { const z = 'to' in d ? y : 'times' in d ? v * y : v + y; return whole ? Math.round(z) : Number(z.toPrecision(12)); };
    writeAt(r, d.path, isRows(now) ? now.map(([p, v]) => [p, move(v)]) : move(now as number));
  }
}

/** A copy in which no two parts share a list, so that moving one never moves the other. */
export const separate = (design: Recipe): Recipe => JSON.parse(JSON.stringify(design)) as Recipe;

/** The design with every slider at a position. Those left out stand at their start. */
export function vary(design: Recipe, values: Values): Recipe {
  const r = separate(design);
  for (const s of design.sliders ?? []) {
    const x = Math.min(s.max, Math.max(s.min, values[s.id] ?? s.start));
    // At its start a slider changes nothing at all, not even by rounding.
    if (x === s.start) continue;
    drive(r, s.drives, (rows) => along(rows, x));
  }
  return r;
}

/** Everything that makes a set of sliders unusable on this design, before any shape is tried. */
export function sliderIssues(design: Recipe, sliders: readonly SliderSpec[]): Issue[] {
  const issues: Issue[] = [], seen = new Set<string>(), set = new Map<string, string>();
  const say = (s: SliderSpec, code: string, message: string, hint?: string): void => { issues.push({ code, message: `Slider '${s.id}': ${message}`, parts: [...new Set(s.drives.map((d) => steps(d.path)).filter((w) => w[0] === 'parts').map((w) => w[1]))], ...(hint ? { hint } : {}) }); };
  for (const s of sliders) {
    if (seen.has(s.id)) say(s, 'exists', 'this id is used twice.');
    seen.add(s.id);
    if (!(s.min < s.max && s.start >= s.min && s.start <= s.max)) { say(s, 'bad-range', `needs min < max and a start between them, got ${s.min}, ${s.max} and ${s.start}.`); continue; }
    for (const d of s.drives) {
      const f = fieldAt(design, d.path), now = designed(design, d.path), rows = rowsOf(d);
      if (!f || !isMovable(f) || !(typeof now === 'number' || isRows(now))) { say(s, 'bad-path', `'${d.path}' is not a number in this recipe.`, 'See `describe` for the fields. A list entry must be in the recipe, not only a default.'); continue; }
      if (rows.length < 2 || rows.some((r, i) => i > 0 && !(r[0] > rows[i - 1][0])) || rows[0][0] > s.min || rows.at(-1)![0] < s.max) { say(s, 'bad-mapping', `the positions for '${d.path}' must rise and cover ${s.min} to ${s.max}.`); continue; }
      const still = along(rows, s.start), rest = 'to' in d ? now : 'times' in d ? 1 : 0;
      if (typeof rest !== 'number' || Math.abs(still - rest) > 1e-6 * Math.max(1, Math.abs(rest))) say(s, 'start-is-not-the-design', `at its start ${s.start} '${d.path}' would get ${'to' in d ? '' : 'times' in d ? 'times ' : 'plus '}${still}, not what the design has (${JSON.stringify(rest)}).`, 'At its start a slider must leave the design as it is.');
      if ('to' in d) { if (set.has(d.path)) say(s, 'two-hands', `'${d.path}' is already set by '${set.get(d.path)}'.`, 'Use times or plus when two sliders share a value.'); set.set(d.path, s.id); }
    }
  }
  return issues;
}

// ---------------------------------------------------------------- testing (D37)

/** Seeded random mixes of all sliders, on top of every slider at its least and every slider at its greatest. */
export const MIXES = 4;
/** Times the range is halved in on the last good position when an end fails. */
const CLOSER = 3;
/** Share of the way from the start that is kept when a mix fails, and how often that is done. */
const SHRINK = 0.75, ROUNDS = 6;
/** What stays open after a pass, for the agent and the log. */
const OPEN = 'Positions between the ends and other mixes were not tried. The viewer checks each one the person picks, and keeps the last good shape where one fails.';

/** Why a variation is no good, or undefined when the checker passes it. */
export type Try = (recipe: Recipe) => Promise<string | undefined>;
export interface TestResult { ok: boolean; sliders: SliderSpec[]; tried: number; untested: string; narrowed: { id: string; from: [number, number]; to: [number, number]; why: string }[]; issues: Issue[] }

const random = (seed: number) => (): number => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Onto the slider's own steps, counted from its start, never beyond the ends. */
export const snap = (s: SliderSpec, x: number): number => Math.min(s.max, Math.max(s.min, s.step ? Number((s.start + Math.round((x - s.start) / s.step) * s.step).toPrecision(12)) : x));

/** The design, both ends of every new slider, then a few mixes of all. Only what fails is narrowed. */
export async function testSliders(design: Recipe, wanted: readonly SliderSpec[], attempt: Try, only: ReadonlySet<string> = new Set(wanted.map((s) => s.id)), progress: (done: number, of: number) => void = () => {}): Promise<TestResult> {
  let tried = 0;
  const sliders = wanted.map((s) => ({ ...s })), narrowed: TestResult['narrowed'] = [], total = 1 + 2 * only.size + (wanted.length > 1 ? 2 + MIXES : 0);
  const run = async (values: Values): Promise<string | undefined> => { const why = await attempt(vary({ ...design, sliders }, values)); progress(++tried, Math.max(tried, total)); return why; };
  const end = (issues: Issue[]): TestResult => ({ ok: !issues.length, sliders, tried, untested: OPEN, narrowed, issues });
  const narrow = (s: SliderSpec, side: 'min' | 'max', x: number, why: string): void => {
    const from: [number, number] = [s.min, s.max], old = narrowed.find((n) => n.id === s.id);
    s[side] = x;
    if (old) Object.assign(old, { to: [s.min, s.max], why }); else narrowed.push({ id: s.id, from, to: [s.min, s.max], why });
  };

  const broken = await run({});
  if (broken) return end([{ code: 'design-fails', message: `The design itself does not pass, so no slider was tried. ${broken}`, parts: [], hint: 'Repair the design first, then publish.' }]);

  const issues: Issue[] = [];
  await Promise.all(sliders.filter((s) => only.has(s.id)).map(async (s) => {
    const whys: string[] = [];
    const reach = async (side: 'min' | 'max'): Promise<{ x: number; why: string } | undefined> => {
      const far = s[side], first = far === s.start ? undefined : await run({ [s.id]: far });
      if (!first) return undefined;
      let good = s.start, bad = far, why = first;
      for (let i = 0; i < CLOSER; i++) {
        const x = snap(s, (good + bad) / 2);
        if (x === good || x === bad) break;
        const no = await run({ [s.id]: x });
        if (no) { bad = x; why = no; } else good = x;
      }
      whys.push(why);
      return { x: good, why };
    };
    const ends = await Promise.all([reach('min'), reach('max')]);
    ends.forEach((e, i) => { if (e) narrow(s, i ? 'max' : 'min', e.x, e.why); });
    if (!(s.min < s.max)) issues.push({ code: 'no-range', message: `Slider '${s.id}' fails right beside its start. ${whys[0]}`, parts: [], hint: 'Give it a smaller range or let it change less.' });
  }));
  if (issues.length || sliders.length < 2) return end(issues);

  // Shares of the range, so a mix keeps its character when a range gets narrower.
  const next = random(design.seed);
  let open = [sliders.map(() => 0), sliders.map(() => 1), ...Array.from({ length: MIXES }, () => sliders.map(() => next()))];
  const mix = (d: readonly number[]): Values => Object.fromEntries(sliders.map((s, i) => [s.id, snap(s, s.min + d[i] * (s.max - s.min))]));
  for (let round = 0; ; round++) {
    const why = await Promise.all(open.map((d) => run(mix(d)))), at = why.findIndex(Boolean);
    if (at < 0) return end([]);
    const values = mix(open[at]), reason = `A mix failed: ${JSON.stringify(values)}. ${why[at]}`;
    if (round === ROUNDS) return end([{ code: 'mixes-fail', message: `Together the sliders still fail. ${reason}`, parts: [], hint: 'Give them smaller ranges or let them drive other values.' }]);
    open = open.filter((_, i) => why[i]);
    // Those without which the mix would have passed are to blame. When no single one is, all that moved are.
    const moved = sliders.filter((s) => values[s.id] !== s.start), saved = await Promise.all(moved.map(async (s) => !(await run({ ...values, [s.id]: s.start }))));
    for (const s of saved.some(Boolean) ? moved.filter((_, i) => saved[i]) : moved) {
      const side = values[s.id] > s.start ? 'max' : 'min', x = snap(s, s.start + SHRINK * (s[side] - s.start));
      narrow(s, side, x === s[side] ? s.start : x, reason);
    }
    const none = sliders.find((s) => !(s.min < s.max));
    if (none) return end([{ code: 'mixes-fail', message: `No range is left for '${none.id}' in which the sliders work together. ${reason}`, parts: [] }]);
  }
}
