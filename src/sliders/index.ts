// Sliders an agent publishes for the person (D34 to D37). A slider only names recipe values and how they follow its position,
// so a variation is worked out from the design each time and the design itself is never touched.
import type { Issue } from '../contract/types.ts';
import { steps, valueAt, writeAt } from '../engine/edits.ts';
import { PARTS, RECIPE, type Drive, type Recipe, type SliderSpec } from '../recipe/index.ts';
import type { Field, Fields } from '../recipe/schema.ts';

export type Values = Record<string, number>;

/** The field a path leads to. Steps into a profile end at one of its numbers. */
function fieldAt(recipe: Recipe, path: string): Field | undefined {
  const way = steps(path);
  let fields: Fields = RECIPE, rest = way;
  if (way[0] === 'parts') { const type = recipe.parts[way[1]]?.type; if (!type || !Object.hasOwn(PARTS, type)) return undefined; fields = PARTS[type].fields; rest = way.slice(2); }
  let at: Field = { is: 'group', help: '', fields };
  for (const key of rest) {
    if (at.is === 'group') { if (!Object.hasOwn(at.fields, key)) return undefined; at = at.fields[key]; }
    else if (at.is === 'list') at = at.of;
    else if (at.is === 'vector') at = { is: 'number', help: '', min: -1e6, max: 1e6 };
    else if (at.is !== 'profile') return undefined;
  }
  return at;
}

const isRows = (x: unknown): x is [number, number][] => Array.isArray(x) && x.every((r) => Array.isArray(r) && r.length === 2);
const rowsOf = (d: Drive): [number, number][] => ('to' in d ? d.to : 'times' in d ? d.times : d.plus);
/** The design's own value, or the default that holds there. */
const designed = (recipe: Recipe, path: string): unknown => { const f = fieldAt(recipe, path); return valueAt(recipe, path) ?? (f && 'fallback' in f ? f.fallback : undefined); };

function along(rows: readonly [number, number][], x: number): number {
  const i = Math.min(rows.length - 1, Math.max(1, rows.findIndex(([p]) => p >= x) < 0 ? rows.length - 1 : rows.findIndex(([p]) => p >= x))), [a, b] = [rows[i - 1], rows[i]];
  return a[1] + ((b[1] - a[1]) * (Math.min(b[0], Math.max(a[0], x)) - a[0])) / (b[0] - a[0]);
}

/** The design with every slider at a position. Those left out stand at their start. */
export function vary(design: Recipe, values: Values): Recipe {
  const r = structuredClone(design);
  for (const s of design.sliders ?? []) {
    const x = Math.min(s.max, Math.max(s.min, values[s.id] ?? s.start));
    // At its start a slider changes nothing at all, not even by rounding.
    if (x === s.start) continue;
    for (const d of s.drives) {
      const now = designed(r, d.path), y = along(rowsOf(d), x), f = fieldAt(design, d.path), whole = f?.is === 'number' && f.whole;
      const move = (v: number): number => { const z = 'to' in d ? y : 'times' in d ? v * y : v + y; return whole ? Math.round(z) : Number(z.toPrecision(12)); };
      writeAt(r, d.path, isRows(now) ? now.map(([p, v]) => [p, move(v)]) : move(now as number));
    }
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
      if (!f || !(f.is === 'number' || f.is === 'profile') || !(typeof now === 'number' || isRows(now))) { say(s, 'bad-path', `'${d.path}' is not a number in this recipe.`, 'See `describe` for the fields. A list entry must be in the recipe, not only a default.'); continue; }
      if (rows.length < 2 || rows.some((r, i) => i > 0 && !(r[0] > rows[i - 1][0])) || rows[0][0] > s.min || rows.at(-1)![0] < s.max) { say(s, 'bad-mapping', `the positions for '${d.path}' must rise and cover ${s.min} to ${s.max}.`); continue; }
      const still = along(rows, s.start), rest = 'to' in d ? now : 'times' in d ? 1 : 0;
      if (typeof rest !== 'number' || Math.abs(still - rest) > 1e-6 * Math.max(1, Math.abs(rest))) say(s, 'start-is-not-the-design', `at its start ${s.start} '${d.path}' would get ${'to' in d ? '' : 'times' in d ? 'times ' : 'plus '}${still}, not what the design has (${JSON.stringify(rest)}).`, 'At its start a slider must leave the design as it is.');
      if ('to' in d) { if (set.has(d.path)) say(s, 'two-hands', `'${d.path}' is already set by '${set.get(d.path)}'.`, 'Use times or plus when two sliders share a value.'); set.set(d.path, s.id); }
    }
  }
  return issues;
}

// ---------------------------------------------------------------- testing (D37)

export const POSITIONS = 9;
export const COMBINATIONS = 50;
/** Share of the way from the start that is kept when a mix of sliders fails, and how often that is done. */
const SHRINK = 0.8, ROUNDS = 5;

