// The history of one project: every accepted recipe as an unchangeable snapshot, a log of everything
// that was tried, and a small file of references that says where each branch stands (D19, D21).
//
// Every asset has a folder of its own, inside an output folder the agent names. That folder lies outside the engine's
// own, which holds only code; without a folder nothing is stored.
//
//   OUTPUT/ASSET/
//     refs.json        where branches, saves and undo stand; swapped in whole
//     log.jsonl        every attempt, also the refused ones
//     objects/ID.json  a revision: recipe, parent, what was done
//     reports/ID.json  the checker's verdict on it; only `attest` writes one
//     cache/           meshes, worked out again when missing
//     files/           the only place custom scripts may write
//     pictures/        what was rendered
//     variations.json  slider positions the person or an agent has named
//     notes.jsonl      notes pinned in the viewer
//
// Order of writing: the snapshot first, then refs.json. A crash in between leaves a snapshot nobody refers to
// and the old references, so the last valid revision stays readable.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkerVersion } from '../check/version.ts';
import type { CheckReport, Issue } from '../contract/types.ts';
import { ABILITIES, emptyRecipe, needsOf, shapeOnly, type ClipSpec, type Recipe } from '../recipe/types.ts';
import { appendLine, locked, readLines, writeWhole } from './files.ts';

export interface Revision {
  id: string;
  parent: string | null;
  /** Counts from 0 along its line of parents. */
  step: number;
  recipe: Recipe;
  /** What was done, in the words of the tools. */
  ops: unknown[];
  by: string;
  at: string;
}
export type Verdict = 'unchecked' | 'valid' | 'invalid' | 'unresolved';
/** `checker` and `rules`: the version of the checker and a hash of what the recipe let touch, when the verdict was given. Older verdicts have neither. */
export interface Attestation { revision: string; checker?: string; rules?: string; verdict: Exclude<Verdict, 'unchecked'>; report: Pick<CheckReport, 'items' | 'contacts' | 'rules' | 'seals' | 'material' | 'subjectHash' | 'ms'>; at: string }
interface Branch { head: string; lastValid: string | null; redo: string[]; undone: number }
interface Refs { format: 1; name: string; mode: 'full' | 'save-only'; current: string; branches: Record<string, Branch>; saves: Record<string, string> }
export interface LogEntry { at: string; by: string; what: string; branch: string; revision?: string; base?: string; ops?: unknown[]; issues?: Issue[]; note?: string; /** Given by the caller, so a repeated request is answered and not carried out twice. */ key?: string }

/** Undo steps kept in save-only mode. */
export const UNDO_STEPS = 20;
const SIZE_WARNING = 20 * 1024 ** 3;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,59}$/;

/** A request the history cannot follow, in words for whoever asked. */
export class StoreError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = 'StoreError'; this.code = code; }
}

/** The engine's own folder. Nothing is ever stored in it. */
const APP = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));

/** The real place of a folder that may not exist yet, or an error if nothing may be stored there. */
export function outputFolder(folder: unknown): string {
  if (typeof folder !== 'string' || !folder.trim()) throw new StoreError('no-folder', 'Say which folder to keep the work in: the full path of a folder outside the engine. There is no default. Ask the person if you do not know.');
  if (!isAbsolute(folder)) throw new StoreError('relative-folder', `'${folder}' is not a full path. Give the output folder from the root on.`);
  let there = resolve(folder), rest = '';
  while (!existsSync(there)) { rest = join(basename(there), rest); const up = dirname(there); if (up === there) break; there = up; }
  const real = join(realpathSync(there), rest), inside = relative(APP, real);
  if (!inside || (inside.split(sep)[0] !== '..' && !isAbsolute(inside))) throw new StoreError('inside-the-engine', `${real} lies inside the engine's own folder, which holds only code. Choose a folder outside ${APP}.`);
  return real;
}

const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x);
/** The same for two recipes that say the same, whatever the order of their fields. Parts keep their order: it decides the order of joins. */
export const recipeHash = (r: Recipe): string => createHash('sha256').update(JSON.stringify([sorted({ ...r, parts: null, needs: undefined }), Object.entries(r.parts).map(([k, v]) => [k, sorted(v)])])).digest('hex').slice(0, 24);

