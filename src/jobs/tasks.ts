// The slow work, one function per kind of job. They run in a thread of their own (`worker.ts`), so a job that never ends can
// be stopped.
import { check, hashSubject } from '../check/index.ts';
import { exported, type About, type Format } from '../export/index.ts';
import type { CheckItem, CheckReport, Issue, Vec3 } from '../contract/types.ts';
import { readFileSync } from 'node:fs';
import { movement } from '../engine/moved.ts';
import { faultsOf, mapOf, restingAll, type Fault, type MapKind, type ValueMap } from '../engine/maps.ts';
import { AskError, distanceBetween, materialIn, nearPairs, placeOn, sectionOf, summarise, thicknessOf, wallsOf, type Cut, type Place, type Summary } from '../engine/numbers.ts';
import { atTime } from '../motion/clip.ts';
import { makeFilm, type Touching } from '../motion/film.ts';
import { buildRecipe, closeTouch, coloursOf, hiddenShares, planRecipe, readRecipe, shapeOnly, type Built, type ClipSpec, type CloseSpec, type Found, type From, type Recipe } from '../recipe/index.ts';
import { recipeHash } from '../store/index.ts';
import { writeWhole } from '../store/files.ts';
import { meshAt, packFilm, packMesh } from './packet.ts';

export type Question =
  | { ask: 'distance'; a: string; b: string }
  | { ask: 'thickness'; part: string }
  | { ask: 'walls'; part: string }
  | { ask: 'place'; part: string; at?: number; station?: number; around?: number }
  | { ask: 'near'; within: number }
  | { ask: 'material'; part: string; place?: string; box?: { from: Vec3; to: Vec3 } };
export type Refused = { issues: Issue[] };
/** A moment of a clip that has been worked out and lies in a file. */
export interface Moment { clip: ClipSpec; time: number; file: string }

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
/** The built design, or what a clip makes of it at a moment: its mesh as it is played, and the exact shapes of that time. */
function builtAt(recipe: Recipe, moment?: Moment): Built | Refused {
  const b = built(recipe);
  if (refused(b) || !moment) return b;
  const { ok, issues } = planRecipe(atTime(recipe, moment.clip, moment.time));
  return ok ? { ...b, mesh: meshAt(b.mesh, readFileSync(moment.file), moment.time), carriers: ok.carriers, hidden: hiddenShares(ok) } : { issues };
}
const refused = (x: object): x is Refused => 'issues' in x;

/** Where to cut: across a part at a place along it, or by a plane. */
export interface CutAt { point?: Vec3; normal?: Vec3; part?: string; at?: number; station?: number }

