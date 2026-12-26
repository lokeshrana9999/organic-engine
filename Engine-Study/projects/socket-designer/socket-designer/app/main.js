// Wires the workbench state to the viewport and the panels.
import { Workbench, FIXTURES, getKey } from './workbench.js';
import { Viewer, VIEWS } from './viewer.js';
import { SectionTool } from './section.js';
import { OVERLAYS, buildOverlay, markTriangle, markVertices, meshIndex } from './overlays.js';
import { ParameterPanel } from './params.js';
import { checksTab, mapTab, repairsFor, resultTab } from './panels.js';
import { sectionPlot } from './plots.js';
import { STEPS } from './guide.js';
import { add, at, dot, length, lineHits, normalize, sub } from './geometry.js';
import { STATUS, download, h, ms, num, readFile, show, statusIcon } from './format.js';
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const bench = new Workbench();
const section = new SectionTool();
const viewer = new Viewer($('viewport'), {
  onCameraChange: () => syncViewbar(),
  onSectionDrag: (points) => { if (section.setPoints(points)) refreshSection(); },
});
const params = new ParameterPanel($('params'), bench);

const ui = {
  tab: 'result',
  diagnostics: true,
  overlays: Object.fromEntries(OVERLAYS.map((o) => [o.key, false])),
  witnesses: null, // IDs picked by the user; null means "those of the current failure"
  located: null,
  lidView: null,
  candidate: false,
  crop: true,
  guide: -1,
};
const timings = { generateMs: null, validateMs: null, drawMs: null, presentedMs: null };
let index = null;

// ---- context helpers ----------------------------------------------------------------

const readable = (part) => Array.isArray(part?.positions) && Array.isArray(part?.triangles);

/** The mesh IDs refer to: the shown result, or the supplied parts laid end to end. */
function shownMesh() {
  const result = bench.visible;
  if (result?.mesh) return result.mesh;
  const parts = Object.values(bench.raw ?? {}).filter(readable), mesh = { positions: [], triangles: [], vertexIds: [], triangleMaterialIds: [] };
  for (const p of parts) {
    const base = mesh.positions.length / 3;
    mesh.positions = mesh.positions.concat(p.positions);
    mesh.triangles = mesh.triangles.concat(p.triangles.map((i) => i + base));
    mesh.vertexIds = mesh.vertexIds.concat(p.vertexIds ?? []);
    mesh.triangleMaterialIds = mesh.triangleMaterialIds.concat(p.triangleMaterialIds ?? []);
  }
  return mesh;
}
let current = null; // cached shownMesh()

const currentFrame = () => bench.visible?.model?.frame ?? bench.raw?.panel?.frame ?? { origin: [0, 0, 0], u: [1, 0, 0], v: [0, -1, 0], n: [0, 0, -1] };
const idIndex = () => { current.lookup ??= new Map(Array.from(current.vertexIds, (id, i) => [id, i])); return current.lookup; };
/** Vertices of everything except the panel sheet, or of the adapter alone. */
const socketPoints = (adapterOnly = false) => {
  const out = [], skip = adapterOnly ? [1, 2, 3, 20] : [1, 2, 3];
  current.triangles.forEach((i, k) => { if (!skip.includes(current.triangleMaterialIds[Math.floor(k / 3)])) out.push(...at(current.positions, i)); });
  return out.length ? out : undefined;
};

// ---- refresh --------------------------------------------------------------------------

const FRESH = new Set(['fixture', 'snapshot', 'return']); // causes that swap the object on screen
let framed = false;

function refresh(cause) {
  const result = bench.visible;
  if (FRESH.has(cause)) { ui.witnesses = ui.located = ui.lidView = null; ui.candidate = false; }
  if (cause !== 'preview') ui.located = null;
  if (cause !== 'preview' && cause !== 'locate') ui.witnesses = null;
  current = shownMesh();
  index = result?.mesh ? meshIndex(result) : null;
  const solid = result?.solid && result.request?.wall?.mode === 'solid' ? result.solid : null;
  if (result?.mesh) {
    viewer.setMeshes([solid ? { positions: solid.positions, triangles: solid.triangles, creased: true } : { positions: result.mesh.positions, triangles: result.mesh.triangles }],
      solid ? null : `${bench.mode}:${bench.fixtureName}:${result.model?.connectivityKey}:${result.model?.bindRevision}:${result.mesh.triangles.length}`);
  } else viewer.setMeshes(Object.values(bench.raw ?? {}).filter(readable).map((p) => ({ positions: p.positions, triangles: p.triangles, creased: true })), null);

  if (cause === 'fixture' || cause === 'snapshot' || cause === 'return') {
    params.staged = {};
    params.build();
    section.usePreset(section.preset === 'custom' ? 'long' : section.preset, currentFrame(), current.positions);
  } else {
    section.frame = section.frame ?? currentFrame();
    params.sync();
  }
  if (!framed || (!$('hold').checked && cause !== 'preview')) { viewer.frame(framed ? null : 'iso'); framed = true; }

  refreshOverlays();
  refreshSection({ panel: false });
  renderChrome();
  if (cause !== 'preview' || ui.tab !== 'section') renderTab(cause);
  measureFrame(cause);
}