/** What a recipe says about which surfaces may meet. */
export const rulesHash = ({ contacts, places, touches, rules, seals }: Recipe): string => createHash('sha256').update(JSON.stringify(sorted({ contacts, places, touches, rules, seals }))).digest('hex').slice(0, 12);
let version: string | undefined;
/** The checker of this engine. It is read once: a file changed on disk is not the one that runs. */
const checker = (): string => (version ??= checkerVersion());

export class Project {
  readonly folder: string;
  private constructor(folder: string) { this.folder = folder; }

  static exists(folder: string): boolean { return existsSync(join(folder, 'refs.json')); }

  static create(folder: string, name: string, { kind, by = 'agent' }: { kind?: Recipe['kind']; by?: string } = {}): Project {
    folder = outputFolder(folder);
    if (Project.exists(folder)) throw new StoreError('exists', `There is already a project in ${folder}.`);
    const p = new Project(folder);
    for (const d of ['objects', 'reports', 'cache', 'files', 'pictures']) mkdirSync(join(folder, d), { recursive: true });
    const first = p.snapshot(null, emptyRecipe(kind), [{ op: 'create', ...(kind ? { kind } : {}) }], by);
    p.put({ format: 1, name, mode: 'full', current: 'main', branches: { main: { head: first.id, lastValid: null, redo: [], undone: 0 } }, saves: {} });
    p.log({ by, what: 'create', branch: 'main', revision: first.id });
    return p;
  }

  static open(folder: string): Project {
    folder = outputFolder(folder);
    if (!Project.exists(folder)) throw new StoreError('no-project', `There is no project in ${folder}.`);
    return new Project(folder);
  }

  // ---- reading

  private refs(): Refs { return JSON.parse(readFileSync(join(this.folder, 'refs.json'), 'utf8')) as Refs; }
  private put(refs: Refs): void { writeWhole(join(this.folder, 'refs.json'), `${JSON.stringify(refs, null, 2)}\n`); }

  revision(id: string): Revision {
    const path = join(this.folder, 'objects', `${id}.json`);
    if (!/^[0-9a-f]{12}$/.test(id) || !existsSync(path)) throw new StoreError('unknown-revision', `There is no revision '${id}' any more, or there never was.`);
    return JSON.parse(readFileSync(path, 'utf8')) as Revision;
  }
  has(id: string): boolean { return existsSync(join(this.folder, 'objects', `${id}.json`)); }

  /** A revision by its id, a save's name, a branch's name, 'head' or 'lastValid'. */
  resolve(ref = 'head'): Revision {
    const refs = this.refs(), b = refs.branches[refs.current];
    const id = ref === 'head' ? b.head : ref === 'lastValid' ? b.lastValid : refs.saves[ref] ?? refs.branches[ref]?.head ?? ref;
    if (!id) throw new StoreError('none-valid', 'No revision of this branch has passed the checker yet.');
    return this.revision(id);
  }

