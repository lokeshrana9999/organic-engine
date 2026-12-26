// The page around the scene: it follows the asset's folder, and lets the person look, compare, cut, undo and leave notes.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { boxOf, fit, paint, readPacket, Stage, VIEWS, type Asset, type CutLine, type Look, type Section, type View } from './scene.ts';

interface Version { id: string; step: number; at: string; by: string; words: string; verdict: string; place: 'ahead' | 'head' | 'behind'; saves: string[] }
interface Trouble { code: string; message: string; hint?: string }
interface State {
  name: string; branch: string; branches: Record<string, string>; head: string; shown: string; lastValid: string | null; verdict: string; canUndo: number; canRedo: number; warning?: string;
  headFailed: boolean; failing: { check: string; issues: Trouble[] }[]; rejected?: Trouble[]; versions: Version[]; notes: { id: string; text: string; part?: string; resolved?: string }[];
}
interface Revision { id: string; step: number; verdict: string; empty: boolean; colours: Record<string, string>; issues?: Trouble[]; summary?: { vertices: number; triangles: number; parts: Record<string, { type: string; vertices: number }> } }
interface Loaded { revision: Revision; asset?: Asset }

const $ = <E extends HTMLElement>(id: string): E => document.getElementById(id) as E;
const api = `/api${location.pathname.replace(/^\/a/, '')}`, capturing = new URLSearchParams(location.search).has('capture');
const get = async <V>(path: string): Promise<V> => { const r = await fetch(`${api}/${path}`), v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const post = async <V>(path: string, value: object = {}): Promise<V> => { const r = await fetch(`${api}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) }), v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const VERDICT: Record<string, string> = { valid: 'Checked and valid', invalid: 'Failed the check', unresolved: 'Check could not decide', unchecked: 'Not checked yet' };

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
    return { revision, asset };
  })();
  loaded.set(id, job);
  job.catch(() => loaded.delete(id));
  if (loaded.size > 12) { const [old, was] = loaded.entries().next().value!; loaded.delete(old); void was.then((l) => l.asset?.geometry.dispose(), () => {}); }
  return job;
}

// ---------------------------------------------------------------- pictures for agents

interface Shot { revision: string; compare?: string; views: View[]; isolate?: string[]; lines?: boolean; section?: Section; width: number; height: number }
async function capture(shot: Shot): Promise<{ data: string; renderer: string }> {
  const sides = await Promise.all([...(shot.compare ? [shot.compare] : []), shot.revision].map(load)), cells = shot.views.flatMap((v) => sides.map((s) => ({ v, s })));
  const columns = shot.compare ? 2 * Math.ceil(Math.sqrt(shot.views.length / 2)) : Math.ceil(Math.sqrt(cells.length * (shot.width / shot.height) * 0.8)), rows = Math.ceil(cells.length / columns), w = shot.width / columns, h = shot.height / rows;
  stage.resize(shot.width, shot.height, 1);
  const camera = new T.PerspectiveCamera(30, 1, 0.1, 1e5), sheet = document.createElement('canvas'), pen = sheet.getContext('2d')!;
  cells.forEach(({ v, s }, i) => {
    // Both sides of a comparison are seen from the same place.
    const ground = sides.at(-1)!.asset ?? s.asset;
    if (ground) stage.aim(camera, ground, v, w / h, shot.isolate);
    stage.draw(s.asset, { isolate: shot.isolate, lines: shot.lines, section: shot.section }, camera, { x: (i % columns) * w, y: Math.floor(i / columns) * h, w, h });
  });
  Object.assign(sheet, { width: shot.width, height: shot.height });
  pen.drawImage(canvas, 0, 0);
  pen.font = '600 13px "Segoe UI", system-ui, sans-serif';
  cells.forEach(({ v, s }, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * h, text = `${v.from ? 'camera' : v.name ?? 'three-quarter'}${v.focus ? ` on ${v.focus}` : ''}${shot.compare ? `, version ${s.revision.step} (${s.revision.id})` : ''}`;
    pen.fillStyle = '#20291d';
    pen.fillText(text, x + 10, y + h - 11);
    pen.strokeStyle = '#c3cabd';
    if (cells.length > 1) pen.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  });
  const gl = stage.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  return { data: sheet.toDataURL('image/png'), renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) };
}

// ---------------------------------------------------------------- the person's page

function live(): void {
  let state: State, now: Loaded | undefined, other: Loaded | undefined, picked: string | undefined, isolate: string[] = [], section: Section | undefined, waiting = 0, placed = false, dirty = true, comparing = false, pinning = false;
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
    if (!dirty && !waiting) return;
    dirty = false;
    const { w, h } = size(), full = { ...look, isolate, section, noise: waiting > 0 };
    if (!w || !h) return;
    if (comparing && other) { stage.draw(other.asset, { ...full, noise: false }, stage.camera, { x: 0, y: 0, w: w / 2, h }); stage.draw(now?.asset, full, stage.camera, { x: w / 2, y: 0, w: w / 2, h }); }
    else stage.draw(now?.asset, full, stage.camera, { x: 0, y: 0, w, h });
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
      now = got;
      if (!placed && got.asset) { placed = true; resize(); aim('three-quarter'); }
      isolate = isolate.filter((n) => got.revision.summary && Object.hasOwn(got.revision.summary.parts, n));
      if (section) await cut();
    } finally { waiting--; dirty = true; }
    describe();
  }

  function describe(): void {
    const { revision } = now!, verdict = state.versions.find((v) => v.id === revision.id)?.verdict ?? revision.verdict;
    $('name').textContent = document.title = state.name;
    $('verdict').textContent = revision.empty ? 'Nothing built yet' : VERDICT[verdict];
    $('verdict').className = `pill ${verdict}`;
    const s = revision.summary;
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
      b.onclick = () => { isolate = isolate.includes(name) ? isolate.filter((n) => n !== name) : [...isolate, name]; dirty = true; describe(); };
      li.append(b);
      return li;
    }));
    const shown = picked ?? state.shown;
    $('versions').replaceChildren(...state.versions.map((v) => {
      const li = document.createElement('li'), b = document.createElement('button'), dot = document.createElement('span'), words = document.createElement('span'), when = document.createElement('small');
      dot.className = `dot ${v.verdict}`;
      dot.title = VERDICT[v.verdict];
      words.className = 'words';
      words.textContent = v.saves.length ? `${v.saves.join(', ')}: ${v.words}` : v.words;
      when.textContent = v.place === 'head' ? 'newest' : String(v.step);
      if (v.place === 'ahead') li.className = 'ahead';
      b.append(dot, words, when);
      b.title = `${v.words}. ${VERDICT[v.verdict]}. ${new Date(v.at).toLocaleString()}`;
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
    pick.replaceChildren(...state.versions.filter((v) => v.id !== now!.revision.id).map((v) => new Option(`${v.step}. ${v.saves[0] ?? v.words}`, v.id)));
    if ([...pick.options].some((o) => o.value === was)) pick.value = was;
    $<HTMLButtonElement>('compare').disabled = !pick.options.length;
    $('halves').hidden = !comparing;
    if (comparing && other) { $('half-a').textContent = `Version ${other.revision.step}`; $('half-b').textContent = `Version ${revision.step}`; }
  }

  async function cut(): Promise<void> {
    if (!now?.asset) return;
    const axis = 'xyz'.indexOf($<HTMLSelectElement>('cut-axis').value), at = Number($<HTMLInputElement>('cut-at').value), { min, max } = now.asset, point = min.clone().add(max).multiplyScalar(0.5).toArray();
    // The half nearer to the front is taken away, so the cut face looks at the viewer in the usual views.
    const sign = axis === 1 ? -1 : 1, normal = [0, 0, 0] as [number, number, number], share = axis === 1 ? 1 - at : at;
    normal[axis] = sign;
    point[axis] = min.toArray()[axis] + (max.toArray()[axis] - min.toArray()[axis]) * (0.001 + 0.998 * share);
    const mine = section = { point: point as [number, number, number], normal };
    dirty = true;
    const { cuts } = await post<{ cuts: CutLine[] }>('section', { revision: now.revision.id, point, normal });
    if (section === mine) { section = { ...mine, cuts }; dirty = true; }
  }
  const toggle = (id: string, to: (on: boolean) => unknown): void => { $(id).onclick = attempt(async () => { const on = $(id).ariaPressed !== 'true'; $(id).ariaPressed = String(on); await to(on); dirty = true; }); };
  toggle('lines', (on) => { look.lines = on; });
  toggle('cut', async (on) => { $('cutting').hidden = !on; section = undefined; if (on) await cut(); });
  $('cut-axis').onchange = $('cut-at').oninput = attempt(cut);
  const against = async (): Promise<void> => { other = await load($<HTMLSelectElement>('compare-with').value); describe(); aim('three-quarter'); };
  toggle('compare', async (on) => { comparing = on; $('comparing').hidden = !on; other = undefined; if (on) await against(); else { describe(); aim('three-quarter'); } });
  $('compare-with').onchange = attempt(against);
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
    const hit = ray.intersectObject(new T.Mesh(now.asset.geometry, new T.MeshBasicMaterial()))[0], part = hit && now.asset.parts[now.asset.trianglePart[hit.faceIndex!]].owner, dialog = $<HTMLDialogElement>('ask'), text = $<HTMLTextAreaElement>('ask-text');
    $('ask-title').textContent = part ? `Note on ${part}` : 'Note on the whole plant';
    text.value = '';
    dialog.returnValue = 'no';
    dialog.onclose = attempt(async () => { if (dialog.returnValue === 'yes' && text.value.trim()) await post('note', { revision: now!.revision.id, text: text.value, part, point: hit?.point.toArray() }); });
    dialog.showModal();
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
      } while (again);
    } catch (e) { say((e as Error).message); } finally { busy = false; }
  }
  const events = new EventSource(`${api}/events`);
  events.onmessage = events.onopen = () => void follow();
  events.onerror = () => { if (state) say('The engine has stopped answering. The page goes on when it is back.'); };
}

if (capturing) { document.body.className = 'capture'; Object.assign(window, { capture }); } else live();