function refreshOverlays() {
  const result = bench.visible;
  for (const { key } of OVERLAYS) {
    const on = ui.overlays[key] && ui.diagnostics && result?.model;
    let made = null;
    if (on) {
      try { made = buildOverlay(key, viewer, { result, index, fixture: bench.mode === 'snapshot' ? null : bench.fixture }); }
      catch (error) { console.error(`Overlay "${key}" could not be drawn`, error); }
    }
    viewer.setOverlay(key, made?.group ?? null, { clip: made?.clip });
  }
  refreshMarks();
}

/** Witnesses, located features, the lid demonstration and the failed candidate. */
function refreshMarks() {
  const attempt = bench.attempt, lookup = idIndex();
  const ids = ui.witnesses ?? (bench.failed && ui.lidView !== 'exterior' ? [...new Set(attempt.reasons.flatMap((r) => r.witnessIds ?? []))] : []);
  const found = ids.filter((id) => lookup.has(id)).map((id) => lookup.get(id));
  const text = !found.length ? null : found.length === 1 ? `Witness ${ids.find((id) => lookup.has(id))}` : `${found.length} witnesses`;
  viewer.setOverlay('witnesses', markVertices(viewer, current.positions, found, css('--ov-witness'), text), { clip: false });
  viewer.setOverlay('located', ui.located?.() ?? null, { clip: false });

  const candidate = bench.failed && ui.candidate ? attempt.candidate?.mesh ?? attempt.candidate : null;
  let ghost = null;
  if (candidate?.positions) {
    ghost = new THREE.Group();
    const segments = [], { positions, triangles } = candidate;
    for (let t = 0; t < triangles.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = triangles[t + k], b = triangles[t + ((k + 1) % 3)];
      if (a < b) segments.push(...at(positions, a), ...at(positions, b));
    }
    ghost.add(viewer.lines(segments, css('--ov-candidate'), { width: 1, opacity: 0.6, onTop: true }));
  }
  viewer.setOverlay('candidate', ghost, { clip: false });

  let probe = null;
  if (!bench.visible && ui.lidView === 'probe' && bench.raw.tube?.stations) {
    const { points, hits } = inputRoute();
    probe = new THREE.Group();
    probe.add(viewer.polyline(points, css('--ov-probe'), { width: 3, onTop: true }));
    if (hits.length) probe.add(viewer.dots(hits.map((x) => x.point), css('--ov-witness'), { size: 13, onTop: true, ring: '#1b1f24' }));
    probe.userData.labels = [{ point: hits[0]?.point ?? points.at(-1), text: hits.length ? `Route blocked: crosses ${sheets(hits.length)}` : 'Route open', tone: hits.length ? 'alert' : '' }];
  }
  viewer.setOverlay('inputProbe', probe, { clip: false });
}

const sheets = (n) => `${n} sheet${n === 1 ? '' : 's'}`;

/** Centre line through the supplied tube rings and every triangle it crosses. */
function inputRoute() {
  const { panel, tube } = bench.raw, rings = new Map();
  tube.stations.forEach((s, i) => { if (!rings.has(s)) rings.set(s, []); rings.get(s).push(at(tube.positions, i)); });
  const centres = [...rings].sort((a, b) => a[0] - b[0]).map(([, pts]) => pts.reduce((s, p) => add(s, p), [0, 0, 0]).map((x) => x / pts.length));
  const { origin, n } = panel.frame, points = [add(origin, n, -15), origin, ...centres], hits = [];
  for (let i = 1; i < points.length; i++) {
    const d = sub(points[i], points[i - 1]), l = length(d);
    if (l < 1e-9) continue;
    for (const hit of lineHits(current.positions, current.triangles, points[i - 1], normalize(d))) {
      // A sheet's centre vertex is shared by many triangles: count each crossing point once.
      if (hit.distance > -1e-6 && hit.distance <= l + 1e-6 && !hits.some((x) => length(sub(x.point, hit.point)) < 0.05)) hits.push(hit);
    }
  }
  return { points, hits };
}

// ---- section ------------------------------------------------------------------------------

let contours = [];
function refreshSection({ panel = true } = {}) {
  const usable = section.base && current?.positions.length;
  const on = section.visible && usable;
  viewer.setSection(section.points, section.plane?.normal, !!on);
  viewer.setClipping(on ? section.clipping : []);
  $('section-toggle').setAttribute('aria-pressed', String(section.visible));
  let group = null;
  const solid = bench.visible?.solid;
  if (usable) contours = section.cut(solid ?? { ...current, triangles: Uint32Array.from(current.triangles) });
  if (on) {
    group = new THREE.Group();
    const fill = solid ? section.cap(contours) : [];
    if (fill.length) group.add(viewer.fill(fill.flat(), css('--cut')));
    for (const { points, closed } of contours) if (points.length > 1) group.add(viewer.polyline(points, css('--ov-section'), { closed, width: 3, bias: 0.001, order: 4 }));
    group.userData.labels = section.points.map((p, i) => ({ point: p, text: 'ABC'[i] }));
  }
  viewer.setOverlay('section', group, { clip: false });
  if (panel && ui.tab === 'section') renderTab('section');
}

