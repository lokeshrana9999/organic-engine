// What the agent tools and the viewer have in common: an asset's history, the jobs on it, and the checker's verdicts.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { withItems } from '../check/index.ts';
import type { CheckItem, CheckReport, Issue, OpenStretch } from '../contract/types.ts';
import { LOSSES, type Format } from '../export/index.ts';
import { CREW, FIVE_MINUTES, JobStopped, Pool } from '../jobs/pool.ts';
import type { CutAt, Moment, Question, Tasks } from '../jobs/tasks.ts';
import { clipIssues, waitingFor } from '../motion/clip.ts';
import type { Touching } from '../motion/film.ts';
import { shapeOnly, type ClipSpec, type From, type Recipe, type SliderSpec } from '../recipe/index.ts';
import { sliderIssues, testSliders, vary, type TestResult, type Values } from '../sliders/index.ts';
import { readVariations, saveVariation, type Variation } from '../sliders/variations.ts';
import { runScript } from '../script/run.ts';
import { compareRecipes, Project, recipeHash, StoreError, type Revision, type Verdict } from '../store/index.ts';
import { applyOps, blame, EditError, type CloseOp, type Op } from './edits.ts';
import type { Fault, MapKind, ValueMap } from './maps.ts';
import type { Summary } from './numbers.ts';
import { refusedStrokes } from './strokes.ts';

/** Failed tries in a row after which an agent should stop and report (D20): the first one and five repairs. */
const TRIES = 6;
/** Designs of which it is remembered how their mesh was made. */
const DESIGNS = 50;
/** Below this a part counts as not moved (D31). */
const UNMOVED = 1e-6;

export interface EditRequest { base: string; ops?: Op[]; script?: string; dryRun?: boolean; key?: string; check?: boolean; by?: string; seconds?: number; /** Keeps new brush strokes that the checker does not pass. */ keepInvalid?: boolean }
export interface Failure { status: 'rejected'; base: string; lastValid: string | null; issues: (Issue & { operation?: number })[]; advice?: string; output?: string }
export interface Success {
  status: 'committed' | 'dry-run' | 'already-done'; revision?: string; base: string; validity: Verdict; lastValid: string | null;
  /** What the operation close found. */ closed?: { path: string; value: number; depthMm: number; gapMm?: number; coveredMm2: number; open: OpenStretch[] };
  changed: ReturnType<typeof compareRecipes>; movedAtMostMm: Record<string, number>; unmoved: string[]; summary: Summary; failing: Verdictless[]; advice?: string; output?: string; slidersToRepublish?: string[];
}
export type Verdictless = { check: string; outcome: string; issues: Issue[] };

/** What did not pass, short enough to read. */
export const failing = (report: Pick<CheckReport, 'items'> | undefined, most = 5): Verdictless[] =>
  (report?.items ?? []).filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved').map((i) => ({ check: i.name, outcome: i.outcome, issues: i.issues.slice(0, most).map(({ witnesses: _, ...issue }) => issue) }));

export interface Filmed { items: CheckItem[]; touching?: Touching[]; frames: number; bones: number }
const FILMS = 200;
/** The findings of a clip carry its name. One that cannot even be worked out counts as failed. */
export interface Export { file: string; format: Format; status: 'valid' | 'draft'; revision: string; bytes: number; vertices: number; triangles: number; losses: readonly string[] }
const filmed = (clip: ClipSpec, got: ReturnType<Tasks['film']>): Filmed => ('issues' in got ? { items: [{ name: `clip (${clip.id})`, outcome: 'fail', measured: {}, issues: got.issues }], frames: 0, bones: 0 } : { items: got.items.map((i) => ({ ...i, name: `${i.name} (${clip.id})` })), ...(got.touching ? { touching: got.touching } : {}), frames: got.frames, bones: got.bones });

const isRefused = <T extends object>(x: T): x is Extract<T, { issues: Issue[] }> => 'issues' in x;

export class Studio {
  readonly pool: Pool;
  /** For what the person moves in the viewer, so that it never waits behind an agent's work. */
  readonly live = new Pool(1, true);
  constructor(pool = new Pool()) { this.pool = pool; }

