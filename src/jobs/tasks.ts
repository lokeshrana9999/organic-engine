// The slow work, one function per kind of job. They run in a thread of their own (`worker.ts`), so a job that never ends can
// be stopped.
import { check } from '../check/index.ts';
import type { CheckItem, CheckReport, Issue, Vec3 } from '../contract/types.ts';
import { AskError, distanceBetween, fingerprint, placeOn, sectionOf, summarise, thicknessOf, type Cut, type Summary } from '../engine/numbers.ts';
import { makeFilm } from '../motion/film.ts';
import { buildRecipe, closeTouch, planRecipe, shapeOnly, type Built, type ClipSpec, type CloseSpec, type From, type Recipe } from '../recipe/index.ts';
import { recipeHash } from '../store/index.ts';
import { writeWhole } from '../store/files.ts';
import { packFilm, packMesh } from './packet.ts';

export type Question =
  | { ask: 'distance'; a: string; b: string }
  | { ask: 'thickness'; part: string }
  | { ask: 'place'; part: string; at: number; around?: number }
  | { ask: 'near'; within: number };
export type Refused = { issues: Issue[] };

const KEPT = 3;
const kept = new Map<string, Built>();

/** The last few plants stay in memory: the check follows the build and needs the same shapes. */
function built(recipe: Recipe, from?: From): Built | Refused {
  const key = `${recipeHash(shapeOnly(recipe))} ${from ? JSON.stringify(from) : ''}`, known = kept.get(key);
  if (known) { kept.delete(key); kept.set(key, known); return known; }
  const got = buildRecipe(recipe, from);
  if (!got.ok) return { issues: got.issues };
  kept.set(key, got.ok);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return got.ok;
}
const refused = (x: object): x is Refused => 'issues' in x;

export const TASKS = {
  /** Builds the mesh and writes it for the viewer. */
  build({ recipe, from, file, bytes }: { recipe: Recipe; from?: From; file?: string; bytes?: boolean }): { summary: Summary; from: From; owns: [string, string[]][]; mesh?: Uint8Array } | Refused {
    const b = built(recipe, from);
    if (refused(b)) return b;
    if (file) writeWhole(file, packMesh(b.mesh, b.owns));
    return { summary: summarise(b), from: { edge: b.edge, trials: b.trials }, owns: [...b.owns], ...(bytes ? { mesh: packMesh(b.mesh, b.owns) } : {}) };
  },
  check({ recipe }: { recipe: Recipe }): CheckReport | Refused {
    const b = built(recipe);
    return refused(b) ? b : check(b.subject);
  },
  /** The number at which two places of a part first rest on each other. */
  close({ recipe, close }: { recipe: Recipe; close: CloseSpec }): { value: number; depth: number; builds: number } | Refused {
    const got = closeTouch(recipe, close, (r) => buildRecipe(r));
    return got.ok ?? { issues: got.issues };
  },
  /** Builds and has the checker judge, in one go: for trying many variations at once. */
  trial({ recipe, from }: { recipe: Recipe; from?: From }): CheckReport | Refused {
    const b = built(recipe, from);
    return refused(b) ? b : check(b.subject);
  },
  /** Works out the frames of a clip and has the checker judge every one, and the way from each to the next. */
  film({ recipe, clip, from, file, bytes, judge = true }: { recipe: Recipe; clip: ClipSpec; from?: From; file?: string; bytes?: boolean; judge?: boolean }): { items: CheckItem[]; frames: number; bones: number; film?: Uint8Array } | Refused {
    const b = built(recipe, from);
    if (refused(b)) return b;
    const plan = planRecipe(recipe);
    if (!plan.ok) return { issues: plan.issues };
    const { ok, issues } = makeFilm(b, plan.ok, recipe, clip, { judge });
    if (!ok) return { issues };
    if (file) writeWhole(file, packFilm(b.mesh, ok));
    return { items: ok.items, frames: ok.times.length, bones: ok.skeleton?.bones.length ?? 0, ...(bytes ? { film: packFilm(b.mesh, ok) } : {}) };
  },
  /** Where the exact shapes lie, without making a mesh. */
  shapes({ recipe }: { recipe: Recipe }): { places: Record<string, number[]> } | Refused {
    const got = planRecipe(recipe);
    return got.ok ? { places: fingerprint(got.ok) } : { issues: got.issues };
  },
  measure({ recipe, questions }: { recipe: Recipe; questions: Question[] }): { answers: unknown[] } | Refused {
    const b = built(recipe);
    if (refused(b)) return b;
    return { answers: questions.map((q) => {
      try {
        if (q.ask === 'distance') return distanceBetween(b, q.a, q.b);
        if (q.ask === 'thickness') return thicknessOf(b, q.part);
        if (q.ask === 'place') return placeOn(b, q.part, q.at, q.around);
        const names = [...b.owns.keys()], out: object[] = [];
        for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const d = distanceBetween(b, names[i], names[j]); if (!d.joined && d.mm <= q.within) out.push({ a: names[i], b: names[j], ...d }); }
        return { pairs: out };
      } catch (error) { if (error instanceof AskError) return { error: error.message }; throw error; }
    }) };
  },
  section({ recipe, point, normal, part, at }: { recipe: Recipe; point?: Vec3; normal?: Vec3; part?: string; at?: number }): { point: Vec3; normal: Vec3; cuts: Cut[] } | Refused | { error: string } {
    const b = built(recipe);
    if (refused(b)) return b;
    try {
      const on = part === undefined ? undefined : placeOn(b, part, at ?? 0.5), p = on?.middle ?? point!, n = on?.along ?? normal!;
      return { point: p, normal: n, cuts: sectionOf(b, p, n) };
    } catch (error) { if (error instanceof AskError) return { error: error.message }; throw error; }
  },
};
export type Tasks = typeof TASKS;
