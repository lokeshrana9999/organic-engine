// The page around the scene: it follows the asset's folder, and lets the person look, compare, cut, undo and leave notes.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { atRest, FAULT_INK, inWords as faultInWords, label, legend, readOverlay, REST_INK, toFault, type Fault, type Overlay } from './maps.ts';
import { boxOf, fit, INKS, LENGTH_INK, paint, pose, readFilm, readPacket, Stage, VIEWS, type Asset, type CutLine, type Film, type Look, type Outline, type Section, type View } from './scene.ts';

interface Version { id: string; step: number; at: string; by: string; words: string; verdict: string; earlierVerdict?: string; place: 'ahead' | 'head' | 'behind'; saves: string[] }
interface Trouble { code: string; message: string; hint?: string }
interface State {
  ways?: [number, number, number][][];
  name: string; branch: string; branches: Record<string, string>; head: string; shown: string; lastValid: string | null; verdict: string; canUndo: number; canRedo: number; warning?: string;
  headFailed: boolean; failing: { check: string; issues: Trouble[] }[]; rejected?: Trouble[]; versions: Version[]; notes: { id: string; text: string; part?: string; resolved?: string }[];
  variations: { name: string; revision: string; values: Record<string, number> }[];
}
interface Slider { id: string; label: string; unit: string; group: string; min: number; max: number; start: number; step: number }
interface Clip { id: string; label: string; seconds: number; loop: boolean }
interface Revision { /** For seals that leak. */ ways?: [number, number, number][][]; sliders?: Slider[]; clips?: Clip[]; id: string; step: number; verdict: string; earlierVerdict?: string; empty: boolean; colours: Record<string, string>; issues?: Trouble[]; summary?: { vertices: number; triangles: number; parts: Record<string, { type: string; vertices: number }> } }
interface Loaded { revision: Revision; asset?: Asset }