  /** Builds a recipe and leaves its mesh in the asset's cache. */
  build(p: Project, recipe: Recipe, limit = FIVE_MINUTES, keep = true): Promise<ReturnType<Tasks['build']>> { return this.pool.run('build', { recipe, ...(keep ? { file: p.cached(recipe, 'mesh') } : {}) }, { limit, cache: p.cache }); }

  async apply(p: Project, request: EditRequest): Promise<Success | Failure> {
    const { base, dryRun, key, check = true, by = 'agent' } = request, limit = (request.seconds ?? 300) * 1000;
    if (key) {
      const before = p.answered(key);
      if (before?.revision) return { ...(await this.describe(p, p.revision(before.revision), p.revision(before.base!), limit)), status: 'already-done' };
    }
    const from = p.revision(base);
    if (!dryRun && p.state().head !== base) return this.refuse(p, request, [{ code: 'stale-base', message: `The asset has moved on: its head is ${p.state().head}, not ${base}.`, parts: [], hint: 'Inspect it again and redo the edit on that revision.' }], false);
    let ops = request.ops ?? [], output: string | undefined;
    if (request.script !== undefined) {
      const ran = await runScript(p.folder, request.script, from.recipe, limit);
      output = ran.output || undefined;
      if (!ran.ops) return { ...this.refuse(p, request, [{ code: ran.stopped ? 'script-stopped' : 'script-failed', message: ran.error!, parts: [] }]), output };
      ops = ran.ops;
    }
    let recipe: Recipe, closed: Success['closed'];
    const last = ops.at(-1), close = last?.op === 'close' ? last : undefined;
    try { recipe = applyOps(from.recipe, close ? ops.slice(0, -1) : ops); } catch (error) {
      if (!(error instanceof EditError)) throw error;
      return { ...this.refuse(p, request, [{ ...error.issue, operation: error.index } as Issue]), output };
    }
    if (close) {
      const { a, b, path, from: start, to, gap, depth } = close, got = await this.pool.run('close', { recipe: shapeOnly(recipe), close: { a, b, path, from: start, to, ...(gap ? { gap } : {}), ...(depth ? { depth } : {}) } }, { limit, cache: p.cache });
      if (isRefused(got)) return { ...this.refuse(p, request, got.issues.map((i) => ({ ...i, message: `Operation ${ops.length - 1}: ${i.message}`, operation: ops.length - 1 }))), output };
      closed = { path, value: got.value, depthMm: Number(got.depth.toPrecision(3)), ...(got.gapMm === undefined ? {} : { gapMm: Number(got.gapMm.toPrecision(5)) }), coveredMm2: Number(got.coveredMm2.toPrecision(4)), open: got.open.map((o) => ({ from: Number(o.from.toFixed(3)), to: Number(o.to.toFixed(3)), mm: Number(o.mm.toPrecision(3)) })) };
      recipe = applyOps(recipe, [{ op: 'set', path, value: got.value }]);
      ops = [...ops.slice(0, -1), { ...close, value: got.value } satisfies CloseOp];
    }
    const empty = !Object.keys(recipe.parts).length, made = empty ? undefined : await this.build(p, recipe, limit, !dryRun);
    if (made && isRefused(made)) return { ...this.refuse(p, request, made.issues.map((i) => ({ ...i, operation: blame(ops, i) }))), output };
    if (check && !empty && !request.keepInvalid) {
      const still = (r: Recipe): Recipe => { const { clips: _, ...rest } = r; return rest; }, spoiled = await refusedStrokes(from.recipe, recipe, async (r) => { const got = await this.judge(p, still(r), limit); return isRefused(got) ? undefined : got; });
      if (spoiled.length) return { ...this.refuse(p, request, spoiled.map((i) => ({ ...i, operation: blame(ops, i) }))), output };
    }
    if (dryRun) {
      const report = check && !empty ? await this.judge(p, recipe, limit) : undefined, items = report && !isRefused(report) ? report : undefined;
      return { status: 'dry-run', base, validity: items ? (items.valid ? 'valid' : items.items.some((i) => i.outcome === 'fail') ? 'invalid' : 'unresolved') : 'unchecked', lastValid: p.state().lastValid, ...(await this.difference(p, from.recipe, recipe)), summary: made ? made.summary : EMPTY, failing: failing(items), output, ...(closed ? { closed } : {}) };
    }
    const made2 = p.commit(base, recipe, request.script === undefined ? ops : [{ op: 'script', code: request.script }, ...ops], by, key);
    if (check && !empty) await this.check(p, made2, limit);
    const off = sliderIssues(recipe, recipe.sliders ?? []).map((i) => i.message);
    return { ...(await this.describe(p, made2, from, limit)), output, ...(closed ? { closed } : {}), ...(off.length ? { slidersToRepublish: off } : {}) };
  }

