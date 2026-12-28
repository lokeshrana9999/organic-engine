// The viewer's web server. It listens on this computer only and serves one page per asset, which follows the asset's folder:
// whoever changes it, this process or another, the page hears of it.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import type { AddressInfo } from 'node:net';
import { basename, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addNote, readNotes, resolveNote } from '../engine/notes.ts';
import { MAPS } from '../engine/maps.ts';
import { packOverlay } from '../jobs/packet.ts';
import { failing, type Studio } from '../engine/studio.ts';
import { steps, type Op } from '../engine/edits.ts';
import type { CheckReport, Vec3 } from '../contract/types.ts';
import { coloursOf, readRecipe, type ClipSpec } from '../recipe/index.ts';
import { Project, StoreError, type Revision } from '../store/index.ts';
import { vary, type Values } from '../sliders/index.ts';

const PAGE = fileURLToPath(new URL('./page/', import.meta.url)), THREE = fileURLToPath(new URL('../../node_modules/three/', import.meta.url));
const TYPES: Record<string, string> = { html: 'text/html', css: 'text/css', js: 'text/javascript', ts: 'text/javascript' };
const POLL_MS = 250;

/** What an edit did, in a few words for the list of versions. */
export function inWords(ops: readonly unknown[]): string {
  const say = (x: Op): string => {
    const o = x as { op: string; part: string; to: string; a: string; b: string; path: string; from: string; name: string };
    switch (o.op) {
      case 'create': return 'Started';
      case 'restore': return `Went back to ${o.from}`;
      case 'script': return 'Ran a script';
      case 'sliders': return 'Changed the sliders';
      case 'clips': return 'Changed the clips';
      case 'variation': return `Opened variation ${o.name}`;
      case 'add': return `Added ${o.part}`;
      case 'remove': return `Removed ${o.part}`;
      case 'copy': return `Copied ${o.part} to ${o.to}`;
      case 'rename': return `Renamed ${o.part} to ${o.to}`;
      case 'contact': return `Contact between ${o.a} and ${o.b}`;
      case 'close': return `Closed ${o.a} on ${o.b}`;
      case 'set': { const way = steps(o.path); return way[0] === 'parts' ? `Changed ${way.slice(2).join(' ')} of ${way[1]}` : `Changed ${way.join(' ')}`; }
      default: return o.op;
    }
  };
  const words = [...new Set((ops as Op[]).map(say))].map((w, i) => (i ? w[0].toLowerCase() + w.slice(1) : w));
  return words.length > 3 ? `${words.slice(0, 2).join(', ')} and ${words.length - 2} more` : words.join(', ') || 'No change';
}

export class Viewer {
  private readonly studio: Studio;
  private readonly assets = new Map<string, string>();
  private readonly listeners = new Map<string, Set<ServerResponse>>();
  private readonly marks = new Map<string, string>();
  private readonly server: Server;
  private timer?: NodeJS.Timeout;
  private port = 0;
  /** Meshes of variations waiting to be fetched, by a number of their own. They are never written to disk. */
  private readonly fresh = new Map<string, Uint8Array>();

  constructor(studio: Studio) { this.studio = studio; this.server = createServer((q, r) => { void this.answer(q, r); }); }