const $ = <E extends HTMLElement>(id: string): E => document.getElementById(id) as E;
const api = `/api${location.pathname.replace(/^\/a/, '')}`, capturing = new URLSearchParams(location.search).has('capture');
const get = async <V>(path: string): Promise<V> => { const r = await fetch(`${api}/${path}`), v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const post = async <V>(path: string, value: object = {}): Promise<V> => { const r = await fetch(`${api}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) }), v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const VERDICT: Record<string, string> = { valid: 'Checked and valid', invalid: 'Failed the check', unresolved: 'Check could not decide', unchecked: 'Not checked yet' };
/** A verdict in words. One that an earlier checker gave says so. */
const inWords = ({ verdict, earlierVerdict: was }: { verdict: string; earlierVerdict?: string }): string => (was ? `${VERDICT[was]}, by an earlier checker` : VERDICT[verdict]);

const canvas = $<HTMLCanvasElement>('canvas'), stage = new Stage(canvas);

// ---------------------------------------------------------------- loading

const loaded = new Map<string, Promise<Loaded>>();
/** Versions never change, so each is fetched once; only its verdict may arrive later. */
function load(id: string): Promise<Loaded> {
  const known = loaded.get(id);
  if (known) return known;
  const job = (async (): Promise<Loaded> => {
    const revision = await get<Revision>(`revision/${id}`);
    if (revision.empty || revision.issues) return { revision };
    const r = await fetch(`${api}/mesh/${id}`);
    if (!r.ok) throw new Error((await r.json()).error);
    const asset = readPacket(id, await r.arrayBuffer());
    paint(asset, revision.colours);
    asset.ways = revision.ways;
    return { revision, asset };
  })();
  loaded.set(id, job);
  job.catch(() => loaded.delete(id));
  if (loaded.size > 12) { const [old, was] = loaded.entries().next().value!; loaded.delete(old); void was.then((l) => l.asset?.geometry.dispose(), () => {}); }
  return job;
}

// ---------------------------------------------------------------- pictures for agents

const films = new Map<string, Promise<Film>>();
function loadFilm(id: string, clip: string): Promise<Film> {
  const key = `${id}/${encodeURIComponent(clip)}`, known = films.get(key);
  if (known) return known;
  const job = fetch(`${api}/film/${key}`).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error); return readFilm(await r.arrayBuffer()); });
  films.set(key, job);
  job.catch(() => films.delete(key));
  if (films.size > 4) films.delete(films.keys().next().value!);
  return job;
}

const overlays = new Map<string, Promise<Overlay>>();
/** What is drawn over a version, or over a moment of its clip: a map, the places at rest, or both. */
function loadOverlay(id: string, map?: string, rest = false, moment?: { clip: string; time: number }, only: readonly string[] = []): Promise<Overlay> {
  const key = `${id}?${new URLSearchParams([...(map ? [['map', map], ...only.map((p) => ['part', p])] : []), ...(rest ? [['rest', '1']] : []), ...(moment ? [['clip', moment.clip], ['time', String(moment.time)]] : [])])}`, known = overlays.get(key);
  if (known) return known;
  const job = fetch(`${api}/overlay/${key}`).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error); return readOverlay(await r.arrayBuffer()); });
  overlays.set(key, job);
  job.catch(() => overlays.delete(key));
  if (overlays.size > 16) overlays.delete(overlays.keys().next().value!);
  return job;
}

interface Shot { map?: string; range?: [number, number]; rest?: 'beside' | 'over'; fault?: Fault; /** With a clip: what the plane of `section` cuts at each of `times`. */ cutsAt?: CutLine[][]; /** With `compare`: what it cuts of that version. */ others?: CutLine[]; revision: string; compare?: string; clip?: string; times?: number[]; views: View[]; isolate?: string[]; lines?: boolean; section?: Section; width: number; height: number }
const round = (x: number): string => String(Number(x.toPrecision(5)));
/** Parts of a cut that are named with their lengths, at most. */
const NAMED = 5;
/** What an outline is and how long each line of it is, in words. */
function inLengths({ name, cuts }: Outline): string[] {
  const all = cuts.map((c) => `${c.part}: ${round(c.perimeterMm)} mm ${c.closed ? `around, ${round(c.areaMm2)} mm²` : 'long, open'}`);
  return [name, ...all.slice(0, NAMED), ...(all.length > NAMED ? [`and ${all.length - NAMED} more lines`] : []), ...(all.length ? [] : ['nothing is cut here'])];
}
/** A text in lines that fit. */
function folded(pen: CanvasRenderingContext2D, text: string, wide: number): string[] {
  const out = [''];
  for (const word of text.split(' ')) if (out.at(-1) && pen.measureText(`${out.at(-1)} ${word}`).width > wide) out.push(word); else out[out.length - 1] += `${out.at(-1) ? ' ' : ''}${word}`;
  return out;
}
async function capture(shot: Shot): Promise<{ data: string; renderer: string }> {
  const sides = await Promise.all([...(shot.compare ? [shot.compare] : []), shot.revision].map(load)), aside = shot.rest === 'beside' ? [true, false] : [false], cells = shot.views.flatMap((v) => (shot.clip ? shot.times ?? [0] : [undefined]).flatMap((t, moment) => sides.flatMap((s) => aside.map((resting) => ({ v, s, t, moment, resting })))));
  const film = shot.clip ? await loadFilm(shot.revision, shot.clip) : undefined;
  // What is measured or lay at rest, for every version and moment that is shown.
  const over = await Promise.all(cells.map(({ s, t, resting }) => (s.asset && (shot.map || shot.rest) ? loadOverlay(s.revision.id, resting ? undefined : shot.map, resting || shot.rest === 'over', shot.clip && t !== undefined && !resting ? { clip: shot.clip, time: t } : undefined, shot.isolate) : undefined))), rests = cells.map(({ s }, i) => { const places = over[i]?.rest; return places && atRest(s.asset!, places); });
  // One scale for all, or two pictures side by side could not be compared.
  const maps = over.flatMap((o) => (o?.map ? [o.map] : [])), scale = shot.range ? { from: shot.range[0], to: shot.range[1] } : maps.length ? { from: Math.min(...maps.map((m) => m.from)), to: Math.max(...maps.map((m) => m.to)) } : undefined;
  maps.forEach((m) => Object.assign(m, scale));
  const pairs = !!shot.compare || shot.rest === 'beside' || (!!shot.clip && shot.times?.length === 2), columns = Math.min(cells.length, pairs ? 2 * Math.ceil(Math.sqrt(cells.length / 4)) : Math.ceil(Math.sqrt(cells.length * (shot.width / shot.height) * 0.8))), rows = Math.ceil(cells.length / columns), w = shot.width / columns, h = shot.height / rows;
  // Two versions, or two moments, stand side by side.
  stage.resize(shot.width, shot.height, 1);
  const camera = new T.PerspectiveCamera(30, 1, 0.1, 1e5), sheet = document.createElement('canvas'), pen = sheet.getContext('2d')!;
  const aimed = (v: View, s: Loaded, i: number): Asset | undefined => { const own = cells[i].resting ? rests[i] : sides.at(-1)!.asset ?? s.asset, rest = shot.rest === 'over' ? rests[i] : undefined, ground = own && rest ? { ...own, min: own.min.clone().min(rest.min), max: own.max.clone().max(rest.max) } : own, to = shot.fault && !v.from && ground && !v.name ? toFault(ground, shot.fault) : undefined; if (ground) stage.aim(camera, ground, to ?? v, w / h, shot.isolate); return ground; };
  cells.forEach(({ v, s, t, moment, resting }, i) => {
    if (film && s.asset) pose(s.asset, film, t);
    // Both sides of a comparison are seen from the same place.
    aimed(v, s, i);
    if (resting) { stage.draw(rests[i], { isolate: shot.isolate, lines: shot.lines }, camera, { x: (i % columns) * w, y: Math.floor(i / columns) * h, w, h }); return; }
    stage.draw(s.asset, { map: over[i]?.map, fault: shot.fault, rest: shot.rest === 'over' ? rests[i] : undefined, isolate: shot.isolate, lines: shot.lines, moving: !!film, section: shot.section && { ...shot.section, ...(shot.cutsAt ? { cuts: shot.cutsAt[moment] } : shot.others && s !== sides.at(-1) ? { cuts: shot.others } : {}) } }, camera, { x: (i % columns) * w, y: Math.floor(i / columns) * h, w, h });
  });
  Object.assign(sheet, { width: shot.width, height: shot.height });
  pen.drawImage(canvas, 0, 0);
  pen.font = '600 13px "Segoe UI", system-ui, sans-serif';
  cells.forEach(({ v, s, t, resting }, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * h, text = `${resting ? 'at rest, ' : ''}${v.from ? 'camera' : v.name ?? (shot.fault ? 'at the finding' : 'three-quarter')}${v.focus ? ` on ${v.focus}` : ''}${t === undefined ? '' : `, ${t} s`}${shot.compare ? `, version ${s.revision.step} (${s.revision.id})` : ''}`;
    pen.fillStyle = '#20291d';
    pen.fillText(text, x + 10, y + h - 11);
    pen.strokeStyle = '#c3cabd';
    if (cells.length > 1) pen.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  });
  // Numbers on every picture of a map. The shape stands there as it was drawn, so moments are put back one by one.
  cells.forEach(({ v, s, t }, i) => {
    const map = over[i]?.map;
    if (!map || !s.asset) return;
    if (film) pose(s.asset, film, t);
    aimed(v, s, i);
    const mine = shot.isolate?.length ? s.asset.parts.map((p) => shot.isolate!.includes(p.owner) || shot.isolate!.includes(p.name)) : undefined, own = s.asset;
    label(pen, own, map, camera, { x: (i % columns) * w, y: Math.floor(i / columns) * h, w, h }, mine && ((t) => mine[own.trianglePart[t]]));
  });
  if (maps.length) legend(pen, maps[0], shot.width - 340, 16);
  pen.font = '600 13px "Segoe UI", system-ui, sans-serif';
  const { outlines = [], lengths = [] } = shot.section ?? {};
  // How long each length is stands at its middle, on every picture.
  cells.forEach(({ v, s }, i) => {
    const ground = sides.at(-1)!.asset ?? s.asset, x = (i % columns) * w, y = Math.floor(i / columns) * h;
    if (!ground || !lengths.length) return;
    stage.aim(camera, ground, v, w / h, shot.isolate);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const { from, to, mm } of lengths) { const q = new T.Vector3(...from).add(new T.Vector3(...to)).multiplyScalar(0.5).project(camera), at = [x + ((q.x + 1) / 2) * w + 7, y + ((1 - q.y) / 2) * h - 7] as const, text = `${round(mm)} mm`; pen.lineWidth = 4; pen.strokeStyle = '#ffffff'; pen.strokeText(text, ...at); pen.fillStyle = LENGTH_INK; pen.fillText(text, ...at); }
  });
  // Names and lengths of the outlines, in their colours.
  let line = 24;
  outlines.forEach((o, i) => {
    pen.fillStyle = INKS[Math.min(i, 1)];
    pen.fillRect(12, line - 9, 18, 4);
    for (const text of inLengths(o)) { pen.fillText(text, 38, line); line += 18; }
  });
  if (shot.rest === 'over') { pen.fillStyle = REST_INK; pen.fillRect(12, line - 9, 18, 3); pen.fillText('outline at rest', 38, line); line += 18; }
  const about = shot.fault ? faultInWords(shot.fault, `${sides.at(-1)!.revision.step} (${shot.revision})`).flatMap((l) => folded(pen, l, shot.width - (maps.length ? 400 : 40))) : [];
  if (about.length) { pen.fillStyle = 'rgb(247 248 245 / 0.85)'; pen.fillRect(4, line - 18, Math.max(...about.map((l) => pen.measureText(l).width)) + 18, 18 * about.length + 10); }
  for (const [i, text] of about.entries()) { pen.fillStyle = i ? '#20291d' : FAULT_INK; pen.fillText(text, 12, line); line += 18; }
  const gl = stage.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  return { data: sheet.toDataURL('image/png'), renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) };
}

// ---------------------------------------------------------------- the person's page

function live(): void {
  let state: State, now: Loaded | undefined, other: Loaded | undefined, picked: string | undefined, isolate: string[] = [], section: Section | undefined, /** What the cut makes of the other side of a comparison. */ across: CutLine[] | undefined, waiting = 0, placed = false, dirty = true, comparing = false, pinning = false;
  /** What the sliders have made of the shown version. It lives only on this page until it is saved. */
  let variant: { asset?: Asset; summary?: Revision['summary']; verdict: string } | undefined;
  /** The findings on the version shown, and the one chosen. */
  let found: Fault[] = [], chosen: Fault | undefined;
  const look: Look = {}, controls = new OrbitControls(stage.camera, canvas);
  controls.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.addEventListener('change', () => { dirty = true; });
  stage.camera.position.set(200, -300, 180);

  const size = (): { w: number; h: number } => ({ w: canvas.clientWidth, h: canvas.clientHeight });
  const resize = (): void => { const { w, h } = size(); if (w && h) stage.resize(w, h, Math.min(devicePixelRatio, 2)); dirty = true; };
  new ResizeObserver(resize).observe(canvas);
  const frame = (): void => {
    requestAnimationFrame(frame);
    controls.update();
    advance();
    if (!dirty && !waiting) return;
    dirty = false;
    const { w, h } = size(), mine = variant?.asset ?? now?.asset, full = { ...look, ...(variant || running ? { map: undefined, fault: undefined, rest: undefined } : {}), isolate, section, noise: waiting > 0, moving: !!film };
    if (!w || !h) return;
    if (comparing && other) { stage.draw(other.asset, { ...full, noise: false, map: undefined, fault: undefined, rest: undefined, ...(section ? { section: { ...section, cuts: across } } : {}) }, stage.camera, { x: 0, y: 0, w: w / 2, h }); stage.draw(mine, full, stage.camera, { x: w / 2, y: 0, w: w / 2, h }); }
    else stage.draw(mine, full, stage.camera, { x: 0, y: 0, w, h });
  };
  requestAnimationFrame(frame);

  const aim = (name: string): void => {
    if (!now?.asset) return;
    const { w, h } = size(), { from, to } = fit(boxOf(now.asset, isolate), new T.Vector3(...VIEWS[name]), (comparing ? w / 2 : w) / (h * 0.86));
    stage.camera.position.copy(from);
    controls.target.copy(to);
    controls.maxDistance = 20 * from.distanceTo(to);
    controls.update();
    dirty = true;
  };
  for (const [name, title] of [['three-quarter', 'Angled'], ['front', 'Front'], ['right', 'Side'], ['top', 'Top']]) { const b = document.createElement('button'); b.textContent = title; b.onclick = () => aim(name); $('views').append(b); }

  const say = (text: string): void => { $('message').hidden = !text; $('message').textContent = text; };
  const trouble = (list: Trouble[]): string => list.slice(0, 3).map((i) => i.message).join('\n');
  const attempt = (work: () => Promise<unknown>) => (): void => { work().catch((e: Error) => say(e.message)); };

  /** Shows a version; an older request that finishes late is dropped. */
  let turn = 0;
  async function show(id: string): Promise<void> {
    const mine = ++turn;
    waiting++;
    try {
      const got = await load(id);
      if (mine !== turn) return;
      const changed = now?.revision.id !== got.revision.id, twoMoments = changed && comparing && pairing();
      if (changed) { chosen = undefined; found = []; still(); variant = undefined; values = {}; panel(got.revision.sliders ?? []); reel(got.revision.clips ?? []); }
      now = got;
      if (!placed && got.asset) { placed = true; resize(); aim('three-quarter'); }
      if (twoMoments) $('compare').click();
      isolate = isolate.filter((n) => got.revision.summary && Object.hasOwn(got.revision.summary.parts, n));
      if (section) await cut();
    } finally { waiting--; dirty = true; }
    describe();
    void overlay();
    void findings();
  }

  /** In the list of what to compare with: the same version, at another moment of its clip. */
  const MOMENT = '~moment', pairing = (): boolean => $<HTMLSelectElement>('compare-with').value === MOMENT;
  /** The names of the two sides, also those of their outlines. */
  const names = (): [string, string] => { const at = (t: number): string => `At ${t.toFixed(2)} s`; return pairing() ? [at(second()), at(moment)] : [`Version ${other?.revision.step}`, `Version ${now?.revision.step}`]; };
  const second = (): number => $<HTMLInputElement>('compare-at').valueAsNumber * (clip()?.seconds ?? 0);
  function halves(): void {
    $('halves').hidden = !comparing;
    $('compare-at').hidden = !pairing();
    if (comparing && other) [$('half-a').textContent, $('half-b').textContent] = names();
    const lines = section?.outlines ?? [];
    $('lengths').hidden = !lines.length;
    $('lengths').replaceChildren(...lines.map((o, i) => { const p = document.createElement('p'); p.style.color = INKS[Math.min(i, 1)]; p.textContent = inLengths(o).join('\n'); return p; }));
  }

  function describe(): void {
    const { revision } = now!, said = state.versions.find((v) => v.id === revision.id) ?? revision, { verdict } = said;
    $('name').textContent = document.title = state.name;
    $('verdict').textContent = revision.empty ? 'Nothing built yet' : variant ? `Variation: ${VERDICT[variant.verdict].toLowerCase()}` : inWords(said);
    $('verdict').className = `pill ${variant?.verdict ?? verdict}`;
    const s = variant?.summary ?? revision.summary, kept = state.variations.filter((v) => v.revision === revision.id), saved = $<HTMLSelectElement>('variation');
    saved.hidden = !kept.length;
    saved.replaceChildren(new Option('Saved variations', ''), ...kept.map((v) => new Option(v.name, v.name)));
    $<HTMLButtonElement>('reset').disabled = $<HTMLButtonElement>('keep').disabled = !variant;
    $('facts').textContent = s ? `Version ${revision.step}, ${s.vertices.toLocaleString('en')} vertices, ${s.triangles.toLocaleString('en')} triangles` : `Version ${revision.step}`;
    if (revision.issues) say(trouble(revision.issues));
    else if (state.headFailed && !picked) say(`${state.shown !== state.head ? 'The newest version failed its check, so the last valid one is shown.' : 'This version failed its check.'}\n${trouble(state.failing.flatMap((f) => f.issues))}`);
    else if (state.rejected && !picked) say(`The last change could not be built, so nothing was changed.\n${trouble(state.rejected)}`);
    else say(state.warning ?? '');
    $('parts').replaceChildren(...Object.entries(s?.parts ?? {}).map(([name, p]) => {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('span'), count = document.createElement('small');
      dot.className = 'swatch';
      dot.style.background = revision.colours[`${name}/R0P0`] ?? revision.colours[name] ?? '#999';
      count.textContent = p.type;
      b.append(dot, name, count);
      b.ariaPressed = String(isolate.includes(name));
      b.title = 'Show only this part. Click again to show everything.';
      b.onclick = () => { isolate = isolate.includes(name) ? isolate.filter((n) => n !== name) : [...isolate, name]; dirty = true; describe(); void overlay(); };
      li.append(b);
      return li;
    }));
    const shown = picked ?? state.shown;
    $('versions').replaceChildren(...state.versions.map((v) => {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('span'), words = document.createElement('span'), when = document.createElement('small');
      dot.className = `dot ${v.verdict}`;
      dot.title = inWords(v);
      words.className = 'words';
      words.textContent = v.saves.length ? `${v.saves.join(', ')}: ${v.words}` : v.words;
      when.textContent = v.place === 'head' ? 'newest' : String(v.step);
      if (v.place === 'ahead') li.className = 'ahead';
      b.append(dot, words, when);
      b.title = `${v.words}. ${inWords(v)}. ${new Date(v.at).toLocaleString()}`;
      b.ariaPressed = String(v.id === shown);
      b.onclick = attempt(async () => { picked = v.id === state.shown ? undefined : v.id; await show(v.id); });
      li.append(b);
      if (v.id === picked) { const back = document.createElement('button'); back.className = 'back'; back.textContent = 'Make this the newest version'; back.onclick = attempt(async () => { await post('restore', { ref: v.id }); picked = undefined; }); li.append(back); }
      return li;
    }));
    $<HTMLButtonElement>('undo').disabled = !state.canUndo;
    $<HTMLButtonElement>('redo').disabled = !state.canRedo;
    const names = Object.keys(state.branches), branch = $<HTMLSelectElement>('branch');
    branch.hidden = names.length < 2;
    branch.replaceChildren(...names.map((n) => new Option(n, n, false, n === state.branch)));
    const open = state.notes;
    $('notes-box').hidden = !open.length;
    $('notes').replaceChildren(...open.map((n) => { const li = document.createElement('li'), part = document.createElement('small'); li.textContent = n.text; part.textContent = n.part ? ` on ${n.part}` : ''; li.append(part); if (n.resolved) { li.className = 'done'; li.title = n.resolved; } return li; }));
    const pick = $<HTMLSelectElement>('compare-with'), was = pick.value;
    pick.replaceChildren(...state.versions.filter((v) => v.id !== now!.revision.id).map((v) => new Option(`${v.step}. ${v.saves[0] ?? v.words}`, v.id)), ...(revision.clips?.length ? [new Option('Another moment of the movement', MOMENT)] : []));
    if ([...pick.options].some((o) => o.value === was)) pick.value = was;
    $<HTMLButtonElement>('compare').disabled = !pick.options.length;
    halves();
  }

  // ---- maps, the shape at rest, and what the checker found

  let asking = 0;
  async function overlay(): Promise<void> {
    const mine = ++asking, map = $<HTMLSelectElement>('map').value, rest = $('at-rest').ariaPressed === 'true', c = clip(), asset = now?.asset;
    const scale = $<HTMLCanvasElement>('scale'), clear = (): void => { look.map = look.rest = undefined; scale.hidden = true; dirty = true; };
    if (!asset || (!map && !rest) || variant || running) { clear(); return; }
    try {
      const got = await loadOverlay(now!.revision.id, map || undefined, rest, film && c ? { clip: c.id, time: moment } : undefined, isolate);
      if (mine !== asking) return;
      look.map = got.map;
      look.rest = got.rest && atRest(asset, got.rest);
      scale.hidden = !got.map;
      if (got.map) { const pen = scale.getContext('2d')!, { least, greatest } = got.map; pen.clearRect(0, 0, scale.width, scale.height); pen.setTransform(2, 0, 0, 2, 0, 0); legend(pen, got.map, 14, 8); scale.title = [least, greatest].map((e, i) => e && `${i ? 'Greatest' : 'Least'} ${e.value} at ${e.at.join(', ')} on ${e.address.part}`).join('. '); }
    } catch (e) { if (mine === asking) { clear(); say((e as Error).message); } }
    dirty = true;
  }
  $('map').onchange = () => void overlay();
  $('at-rest').onclick = () => { $('at-rest').ariaPressed = String($('at-rest').ariaPressed !== 'true'); void overlay(); };

  async function findings(): Promise<void> {
    const home = now!, verdict = state.versions.find((v) => v.id === home.revision.id)?.verdict;
    const list = verdict === 'invalid' || verdict === 'unresolved' ? await get<Fault[]>(`faults/${home.revision.id}`).catch(() => []) : [];
    if (now !== home) return;
    found = list;
    chosen = chosen && found.find((f) => f.fault === chosen!.fault);
    listed();
  }
  function listed(): void {
    look.fault = chosen;
    $('found-box').hidden = !found.length;
    $('found').replaceChildren(...found.slice(0, 40).map((f) => {
      const li = document.createElement('li'), b = document.createElement('button'), text = document.createElement('p');
      b.textContent = `${f.fault}. ${f.message}`;
      b.ariaPressed = String(f === chosen);
      b.title = 'Show where it is. Click again to let it go.';
      b.onclick = () => { chosen = chosen === f ? undefined : f; const to = chosen && now?.asset && toFault(now.asset, chosen); if (to) { stage.camera.position.fromArray(to.from); controls.target.fromArray(to.to); controls.update(); } listed(); };
      li.append(b);
      if (f === chosen) { text.textContent = faultInWords(f, `${now!.revision.step} (${now!.revision.id})`).filter((l) => l !== f.message).join('\n'); li.append(text); }
      return li;
    }));
    dirty = true;
  }

  // ---- sliders: only the newest position is worked out, with noise on the shape meanwhile, and the check follows on release

  let values: Record<string, number> = {}, solving = false, wanted = 0, judge = false, good: typeof variant, last = '';
  const why = (id: string, text: string): void => { for (const p of document.querySelectorAll<HTMLElement>('.why')) { p.hidden = p.dataset.id !== id || !text; if (!p.hidden) p.textContent = text; } };

  function panel(sliders: Slider[]): void {
    $('shape').hidden = !sliders.length;
    good = undefined;
    const groups = new Map<string, HTMLFieldSetElement>();
    for (const s of sliders) {
      let box = groups.get(s.group);
      if (!box) { box = document.createElement('fieldset'); const legend = document.createElement('legend'); legend.textContent = s.group; if (s.group !== 'Shape') box.append(legend); groups.set(s.group, box); }
      const row = document.createElement('div'), label = document.createElement('label'), range = document.createElement('input'), number = document.createElement('input'), unit = document.createElement('small'), note = document.createElement('p');
      row.className = 'slider';
      label.textContent = s.label;
      label.htmlFor = `s-${s.id}`;
      Object.assign(range, { type: 'range', id: `s-${s.id}`, min: String(s.min), max: String(s.max), step: s.step ? String(s.step) : 'any', value: String(s.start) });
      Object.assign(number, { type: 'number', min: String(s.min), max: String(s.max), step: 'any', value: String(s.start), ariaLabel: `${s.label}, number` });
      unit.textContent = s.unit;
      Object.assign(note, { className: 'why', hidden: true });
      note.dataset.id = s.id;
      const to = (x: number, done: boolean): void => {
        const v = Math.min(s.max, Math.max(s.min, Number.isFinite(x) ? x : s.start));
        range.value = String(v);
        if (document.activeElement !== number || done) number.value = String(Number(v.toFixed(2)));
        if (values[s.id] !== v) { values = { ...values, [s.id]: v }; last = s.id; wanted++; }
        judge ||= done;
        void solve();
      };
      range.oninput = () => to(range.valueAsNumber, false);
      range.onchange = () => to(range.valueAsNumber, true);
      number.onchange = () => to(number.valueAsNumber, true);
      row.append(label, number, unit, range, note);
      box.append(row);
    }
    $('sliders').replaceChildren(...groups.values());
  }

  async function solve(): Promise<void> {
    if (solving || !now) return;
    solving = true;
    waiting++;
    const home = now;
    try {
      for (let seen = -1; (seen !== wanted || judge) && now === home;) {
        if (seen !== wanted) {
          seen = wanted;
          const unmoved = (home.revision.sliders ?? []).every((s) => (values[s.id] ?? s.start) === s.start);
          if (unmoved) { variant = undefined; recut(); void refilm(); judge = false; why('', ''); continue; }
          const got = await post<{ key?: string; issues?: Trouble[]; summary?: Revision['summary']; colours?: Record<string, string> }>('vary', { revision: home.revision.id, values });
          if (now !== home) return;
          if (got.issues) { if (seen === wanted) { judge = false; variant = good; recut(); why(last, `Not possible here, so the last good shape is shown. ${got.issues[0].message}`); } continue; }
          const bytes = await (await fetch(`${api}/variation/${got.key}`)).arrayBuffer();
          if (now !== home || seen !== wanted) continue;
          const asset = readPacket('variation', bytes);
          paint(asset, got.colours!);
          if (variant?.asset && variant !== good) variant.asset.geometry.dispose();
          film = undefined;
          variant = { asset, summary: got.summary, verdict: 'unchecked' };
          recut();
          why('', '');
          describe();
          continue;
        }
        judge = false;
        // The shape is there; only its verdict is still to come.
        waiting--;
        dirty = true;
        void refilm();
        try {
          const mine = variant, { why: reason } = await post<{ why: string | null }>('judge', { revision: home.revision.id, values });
          if (seen !== wanted || now !== home || !mine || variant !== mine) continue;
          if (reason) { variant = good; recut(); why(last, `Did not pass the check, so the last good shape is shown. ${reason}`); } else { mine.verdict = 'valid'; good = mine; }
          describe();
        } finally { waiting++; }
      }
    } catch (e) { say((e as Error).message); } finally { solving = false; waiting--; dirty = true; if (now) describe(); }
    if (now !== home && judge) void solve();
  }

  // ---- movements: played along the checked frames; after a slider has been let go they are worked out again on the new shape

  let film: Film | undefined, moment = 0, running = false, active = false, before = 0, asked = 0;
  const clip = (): Clip | undefined => now?.revision.clips?.find((c) => c.id === $<HTMLSelectElement>('clip').value), body = (): Asset | undefined => variant?.asset ?? now?.asset;
  const buttons = (): void => { $('play').textContent = active && !film ? 'Preparing' : running ? 'Pause' : 'Play'; $('play').ariaPressed = String(running); $<HTMLButtonElement>('rest').disabled = !active; };
  let mapping = 0;
  const put = (): void => { clearTimeout(mapping); look.map = look.rest = undefined; if (!running) mapping = window.setTimeout(() => void overlay(), 150); const a = body(), c = clip(); if (!a || !film || !c) return; pose(a, film, moment); if (comparing && pairing()) beside(); recut(); $<HTMLInputElement>('when').value = String(moment / c.seconds); dirty = true; };
  /** The same shape at the second moment, on a copy of its places so that both can be drawn. */
  function beside(): void {
    const a = body();
    if (!a || !film || !now) return;
    if (other?.asset?.name !== `${a.name} at another moment` || twin !== a) {
      if (twin) other?.asset?.geometry.dispose();
      const geometry = new T.BufferGeometry();
      for (const [name, x] of Object.entries(a.geometry.attributes)) geometry.setAttribute(name, name === 'color' ? x : (x as T.BufferAttribute).clone());
      geometry.setIndex(a.geometry.getIndex());
      twin = a;
      other = { revision: now.revision, asset: { ...a, name: `${a.name} at another moment`, geometry } };
    }
    pose(other.asset!, film, second());
    halves();
  }
  let twin: Asset | undefined;
  function reel(clips: Clip[]): void { $('playing').hidden = !clips.length; $('clip').hidden = clips.length < 2; $('clip').replaceChildren(...clips.map((c) => new Option(c.label, c.id))); buttons(); }
  function still(): void { asked++; for (const a of [now?.asset, variant?.asset, good?.asset]) if (a) pose(a); film = undefined; active = running = false; moment = 0; recut(); void overlay(); $<HTMLInputElement>('when').value = '0'; dirty = true; buttons(); }
  function advance(): void {
    const t = performance.now() / 1000, c = clip();
    if (running && film && c) { moment += Math.min(0.1, t - before); if (moment >= c.seconds) { if (c.loop) moment %= c.seconds; else { moment = c.seconds; running = false; buttons(); } } put(); }
    before = t;
  }
  async function refilm(): Promise<void> {
    const home = now, c = clip(), mine = ++asked, moved = variant;
    if (!active || !home || !c) return;
    film = undefined;
    buttons();
    try {
      if (!moved) film = await loadFilm(home.revision.id, c.id).then((f) => (mine === asked ? f : film));
      else {
        const got = await post<{ key?: string; why?: string }>('film', { revision: home.revision.id, values, clip: c.id });
        if (mine !== asked) return;
        if (!got.key) { still(); say(`${c.label} cannot play on this variation. ${got.why}`); return; }
        const bytes = await (await fetch(`${api}/variation/${got.key}`)).arrayBuffer();
        if (mine !== asked) return;
        film = readFilm(bytes);
        void post<{ why?: string }>('film', { revision: home.revision.id, values, clip: c.id, judge: true }).then(({ why: no }) => { if (no && mine === asked) { still(); say(`${c.label} did not pass the check on this variation. ${no}`); } });
      }
      put();
    } catch (e) { if (mine === asked) { still(); say((e as Error).message); } }
    buttons();
  }
  const begin = async (): Promise<void> => { if (!active) { active = true; await refilm(); } };
  $('play').onclick = attempt(async () => { if (running) { running = false; recut(); } else { const c = clip(); if (c && moment >= c.seconds) moment = 0; running = true; await begin(); } buttons(); });
  $('when').oninput = attempt(async () => { const c = clip(), at = $<HTMLInputElement>('when').valueAsNumber; running = false; if (c) moment = at * c.seconds; await begin(); put(); buttons(); });
  $('rest').onclick = still;
  $('clip').onchange = attempt(async () => { moment = 0; if (active) await refilm(); });

  const place = (to: Record<string, number>): void => { values = {}; panel(now!.revision.sliders ?? []); for (const [id, v] of Object.entries(to)) { const box = $<HTMLInputElement>(`s-${id}`); if (box) { box.value = String(v); box.dispatchEvent(new Event('change')); } } wanted++; judge = true; void solve(); };
  $('reset').onclick = () => place({});
  $('variation').onchange = () => { const v = state.variations.find((x) => x.name === $<HTMLSelectElement>('variation').value); if (v) place(v.values); };
  $('keep').onclick = () => write('Name this variation', async (name) => { await post('keep', { revision: now!.revision.id, values, name }); });

  /** Asks for some words in a dialog. */
  function write(title: string, then: (text: string) => Promise<unknown>): void {
    const dialog = $<HTMLDialogElement>('ask'), text = $<HTMLTextAreaElement>('ask-text');
    $('ask-title').textContent = title;
    text.value = '';
    dialog.returnValue = 'no';
    dialog.onclose = attempt(async () => { if (dialog.returnValue === 'yes' && text.value.trim()) await then(text.value.trim()); });
    dialog.showModal();
  }

  async function cut(): Promise<void> {
    if (!now?.asset) return;
    const axis = 'xyz'.indexOf($<HTMLSelectElement>('cut-axis').value), at = Number($<HTMLInputElement>('cut-at').value), { min, max } = now.asset, point = min.clone().add(max).multiplyScalar(0.5).toArray();
    // The half nearer to the front is taken away, so the cut face looks at the viewer in the usual views.
    const sign = axis === 1 ? -1 : 1, normal = [0, 0, 0] as [number, number, number], share = axis === 1 ? 1 - at : at;
    normal[axis] = sign;
    point[axis] = min.toArray()[axis] + (max.toArray()[axis] - min.toArray()[axis]) * (0.001 + 0.998 * share);
    section = { point: point as [number, number, number], normal };
    dirty = true;
    await fill();
  }
  /** The face of the cut, for the shape as it is shown: at rest or at a moment of a clip. A variation and a clip that is running have none. */
  async function fill(): Promise<void> {
    const mine = section, c = clip();
    if (!mine || !now?.asset || variant || running) return;
    const at = (revision: string, time?: number): Promise<{ cuts: CutLine[] }> => post('section', { revision, point: mine.point, normal: mine.normal, ...(time !== undefined && film && c ? { clip: c.id, time } : {}) });
    const left = comparing ? other : undefined, both = left && (!pairing() || film), [{ cuts }, that] = await Promise.all([at(now.revision.id, moment), both ? at(left.revision.id, pairing() ? second() : undefined) : undefined]);
    if (section !== mine || variant || running || left !== (comparing ? other : undefined)) return;
    across = that?.cuts;
    const [a, b] = names();
    section = { ...mine, cuts, outlines: that ? [{ name: a, cuts: that.cuts }, { name: b, cuts }] : [{ name: `Version ${now.revision.step}`, cuts }] };
    halves();
    dirty = true;
  }
  let settling = 0;
  /** The shape has moved, so the old face of the cut is taken away at once, and the new one follows when it has come to rest. */
  function recut(): void {
    if (!section) return;
    section = { point: section.point, normal: section.normal };
    across = undefined;
    $('lengths').hidden = true;
    dirty = true;
    clearTimeout(settling);
    settling = window.setTimeout(attempt(fill), 150);
  }
  const toggle = (id: string, to: (on: boolean) => unknown): void => { $(id).onclick = attempt(async () => { const on = $(id).ariaPressed !== 'true'; $(id).ariaPressed = String(on); await to(on); dirty = true; }); };
  toggle('lines', (on) => { look.lines = on; });
  toggle('cut', async (on) => { $('cutting').hidden = !on; section = undefined; if (on) await cut(); else halves(); });
  $('cut-axis').onchange = $('cut-at').oninput = attempt(cut);
  const against = async (): Promise<void> => {
    if (twin) { other?.asset?.geometry.dispose(); twin = other = undefined; }
    if (pairing()) { running = false; await begin(); buttons(); beside(); } else other = await load($<HTMLSelectElement>('compare-with').value);
    describe();
    aim('three-quarter');
    recut();
  };
  $('compare-at').oninput = () => { beside(); recut(); dirty = true; };
  toggle('compare', async (on) => { comparing = on; $('comparing').hidden = !on; other = undefined; if (on) await against(); else { twin = undefined; describe(); aim('three-quarter'); recut(); } });
  $('compare-with').onchange = attempt(against);
  $('export').onclick = attempt(async () => {
    const r = await fetch(`${api}/export/${now!.revision.id}/${$<HTMLSelectElement>('format').value}`);
    if (!r.ok) throw new Error((await r.json()).error);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await r.blob());
    link.download = /filename="(.*)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'export';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  });
  $('undo').onclick = attempt(async () => { picked = undefined; await post('undo'); });
  $('redo').onclick = attempt(async () => { picked = undefined; await post('redo'); });
  $('branch').onchange = attempt(async () => { picked = undefined; await post('switch', { branch: $<HTMLSelectElement>('branch').value }); });

  // A note is pinned to the place that is clicked, or to the plant as a whole.
  toggle('pin', (on) => { pinning = on; canvas.style.cursor = on ? 'crosshair' : ''; });
  canvas.addEventListener('click', (e) => {
    if (!pinning || !now?.asset) return;
    $('pin').click();
    const r = canvas.getBoundingClientRect(), wide = comparing ? r.width / 2 : r.width, ray = new T.Raycaster(), x = (e.clientX - r.left) % wide;
    ray.setFromCamera(new T.Vector2((x / wide) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), stage.camera);
    const hit = ray.intersectObject(new T.Mesh(now.asset.geometry, new T.MeshBasicMaterial()))[0], part = hit && now.asset.parts[now.asset.trianglePart[hit.faceIndex!]].owner;
    write(part ? `Note on ${part}` : 'Note on the whole asset', (text) => post('note', { revision: now!.revision.id, text, part, point: hit?.point.toArray() }));
  });

  let busy = false, again = false;
  async function follow(): Promise<void> {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        state = await get<State>('state');
        if (picked && !state.versions.some((v) => v.id === picked)) picked = undefined;
        await show(picked ?? state.shown);
        // The verdict may arrive after the shape.
        if (now?.asset && now.revision.id === state.shown && now.asset.ways?.length !== state.ways?.length) { now.asset.ways = state.ways; dirty = true; }
      } while (again);
    } catch (e) { say((e as Error).message); } finally { busy = false; }
  }
  const events = new EventSource(`${api}/events`);
  events.onmessage = events.onopen = () => void follow();
  events.onerror = () => { if (state) say('The engine has stopped answering. The page goes on when it is back.'); };
}

if (capturing) { document.body.className = 'capture'; Object.assign(window, { capture }); } else live();