  report(id: string): Attestation | undefined {
    const path = join(this.folder, 'reports', `${id}.json`);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Attestation) : undefined;
  }
  /** The verdict on a revision, as far as it was given by the checker of today under the rules of its recipe. */
  verdict(id: string): Verdict { const known = this.report(id); return known && known.checker === checker() && known.rules === rulesHash(this.revision(id).recipe) ? known.verdict : 'unchecked'; }
  /** What an earlier checker said of a revision that today's has not looked at. */
  earlier(id: string): Exclude<Verdict, 'unchecked'> | undefined { return this.verdict(id) === 'unchecked' ? this.report(id)?.verdict : undefined; }

  private outdated(id: string): { earlierVerdict?: Verdict } { const was = this.earlier(id); return was ? { earlierVerdict: was } : {}; }

  state(): { name: string; mode: Refs['mode']; branch: string; head: string; step: number; lastValid: string | null; verdict: Verdict; earlierVerdict?: Verdict; canUndo: number; canRedo: number; branches: Record<string, string>; saves: Record<string, string>; bytes: number; warning?: string } {
    const refs = this.refs(), b = refs.branches[refs.current], bytes = this.size();
    return {
      name: refs.name, mode: refs.mode, branch: refs.current, head: b.head, step: this.revision(b.head).step, lastValid: b.lastValid, verdict: this.verdict(b.head), ...this.outdated(b.head),
      canUndo: this.undoable(refs, b), canRedo: b.redo.length, branches: Object.fromEntries(Object.entries(refs.branches).map(([k, v]) => [k, v.head])), saves: refs.saves, bytes,
      ...(bytes > SIZE_WARNING ? { warning: `The history takes ${(bytes / 1024 ** 3).toFixed(1)} GB. Save-only mode keeps every save and the last ${UNDO_STEPS} undo steps.` } : {}),
    };
  }

  history(limit = 50): LogEntry[] { return readLines<LogEntry>(join(this.folder, 'log.jsonl')).slice(limit === Infinity ? 0 : -limit); }

  /** What an earlier request with this key came to. */
  answered(key: string): LogEntry | undefined { return this.history(Infinity).find((e) => e.key === key); }

  private size(): number {
    let sum = 0;
    for (const d of ['objects', 'reports', 'cache', 'pictures']) {
      const at = join(this.folder, d);
      if (existsSync(at)) for (const f of readdirSync(at)) try { sum += statSync(join(at, f)).size; } catch { /* removed meanwhile */ }
    }
    return sum;
  }

  /** The versions of the current branch, newest first: what can be redone, the head, and everything behind it. */
  versions(limit = 200): { id: string; step: number; at: string; by: string; ops: unknown[]; verdict: Verdict; earlierVerdict?: Verdict; place: 'ahead' | 'head' | 'behind'; saves: string[] }[] {
    const refs = this.refs(), b = refs.branches[refs.current], ahead = b.redo.filter((id) => this.has(id)).map((id) => this.revision(id));
    return [...ahead, ...this.line(b.head, limit)].map((r) => ({
      id: r.id, step: r.step, at: r.at, by: r.by, ops: r.ops, verdict: this.verdict(r.id), ...this.outdated(r.id), place: r.id === b.head ? 'head' as const : ahead.includes(r) ? 'ahead' as const : 'behind' as const,
      saves: Object.entries(refs.saves).filter(([, id]) => id === r.id).map(([name]) => name),
    }));
  }

  // ---- changing

  private log(entry: Omit<LogEntry, 'at'>): void { appendLine(join(this.folder, 'log.jsonl'), { at: new Date().toISOString(), ...entry }); }

  private snapshot(parent: Revision | null, { needs: had = [], ...bare }: Recipe, ops: unknown[], by: string): Revision {
    // What this engine doesn't know stays named, or a copy made here would look readable.
    const needs = [...new Set([...needsOf(bare), ...had.filter((x) => !Object.hasOwn(ABILITIES, x))])].sort(), recipe: Recipe = { ...bare, ...(needs.length ? { needs } : {}) };
    const step = parent ? parent.step + 1 : 0, at = new Date().toISOString();
    const id = createHash('sha256').update(JSON.stringify([parent?.id ?? null, step, recipeHash(recipe), ops, at, process.pid, Math.random()])).digest('hex').slice(0, 12);
    const revision: Revision = { id, parent: parent?.id ?? null, step, recipe, ops, by, at };
    writeWhole(join(this.folder, 'objects', `${id}.json`), JSON.stringify(revision));
    return revision;
  }

  private change<T>(work: (refs: Refs, branch: Branch) => T): T {
    return locked(this.folder, () => {
      const refs = this.refs(), out = work(refs, refs.branches[refs.current]);
      this.put(refs);
      if (refs.mode === 'save-only') this.prune(refs);
      return out;
    });
  }

  /** Adds a revision on top of `base`, which must still be the head: two writers cannot overwrite each other. */
  commit(base: string, recipe: Recipe, ops: unknown[], by = 'agent', key?: string): Revision {
    const made = this.change((refs, b) => {
      if (b.head !== base) throw new StoreError('stale-base', `The project has moved on: its head is ${b.head}, not ${base}. Look at it again and redo the edit on top of that.`);
      const r = this.snapshot(this.revision(base), recipe, ops, by);
      Object.assign(b, { head: r.id, redo: [], undone: 0 });
      return r;
    });
    this.log({ by, what: 'edit', branch: this.refs().current, revision: made.id, base, ops, ...(key ? { key } : {}) });
    return made;
  }

  /** An edit that came to nothing. It only leaves a line in the log. */
  reject(base: string, ops: unknown[], issues: Issue[], by = 'agent'): void { this.log({ by, what: 'rejected', branch: this.refs().current, base, ops, issues: issues.slice(0, 10) }); }

  /**
   * Records what the checker said, and nothing else may: the verdict is read from its report, never passed in. Every branch whose
   * line of parents holds the revision learns of its last valid one.
   */
  attest(id: string, report: CheckReport): Attestation {
    const outcomes = report.items.map((i) => i.outcome), sound = report.valid && report.items.length > 0 && outcomes.every((o) => o === 'pass' || o === 'skipped');
    const verdict = sound ? 'valid' : outcomes.includes('fail') ? 'invalid' : 'unresolved';
    const out: Attestation = { revision: id, checker: checker(), rules: rulesHash(this.revision(id).recipe), verdict, report: { items: report.items, contacts: report.contacts, ...(report.rules ? { rules: report.rules } : {}), ...(report.seals ? { seals: report.seals } : {}), ...(report.material ? { material: report.material } : {}), subjectHash: report.subjectHash, ms: report.ms }, at: new Date().toISOString() };
    this.change((refs) => {
      const r = this.revision(id);
      writeWhole(join(this.folder, 'reports', `${id}.json`), JSON.stringify(out));
      if (verdict !== 'valid') {
        // Another checker may have passed it once. Then the last valid one is further back.
        for (const b of Object.values(refs.branches)) if (b.lastValid === id) { b.lastValid = null; this.settle(b); }
        return;
      }
      for (const b of Object.values(refs.branches)) {
        const known = b.lastValid && this.has(b.lastValid) ? this.revision(b.lastValid).step : -1;
        if (r.step > known && this.line(b.head).some((x) => x.id === id)) b.lastValid = id;
      }
    });
    this.log({ by: 'checker', what: verdict, branch: this.refs().current, revision: id });
    return out;
  }

  /** From a revision back through its parents, as far as they are kept. */
  private line(from: string, most = Infinity): Revision[] {
    const out: Revision[] = [];
    for (let id: string | null = from; id && out.length < most && this.has(id);) { const r = this.revision(id); out.push(r); id = r.parent; }
    return out;
  }

  private undoable(refs: Refs, b: Branch): number {
    const back = this.line(b.head).length - 1;
    return refs.mode === 'save-only' ? Math.min(back, UNDO_STEPS - b.undone) : back;
  }

  undo(by = 'agent'): Revision {
    const r = this.change((refs, b) => {
      const at = this.revision(b.head);
      if (this.undoable(refs, b) <= 0) throw new StoreError('nothing-to-undo', refs.mode === 'save-only' && at.parent ? `Save-only mode keeps ${UNDO_STEPS} undo steps, and they are used up.` : 'This is the first revision.');
      b.redo.push(b.head);
      b.undone++;
      b.head = at.parent as string;
      this.settle(b);
      return this.revision(b.head);
    });
    this.log({ by, what: 'undo', branch: this.refs().current, revision: r.id });
    return r;
  }

  redo(by = 'agent'): Revision {
    const r = this.change((_, b) => {
      const next = b.redo.pop();
      if (!next) throw new StoreError('nothing-to-redo', 'There is nothing to redo.');
      b.head = next;
      b.undone--;
      this.settle(b);
      return this.revision(next);
    });
    this.log({ by, what: 'redo', branch: this.refs().current, revision: r.id });
    return r;
  }

  /** After the head has moved: its last valid revision is the nearest one behind it. One that an earlier checker passed counts until today's says otherwise. */
  private settle(b: Branch): void { b.lastValid = this.line(b.head).find((r) => this.report(r.id)?.verdict === 'valid')?.id ?? (b.lastValid && this.has(b.lastValid) && this.revision(b.lastValid).step <= this.revision(b.head).step ? b.lastValid : null); }

  /** Goes on from an older revision by adding it again on top, so nothing after it is lost. */
  restore(ref: string, by = 'agent'): Revision {
    const old = this.resolve(ref), made = this.change((_, b) => {
      const r = this.snapshot(this.revision(b.head), old.recipe, [{ op: 'restore', from: old.id }], by);
      Object.assign(b, { head: r.id, redo: [], undone: 0 });
      return r;
    });
    this.log({ by, what: 'restore', branch: this.refs().current, revision: made.id, note: old.id });
    return made;
  }

  branch(name: string, from = 'head', by = 'agent'): Revision {
    if (!BRANCH.test(name) || ['head', 'lastValid'].includes(name)) throw new StoreError('bad-name', `'${name}' is no name for a branch: up to 60 letters, digits, spaces, dots, - and _.`);
    const r = this.resolve(from);
    this.change((refs) => {
      if (Object.hasOwn(refs.branches, name)) throw new StoreError('exists', `There is already a branch '${name}'.`);
      const b: Branch = { head: r.id, lastValid: null, redo: [], undone: 0 };
      this.settle(b);
      refs.branches[name] = b;
      refs.current = name;
    });
    this.log({ by, what: 'branch', branch: name, revision: r.id });
    return r;
  }

  switchTo(name: string, by = 'agent'): Revision {
    const r = this.change((refs) => {
      if (!Object.hasOwn(refs.branches, name)) throw new StoreError('unknown-branch', `There is no branch '${name}'. Branches: ${Object.keys(refs.branches).join(', ')}.`);
      refs.current = name;
      return this.revision(refs.branches[name].head);
    });
    this.log({ by, what: 'switch', branch: name, revision: r.id });
    return r;
  }

  /** Names a revision. Saves are kept for good, in save-only mode too. */
  save(name: string, ref = 'head', by = 'agent'): Revision {
    if (!BRANCH.test(name) || ['head', 'lastValid'].includes(name)) throw new StoreError('bad-name', `'${name}' is no name for a save: up to 60 letters, digits, spaces, dots, - and _.`);
    const r = this.resolve(ref);
    this.change((refs) => {
      if (Object.hasOwn(refs.saves, name)) throw new StoreError('exists', `There is already a save '${name}'. Saves are never overwritten.`);
      refs.saves[name] = r.id;
    });
    this.log({ by, what: 'save', branch: this.refs().current, revision: r.id, note: name });
    return r;
  }

  /** Switching to save-only throws away what that mode does not keep. */
  setMode(mode: Refs['mode'], by = 'agent'): void {
    this.change((refs) => { refs.mode = mode; });
    this.log({ by, what: `mode ${mode}`, branch: this.refs().current });
  }

  /** Keeps saves, last valid revisions, what can be redone, and as many steps behind each head as can still be undone. */
  private prune(refs: Refs): void {
    const keep = new Set(Object.values(refs.saves));
    for (const b of Object.values(refs.branches)) {
      for (const r of this.line(b.head, UNDO_STEPS - b.undone + 1)) keep.add(r.id);
      for (const id of [...b.redo, ...(b.lastValid ? [b.lastValid] : [])]) keep.add(id);
    }
    for (const d of ['objects', 'reports']) for (const f of readdirSync(join(this.folder, d))) if (f.endsWith('.json') && !keep.has(f.slice(0, -5))) rmSync(join(this.folder, d, f), { force: true });
  }

  /** Where a derived file of a recipe lives. It may be missing at any time. */
  get cache(): string { return join(this.folder, 'cache'); }
  cached(recipe: Recipe, kind: string): string { return join(this.cache, `${recipeHash(shapeOnly(recipe))}.${kind}`); }
  /** The frames of a clip on that recipe. */
  film(recipe: Recipe, { label: _, ...clip }: ClipSpec): string { return this.cached(recipe, `${createHash('sha256').update(JSON.stringify(sorted(clip))).digest('hex').slice(0, 12)}.clip`); }
}

/** What differs between two recipes, by part and field. */
export function compareRecipes(a: Recipe, b: Recipe): { added: string[]; removed: string[]; changed: Record<string, Record<string, { from: unknown; to: unknown }>>; settings: Record<string, { from: unknown; to: unknown }> } {
  const same = (x: unknown, y: unknown): boolean => JSON.stringify(sorted(x)) === JSON.stringify(sorted(y));
  const fields = (x: Record<string, unknown>, y: Record<string, unknown>) => Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => !same(x[k], y[k])).map((k) => [k, { from: x[k] ?? null, to: y[k] ?? null }]));
  const names = (r: Recipe): string[] => Object.keys(r.parts), both = names(a).filter((n) => Object.hasOwn(b.parts, n) && !same(a.parts[n], b.parts[n]));
  const { parts: _, needs: _a, ...top } = a, { parts: __, needs: _b, ...other } = b;
  return {
    added: names(b).filter((n) => !Object.hasOwn(a.parts, n)), removed: names(a).filter((n) => !Object.hasOwn(b.parts, n)),
    changed: Object.fromEntries(both.map((n) => [n, fields(a.parts[n], b.parts[n])])), settings: fields(top as Record<string, unknown>, other as Record<string, unknown>),
  };
}