export const TASKS = {
  /** Builds the mesh and writes it for the viewer. */
  build({ recipe, from, file, bytes }: { recipe: Recipe; from?: From; file?: string; bytes?: boolean }): { summary: Summary; from: From; owns: [string, string[]][]; mesh?: Uint8Array } | Refused {
    const b = built(recipe, from);
    if (refused(b)) return b;
    if (file) writeWhole(file, packMesh(b.mesh, b.owns));
    return { summary: summarise(b), from: { edge: b.edge, trials: b.trials }, owns: [...b.owns], ...(bytes ? { mesh: packMesh(b.mesh, b.owns) } : {}) };
  },
  /** Writes the mesh as a file for other programs. `judged` is the hash of what the checker passed: another shape is never written in its name. */
  export({ recipe, format, about, file, judged }: { recipe: Recipe; format: Format; about: About; file: string; judged?: string }): { bytes: number; vertices: number; triangles: number } | Refused {
    const b = built(recipe), known = readRecipe(recipe).ok;
    if (refused(b)) return b;
    if (judged !== undefined && hashSubject(b.subject) !== judged) return { issues: [{ code: 'another-shape', message: 'The shape built now is not the one that the checker passed.', parts: [], hint: 'Run validate on this revision, then export it again.' }] };
    const data = exported(b.mesh, format, coloursOf(known!, b.owns), about);
    writeWhole(file, data);
    return { bytes: data.length, vertices: b.mesh.pointId.length, triangles: b.mesh.trianglePart.length };
  },
  check({ recipe }: { recipe: Recipe }): CheckReport | Refused {
    const b = built(recipe);
    return refused(b) ? b : check(b.subject);
  },
  /** The number at which two places of a part first rest on each other. */
  close({ recipe, close }: { recipe: Recipe; close: CloseSpec }): Found | Refused {
    const got = closeTouch(recipe, close, (r) => buildRecipe(r));
    return got.ok ?? { issues: got.issues };
  },
  /** Builds and has the checker judge, in one go: for trying many variations at once. */
  trial({ recipe, from }: { recipe: Recipe; from?: From }): CheckReport | Refused {
    const b = built(recipe, from);
    return refused(b) ? b : check(b.subject);
  },
  /** Works out the frames of a clip and has the checker judge every one, and the way from each to the next. */
  film({ recipe, clip, from, file, bytes, judge = true }: { recipe: Recipe; clip: ClipSpec; from?: From; file?: string; bytes?: boolean; judge?: boolean }): { items: CheckItem[]; touching?: Touching[]; frames: number; bones: number; film?: Uint8Array } | Refused {
    const b = built(recipe, from);
    if (refused(b)) return b;
    const plan = planRecipe(recipe);
    if (!plan.ok) return { issues: plan.issues };
    const { ok, issues } = makeFilm(b, plan.ok, recipe, clip, { judge });
    if (!ok) return { issues };
    if (file) writeWhole(file, packFilm(b.mesh, ok));
    return { items: ok.items, ...(ok.touching.length ? { touching: ok.touching } : {}), frames: ok.times.length, bones: ok.skeleton?.bones.length ?? 0, ...(bytes ? { film: packFilm(b.mesh, ok) } : {}) };
  },
  /** How far the exact shape of each part lies from where it was, without making a mesh. */
  moved({ before, after }: { before: Recipe; after: Recipe }): { moved: Record<string, number> } | Refused {
    const [a, b] = [before, after].map(planRecipe);
    return a.ok && b.ok ? { moved: movement(a.ok, b.ok) } : { issues: [...a.issues, ...b.issues] };
  },
  measure({ recipe, questions, moment }: { recipe: Recipe; questions: Question[]; moment?: Moment }): { answers: unknown[] } | Refused {
    const b = builtAt(recipe, moment);
    if (refused(b)) return b;
    return { answers: questions.map((q) => {
      try {
        if (q.ask === 'distance') return distanceBetween(b, q.a, q.b);
        if (q.ask === 'thickness') return thicknessOf(b, q.part);
        if (q.ask === 'walls') return wallsOf(b, q.part);
        if (q.ask === 'place') return placeOn(b, q.part, q);
        if (q.ask === 'material') return materialIn(b, q.part, q);
        return nearPairs(b, q.within);
      } catch (error) { if (error instanceof AskError) return { error: error.message }; throw error; }
    }) };
  },
  /** Numbers for every vertex, to be drawn over the asset, with its shape at rest where that is asked for. */
  map({ recipe, kind, rest, only, moment }: { recipe: Recipe; kind?: MapKind; /** Parts that the numbers are for. */ only?: string[]; rest?: boolean; moment?: Moment }): { map?: ValueMap; rest?: Float32Array } | Refused | { error: string } {
    const still = kind === 'strain' || rest, b = builtAt(still ? restingAll(recipe) : recipe, moment);
    if (refused(b)) return b;
    // At a moment of a clip the subject still speaks of the mesh at rest, so it gets the one that is played.
    const now = moment ? { ...b, subject: { ...b.subject, mesh: b.mesh } } : b;
    try {
      const places = rest ? new Float32Array(b.mesh.positions.length).fill(NaN) : undefined;
      if (places) for (const r of b.subject.rest ?? []) r.at.forEach((v, i) => places.set(r.places.subarray(3 * i, 3 * i + 3), 3 * v));
      if (places?.every(Number.isNaN)) throw new AskError('No part has a shape at rest to show: sheets, tubes, solids and patches do.');
      return { ...(kind ? { map: mapOf(now, kind, Object.values(recipe.parts).flatMap((p) => (p.material ? [p.material as { stretch?: number; squeeze?: number }] : [])), only) } : {}), ...(places ? { rest: places } : {}) };
    } catch (error) { if (error instanceof AskError) return { error: error.message }; throw error; }
  },
  /** The findings of a report with their places on the mesh. */
  faults({ recipe, items }: { recipe: Recipe; items: CheckItem[] }): { faults: Fault[] } | Refused {
    const b = built(recipe);
    return refused(b) ? b : { faults: faultsOf(items, b.mesh) };
  },
  section({ recipe, point, normal, part, at, station, moment }: { recipe: Recipe; moment?: Moment } & CutAt): { point: Vec3; normal: Vec3; place?: Place; cuts: Cut[] } | Refused | { error: string } {
    const b = builtAt(recipe, moment);
    if (refused(b)) return b;
    try {
      const on = part === undefined ? undefined : placeOn(b, part, { at, station }), p = on?.middle ?? point!, n = on?.along ?? normal!;
      return { point: p, normal: n, ...(on ? { place: on } : {}), cuts: sectionOf(b, p, n) };
    } catch (error) { if (error instanceof AskError) return { error: error.message }; throw error; }
  },
};
export type Tasks = typeof TASKS;
