// The tools agents build with. Every answer is one block of JSON text, with a picture after it where there is one.
// No `structuredContent`: some clients drop pictures when it is there (research/03, section 3.3).
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Vec3 } from '../contract/types.ts';
import { readNotes, resolveNote } from '../engine/notes.ts';
import { MAPS, type MapKind } from '../engine/maps.ts';
import { failing, Studio, type EditRequest } from '../engine/studio.ts';
import type { Op } from '../engine/edits.ts';
import { JobStopped } from '../jobs/pool.ts';
import { compareRecipes, outputFolder, Project, StoreError, type Revision } from '../store/index.ts';
import { writeWhole } from '../store/files.ts';
import { Camera, type Shot } from '../view/capture.ts';
import { inWords, Viewer } from '../view/server.ts';
import { expandParts } from '../recipe/index.ts';
import { describe, INSTRUCTIONS } from './words.ts';

/** Answers longer than this are cut by some clients. */
const LONGEST = 11_000;
/** Clients give up on a call after 60 s at the earliest; slower work goes on and is asked for by its number. */
const WAIT_MS = 45_000;

const vector = z.tuple([z.number(), z.number(), z.number()]);
const asset = z.string().describe('The `asset` path that open_project returned.');
const revision = z.string().default('head').describe("A revision id, a save's or branch's name, 'head' or 'lastValid'.");
const op = z.union([
  z.object({ op: z.literal('add'), part: z.string(), spec: z.looseObject({ type: z.string() }) }),
  z.object({ op: z.literal('set'), path: z.string(), value: z.unknown() }),
  z.object({ op: z.literal('remove'), part: z.string(), withGrowth: z.boolean().optional(), patch: z.string().optional(), curve: z.string().optional() }),
  z.object({ op: z.literal('rename'), part: z.string(), to: z.string(), patch: z.string().optional(), curve: z.string().optional(), point: z.string().optional() }),
  z.object({ op: z.literal('split'), part: z.string(), patch: z.string(), side: z.string().optional(), by: z.enum(['along', 'across']).optional(), at: z.number().gt(0).lt(1), into: z.tuple([z.string(), z.string()]), line: z.string().optional() }),
  z.object({ op: z.literal('copy'), part: z.string(), to: z.string(), set: z.record(z.string(), z.unknown()).optional() }),
  z.object({ op: z.literal('contact'), a: z.string(), b: z.string(), allow: z.boolean().default(true) }),
  z.object({ op: z.literal('close'), a: z.string(), b: z.string(), path: z.string(), from: z.number(), to: z.number(), gap: z.number().positive().max(5000).optional(), depth: z.number().min(0).max(0.015).optional() }),
]);
const editing = {
  asset, baseRevision: z.string().describe('The revision the edit starts from: the current head. The edit is refused if someone else has moved it.'),
  dryRun: z.boolean().default(false).describe('Build and check, but keep nothing.'), check: z.boolean().default(true).describe('Run the checker straight away. Without it the revision stays unchecked until you call validate.'),
  keepInvalid: z.boolean().default(false).describe('Keep new brush strokes that the checker does not pass, instead of refusing them with the amount that fits.'),
  key: z.string().max(80).optional().describe('Any text of your own. A repeated call with the same key is answered and not carried out twice.'),
  seconds: z.number().min(1).max(7200).default(300).describe('A job that takes longer is stopped and counts as failed.'),
};

export interface Shared { studio: Studio; viewer: Promise<Viewer>; camera: Camera; jobs: Map<string, { work: Promise<CallToolResult>; at: { now?: string } }> }
/** Jobs whose answers can still be collected. */
const JOBS = 20;
export const share = (port = 0): Shared => { const studio = new Studio(); return { studio, viewer: new Viewer(studio).start(port), camera: new Camera(), jobs: new Map() }; };
export async function closeAll({ studio, viewer, camera }: Shared): Promise<void> { await Promise.all([studio.close(), camera.close(), viewer.then((v) => v.stop())]); }

const say = (value: unknown, picture?: Buffer, isError = false): CallToolResult => {
  let text = JSON.stringify(value);
  if (text.length > LONGEST) text = `${text.slice(0, LONGEST - 90)}... (cut short: ask for less, such as one part or a smaller limit)`;
  return { content: [{ type: 'text', text }, ...(picture ? [{ type: 'image' as const, data: picture.toString('base64'), mimeType: 'image/png' }] : [])], ...(isError ? { isError } : {}) };
};