  private refuse(p: Project, { base, ops, script, dryRun, by }: EditRequest, issues: Issue[], count = true): Failure {
    if (count && !dryRun) p.reject(base, script === undefined ? ops ?? [] : [{ op: 'script', code: script }], issues, by);
    return { status: 'rejected', base, lastValid: p.state().lastValid, issues: issues.slice(0, 10).map(({ witnesses: _, ...i }) => i), advice: this.advice(p) };
  }

  /** After too many failures in a row the agent is told to stop. */
  private advice(p: Project): string | undefined {
    let failures = 0;
    for (const e of p.history(200).reverse()) {
      if (e.what === 'valid') break;
      if (e.what === 'rejected' || e.what === 'invalid' || e.what === 'unresolved') failures++;
    }
    return failures >= TRIES ? `${failures} tries in a row have failed. Stop here, go back to the last valid revision with checkout, and tell the person what does not work and why.` : undefined;
  }

  /** Has the separate checker judge a revision and records what it says. Nothing else can make a revision valid. */
  async check(p: Project, revision: Revision, limit = FIVE_MINUTES): Promise<Verdict> {
    const known = p.verdict(revision.id);
    if (known !== 'unchecked') return known;
    const report = await this.judge(p, revision.recipe, limit);
    if (isRefused(report)) throw new Error(`The recipe no longer builds: ${report.issues[0]?.message}`);
    return p.attest(revision.id, report).verdict;
  }