/** Why a variation is no good, or undefined when the checker passes it. */
export type Try = (recipe: Recipe) => Promise<string | undefined>;
export interface TestResult { ok: boolean; sliders: SliderSpec[]; tried: number; narrowed: { id: string; from: [number, number]; to: [number, number]; why: string }[]; issues: Issue[] }

const random = (seed: number) => (): number => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Onto the slider's own steps, counted from its start, never beyond the ends. */
export const snap = (s: SliderSpec, x: number): number => Math.min(s.max, Math.max(s.min, s.step ? Number((s.start + Math.round((x - s.start) / s.step) * s.step).toPrecision(12)) : x));

/** Nine positions along every slider with the others at their start, then seeded random mixes. A range that fails is narrowed. */
export async function testSliders(design: Recipe, wanted: readonly SliderSpec[], attempt: Try, only: ReadonlySet<string> = new Set(wanted.map((s) => s.id)), progress: (done: number, of: number) => void = () => {}): Promise<TestResult> {
  let tried = 0, sliders = wanted.map((s) => ({ ...s }));
  const total = only.size * POSITIONS + COMBINATIONS, narrowed: TestResult['narrowed'] = [], issues: Issue[] = [];
  const run = async (set: SliderSpec[], values: Values): Promise<string | undefined> => { const why = await attempt(vary({ ...design, sliders: set }, values)); progress(++tried, Math.max(tried, total)); return why; };
  const note = (id: string, from: [number, number], to: [number, number], why: string): void => { const old = narrowed.find((n) => n.id === id); if (old) old.to = to; else narrowed.push({ id, from, to, why }); };

  await Promise.all(sliders.filter((s) => only.has(s.id)).map(async (s) => {
    // The start is always one of the nine, so there is a known good place to grow the range from.
    const spots = [...new Set([...Array.from({ length: POSITIONS }, (_, i) => snap(s, s.min + ((s.max - s.min) * i) / (POSITIONS - 1)))])];
    const nearest = spots.reduce((a, b) => (Math.abs(b - s.start) < Math.abs(a - s.start) ? b : a)), places = spots.map((x) => (x === nearest && x !== s.min && x !== s.max ? s.start : x)).concat(nearest === s.min || nearest === s.max ? (nearest === s.start ? [] : [s.start]) : []).sort((a, b) => a - b);
    const why = await Promise.all(places.map((x) => run(sliders, { [s.id]: x }))), home = places.indexOf(s.start);
    if (why[home]) { issues.push({ code: 'design-fails', message: `Slider '${s.id}': the design itself does not pass. ${why[home]}`, parts: [] }); return; }
    let lo = home, hi = home;
    while (lo > 0 && !why[lo - 1]) lo--;
    while (hi < places.length - 1 && !why[hi + 1]) hi++;
    if (lo === hi) { issues.push({ code: 'no-range', message: `Slider '${s.id}' fails right beside its start. ${why[lo - 1] ?? why[hi + 1]}`, parts: [], hint: 'Give it a smaller range or let it change less.' }); return; }
    if (lo > 0 || hi < places.length - 1) { note(s.id, [s.min, s.max], [places[lo], places[hi]], (why[lo - 1] ?? why[hi + 1])!); s.min = places[lo]; s.max = places[hi]; }
  }));
  if (issues.length) return { ok: false, sliders, tried, narrowed, issues };

  const next = random(design.seed), draws = Array.from({ length: COMBINATIONS }, () => sliders.map(() => next()));
  for (let round = 0; ; round++) {
    const mixes = draws.map((d) => Object.fromEntries(sliders.map((s, i) => [s.id, snap(s, s.min + d[i] * (s.max - s.min))]))), why = await Promise.all(mixes.map((m) => run(sliders, m))), bad = why.findIndex(Boolean);
    if (bad < 0) return { ok: true, sliders, tried, narrowed, issues };
    if (round === ROUNDS) return { ok: false, sliders, tried, narrowed, issues: [{ code: 'mixes-fail', message: `Together the sliders still fail, for example at ${JSON.stringify(mixes[bad])}. ${why[bad]}`, parts: [], hint: 'Give them smaller ranges or let them drive other values.' }] };
    sliders = sliders.map((s) => {
      const min = snap(s, s.start + SHRINK * (s.min - s.start)), max = snap(s, s.start + SHRINK * (s.max - s.start));
      note(s.id, [s.min, s.max], [min, max], `A mix failed: ${JSON.stringify(mixes[bad])}. ${why[bad]}`);
      return { ...s, min, max };
    });
    if (sliders.some((s) => !(s.min < s.max))) return { ok: false, sliders, tried, narrowed, issues: [{ code: 'mixes-fail', message: `No range is left in which the sliders work together. ${why[bad]}`, parts: [] }] };
  }
}