export function createServer(shared: Shared, wait = WAIT_MS): McpServer {
  const { studio, viewer, camera, jobs } = shared, server = new McpServer({ name: 'organic-engine', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  /** Turns what goes wrong into an answer an agent can act on, and long work into a job to ask for again. */
  const answer = async (work: (at: { now?: string }) => Promise<CallToolResult>): Promise<CallToolResult> => {
    const at: { now?: string } = {}, safe = work(at).catch((error: unknown) => {
      if (error instanceof StoreError) return say({ error: error.code, message: error.message }, undefined, true);
      if (error instanceof JobStopped) return say({ error: 'stopped', message: `${error.message} It counts as failed. Look at the history: a revision saved before the stop is there as unchecked. Ask for fewer vertices or give more seconds.` }, undefined, true);
      return say({ error: 'internal', message: error instanceof Error ? error.message : String(error) }, undefined, true);
    });
    return collect(safe, randomUUID().slice(0, 8), at);
  };
  const collect = async (work: Promise<CallToolResult>, id: string, at: { now?: string }): Promise<CallToolResult> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((go) => { timer = setTimeout(go, wait, 'late'); }), first = await Promise.race([work, late]);
    clearTimeout(timer);
    // A finished answer stays readable for a while, in case it got lost on the way.
    if (first !== 'late') return first;
    jobs.set(id, { work, at });
    if (jobs.size > JOBS) jobs.delete(jobs.keys().next().value!);
    return say({ status: 'working', job: id, ...(at.now ? { progress: at.now } : {}), next: `This takes longer. Call history with job '${id}' for the result; it waits up to ${Math.round(wait / 1000)} s each time.` });
  };

  server.registerTool('describe', {
    description: 'How to use this engine: the steps, the kinds of part with every field, its range and default, the operations, scripts and checks. Start here.',
    inputSchema: z.object({ topic: z.string().default('start').describe("'start', 'parts', a kind of part such as 'sheet', 'recipe', 'effects', 'networks', 'places', 'openings', 'copies', 'touches', 'operations', 'scripts', 'sliders', 'clips', 'checks' or 'examples'.") }), annotations: { readOnlyHint: true },
  }, ({ topic }) => { const d = describe(topic); return say(d, undefined, typeof d === 'object' && d !== null && 'error' in d); });

  server.registerTool('open_project', {
    description: "Opens an asset, or starts it when it does not exist yet. All of its data goes in OUTPUT_FOLDER/NAME: recipe, meshes, pictures and every version. Returns the asset path for the other tools, the head revision, and the address of the live viewer for the person.",
    inputSchema: z.object({
      outputFolder: z.string().optional().describe('Full path of a folder outside the engine. There is no default: ask the person if they have not said where.'), name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,59}$/).describe('Name of the asset; it gets a subfolder of its own.'),
      create: z.boolean().default(true).describe('False: only open it if it exists.'),
    }),
  }, ({ outputFolder: where, name, create }) => answer(async () => {
    const folder = join(outputFolder(where), name.replace(/[. ]+$/, '')), isNew = !Project.exists(folder);
    if (isNew && !create) throw new StoreError('no-project', `There is no asset '${name}' in ${where}.`);
    const p = isNew ? Project.create(folder, name) : Project.open(folder), { recipe } = p.resolve();
    return say({ asset: p.folder, created: isNew, ...p.state(), kind: recipe.kind, parts: Object.keys(recipe.parts), openNotes: readNotes(p.folder).filter((n) => !n.resolved).length, viewer: (await viewer).address(p.folder) });
  }));

  server.registerTool('inspect', {
    description: 'What a revision holds: its recipe, and per part the vertex count, area and box. Name parts to get only those. With `expand`, each preset named also comes back as the general part it stands for, with all its numbers, ready to be used in its place; `onIt` then lists the places to change on parts that grow on it.',
    inputSchema: z.object({ asset, revision, parts: z.array(z.string()).optional().describe('Only these parts.'), expand: z.boolean().default(false).describe('Also give the parts named in `parts` as general parts.') }), annotations: { readOnlyHint: true },
  }, ({ asset: at, revision: ref, parts, expand }) => answer(async () => {
    const p = Project.open(at), r = p.resolve(ref), { parts: numbers, ...whole } = await studio.summary(p, r), { parts: specs, format: _, ...settings } = r.recipe, { name, branch, head, lastValid } = p.state();
    const unknown = parts?.filter((n) => !Object.hasOwn(specs, n) && !(expand && specs[n.split('/')[0]]?.repeat)) ?? [];
    if (unknown.length) throw new StoreError('unknown-part', `No part ${unknown.join(', ')}. Parts: ${Object.keys(specs).join(', ')}.`);
    const names = parts ?? Object.keys(specs), long = JSON.stringify([specs, numbers]).length > 9000 && !parts;
    if (expand && !parts?.length) throw new StoreError('no-parts', 'Name the parts to expand in `parts`.');
    const { ok: general, issues: unmade, moved = {} } = expand ? expandParts(r.recipe, names) : { ok: undefined, issues: [] };
    if (unmade.length) return say({ error: 'cannot-expand', message: 'This revision has parts that cannot be built.', issues: unmade }, undefined, true);
    return say({
      asset: name, branch, head, lastValid, revision: r.id, step: r.step, validity: p.verdict(r.id), earlierVerdict: p.earlier(r.id), failing: failing(p.report(r.id)?.report as never, 2), settings, whole,
      parts: long ? names.map((n) => `${n}: ${specs[n].type}${specs[n].on ? ` on ${(specs[n].on as { part: string }).part}` : ''}`) : Object.fromEntries(names.map((n) => [n, { spec: specs[n], ...(general ? { general: general[n], ...(moved[n] ? { onIt: moved[n] } : {}) } : {}), numbers: numbers[n] }])),
      ...(long ? { more: 'Name some parts to get their fields and numbers.' } : {}),
    });
  }));

  const edit = async (at: string, request: EditRequest): Promise<CallToolResult> => {
    const p = Project.open(at), got = await studio.apply(p, request);
    if (got.status === 'rejected') return say(got, undefined, true);
    const { parts, ...whole } = got.summary, touched = new Set([...Object.keys(got.changed.changed), ...got.changed.added]);
    return say({ ...got, summary: { ...whole, parts: Object.fromEntries(Object.entries(parts).filter(([n]) => touched.has(n)).slice(0, 12)) }, ...(got.validity === 'valid' || got.validity === 'unchecked' ? {} : { note: 'This revision is kept but not valid. The viewer shows the last valid one. Repair it with another edit, or undo it with checkout.' }) });
  };

  server.registerTool('apply_edit', {
    description: "Changes the asset by a list of operations, all or none, then builds and checks it. Operations: add, set, remove, rename, split, copy, contact, close (see describe 'operations'). An impossible edit is refused with the part, the place and the amount, and changes nothing. The answer lists what changed, how far each part's exact shape moved at most, relief left out, and the checker's verdict. Unmoved parts keep their shape to 1e-6 mm but may get other triangles, because all parts share the vertex count; set detail.edge instead to keep them.",
    inputSchema: z.object({ ...editing, ops: z.array(op).min(1).max(200) }),
  }, ({ asset: at, baseRevision: base, ops, ...rest }) => answer(() => edit(at, { base, ops: ops as Op[], ...rest })));

  server.registerTool('run_script', {
    description: "Changes the asset by a short JavaScript program, for many parts or arithmetic. It can only give back edits, which are built and checked like any other (see describe 'scripts').",
    inputSchema: z.object({ ...editing, code: z.string().min(1).max(100_000) }),
  }, ({ asset: at, baseRevision: base, code, ...rest }) => answer(() => edit(at, { base, script: code, ...rest })));

  const moment = { clip: z.string().optional().describe('At a moment of this clip instead of at rest.'), time: z.number().min(0).max(60).default(0).describe('With `clip`: the moment, in seconds.') };
  server.registerTool('measure', {
    description: 'Numbers from the built mesh. distance: shortest gap between two parts, or two of the `places` of the recipe. thickness: least, middle and greatest wall of a part. walls: the same for a sheet or a hollow part between places across from each other, in rows along the length, with the place of the least. place: middle, surface point, direction and width of a part at a place along it, and its length with what is hidden in its parent. material: how a part with `material` differs from its shape at rest, all of it, in one of the `places` or in a box: longest and shortest stretch and wall as shares of 1, and length, area and volume at rest and now. near: every pair of unjoined pieces closer than `within` mm, the closest first; each sheet of packed-rings and each copy of a row is a piece. A place is `at`, which counts the round ends in as on.at does, or `station`, which counts as stations and effects do. The answer gives both. With `clip` and `time` everything is measured at that moment of a movement.',
    inputSchema: z.object({
      asset, revision, questions: z.array(z.union([
        z.object({ ask: z.literal('distance'), a: z.string(), b: z.string() }), z.object({ ask: z.literal('thickness'), part: z.string() }), z.object({ ask: z.literal('walls'), part: z.string() }),
        z.object({ ask: z.literal('place'), part: z.string(), at: z.number().min(0).max(1).optional(), station: z.number().min(0).max(1).optional(), around: z.number().optional() }), z.object({ ask: z.literal('near'), within: z.number().min(0).max(1000) }),
        z.object({ ask: z.literal('material'), part: z.string(), place: z.string().optional(), box: z.object({ from: vector, to: vector }).optional() }),
      ])).min(1).max(20),
      ...moment,
    }), annotations: { readOnlyHint: true },
  }, ({ asset: at, revision: ref, questions, clip, time }) => answer(async () => {
    const p = Project.open(at), got = await studio.measure(p, p.resolve(ref), questions, clip === undefined ? undefined : { clip, time });
    return 'issues' in got ? say(got, undefined, true) : say({ answers: got.answers.map((a, i) => ({ ...questions[i], ...(a as object) })) });
  }));

  /** Renders, keeps the picture in the asset's folder and answers with both. */
  const picture = async (p: Project, shot: Shot, about: object): Promise<CallToolResult> => {
    const { png, renderer } = await camera.take((await viewer).address(p.folder), shot), folder = join(p.folder, 'pictures'), file = join(folder, `${p.resolve(shot.revision).step}-${shot.revision}-${randomUUID().slice(0, 4)}.png`);
    mkdirSync(folder, { recursive: true });
    writeWhole(file, png);
    return say({ ...about, revision: shot.revision, validity: p.verdict(shot.revision), file, renderer }, png);
  };
  /** The ends of a map in numbers, once or for each moment. */
  const extremes = async (p: Project, r: Revision, kind: MapKind, only: string[] | undefined, moments: ({ clip: string; time: number } | undefined)[]): Promise<object> => {
    const all = await Promise.all(moments.map(async (at) => { const { values: _, from: _f, to: _t, ...map } = (await studio.map(p, r, kind, { at, only })).map!; return { ...(at ? { time: at.time } : {}), ...map }; }));
    return all.length === 1 ? all[0] : all;
  };
  const pixels = { width: z.number().int().min(200).max(2000).default(1092), height: z.number().int().min(200).max(2000).default(1092) };

  server.registerTool('section', {
    description: 'Cuts the asset with a plane and lists the outlines: part, perimeter, area, closed or not. Give a part and a place to cut across it there, or a point and a normal. The half the normal points to is taken away in the picture, and the outlines are drawn over it with their lengths. `compare` cuts another revision with the same plane and lays its outline over the first; `clip` with `time`, and `otherTime`, do that for moments of a movement. `lengths` measures between pairs of places and draws them too.',
    inputSchema: z.object({ asset, revision, part: z.string().optional(), at: z.number().min(0).max(1).optional().describe('Along the part, round ends counted in. 0.5 when left out.'), station: z.number().min(0).max(1).optional().describe('Instead of `at`: counted as stations and effects count.'), point: vector.optional(), normal: vector.optional(), picture: z.boolean().default(false),
      compare: z.string().optional().describe('Another revision, cut by the same plane.'), ...moment, otherTime: z.number().min(0).max(60).optional().describe('With `clip`: a second moment to lay over the first.'),
      lengths: z.array(z.tuple([vector, vector])).max(12).default([]).describe('Pairs of places in mm; the straight way between each is measured.'), ...pixels }), annotations: { readOnlyHint: true },
  }, ({ asset: at, revision: ref, part, at: place, station, point, normal, picture: wanted, compare, clip, time, otherTime, lengths, width, height }) => answer(async () => {
    if (compare && otherTime !== undefined) throw new StoreError('not-both', 'Give either `compare` or `otherTime`.');
    if (otherTime !== undefined && !clip) throw new StoreError('no-clip', '`otherTime` is a moment of a clip: give `clip` too.');
    if (!part && !(point && normal && normal.some((x) => x))) throw new StoreError('no-plane', 'Give either `part` (and `at`), or `point` and a `normal` that is not zero.');
    const p = Project.open(at), r = p.resolve(ref), when = clip === undefined ? undefined : { clip, time }, got = await studio.section(p, r, part ? { part, ...(station === undefined ? { at: place ?? 0.5 } : { station }) } : { point: point as Vec3, normal: normal as Vec3 }, when);
    if (!('cuts' in got)) return say(got, undefined, true);
    // The second is cut where the first is, wherever its own part lies by now.
    const q = compare === undefined ? undefined : p.resolve(compare), plane = { point: got.point, normal: got.normal }, that = q ? await studio.section(p, q, plane) : otherTime === undefined ? undefined : await studio.section(p, r, plane, { clip: clip!, time: otherTime });
    if (that && !('cuts' in that)) return say(that, undefined, true);
    const listed = (cuts: typeof got.cuts): object => ({ cuts: cuts.slice(0, 40).map(({ points: _, ...c }) => c), ...(cuts.length > 40 ? { more: cuts.length - 40 } : {}) }), ways = lengths.map(([from, to]) => ({ from, to, mm: Math.hypot(...from.map((x, i) => x - to[i])) }));
    const about = { ...('place' in got && got.place ? { place: got.place } : {}), point: got.point, normal: got.normal, ...listed(got.cuts), ...(that ? { other: { ...(q ? { revision: q.id } : { time: otherTime }), ...listed(that.cuts) } } : {}), ...(ways.length ? { lengths: ways } : {}) };
    if (!wanted) return say(about);
    // Seen from the side that was taken away, a little from above.
    const { min, max } = await studio.summary(p, r), far = 2.2 * Math.hypot(...max.map((x, i) => x - min[i])), from = got.point.map((x, i) => x + far * (got.normal[i] + (i === 2 && Math.abs(got.normal[2]) < 0.9 ? 0.35 : 0)));
    const nameOf = (x: { step: number; id: string }, t?: number): string => (t === undefined ? `version ${x.step} (${x.id})` : `at ${t} s`);
    return picture(p, { revision: r.id, ...(clip ? { clip, times: [time] } : {}), views: [{ from, to: [...got.point] }], section: { point: got.point, normal: got.normal, cuts: got.cuts, outlines: [...(that ? [{ name: nameOf(q ?? r, otherTime), cuts: that.cuts }] : []), { name: nameOf(r, when?.time), cuts: got.cuts }], lengths: ways }, width, height }, about);
  }));

  server.registerTool('render', {
    description: "Pictures of a revision, all on one sheet, from the same scene the person sees in the viewer. Views: front, back, left, right, top, bottom, three-quarter, each with an optional `focus` part to fill the frame, or your own camera with from and to in mm. `compare` shows another revision to the left of it, from the same place; two `times` of a `clip` stand side by side in the same way. `map` colours it by a measure, `fault` shows a finding of the checker where it is, `rest` adds the shape at rest. With `cut` the outlines of both are drawn over each, with their lengths.",
    inputSchema: z.object({
      asset, revision, compare: z.string().optional().describe('Another revision.'),
      views: z.array(z.object({ name: z.enum(['front', 'back', 'left', 'right', 'top', 'bottom', 'three-quarter']).optional(), focus: z.string().optional(), from: vector.optional(), to: vector.optional() })).min(1).max(9).optional().describe('Default: three-quarter, front, right and top, or with `fault` one view of the finding.'),
      clip: z.string().optional().describe('Show moments of this clip.'), times: z.array(z.number().min(0).max(60)).min(1).max(12).default([0]).describe('With `clip`: the moments in seconds; every view is shown at each.'),
      isolate: z.array(z.string()).optional().describe('Show only these parts.'), lines: z.boolean().default(false).describe('Draw the mesh lines.'),
      map: z.enum(MAPS).optional().describe("Numbers as colours, with lines of equal value and their numbers: 'contact' (up to 0.1 mm from what it rests on), 'gap' (to the nearest other surface), 'thickness' (through to the other side), 'strain' (longer or shorter than at rest)."),
      range: z.tuple([z.number(), z.number()]).refine(([a, b]) => a < b, 'The first has to be the smaller.').optional().describe('With `map`: the values at both ends of the scale, mm, or a ratio for strain. Default: the least and the greatest; with `isolate` those of these parts.'),
      fault: z.number().int().min(1).optional().describe('The number of a finding, as `validate` lists them: marks its triangles and flies to them, unless a view says where to look from.'), rest: z.enum(['beside', 'over']).optional().describe('Also show the shape at rest: in a picture of its own beside each, or as an outline over it.'), cut: z.object({ point: vector, normal: vector }).optional().describe('Take away the half the normal points to.'), ...pixels,
    }), annotations: { readOnlyHint: true },
  }, ({ asset: at, revision: ref, compare, views: given, clip, times, isolate, lines, cut, map, range, fault, rest, width, height }) => answer(async () => {
    // A finding is looked at from where it shows best, and from all round only when that is asked for.
    const views = given ?? (fault ? [{}] : [{ name: 'three-quarter' }, { name: 'front' }, { name: 'right' }, { name: 'top' }]) as NonNullable<typeof given>;
    const p = Project.open(at), r = p.resolve(ref), names = Object.keys(r.recipe.parts), wrong = [...(isolate ?? []), ...views.flatMap((v) => v.focus ?? [])].filter((n) => !names.includes(n.split('/')[0]));
    if (!names.length) throw new StoreError('nothing-to-show', 'This revision has no parts yet.');
    if (wrong.length) throw new StoreError('unknown-part', `No part ${wrong.join(', ')}. Parts: ${names.join(', ')}.`);
    if (clip && !r.recipe.clips?.some((c) => c.id === clip)) throw new StoreError('unknown-clip', `There is no clip '${clip}'. Clips: ${(r.recipe.clips ?? []).map((c) => c.id).join(', ') || 'none'}.`);
    if (clip && compare) throw new StoreError('not-both', 'Give either `clip` or `compare`.');
    if (rest === 'beside' && compare) throw new StoreError('not-both', 'Give either `compare` or `rest: beside`.');
    const faults = fault ? await studio.faults(p, r) : [], shown = faults.find((f) => f.fault === fault);
    if (fault && !shown) throw new StoreError('unknown-fault', faults.length ? `There is no finding ${fault}: this revision has ${faults.length}.` : 'The checker found nothing on this revision, or has not looked yet: run validate.');
    if (views.length * (clip ? times.length : 1) * (rest === 'beside' ? 2 : 1) > 16) throw new StoreError('too-many', 'At most 16 pictures on a sheet: fewer views or fewer times.');
    const got = cut && !clip ? await studio.section(p, r, cut) : undefined, q = compare ? p.resolve(compare) : undefined, that = cut && q ? await studio.section(p, q, cut) : undefined, cutsAt = cut && clip ? await Promise.all(times.map(async (time) => { const s = await studio.section(p, r, cut, { clip, time: Math.min(time, r.recipe.clips!.find((c) => c.id === clip)!.seconds) }); return 'cuts' in s ? s.cuts : []; })) : undefined;
    const first = got && 'cuts' in got ? got.cuts : [], second = that && 'cuts' in that ? that.cuts : undefined;
    const outlines = second ? [{ name: `version ${q!.step} (${q!.id})`, cuts: second }, { name: `version ${r.step} (${r.id})`, cuts: first }] : cutsAt?.length === 2 ? cutsAt.map((cuts, i) => ({ name: `at ${times[i]} s`, cuts })) : undefined;
    return picture(p, { revision: r.id, ...(q ? { compare: q.id } : {}), ...(second ? { others: second } : {}), ...(clip ? { clip, times } : {}), views, isolate, lines, ...(cut ? { section: { ...cut, cuts: first, ...(outlines ? { outlines } : {}) }, ...(cutsAt ? { cutsAt } : {}) } : {}), map, range, rest, ...(shown ? { fault: shown } : {}), width, height }, { ...(shown ? { fault: { ...shown, triangles: shown.triangles?.length } } : {}), ...(map ? { map: await extremes(p, r, map, isolate, clip ? times.map((time) => ({ clip, time })) : [undefined]) } : {}) });
  }));

  const rows = z.array(z.tuple([z.number(), z.number()])).min(2).max(20), moments = z.array(z.tuple([z.number(), z.number()])).min(2).max(60);
  server.registerTool('clips', {
    description: "Movements the person can play in the viewer, such as a lid opening or a ribbon that unrolls. A clip moves any number of recipe values over time. publish works out every frame, has the checker certify each one and the whole way from each to the next, and then makes a revision; a revision with clips is valid only if they hold. test does the same and keeps nothing. With about 8 frames a second a large object can take half a minute per frame, so give `seconds` enough. See describe 'clips'.",
    inputSchema: z.object({
      asset, action: z.enum(['publish', 'test', 'remove', 'list']), baseRevision: z.string().optional().describe('For publish, test and remove: the current head.'),
      clips: z.array(z.object({
        id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/), label: z.string().min(1).max(40), seconds: z.number().positive().max(60), loop: z.boolean().default(false).describe('Every value must end where it starts.'),
        motion: z.enum(['straight', 'curve']).optional().describe('How every vertex goes from frame to frame. A curve runs smoothly through the frames, straight is the default.'),
        exact: z.boolean().optional().describe('Parts that grow together follow the recipe to the letter instead of bones. Left out: when a rule, touch or seal names one of them.'),
        drives: z.array(z.union([z.strictObject({ path: z.string(), to: moments }), z.strictObject({ path: z.string(), times: moments }), z.strictObject({ path: z.string(), plus: moments })])).min(1).max(400),
      })).max(20).default([]), ids: z.array(z.string()).default([]).describe('For remove.'), seconds: editing.seconds,
    }),
  }, ({ asset: where, action, baseRevision: base, clips, ids, seconds }) => answer(async () => {
    const p = Project.open(where), head = p.resolve(), have = head.recipe.clips ?? [];
    if (action === 'list') return say({ revision: head.id, clips: have });
    if (!base) throw new StoreError('no-base', `${action} needs baseRevision.`);
    if (action === 'remove') {
      const gone = ids.filter((id) => !have.some((c) => c.id === id));
      if (gone.length || !ids.length) throw new StoreError('unknown-clip', `No clip ${gone.join(', ') || 'named'}. Clips: ${have.map((c) => c.id).join(', ') || 'none'}.`);
      const made = p.commit(base, { ...head.recipe, clips: have.filter((c) => !ids.includes(c.id)) }, [{ op: 'clips', remove: ids }]);
      return say({ revision: made.id, validity: await studio.check(p, made), clips: made.recipe.clips!.map((c) => c.id) });
    }
    if (!clips.length) throw new StoreError('no-clips', 'Give at least one clip.');
    const got = await studio.publishClips(p, base, clips, { dryRun: action === 'test', seconds });
    return say(got, undefined, got.status === 'rejected');
  }));

  server.registerTool('sliders', {
    description: "Controls for the person in the viewer, the only shape controls they get. Each slider drives any number of recipe values. publish tries the design, both ends of every new slider and six mixes of all, narrows only what fails, and then makes a revision. With n sliders that is about 7 + 2n builds with a check each, a few at a time, so an asset that takes a minute to build and check needs some ten minutes. test does the same and keeps nothing. variations lists what the person saved; open puts one on a branch of its own. See describe 'sliders'.",
    inputSchema: z.object({
      asset, action: z.enum(['publish', 'test', 'remove', 'list', 'save', 'variations', 'open']), baseRevision: z.string().optional().describe('For publish, test and remove: the current head.'),
      sliders: z.array(z.object({
        id: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/), label: z.string().min(1).max(40).describe('Plain words the person understands.'), unit: z.string().max(12).default(''), group: z.string().max(40).default('Shape'),
        min: z.number(), max: z.number(), start: z.number().describe('Position at which the design is unchanged.'), step: z.number().min(0).default(0),
        drives: z.array(z.union([z.strictObject({ path: z.string(), to: rows }), z.strictObject({ path: z.string(), times: rows }), z.strictObject({ path: z.string(), plus: rows })])).min(1).max(200),
      })).max(100).default([]),
      ids: z.array(z.string()).default([]).describe('For remove.'), name: z.string().optional().describe('For save and open.'), values: z.record(z.string(), z.number()).default({}).describe('For save: position of each slider by id.'), seconds: editing.seconds,
    }),
  }, ({ asset: where, action, baseRevision: base, sliders, ids, name, values, seconds }) => answer(async (at) => {
    const p = Project.open(where), head = p.resolve(), have = head.recipe.sliders ?? [], from = (): string => { if (!base) throw new StoreError('no-base', `${action} needs baseRevision.`); return base; };
    switch (action) {
      case 'list': return say({ revision: head.id, sliders: have });
      case 'variations': return say({ variations: studio.variations(p).map(({ recipe: _, ...v }) => v) });
      case 'save': return say({ saved: studio.keepVariation(p, name ?? '', head, values, 'agent').name });
      case 'open': {
        const v = studio.variations(p).find((x) => x.name === name);
        if (!v) throw new StoreError('unknown-variation', `There is no variation '${name}'. Variations: ${studio.variations(p).map((x) => x.name).join(', ') || 'none'}.`);
        // The sliders were tested on the design, and here they would start somewhere else.
        const { sliders: _, ...recipe } = v.recipe, start = p.has(v.revision) ? v.revision : head.id, branch = v.name.replace(/[^A-Za-z0-9 _.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '') || 'variation';
        p.branch(branch, start);
        const made = p.commit(start, recipe, [{ op: 'variation', name: v.name }]);
        return say({ opened: v.name, branch, revision: made.id, validity: await studio.check(p, made), values: v.values });
      }
      case 'remove': {
        const gone = ids.filter((id) => !have.some((s) => s.id === id));
        if (gone.length || !ids.length) throw new StoreError('unknown-slider', `No slider ${gone.join(', ') || 'named'}. Sliders: ${have.map((s) => s.id).join(', ') || 'none'}.`);
        const made = p.commit(from(), { ...head.recipe, sliders: have.filter((s) => !ids.includes(s.id)) }, [{ op: 'sliders', remove: ids }]);
        return say({ revision: made.id, validity: await studio.check(p, made), sliders: made.recipe.sliders!.map((s) => s.id) });
      }
      default: {
        if (!sliders.length) throw new StoreError('no-sliders', 'Give at least one slider.');
        const got = await studio.publish(p, from(), sliders, { dryRun: action === 'test', seconds, progress: (done, of) => { at.now = `${done} of about ${of} variations tried`; } });
        return say({ ...got, sliders: got.sliders.map(({ id, min, max, start }) => ({ id, min, max, start })) }, undefined, got.status === 'rejected');
      }
    }
  }));

  server.registerTool('validate', {
    description: 'Has the separate checker judge a revision, or gives its earlier verdict. Only this verdict makes a revision valid. Failures name the parts, the place, the amount found and the limit, and `faults` numbers every finding and says where its first triangle lies; render shows one with `fault`.',
    inputSchema: z.object({ asset, revision, seconds: editing.seconds }),
  }, ({ asset: at, revision: ref, seconds }) => answer(async () => {
    const p = Project.open(at), r = p.resolve(ref);
    if (!Object.keys(r.recipe.parts).length) throw new StoreError('nothing-to-check', 'This revision has no parts yet.');
    const validity = await studio.check(p, r, seconds * 1000), { report } = p.report(r.id)!;
    return say({ revision: r.id, validity, checks: Object.fromEntries(report.items.map((i) => [i.name, { outcome: i.outcome, ...i.measured }])), failing: failing(report), ...(validity === 'valid' ? {} : { faults: (await studio.faults(p, r)).slice(0, 20).map(({ fault, check, code, first }) => ({ fault, check, code, ...(first ? { first } : {}) })) }), resting: report.contacts.filter((c) => c.state !== 'apart').slice(0, 20), ...(report.rules ? { rules: report.rules } : {}), ...(report.seals ? { seals: report.seals } : {}), ...(report.material ? { material: report.material } : {}), subjectHash: report.subjectHash });
  }));

  server.registerTool('export', {
    description: "Writes a valid revision as a file that other programs open, into the `exports` folder of the asset, and gives its path. glb: metres, +Y up, one node for each part, with normals and colours, for viewers, game engines and 3D tools. obj: millimetres, +Z up, for programs that measure. A revision that is not valid, or whose verdict no longer counts, is refused unless `draft` is true; then the file says so in its name and inside. The answer lists what the file lacks.",
    inputSchema: z.object({ asset, revision, format: z.enum(['glb', 'obj']).default('glb'), draft: z.boolean().default(false).describe('Also write a revision that is not valid.'), name: z.string().min(1).max(60).optional().describe('Start of the file name. Default: the name of the asset.'), seconds: editing.seconds }),
  }, ({ asset: at, revision: ref, format, draft, name, seconds }) => answer(async () => { const p = Project.open(at); return say(await studio.export(p, p.resolve(ref), format, { draft, name, seconds })); }));

  server.registerTool('history', {
    description: 'The versions of the asset and what was tried, newest first. With `from` and `to`, what differs between two revisions. With `job`, the result of work that took longer than one call.',
    inputSchema: z.object({ asset: asset.optional(), limit: z.number().int().min(1).max(200).default(20), from: z.string().optional(), to: z.string().optional(), job: z.string().optional() }), annotations: { readOnlyHint: true },
  }, ({ asset: at, limit, from, to, job }) => {
    if (job) { const work = jobs.get(job); return work ? collect(work.work, job, work.at) : say({ error: 'unknown-job', message: `There is no job '${job}': its result was already given, or the engine has restarted. Look at the history of the asset.` }, undefined, true); }
    return answer(async () => {
      if (!at) throw new StoreError('no-asset', 'Give the `asset` path, or a `job`.');
      const p = Project.open(at);
      if (from) { const a = p.resolve(from), b = p.resolve(to ?? 'head'); return say({ from: a.id, to: b.id, ...compareRecipes(a.recipe, b.recipe) }); }
      return say({ ...p.state(), versions: p.versions(limit).map(({ ops, saves, ...v }) => ({ ...v, did: inWords(ops), ...(saves.length ? { saves } : {}) })), tried: p.history(limit).filter((e) => e.what === 'rejected').map((e) => ({ at: e.at, base: e.base, issues: e.issues?.slice(0, 2).map(({ witnesses: _, hint: __, ...i }) => i) })) });
    });
  });

  server.registerTool('checkout', {
    description: 'Moves between versions. undo, redo; restore: go on from an older revision, added again on top so nothing is lost; branch: start a new line of work; switch: go to another branch; save: name a revision so it is kept for good; mode: keep the full history, or only saves and the last 20 undo steps (the rest is deleted).',
    inputSchema: z.object({ asset, action: z.enum(['undo', 'redo', 'restore', 'branch', 'switch', 'save', 'mode']), revision: z.string().optional().describe('For restore, branch and save. Default: head.'), name: z.string().optional().describe('For branch, switch and save.'), mode: z.enum(['full', 'save-only']).optional() }),
  }, ({ asset: at, action, revision: ref, name, mode }) => answer(async () => {
    const p = Project.open(at), named = (): string => { if (!name) throw new StoreError('no-name', `${action} needs a name.`); return name; };
    if (action === 'undo') p.undo();
    else if (action === 'redo') p.redo();
    else if (action === 'restore') { if (!ref) throw new StoreError('no-revision', 'Say which revision to restore.'); const made = p.restore(ref); await studio.check(p, made); }
    else if (action === 'branch') p.branch(named(), ref);
    else if (action === 'switch') p.switchTo(named());
    else if (action === 'save') p.save(named(), ref);
    else if (mode) p.setMode(mode); else throw new StoreError('no-mode', "Say which mode: 'full' or 'save-only'.");
    return say({ done: action, ...p.state() });
  }));

  server.registerTool('human_notes', {
    description: 'Notes the person has pinned to the asset in the viewer, with the part and place. Give `resolve` with an id and an answer when you have dealt with one.',
    inputSchema: z.object({ asset, resolve: z.string().optional(), answer: z.string().max(500).default('done'), all: z.boolean().default(false).describe('Also those already dealt with.') }),
  }, ({ asset: at, resolve, answer: text, all }) => answer(async () => {
    const p = Project.open(at);
    if (resolve && !resolveNote(p.folder, resolve, text)) throw new StoreError('unknown-note', `There is no note '${resolve}'.`);
    return say({ notes: readNotes(p.folder).filter((n) => all || !n.resolved) });
  }));

  return server;
}
