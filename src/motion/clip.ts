// Clips as data (D15, D39): a clip names recipe values and what they are at which second. The still design is never touched.
import type { During, Issue } from '../contract/types.ts';
import { steps } from '../engine/edits.ts';
import { hermite } from '../math/interpolate.ts';
import type { ClipSpec, Recipe } from '../recipe/index.ts';
import { designed, drive, fieldAt, isMovable, isRows, rowsOf, separate } from '../sliders/index.ts';
import { pchipSlopes } from '../../vendor/study/duct/core/math.js';

/** Longest clip, and the most values one may move. */
export const LONGEST = 60, MOST = 400;

/** Smooth through the rows without overshooting them. A loop also runs on smoothly over its end. */
export function read(rows: readonly [number, number][], t: number, clip: Pick<ClipSpec, 'seconds' | 'loop'>): number {
  const x = rows.map((r) => r[0]), y = rows.map((r) => r[1]);
  if (!clip.loop) return hermite(x, y, [0, ...pchipSlopes(x, y).slice(1, -1), 0])(Math.min(x.at(-1)!, Math.max(x[0], t)))[0];
  // One more round on each side, so that the slopes at the seam agree.
  const n = rows.length - 1, wide = [...x.slice(0, n).map((v) => v - clip.seconds), ...x.slice(0, n), ...x.map((v) => v + clip.seconds)], high = [...y.slice(0, n), ...y.slice(0, n), ...y];
  return hermite(wide, high, pchipSlopes(wide, high))(t)[0];
}

/** The design as it is at a moment of a clip. */
export function atTime(design: Recipe, clip: ClipSpec, t: number): Recipe {
  const r = separate(design);
  drive(r, clip.drives, (rows) => read(rows, t, clip));
  return r;
}

/** Whether a path leads into an effect that raises relief, or into the lines that one uses. What an effect is called says nothing. */
const raises = (design: Recipe, way: readonly string[]): boolean => way[2] === 'networks' || (way[2] === 'effects' && (design.parts[way[1]]?.effects as Record<string, { do?: string }> | undefined)?.[way[3]]?.do === 'relief');

/** Everything that makes a clip unusable on this design, before any shape is tried. */
/** What is asked for only during a clip. */
const timed = ({ rules = [], seals = {} }: Recipe): [what: string, name: string, during: During][] => [...rules.map((r) => ['rule', r.name, r.during] as const), ...Object.entries(seals).map(([n, s]) => ['seal', n, s.during] as const)].flatMap(([w, n, d]) => (d ? [[w, n, d]] : []));

/** Rules and seals that wait for a clip that isn't there, so that nobody takes them for kept. */
export const waitingFor = (design: Recipe, clips: readonly ClipSpec[]): Issue[] => timed(design).filter(([, , d]) => !clips.some((c) => c.id === d.clip)).map(([what, name, d]) => ({ code: 'no-such-clip', message: `The ${what} '${name}' is asked for during the clip '${d.clip}', and there is none yet.`, parts: [], hint: 'Publish that clip with `clips`, or take `during` away.' }));

export function clipIssues(design: Recipe, clips: readonly ClipSpec[]): Issue[] {
  const issues: Issue[] = [], seen = new Set<string>();
  for (const c of clips) {
    const say = (code: string, message: string, hint?: string): void => { issues.push({ code, message: `Clip '${c.id}': ${message}`, parts: [], ...(hint ? { hint } : {}) }); };
    if (seen.has(c.id)) say('exists', 'this id is used twice.');
    seen.add(c.id);
    if (!(c.seconds > 0 && c.seconds <= LONGEST)) { say('out-of-range', `it must last from above 0 to ${LONGEST} seconds, got ${c.seconds}.`); continue; }
    if (!c.drives.length || c.drives.length > MOST) say('out-of-range', `it must move 1 to ${MOST} values.`);
    for (const [what, name, d] of timed(design)) if (d.clip === c.id && d.to > c.seconds) say('out-of-range', `${what} '${name}' is asked for until ${d.to} s, and the clip lasts ${c.seconds} s.`);
    const set = new Set<string>();
    for (const d of c.drives) {
      const f = fieldAt(design, d.path), now = designed(design, d.path), rows = rowsOf(d), way = steps(d.path);
      if (way[0] !== 'parts' || !f || !isMovable(f) || !(typeof now === 'number' || isRows(now))) { say('bad-path', `'${d.path}' is not a number of a part in this recipe.`, 'A list entry must be in the recipe, not only a default.'); continue; }
      const moved = design.parts[way[1]];
      if (moved?.type === 'hole' || (way[2] === 'on' && way[3] === 'passage')) { say('bad-path', `'${d.path}' would cut the opening anew, which cannot move smoothly. It goes along with the part it is in.`); continue; }
      if ((f.is === 'number' && f.whole) || way[2] === 'relief' || raises(design, way)) { say('bad-path', `'${d.path}' would change what the shape is made of, which cannot move smoothly.`); continue; }
      if (rows.length < 2 || rows.some((r, i) => i > 0 && !(r[0] > rows[i - 1][0])) || rows[0][0] !== 0 || rows.at(-1)![0] !== c.seconds) { say('bad-mapping', `the times for '${d.path}' must rise from exactly 0 to exactly ${c.seconds}.`); continue; }
      if (c.loop && rows[0][1] !== rows.at(-1)![1]) say('open-loop', `'${d.path}' ends at ${rows.at(-1)![1]} but starts at ${rows[0][1]}. In a loop both must be the same.`);
      if ('to' in d) { if (set.has(d.path)) say('two-hands', `'${d.path}' is set twice.`); set.add(d.path); }
    }
  }
  return issues;
}