  /**
   * Writes a revision as a file into the `exports` folder of its asset. Only one with a verdict that still counts, unless a draft is
   * asked for: that says so in its name and inside. Whatever goes wrong, no file is left behind and an older one stays as it was.
   */
  async export(p: Project, r: Revision, format: Format, { draft = false, name, seconds = 300 }: { draft?: boolean; name?: string; seconds?: number } = {}): Promise<Export> {
    const { clips: _, sliders: __, ...recipe } = r.recipe, verdict = p.verdict(r.id), earlier = p.earlier(r.id);
    if (!Object.keys(recipe.parts).length) throw new StoreError('nothing-to-export', 'This revision has no parts yet.');
    if (!draft && verdict !== 'valid') throw new StoreError('not-valid', `Revision ${r.id} is ${verdict}${earlier ? `: it was ${earlier} by an earlier checker or under other rules, and that no longer counts` : ''}, so it is not exported. ${verdict === 'unchecked' ? 'Run validate on it first' : 'Repair it first'}, or ask for a draft.`);
    const status = verdict === 'valid' ? 'valid' as const : 'draft' as const, asset = p.state().name, plain = (name ?? asset).replace(/[^A-Za-z0-9 _.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '') || 'asset';
    const file = join(p.folder, 'exports', `${plain}-${r.step}-${r.id}${status === 'draft' ? '-draft' : ''}.${format}`);
    const got = await this.pool.run('export', { recipe, format, about: { asset, revision: r.id, status }, file, ...(status === 'valid' ? { judged: p.report(r.id)!.report.subjectHash } : {}) }, { limit: seconds * 1000, cache: p.cache });
    if (isRefused(got)) throw new StoreError(got.issues[0].code, got.issues[0].message);
    return { file, format, status, revision: r.id, ...got, losses: LOSSES[format] };
  }

  /** The checker on the still shape and on every clip. */
  private async judge(p: Project, recipe: Recipe, limit: number): Promise<CheckReport | { issues: Issue[] }> {
    const { clips = [], ...still } = recipe, wrong = clipIssues(recipe, clips), waiting = waitingFor(recipe, clips);
    const first = await this.pool.run('check', { recipe: still }, { limit, cache: p.cache });
    if (isRefused(first)) return first;
    const report = waiting.length ? withItems(first, [{ name: 'clips', outcome: 'unresolved', measured: {}, issues: waiting }]) : first;
    if (!clips.length) return report;
    if (wrong.length) return withItems(report, [{ name: 'clips', outcome: 'fail', measured: {}, issues: wrong }]);
    return withItems(report, (await Promise.all(clips.map((c) => this.film(p, still, c, limit)))).flatMap((f) => f.items));
  }

  /** What the checker found in each clip made here. The frames themselves lie in the asset's cache. */
  private readonly films = new Map<string, Filmed>();
  /** Works out and judges a clip, unless that has been done. */
  async film(p: Project, recipe: Recipe, clip: ClipSpec, limit = FIVE_MINUTES): Promise<Filmed> {
    const file = p.film(recipe, clip), known = this.films.get(file);
    if (known && existsSync(file)) return known;
    const { clips: _, sliders: __, ...still } = recipe, out = filmed(clip, await this.pool.run('film', { recipe: still, clip, file }, { limit }));
    if (this.films.size >= FILMS) this.films.clear();
    this.films.set(file, out);
    return out;
  }

  /** Tries clips and, when every moment of them holds, adds them to the design as a new revision. */
  async publishClips(p: Project, base: string, given: readonly ClipSpec[], { dryRun = false, seconds = 300 }: { dryRun?: boolean; seconds?: number } = {}): Promise<{ status: 'published' | 'dry-run' | 'rejected'; revision?: string; validity?: Verdict; clips: object[]; issues: Issue[] }> {
    const design = p.revision(base).recipe, fresh = new Set(given.map((c) => c.id)), all = [...(design.clips ?? []).filter((c) => !fresh.has(c.id)), ...given], ops = [{ op: 'clips', publish: [...fresh] }];
    const refuse = (issues: Issue[], clips: object[] = []): Awaited<ReturnType<Studio['publishClips']>> => { if (!dryRun) p.reject(base, ops, issues); return { status: 'rejected', clips, issues: issues.slice(0, 10).map(({ witnesses: _, ...i }) => i) }; };
    if (p.state().head !== base) return refuse([{ code: 'stale-base', message: `The asset has moved on: its head is ${p.state().head}, not ${base}.`, parts: [] }]);
    const wrong = clipIssues(design, all);
    if (wrong.length) return refuse(wrong);
    const got = await Promise.all(given.map((c) => this.film(p, design, c, seconds * 1000))), clips = got.map(({ items, ...f }, i) => ({ id: given[i].id, seconds: given[i].seconds, ...f, ...Object.assign({}, ...items.map((q) => q.measured)) }));
    const bad = got.flatMap((f) => f.items).filter((i) => i.outcome === 'fail' || i.outcome === 'unresolved');
    if (bad.length) return refuse(bad.flatMap((i) => i.issues), clips);
    if (dryRun) return { status: 'dry-run', clips, issues: [] };
    const made = p.commit(base, { ...design, clips: all }, ops);
    return { status: 'published', revision: made.id, validity: await this.check(p, made, seconds * 1000), clips, issues: [] };
  }

  private async difference(p: Project, a: Recipe, b: Recipe): Promise<Pick<Success, 'changed' | 'movedAtMostMm' | 'unmoved'>> {
    const got = await this.pool.run('moved', { before: a, after: b }, { cache: p.cache }), changed = compareRecipes(a, b);
    if (isRefused(got)) return { changed, movedAtMostMm: {}, unmoved: [] };
    const all = got.moved, moved = Object.entries(all).filter(([, d]) => d > UNMOVED);
    return { changed, movedAtMostMm: Object.fromEntries(moved.map(([n, d]) => [n, Number(d.toPrecision(3))])), unmoved: Object.keys(all).filter((n) => all[n] <= UNMOVED) };
  }

  private async describe(p: Project, r: Revision, from: Revision, limit: number): Promise<Success> {
    const { lastValid } = p.state(), report = p.report(r.id), made = Object.keys(r.recipe.parts).length ? await this.build(p, r.recipe, limit) : undefined;
    return {
      status: 'committed', revision: r.id, base: from.id, validity: p.verdict(r.id), lastValid, ...(await this.difference(p, from.recipe, r.recipe)),
      summary: made && !isRefused(made) ? made.summary : EMPTY, failing: failing(report?.report as CheckReport | undefined), advice: this.advice(p),
    };
  }

  async summary(p: Project, r: Revision): Promise<Summary> {
    if (!Object.keys(r.recipe.parts).length) return EMPTY;
    const made = await this.build(p, r.recipe);
    if (isRefused(made)) throw new Error(made.issues[0].message);
    return made.summary;
  }

  /** A moment of a clip of a revision, worked out if that has not been done. */
  private async moment(p: Project, { recipe }: Revision, at?: { clip: string; time: number }): Promise<Moment | undefined> {
    if (!at) return undefined;
    const clip = recipe.clips?.find((c) => c.id === at.clip);
    if (!clip) throw new StoreError('unknown-clip', `There is no clip '${at.clip}'. Clips: ${(recipe.clips ?? []).map((c) => c.id).join(', ') || 'none'}.`);
    if (!(at.time >= 0 && at.time <= clip.seconds)) throw new StoreError('no-such-time', `Clip '${clip.id}' runs from 0 to ${clip.seconds} s, and ${at.time} s was asked for.`);
    const file = p.film(recipe, clip);
    if (!existsSync(file)) { const { items } = await this.film(p, recipe, clip); if (!existsSync(file)) throw new StoreError('no-film', items[0].issues[0].message); }
    return { clip, time: at.time, file };
  }
  /** `at`: at a moment of a clip, on the shape as it is played there. */
  async measure(p: Project, r: Revision, questions: Question[], at?: { clip: string; time: number }): Promise<ReturnType<Tasks['measure']>> { return this.pool.run('measure', { recipe: r.recipe, questions, moment: await this.moment(p, r, at) }, { cache: p.cache }); }
  /** Numbers for every vertex of a revision, or of a moment of its clip, and its shape at rest. */
  async map(p: Project, r: Revision, kind: MapKind | undefined, { rest = false, only, at }: { rest?: boolean; only?: string[]; at?: { clip: string; time: number } } = {}): Promise<{ map?: ValueMap; rest?: Float32Array }> {
    const got = await this.pool.run('map', { recipe: r.recipe, kind, rest, only, moment: await this.moment(p, r, at) }, { cache: p.cache });
    if ('error' in got) throw new StoreError('no-map', got.error);
    if (isRefused(got)) throw new StoreError('not-built', got.issues[0].message);
    return got;
  }
  /** What the checker found on a revision, each finding with its number and its place on the mesh. */
  async faults(p: Project, r: Revision): Promise<Fault[]> {
    const items = (p.report(r.id)?.report as CheckReport | undefined)?.items.filter((i) => (i.outcome === 'fail' || i.outcome === 'unresolved') && i.issues.length);
    if (!items?.length) return [];
    const got = await this.pool.run('faults', { recipe: r.recipe, items }, { cache: p.cache });
    return isRefused(got) ? [] : got.faults;
  }
  async section(p: Project, r: Revision, cut: CutAt, at?: { clip: string; time: number }): Promise<ReturnType<Tasks['section']>> { return this.pool.run('section', { recipe: r.recipe, ...cut, moment: await this.moment(p, r, at) }, { cache: p.cache }); }
  // ---------------------------------------------------------------- sliders

  /** Tries the ends of the sliders and a few mixes and, when they hold, publishes them as a new revision with the ranges that passed. */
  async publish(p: Project, base: string, given: readonly SliderSpec[], { dryRun = false, seconds = 300, progress }: { dryRun?: boolean; seconds?: number; progress?: (done: number, of: number) => void } = {}): Promise<{ revision?: string; validity?: Verdict } & Omit<TestResult, 'ok'> & { status: 'published' | 'dry-run' | 'rejected' }> {
    const design = p.revision(base).recipe, fresh = new Set(given.map((s) => s.id)), all = [...(design.sliders ?? []).filter((s) => !fresh.has(s.id)), ...given], ops = [{ op: 'sliders', publish: [...fresh] }];
    const refuse = (issues: Issue[], rest: Partial<TestResult> = {}): ReturnType<Studio['publish']> => { if (!dryRun) p.reject(base, ops, issues); return Promise.resolve({ sliders: [...given], tried: 0, untested: '', narrowed: [], ...rest, issues, status: 'rejected' }); };
    if (p.state().head !== base) return refuse([{ code: 'stale-base', message: `The asset has moved on: its head is ${p.state().head}, not ${base}.`, parts: [] }]);
    const wrong = sliderIssues(design, all);
    if (wrong.length) return refuse(wrong);
    const crew = new Pool(CREW);
    try {
      const from = await this.from(p, design, crew, seconds * 1000);
      const got = await testSliders(design, all, (recipe) => this.trial(p, recipe, crew, seconds * 1000, from), fresh, progress);
      if (!got.ok) return refuse(got.issues, got);
      const { ok: _, ...rest } = got;
      if (dryRun) return { ...rest, status: 'dry-run' };
      const made = p.commit(base, { ...design, sliders: got.sliders }, ops);
      return { ...rest, status: 'published', revision: made.id, validity: await this.check(p, made) };
    } finally { await crew.close(); }
  }

  /** Why the checker does not pass a recipe, or undefined when it does. */
  async trial(p: Project, recipe: Recipe, pool = this.live, limit = FIVE_MINUTES, from?: From): Promise<string | undefined> {
    try {
      const got = await pool.run('trial', { recipe, from }, { limit, cache: p.cache });
      return 'items' in got ? (got.valid ? undefined : failing(got)[0]?.issues[0]?.message ?? 'The check did not pass.') : got.issues[0].message;
    } catch (error) { if (error instanceof JobStopped) return error.message; throw error; }
  }

  private readonly made = new Map<string, From>();
  /** The edge length and join trials of a design's mesh. All its variations are tested and shown with them. None when the design does not build. */
  private async from(p: Project, design: Recipe, pool: Pool, limit = FIVE_MINUTES): Promise<From | undefined> {
    const key = recipeHash(shapeOnly(design)), known = this.made.get(key);
    if (known) return known;
    try {
      const made = await pool.run('build', { recipe: design }, { limit, cache: p.cache });
      if (isRefused(made)) return undefined;
      if (this.made.size >= DESIGNS) this.made.clear();
      this.made.set(key, made.from);
      return made.from;
    } catch (error) { if (error instanceof JobStopped) return undefined; throw error; }
  }

  /** The mesh of a variation. Nothing of it is kept on disk. */
  async variation(p: Project, design: Recipe, values: Values): Promise<ReturnType<Tasks['build']>> { return this.live.run('build', { recipe: vary(design, values), from: await this.from(p, design, this.live), bytes: true }, { cache: p.cache }); }
  /** The checker on the very mesh that `variation` shows. */
  async tryVariation(p: Project, design: Recipe, values: Values): Promise<string | undefined> { return this.trial(p, vary(design, values), this.live, FIVE_MINUTES, await this.from(p, design, this.live)); }
  /** A clip on a variation. Quick without the checker; nothing of it is kept on disk. */
  async filmVariation(p: Project, design: Recipe, values: Values, clip: ClipSpec, judge: boolean): Promise<Filmed & { film?: Uint8Array }> {
    const { clips: _, ...recipe } = vary(design, values), got = await this.live.run('film', { recipe, clip, from: await this.from(p, design, this.live), bytes: !judge, judge }, { cache: p.cache });
    return { ...filmed(clip, got), ...('film' in got ? { film: got.film } : {}) };
  }
  keepVariation(p: Project, name: string, r: Revision, values: Values, by: string): Variation { return saveVariation(p.folder, { name, revision: r.id, values, recipe: vary(r.recipe, values), by }); }
  variations(p: Project): Variation[] { return readVariations(p.folder); }

  async close(): Promise<void> { await Promise.all([this.pool.close(), this.live.close()]); }
}

const EMPTY: Summary = { vertices: 0, triangles: 0, edgeMm: 0, min: [0, 0, 0], max: [0, 0, 0], parts: {}, volumesMm3: {}, notes: [] };
