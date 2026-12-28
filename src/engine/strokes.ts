// A brush stroke that would run into something is refused before it becomes part of the design, with how much of it fits. What fits
// is found by trying: the checker passes the design with the amount that the answer names.
import type { CheckReport, Issue } from '../contract/types.ts';
import { SHARES } from '../carriers/index.ts';
import type { Recipe } from '../recipe/index.ts';

type Stroke = Record<string, any>;
interface Drawn { part: string; name: string; stroke: Stroke }
const strokesIn = (recipe: Recipe, part: string): Record<string, Stroke> => (recipe.parts[part]?.strokes ?? {}) as Record<string, Stroke>;

/** The strokes that an edit has added or changed. */
export const newStrokes = (before: Recipe, after: Recipe): Drawn[] => Object.keys(after.parts).flatMap((part) => Object.entries(strokesIn(after, part)).filter(([name, s]) => JSON.stringify(strokesIn(before, part)[name]) !== JSON.stringify(s)).map(([name, stroke]) => ({ part, name, stroke })));

/** Down to three digits, so that what is said is what was tried. */
const short = (x: number): number => { if (!x) return 0; const k = 10 ** (2 - Math.floor(Math.log10(Math.abs(x)))); return Number((Math.trunc(x * k) / k).toPrecision(3)); };
const sized = ({ amount, shift, ...rest }: Stroke, share: number): Stroke => ({ ...rest, ...(amount === undefined ? {} : { amount: short(amount * share) }), ...(shift ? { shift: shift.map((x: number) => short(x * share)) } : {}) });
/** The design with only so much of these strokes. */
function withShare(recipe: Recipe, drawn: readonly Drawn[], share: number): Recipe {
  const out = structuredClone(recipe);
  for (const { part, name, stroke } of drawn) strokesIn(out, part)[name] = sized(stroke, share);
  return out;
}

/** Rounds of trying, with three amounts at once in each: the last leaves 1/64 of the stroke. */
const ROUNDS = 3;
const bad = (report: CheckReport): Issue[] => report.items.filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved').flatMap((i) => i.issues);

/** Why the new strokes of a design cannot stay, or nothing when they can, or when it fails without them too. `judge`: undefined where a design doesn't build. */
export async function refusedStrokes(before: Recipe, after: Recipe, judge: (recipe: Recipe) => Promise<CheckReport | undefined>): Promise<Issue[]> {
  const drawn = newStrokes(before, after);
  if (!drawn.length) return [];
  const whole = await judge(after);
  if (!whole || whole.valid || !(await judge(withShare(after, drawn, 0)))?.valid) return [];
  let low = 0, high = 1;
  for (let round = 0; round < ROUNDS; round++) {
    const step = (high - low) / 4, tries = [1, 2, 3].map((k) => low + k * step), fits = await Promise.all(tries.map(async (x) => !!(await judge(withShare(after, drawn, x)))?.valid)), first = fits.indexOf(false), passed = first < 0 ? 3 : first;
    [low, high] = [low + passed * step, low + (passed + 1) * step];
  }
  const issues = bad(whole), one = drawn.length === 1, what = drawn.map(({ part, name }) => `'${name}' on '${part}'`).join(', '), [worst] = issues;
  const others = [...new Set(issues.flatMap((i) => i.parts))], names = [...new Set([...drawn.map((d) => d.part), ...others])];
  const fit = drawn.map(({ part, name, stroke }) => { const s = sized(stroke, low); return `${one ? '' : `${part}.strokes.${name} with `}${s.shift ? `shift [${s.shift.join(', ')}]` : `amount ${s.amount}`}`; }).join(', ');
  return [{
    code: 'stroke-penetrates', parts: names, ...(worst?.at ? { at: worst.at } : {}), ...(one && drawn[0].stroke.amount !== undefined ? { observed: drawn[0].stroke.amount, limit: sized(drawn[0].stroke, low).amount, unit: SHARES.includes(drawn[0].stroke.brush) ? 'ratio' as const : drawn[0].stroke.brush === 'twist' ? 'deg' as const : 'mm' as const } : {}),
    message: `Stroke${one ? '' : 's'} ${what} ${one ? 'goes' : 'go'} too far${worst ? `: ${worst.message}` : '.'}`,
    hint: `${low ? `The checker passes ${fit}.` : 'Not even a sixty-fourth of it passes: move its path or use a smaller radius.'} Or set keepInvalid to true to keep it as it is.`,
  }];
}