  /** Takes the port asked for, or any free one when it is in use. */
  async start(port = 0): Promise<this> {
    const listen = (p: number): Promise<void> => new Promise((ok, no) => { this.server.once('error', no); this.server.listen(p, '127.0.0.1', () => { this.server.off('error', no); ok(); }); });
    try { await listen(port); } catch (error) { if (!port || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error; await listen(0); }
    this.port = (this.server.address() as AddressInfo).port;
    this.server.unref();
    this.timer = setInterval(() => this.look(), POLL_MS).unref();
    return this;
  }

  get origin(): string { return `http://127.0.0.1:${this.port}`; }

  /** The page of an asset. Folders that were never given here cannot be reached through the server. */
  address(folder: string): string {
    const id = createHash('sha256').update(folder).digest('hex').slice(0, 12);
    this.assets.set(id, folder);
    return `${this.origin}/a/${id}`;
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    for (const set of this.listeners.values()) for (const r of set) r.end();
    this.server.closeAllConnections();
    await new Promise((done) => { this.server.close(done); });
  }

  private look(): void {
    for (const [id, set] of this.listeners) {
      if (!set.size) continue;
      const folder = this.assets.get(id)!, mark = ['refs.json', 'log.jsonl', 'reports', 'notes.jsonl', 'variations.json'].map((f) => { try { return statSync(join(folder, f)).mtimeMs; } catch { return 0; } }).join();
      if (this.marks.get(id) === mark) continue;
      this.marks.set(id, mark);
      for (const r of set) r.write('data: changed\n\n');
    }
  }

  private async answer(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const json = (value: unknown, code = 200): void => { r.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); r.end(JSON.stringify(value)); };
    try {
      // Another web page open in the same browser must not be able to talk to this server.
      const host = q.headers.host, own = [`127.0.0.1:${this.port}`, `localhost:${this.port}`];
      if (!host || !own.includes(host) || (q.headers.origin && !own.some((o) => q.headers.origin === `http://${o}`))) { json({ error: 'Not from here.' }, 403); return; }
      if (q.method === 'POST' && !String(q.headers['content-type']).startsWith('application/json')) { json({ error: 'JSON only.' }, 415); return; }
      const url = new URL(q.url ?? '/', this.origin), way = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (way[0] === 'three') { this.file(r, THREE, way[1] === 'addons' ? join('examples/jsm', ...way.slice(2)) : join('build', ...way.slice(1))); return; }
      if (way[0] === 'page') { this.file(r, PAGE, join(...way.slice(1))); return; }
      if (way[0] === 'a' && way.length === 2) { if (this.assets.has(way[1])) this.file(r, PAGE, 'index.html'); else json({ error: 'No such asset is open.' }, 404); return; }
      const folder = way[0] === 'api' && this.assets.get(way[1]);
      if (!folder) { json({ error: 'Nothing here. Ask the agent for the address of an asset.' }, 404); return; }
      if (way[2] === 'events') {
        r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        r.write(': hello\n\n');
        const set = this.listeners.get(way[1]) ?? new Set();
        this.listeners.set(way[1], set.add(r));
        q.on('close', () => set.delete(r));
        return;
      }
      if (way[2] === 'variation' && this.fresh.has(way[3])) {
        r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
        r.end(this.fresh.get(way[3]));
        this.fresh.delete(way[3]);
        return;
      }
      const p = Project.open(folder);
      if (q.method === 'POST') { json(await this.act(p, way[2], await body(q))); return; }
      if (way[2] === 'state') { json(this.state(p)); return; }
      const rev = p.resolve(way[3]);
      if (way[2] === 'revision') { json(await this.revision(p, rev)); return; }
      if (way[2] === 'film') {
        const clip = clipOf(rev, way[4]), at = p.film(rev.recipe, clip);
        if (!existsSync(at)) { const { items } = await this.studio.film(p, rev.recipe, clip); if (!existsSync(at)) throw new Error(items[0].issues[0].message); }
        r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
        r.end(readFileSync(at));
        return;
      }
      if (way[2] === 'export') {
        const got = await this.studio.export(p, rev, way[4] === 'obj' ? 'obj' : 'glb');
        r.writeHead(200, { 'content-type': got.format === 'glb' ? 'model/gltf-binary' : 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${basename(got.file)}"`, 'cache-control': 'no-store' });
        r.end(readFileSync(got.file));
        return;
      }
      if (way[2] === 'faults') { json(await this.studio.faults(p, rev)); return; }
      if (way[2] === 'overlay') {
        const ask = url.searchParams, clip = ask.get('clip'), kind = MAPS.find((k) => k === ask.get('map')), got = await this.studio.map(p, rev, kind, { rest: ask.has('rest'), only: ask.getAll('part'), ...(clip === null ? {} : { at: { clip, time: Number(ask.get('time')) } }) });
        r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
        r.end(packOverlay(got));
        return;
      }
      if (way[2] === 'mesh') { await this.mesh(p, rev, r); return; }
      json({ error: 'Nothing here.' }, 404);
    } catch (error) {
      if (r.headersSent) { r.end(); return; }
      json({ error: error instanceof Error ? error.message : String(error) }, error instanceof StoreError ? 409 : 500);
    }
  }

  private file(r: ServerResponse, root: string, name: string): void {
    const path = join(root, normalize(name));
    if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { r.writeHead(404).end(); return; }
    const kind = path.split('.').at(-1)!, text = readFileSync(path, 'utf8');
    r.writeHead(200, { 'content-type': `${TYPES[kind] ?? 'text/plain'}; charset=utf-8`, 'cache-control': 'no-cache' });
    r.end(kind === 'ts' ? stripTypeScriptTypes(text) : text);
  }

  /** A failed version is never shown by itself: the last one that passed stays on the screen. */
  private state(p: Project): object {
    const s = p.state(), said = s.earlierVerdict ?? s.verdict, failed = said === 'invalid' || said === 'unresolved', last = p.history(20).findLast((e) => ['edit', 'rejected', 'undo', 'redo', 'restore', 'switch'].includes(e.what));
    const shown = failed && s.lastValid ? s.lastValid : s.head, ways = s.head ? waysOf(p, shown!) : [];
    return {
      ...s, shown, ...(ways.length ? { ways } : {}), headFailed: failed, failing: failed ? failing(p.report(s.head)?.report as CheckReport) : [],
      rejected: last?.what === 'rejected' ? last.issues : undefined, notes: readNotes(p.folder),
      variations: this.studio.variations(p).map(({ recipe: _, ...v }) => v),
      versions: p.versions().map(({ ops, ...v }) => ({ ...v, words: inWords(ops) })),
    };
  }

  private async revision(p: Project, r: Revision): Promise<object> {
    const got = Object.keys(r.recipe.parts).length ? await this.studio.build(p, r.recipe) : undefined;
    if (got && 'issues' in got) return { id: r.id, issues: got.issues };
    const recipe = readRecipe(r.recipe).ok, ways = waysOf(p, r.id);
    return { id: r.id, ...(ways.length ? { ways } : {}), step: r.step, verdict: p.verdict(r.id), earlierVerdict: p.earlier(r.id), summary: got?.summary, colours: got && recipe ? coloursOf(recipe, new Map(got.owns)) : {}, empty: !got, sliders: r.recipe.sliders ?? [], clips: (r.recipe.clips ?? []).map(({ drives: _, ...c }) => c) };
  }

  private async mesh(p: Project, rev: Revision, r: ServerResponse): Promise<void> {
    const file = p.cached(rev.recipe, 'mesh');
    if (!existsSync(file)) { const got = await this.studio.build(p, rev.recipe); if ('issues' in got) throw new Error(got.issues[0].message); }
    r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
    r.end(readFileSync(file));
  }

  private offer(bytes: Uint8Array): string {
    const key = randomUUID();
    this.fresh.set(key, bytes);
    if (this.fresh.size > 4) this.fresh.delete(this.fresh.keys().next().value!);
    return key;
  }

  private async act(p: Project, what: string, given: Record<string, unknown>): Promise<unknown> {
    const by = 'person';
    switch (what) {
      case 'undo': return { head: p.undo(by).id };
      case 'redo': return { head: p.redo(by).id };
      case 'restore': return { head: p.restore(String(given.ref), by).id };
      case 'switch': return { head: p.switchTo(String(given.branch), by).id };
      case 'save': return { head: p.save(String(given.name), String(given.ref ?? 'head'), by).id };
      case 'vary': {
        const { recipe } = p.resolve(String(given.revision)), values = numbers(given.values), got = await this.studio.variation(p, recipe, values);
        if ('issues' in got) return { issues: got.issues };
        const key = this.offer(got.mesh!), filled = readRecipe(vary(recipe, values)).ok!;
        return { key, summary: got.summary, colours: coloursOf(filled, new Map(got.owns)) };
      }
      case 'film': {
        const rev = p.resolve(String(given.revision)), got = await this.studio.filmVariation(p, rev.recipe, numbers(given.values), clipOf(rev, String(given.clip)), given.judge === true), bad = got.items.find((i) => i.outcome === 'fail' || i.outcome === 'unresolved');
        if (bad) return { why: bad.issues[0]?.message ?? 'The check did not pass.' };
        return got.film ? { key: this.offer(got.film) } : {};
      }
      case 'judge': return { why: await this.studio.tryVariation(p, p.resolve(String(given.revision)).recipe, numbers(given.values)) ?? null };
      case 'keep': return { name: this.studio.keepVariation(p, String(given.name ?? '').trim(), p.resolve(String(given.revision)), numbers(given.values), by).name };
      case 'section': return this.studio.section(p, p.resolve(String(given.revision)), { point: given.point as Vec3, normal: given.normal as Vec3 }, given.clip === undefined ? undefined : { clip: String(given.clip), time: Number(given.time) });
      case 'note': {
        const text = String(given.text ?? '').trim().slice(0, 2000);
        if (!text) throw new StoreError('empty', 'Write something first.');
        return addNote(p.folder, { revision: p.resolve(String(given.revision)).id, text, ...(given.part ? { part: String(given.part) } : {}), ...(Array.isArray(given.point) ? { point: given.point.map(Number) as unknown as Vec3 } : {}) });
      }
      case 'resolve-note': return { ok: resolveNote(p.folder, String(given.id), 'closed by the person') };
      default: throw new StoreError('unknown', `Nothing is called '${what}'.`);
    }
  }
}

/** The ways through seals that leak, of a revision that has been judged. */
const waysOf = (p: Project, id: string): Vec3[][] => (p.verdict(id) === 'unchecked' ? undefined : p.report(id)?.report.seals)?.flatMap((s) => (s.line ? [s.line] : [])) ?? [];
const clipOf = (r: Revision, id: string): ClipSpec => {
  const clip = r.recipe.clips?.find((c) => c.id === id);
  if (!clip) throw new StoreError('unknown-clip', `There is no clip '${id}'. Clips: ${(r.recipe.clips ?? []).map((c) => c.id).join(', ') || 'none'}.`);
  return clip;
};
const numbers = (x: unknown): Values => Object.fromEntries(Object.entries((x ?? {}) as object).filter(([, v]) => Number.isFinite(v)));

async function body(q: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of q) { text += chunk; if (text.length > 1e6) throw new StoreError('too-long', 'Too much at once.'); }
  return JSON.parse(text || '{}') as Record<string, unknown>;
}