function sectionTab() {
  const solid = !!bench.visible?.solid, options = (name, value, entries, onPick) => h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': name },
    entries.map(([key, text]) => h('label', {}, h('input', { type: 'radio', name: `sec-${name.replace(/\W/g, '')}`, checked: key === value, onchange: () => onPick(key) }), h('span', {}, text))));
  const plot = h('div', { id: 'section-plot' }), size = viewer.bounds.radius;
  const poseInputs = [];
  const pose = (key, text, unit, range) => {
    const field = h('input', { type: 'text', inputMode: 'decimal', 'aria-label': `${text} (${unit})`, value: String(section.pose[key]) });
    const slider = h('input', { type: 'range', min: -range, max: range, step: 0.5, 'aria-label': text, value: section.pose[key] });
    slider.value = section.pose[key];
    const apply = (value, from) => {
      if (!Number.isFinite(value)) { field.value = String(section.pose[key]); return; }
      section.setPose({ [key]: value });
      if (from !== field) field.value = String(value);
      if (from !== slider) slider.value = value;
      refreshSection({ panel: false });
      fillPlot(); fillPoints();
    };
    slider.addEventListener('input', () => apply(Number(slider.value), slider));
    field.addEventListener('change', () => apply(Number(field.value.replace('−', '-')), field));
    poseInputs.push(slider);
    return [h('span', {}, text), slider, field];
  };
  const cells = [0, 1, 2].map((i) => [0, 1, 2].map((k) => h('input', {
    type: 'text', inputMode: 'decimal', 'aria-label': `Point ${'ABC'[i]} ${'xyz'[k]}`,
    onchange: (e) => {
      const value = Number(e.target.value.replace('−', '-')), points = section.points.map((p) => [...p]);
      points[i][k] = value;
      if (Number.isFinite(value) && section.setPoints(points)) refreshSection(); else fillPoints();
    },
  })));
  const fillPoints = () => section.points?.forEach((p, i) => p.forEach((x, k) => { cells[i][k].value = String(Number(x.toFixed(2))); }));
  const fillPlot = () => {
    const flat = section.flatten(contours), width = Math.max(220, $('tabpanel').clientWidth - 28);
    let crop = null;
    if (ui.crop) {
      // Crop to the socket and tube, with a margin that still shows how the panel meets them.
      const points = socketPoints() ?? [], { x, y } = section.axes(), xs = [], ys = [];
      for (let i = 0; i < points.length; i += 3) { const d = sub(points.slice(i, i + 3), section.frame.origin); xs.push(dot(d, x)); ys.push(dot(d, y)); }
      if (xs.length) crop = { x0: Math.min(...xs) - 12, x1: Math.max(...xs) + 12, y0: Math.min(...ys) - 4, y1: Math.max(...ys) + 4 };
    }
    plot.replaceChildren(sectionPlot(flat, { width, height: Math.round(width * 0.72), solid, crop: flat.length ? crop : null }));
  };
  if (!section.base) return [h('p', { class: 'empty' }, 'Nothing to cut.')];
  fillPlot(); fillPoints();
  return [
    h('label', { class: 'check inline' }, h('input', { type: 'checkbox', checked: section.visible, onchange: (e) => { section.visible = e.target.checked; refreshSection(); } }), 'Show section plane in the view'),
    h('section', { class: 'block' }, h('h3', {}, 'Cut shape'), plot,
      h('label', { class: 'check inline' }, h('input', { type: 'checkbox', checked: ui.crop, onchange: (e) => { ui.crop = e.target.checked; fillPlot(); } }), 'Zoom to socket')),
    h('section', { class: 'block' }, h('h3', {}, 'Plane'),
      options('Plane direction', section.preset, [['long', 'Lengthwise'], ['cross', 'Crosswise'], ['level', 'Level']], (key) => { section.usePreset(key, currentFrame(), current.positions); section.visible = true; refreshSection(); }),
      h('div', { class: 'pose' }, pose('offset', 'Offset', 'mm', Math.round(size)), pose('turn', 'Turn', 'degrees', 180), pose('tip', 'Tip', 'degrees', 90))),
    h('section', { class: 'block' }, h('h3', {}, 'Hide in the 3D view'),
      options('Hidden side', section.clip, [['none', 'Nothing'], ['front', 'Side 1'], ['back', 'Side 2']], (key) => { section.clip = key; section.visible = true; refreshSection(); })),
    h('section', { class: 'block' }, h('h3', {}, 'Handle points, mm'),
      h('table', { class: 'points' }, h('thead', {}, h('tr', {}, ['', 'x', 'y', 'z'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, cells.map((row, i) => h('tr', {}, h('th', { scope: 'row' }, 'ABC'[i]), row.map((c) => h('td', {}, c)))))),
      h('p', { class: 'muted' }, 'Drag A, B or C in the view to turn the plane. Drag the centre handle to slide it.')),
  ];
}

// ---- panels ------------------------------------------------------------------------------

const tools = {
  get overlays() { return ui.overlays; },
  setOverlay: (key, on) => setOverlay(key, on),
  exists: (id) => idIndex().has(id),
  locate(ids, text) {
    ui.witnesses = ids.filter((id) => idIndex().has(id));
    ui.located = null;
    refreshMarks();
    if (text && ui.witnesses.length) {
      const pts = ui.witnesses.map((id) => at(current.positions, idIndex().get(id)));
      const group = markVertices(viewer, current.positions, ui.witnesses.map((id) => idIndex().get(id)), css('--ov-witness'), text);
      if (pts.length === 2) group.add(viewer.polyline(pts, css('--ov-witness'), { width: 4, onTop: true }));
      viewer.setOverlay('witnesses', group, { clip: false });
    }
  },
  locateTriangle(triangle) {
    ui.witnesses = [];
    ui.located = () => markTriangle(viewer, current, triangle, css('--ov-witness'), `Quality ${num(bench.visible.diagnostics.geometry.minQuality)}`).group;
    refreshMarks();
  },
};

const hasLid = () => bench.failed && !bench.visible && bench.attempt.reasons.some((r) => r.code === 'HIDDEN_LID');

function caseBlock() {
  if (bench.mode !== 'edit' || !bench.caseInfo) return null;
  const { name, description } = bench.caseInfo;
  return h('section', { class: 'block case' }, h('h3', {}, `Test case: ${name}`), h('p', {}, description),
    hasLid() && h('div', {}, h('p', { class: 'muted', style: 'margin-top:8px' }, 'Exterior only looks fine: compare what each check sees.'),
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Lid demonstration' },
        [['exterior', '1 Outside'], ['section', '2 Cut'], ['probe', '3 Probe']].map(([key, text]) => h('label', {}, h('input', { type: 'radio', name: 'lid-view', value: key, checked: ui.lidView === key, onchange: () => lidView(key) }), h('span', {}, text)))),
      ui.lidView && h('p', { id: 'lid-text' }, {
        exterior: 'From outside there is nothing to see. Both open boundaries look normal, so an exterior check passes this part.',
        section: 'Cut open, a sheet lies across the passage. Its vertices are marked.',
        probe: `The probe follows the tube axis from above the panel to the outlet. It crosses ${sheets(inputRoute().hits.length)}, so the passage is closed.`,
      }[ui.lidView])));
}

function lidView(mode) {
  ui.lidView = mode;
  section.usePreset('long', currentFrame(), current.positions);
  section.visible = mode !== 'exterior';
  section.clip = mode === 'exterior' ? 'none' : sideFacing('cutaway');
  viewer.setProjection('perspective');
  viewer.frame(mode === 'exterior' ? 'under' : 'cutaway');
  refreshMarks();
  refreshSection();
  renderTab('locate');
}

/** Which side of the section plane faces a named view, so that hiding it opens the part to the viewer. */
const sideFacing = (view) => (dot(VIEWS[view], section.plane.normal) > 0 ? 'front' : 'back');

function renderTab(cause) {
  for (const b of $('tabs').children) {
    const on = b.dataset.tab === ui.tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  const panel = $('tabpanel'), scroll = panel.scrollTop, focused = panel.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focused && [...panel.querySelectorAll('input,button,summary')].indexOf(focused);
  panel.setAttribute('aria-labelledby', `tab-${ui.tab}`);
  let nodes;
  if (ui.tab === 'result') nodes = [caseBlock(), ...resultTab(bench, tools), candidateBlock()];
  else if (ui.tab === 'section') nodes = sectionTab();
  else if (!ui.diagnostics) nodes = [h('p', { class: 'empty' }, 'Diagnostics are switched off. Turn them on in the Overlays list.')];
  else nodes = ui.tab === 'checks' ? checksTab(bench, tools) : mapTab(bench);
  panel.replaceChildren(...nodes.filter(Boolean));
  if (cause !== 'tab') panel.scrollTop = scroll;
  if (focusKey !== null && focusKey >= 0) panel.querySelectorAll('input,button,summary')[focusKey]?.focus({ preventScroll: true });
}

function candidateBlock() {
  if (!bench.failed || !bench.attempt.candidate) return null;
  return h('label', { class: 'check inline' }, h('input', { type: 'checkbox', checked: ui.candidate, onchange: (e) => { ui.candidate = e.target.checked; refreshMarks(); } }), 'Draw the failed candidate as red wire');
}

function renderChrome() {
  const { failed, visible, mode, attempt, preview } = bench;
  $('undo').disabled = !bench.canUndo;
  $('redo').disabled = !bench.canRedo;
  $('reset').disabled = mode !== 'edit' || !bench.defaults;
  $('export-snapshot').disabled = !visible;
  const select = $('fixture'), name = bench.fixtureName;
  if (![...select.options].some((o) => o.value === name)) select.append(h('option', { value: name }, bench.fixtureLabel));
  if (name === 'custom') [...select.options].find((o) => o.value === 'custom').textContent = bench.fixtureLabel;
  select.value = name;

  const banner = $('banner');
  banner.className = 'banner';
  let status = null, body = [], actions = [];
  if (mode === 'snapshot') {
    status = 'input';
    body = [h('strong', {}, `Snapshot ${bench.snapshot.name}`), 'Read-only. Your edits are kept.'];
    actions = [h('button', { type: 'button', id: 'return', onclick: () => bench.closeSnapshot() }, 'Return to editing')];
  } else if (failed) {
    status = attempt.status;
    const label = STATUS[status]?.label ?? status;
    if (visible) {
      const changes = bench.failedChanges().slice(0, 3).map((c) => `${c.label} ${show(c.attempted, c.unit === 'deg' ? 'deg' : c.unit)} (shown mesh: ${show(c.shown, c.unit)})`);
      body = [h('strong', {}, `${label}.`), preview ? 'Shown: the last mesh that passed the fast checks. ' : 'Shown: the last valid mesh. ', changes.length ? `Not applied: ${changes.join('; ')}.` : `Not applied: ${attempt.reasons[0]?.message ?? 'the last request'}`];
      actions = preview ? [] : [h('button', { type: 'button', id: 'to-valid', onclick: () => bench.replace(bench.shown.request, { reason: 'return to last valid' }) }, 'Use last valid values')];
    } else body = [h('strong', {}, `${label}.`), 'No valid mesh exists for this input. Shown: the supplied parts, unmodified.'];
    if (!preview) for (const r of repairsFor(bench)) actions.unshift(h('button', { type: 'button', class: 'primary', dataset: { action: 'repair' }, onclick: () => bench.repair(r.patch) }, r.label));
  } else if (preview || attempt?.status === 'unverified') {
    status = 'unverified';
    body = [h('strong', {}, 'Unverified.'), preview ? 'Fast checks only while dragging. Release to run every check.' : attempt.reasons[0]?.message ?? 'Some checks were not run.'];
  }
  if (!status) { status = 'ok'; body = [h('strong', {}, 'OK.'), STATUS.ok.note]; }
  // The strip is always there, so a status change never resizes the view or shifts the picture.
  banner.classList.add(STATUS[status]?.tone ?? 'neutral');
  banner.replaceChildren(statusIcon(status), h('p', {}, ...body.map((b, i) => (i ? [' ', b] : b))), ...actions);

  const mesh = visible?.mesh;
  $('size').textContent = mesh ? `${mesh.vertexIds.length.toLocaleString('en')} vertices, ${(mesh.triangles.length / 3).toLocaleString('en')} triangles${mode === 'snapshot' ? '' : `, bind revision ${visible.model.bindRevision}`}` : 'No result mesh';
  viewer.canvas.setAttribute('aria-label', `3D view of ${bench.fixtureLabel}. ${STATUS[mode === 'snapshot' ? 'input' : attempt?.status]?.label ?? ''}. Drag to orbit, right-drag to pan, scroll to zoom.`);
  for (const input of $('overlays').querySelectorAll('input[data-overlay]')) {
    input.checked = ui.overlays[input.dataset.overlay];
    input.disabled = !ui.diagnostics || !visible?.model;
  }
  $('diag-master').checked = ui.diagnostics;
}

// ---- timing -------------------------------------------------------------------------------

let frameToken = 0;
const waiters = [];
/** Draws the edit in the next frame, waits for the GPU, then notes the next animation frame as "presented". */
function measureFrame(cause) {
  const token = ++frameToken, start = bench.startedAt, t = bench.mode === 'edit' ? bench.attempt?.timings : null;
  Object.assign(timings, { generateMs: t?.generateMs ?? null, validateMs: t?.validateMs ?? null, drawMs: null, presentedMs: null });
  const draw = async () => {
    if (token !== frameToken) return;
    const drawMs = await viewer.drawn(viewer.render());
    if (token !== frameToken) return;
    timings.drawMs = drawMs;
    renderTimings();
    requestAnimationFrame(() => {
      if (token !== frameToken) return;
      timings.presentedMs = bench.mode === 'edit' && drawMs !== null ? performance.now() - start : null;
      renderTimings();
      waiters.splice(0).forEach((f) => f({ ...timings }));
    });
  };
  if (cause === 'preview') draw(); else requestAnimationFrame(draw); // previews already run inside a frame
  renderTimings();
}

function renderTimings() {
  const item = (label, value, title) => h('div', { title }, h('dt', {}, label), h('dd', { class: value === null || value === undefined ? 'none' : '' }, ms(value)));
  $('timings').replaceChildren(
    item('Generation', timings.generateMs, 'Core: building vertex positions'),
    item('Validation', timings.validateMs, 'Core: checking the mesh'),
    item('Draw', timings.drawMs, 'WebGL draw, until the GPU reports it finished'),
    item('Presented', timings.presentedMs, 'From the start of the edit to the first animation frame after the draw finished'));
}

// ---- actions -------------------------------------------------------------------------------

let queued = null;
params.onPreview = (patch) => {
  if (!queued) requestAnimationFrame(() => { const p = queued; queued = null; if (p) bench.previewEdit(p); });
  queued = { ...queued, ...patch };
};
params.onCommit = (patch) => { queued = null; bench.commit(patch); };
params.onRebind = (patch) => bench.rebind(patch);

function setOverlay(key, on) {
  if (!(key in ui.overlays)) throw new Error(`Unknown overlay "${key}".`);
  ui.overlays[key] = on;
  refreshOverlays();
  renderChrome();
  if (ui.tab === 'checks') renderTab();
}

function syncViewbar() {
  for (const b of $('views').children) b.setAttribute('aria-current', String(b.dataset.view === viewer.view));
  for (const i of $('projection').querySelectorAll('input')) i.checked = i.value === viewer.projection;
}

function setTab(tab) { ui.tab = tab; renderTab('tab'); $('tabpanel').scrollTop = 0; }

async function guarded(work) {
  try { return await work(); } catch (error) { await message('That did not work', `${error.code ? `${error.code}: ` : ''}${error.message}`); return null; }
}

function message(title, text) {
  const d = $('dialog');
  d.replaceChildren(h('h2', {}, title), h('p', {}, text), h('div', { class: 'dialog-foot' }, h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Close')));
  d.showModal();
  return new Promise((resolve) => d.addEventListener('close', resolve, { once: true }));
}

function askName(title, value) {
  const d = $('dialog'), input = h('input', { type: 'text', value, id: 'dialog-name', maxLength: 80 });
  let result = null;
  const form = h('form', { method: 'dialog', onsubmit: () => { result = input.value.trim() || null; } }, h('h2', {}, title), h('label', { htmlFor: 'dialog-name' }, 'Name'), input,
    h('div', { class: 'dialog-foot' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, 'Save')));
  d.replaceChildren(form);
  d.showModal();
  input.select();
  return new Promise((resolve) => d.addEventListener('close', () => resolve(result), { once: true }));
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'socket';
const closeMenus = () => document.querySelectorAll('.menu[open]').forEach((m) => { m.open = false; });

function renderPresets() {
  const saved = bench.savedPresets(), item = (label, onclick, extra) => h('div', { class: 'menu-item' }, h('button', { type: 'button', onclick: () => { closeMenus(); guarded(onclick); } }, label), extra);
  const editable = bench.mode === 'edit' && !!bench.defaults;
  $('presets').replaceChildren(
    h('h3', {}, 'Included'), ...bench.catalog.presets.map((p) => item(p.name ?? p.file, () => bench.loadPresetFile(p.path))),
    h('h3', {}, 'Saved in this browser'), ...(saved.length ? saved.map((p) => item(p.name, () => bench.applyPreset(p), h('button', { type: 'button', class: 'mini', 'aria-label': `Delete preset ${p.name}`, onclick: () => { bench.deletePreset(p.name); renderPresets(); } }, 'Delete'))) : [h('p', { class: 'muted' }, 'None yet.')]),
    h('hr'),
    h('button', { type: 'button', id: 'preset-save', disabled: !editable, onclick: async () => { closeMenus(); const name = await askName('Save preset', `${bench.fixtureLabel} variant`); if (name) await guarded(async () => bench.savePreset(name)); } }, 'Save current…'),
    h('button', { type: 'button', id: 'preset-download', disabled: !editable, onclick: () => { closeMenus(); guarded(() => download(`${slug(bench.fixtureLabel)}.preset.json`, JSON.stringify(bench.makePreset(bench.fixtureLabel), null, 2))); } }, 'Download current as file'),
    h('button', { type: 'button', id: 'preset-upload', onclick: () => { closeMenus(); guarded(async () => { const f = await readFile(); if (f) await bench.applyPreset(JSON.parse(f.text)); }); } }, 'Open preset file…'));
}

// ---- guide ---------------------------------------------------------------------------------

const guideApp = {
  async fixture(name) { if (bench.mode === 'snapshot') bench.closeSnapshot(); await bench.loadFixture(name); },
  only(keys) { for (const k of Object.keys(ui.overlays)) ui.overlays[k] = keys.includes(k); refreshOverlays(); renderChrome(); },
  section(on, preset = 'long') { section.usePreset(preset, currentFrame(), current.positions); section.visible = on; section.clip = on ? sideFacing('cutaway') : 'none'; refreshSection(); },
  view(name, target) { viewer.setProjection(name === 'front' ? 'orthographic' : 'perspective'); viewer.frame(name, target ? socketPoints(target === 'adapter') : undefined); },
  edit(patch) { bench.commit(patch); },
  tab: setTab,
  async lidCase() {
    const cases = bench.catalog.negative.filter((c) => /lid|pillow/.test(c.file)), pick = cases.find((c) => c.file === 'hidden-lid.json') ?? cases[0];
    if (!pick) throw new Error('No hidden-lid case is available in fixtures/negative.');
    await this.fixture(`negative/${pick.file.replace('.json', '')}`);
    this.only([]);
    lidView('section');
  },
};

async function showGuide(step) {
  ui.guide = step;
  const box = $('guide');
  if (step < 0) { box.hidden = true; $('guide-start').focus(); return; }
  const { title, text, setup } = STEPS[step], last = step === STEPS.length - 1;
  box.hidden = false;
  box.replaceChildren(h('h2', {}, title), h('p', {}, text), h('div', { class: 'guide-foot' }, h('span', {}, `Step ${step + 1} of ${STEPS.length}`),
    h('button', { type: 'button', id: 'guide-close', onclick: () => showGuide(-1) }, 'Close'), h('button', { type: 'button', id: 'guide-back', disabled: !step, onclick: () => showGuide(step - 1) }, 'Back'),
    h('button', { type: 'button', id: 'guide-next', class: 'primary', onclick: () => showGuide(last ? -1 : step + 1) }, last ? 'Finish' : 'Next')));
  await guarded(() => setup(guideApp));
  $('guide-next')?.focus();
}

// ---- static controls ------------------------------------------------------------------------

function keySwatch({ color, color2, mark }) {
  const c = `var(${color})`, shapes = {
    line: `<path d="M1 6h20" stroke="${c}" stroke-width="2.500"/>`,
    line2: `<path d="M1 3.500h20" stroke="${c}" stroke-width="2.500"/><path d="M1 9h20" stroke="var(${color2})" stroke-width="2.500"/>`,
    dash: `<path d="M1 6h20" stroke="${c}" stroke-width="2" stroke-dasharray="4 3"/>`,
    dot: `<circle cx="11" cy="6" r="4.500" fill="${c}" stroke="var(--line-strong)"/>`,
    arrow: `<path d="M1 6h13" stroke="${c}" stroke-width="2.500"/><path d="M13 1.500l8 4.500-8 4.500z" fill="${c}"/>`,
    comb: `<path d="M2 11V6M7 11V3M12 11V1.500M17 11V4M21 11V7" stroke="${c}" stroke-width="1.500"/>`,
  };
  const span = h('span', { style: 'display:contents' });
  span.innerHTML = `<svg viewBox="0 0 22 12" aria-hidden="true" fill="none">${shapes[mark]}</svg>`;
  return span;
}

function buildChrome() {
  $('fixture').append(
    h('optgroup', { label: 'Fixtures' }, Object.entries(FIXTURES).map(([key, f]) => h('option', { value: key }, f.label))),
    h('optgroup', { label: 'Faulty inputs' }, bench.catalog.negative.map((c) => h('option', { value: `negative/${c.file.replace('.json', '')}` }, c.name ?? c.file))));
  $('fixture').addEventListener('change', (e) => guarded(() => bench.loadFixture(e.target.value)));
  $('undo').addEventListener('click', () => bench.undo());
  $('redo').addEventListener('click', () => bench.redo());
  $('reset').addEventListener('click', () => bench.reset());
  $('overlays').append(
    h('label', { class: 'master' }, h('input', { type: 'checkbox', id: 'diag-master', checked: true, onchange: (e) => setDiagnostics(e.target.checked) }), 'Diagnostics on'),
    ...OVERLAYS.map((o) => h('label', { title: o.hint }, h('input', { type: 'checkbox', dataset: { overlay: o.key }, onchange: (e) => setOverlay(o.key, e.target.checked) }), keySwatch(o), o.label)));
  if (innerWidth <= 1180) $('overlay-menu').open = false;

  $('views').addEventListener('click', (e) => { const v = e.target.dataset.view; if (v) setView(v); });
  $('projection').addEventListener('change', (e) => viewer.setProjection(e.target.value));
  $('display').addEventListener('change', (e) => viewer.setDisplay(e.target.value));
  $('frame-part').addEventListener('click', () => viewer.frame());
  $('section-toggle').addEventListener('click', () => {
    section.visible = !section.visible;
    if (section.visible && section.clip === 'none') section.clip = dot(viewer.camera.position.toArray().map((x, k) => x - section.plane.point[k]), section.plane.normal) > 0 ? 'front' : 'back';
    if (section.visible) setTab('section');
    refreshSection();
  });
  $('tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) setTab(e.target.dataset.tab); });
  $('tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], tabs = [...$('tabs').children];
    if (step) { const next = tabs[(tabs.findIndex((t) => t.dataset.tab === ui.tab) + step + tabs.length) % tabs.length]; setTab(next.dataset.tab); next.focus(); }
  });
  for (const [id, cls] of [['toggle-left', 'no-left'], ['toggle-right', 'no-right']]) $(id).addEventListener('click', () => $(id).setAttribute('aria-pressed', String(!$('layout').classList.toggle(cls))));
  $('guide-start').addEventListener('click', () => showGuide(0));

  $('import-part').addEventListener('click', () => { closeMenus(); guarded(async () => { const f = await readFile(); if (f) bench.importPart(f.text, f.name); }); });
  $('open-snapshot').addEventListener('click', () => { closeMenus(); guarded(async () => { const f = await readFile(); if (f) bench.openSnapshot(f.text, f.name); }); });
  $('export-snapshot').addEventListener('click', () => { closeMenus(); guarded(() => download(`${slug(bench.fixtureLabel)}.snapshot.json`, bench.exportSnapshot())); });
  $('preset-menu').addEventListener('toggle', () => { if ($('preset-menu').open) renderPresets(); });

  document.addEventListener('pointerdown', (e) => { for (const m of document.querySelectorAll('.menu[open]')) if (!m.contains(e.target)) m.open = false; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const open = document.querySelector('.menu[open]'); if (open) { open.open = false; open.querySelector('summary').focus(); } }
    const typing = e.target.matches?.('input[type="text"]') && e.target.value !== e.target.dataset.shown;
    if (!(e.ctrlKey || e.metaKey) || typing) return;
    const key = e.key.toLowerCase();
    if (key === 'z') { e.preventDefault(); if (e.shiftKey) bench.redo(); else bench.undo(); }
    if (key === 'y') { e.preventDefault(); bench.redo(); }
  });
  viewer.insetRight = () => ($('overlay-menu').open && viewer.host.clientWidth > 620 ? $('overlay-menu').offsetWidth + 10 : 0);
  viewer.insetBottom = () => ($('guide').hidden || viewer.host.clientHeight < 480 ? 0 : $('guide').offsetHeight + 12);
  viewer.onTheme = () => { if (current) { refreshOverlays(); refreshSection(); } };
}

/** Axis views use the orthographic camera; Iso and Under keep the chosen projection. */
function setView(name) {
  if (!(name in VIEWS)) throw new Error(`Unknown view "${name}".`);
  if (['top', 'front', 'right'].includes(name)) viewer.setProjection('orthographic');
  viewer.frame(name);
}

function setDiagnostics(on) { ui.diagnostics = on; refreshOverlays(); renderChrome(); renderTab(); }

bench.addEventListener('change', (e) => refresh(e.detail.cause));

// ---- start ------------------------------------------------------------------------------------

/** Small surface for browser tests and the console. */
window.__sd = {
  ready: false,
  bench,
  getState: () => ({
    fixture: bench.fixtureName, label: bench.fixtureLabel, mode: bench.mode, request: bench.request, shownRequest: bench.visible?.request ?? null,
    status: bench.attempt?.status ?? null, reasons: bench.attempt?.reasons ?? [], repairs: bench.attempt?.repairs ?? [], failed: bench.failed, preview: bench.preview, hasMesh: !!bench.visible?.mesh,
    bindRevision: bench.visible?.model?.bindRevision ?? null, history: { length: bench.history.length, cursor: bench.cursor }, camera: viewer.cameraState(), display: viewer.display,
    overlays: { ...ui.overlays }, drawnOverlays: [...viewer.overlays.keys()], section: { visible: section.visible, clip: section.clip, points: section.points, contours: contours.length }, tab: ui.tab, timings: { ...timings }, frames: viewer.stats.frames, renderer: viewer.rendererName(),
  }),
  getPositions: () => Array.from(viewer.displayedPositions()),
  spec: () => bench.spec,
  getValue: (key) => getKey(bench.request, key),
  setRequest: (patch) => { bench.commit(patch); return window.__sd.getState(); },
  rebind: (patch) => { bench.rebind(patch); return window.__sd.getState(); },
  setFixture: async (name) => { await bench.loadFixture(name); return window.__sd.getState(); },
  importPart: (json) => { bench.importPart(json); return window.__sd.getState(); },
  setView, setOverlay, setDiagnostics, setTab, lidView,
  setProjection: (kind) => viewer.setProjection(kind),
  setDisplay: (mode) => { viewer.setDisplay(mode); for (const i of $('display').querySelectorAll('input')) i.checked = i.value === mode; },
  setSection: ({ visible = true, preset, clip, pose, points } = {}) => {
    if (preset) section.usePreset(preset, currentFrame(), current.positions);
    if (points) section.setPoints(points);
    if (pose) section.setPose(pose);
    if (clip) section.clip = clip;
    section.visible = visible;
    refreshSection();
  },
  frame: (view, target) => viewer.frame(view, target ? socketPoints(target === 'adapter') : undefined),
  exportSnapshot: () => bench.exportSnapshot(),
  openSnapshot: (json) => bench.openSnapshot(json),
  renderNow: () => viewer.drawn(viewer.render()),
  /** Draws and returns the canvas as a data URL. Both must happen in one task. */
  picture: () => { viewer.render(); return viewer.canvas.toDataURL('image/png'); },
  /** Applies an edit and resolves with its timings once the frame after the draw arrives. */
  timedEdit: (patch) => new Promise((resolve) => { waiters.push(resolve); bench.commit(patch); }),
};

try {
  await bench.init();
  buildChrome();
  await bench.loadFixture('round');
  window.__sd.ready = true;
} catch (error) {
  console.error(error);
  $('viewport').append(h('p', { class: 'guide', style: 'top:12px;bottom:auto' }, `The editor could not start: ${error.message}`));
}
