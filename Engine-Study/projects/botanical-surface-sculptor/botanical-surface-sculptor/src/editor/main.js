// Botanical Surface Sculptor: page assembly and the wiring between state, 3D view and panel.
//
// window.__bss (for the browser check):
//   getState()              {request, fixture, status, phase, displayed, layerId, branchId, tool, view, canUndo, canRedo}
//                           `status` is the latest build's state; `displayed` is false when that build was refused
//   getResult()             last valid core result, the one on screen
//   getAttempt()            latest core result, including refused ones
//   setRequest(r)           applies a request as one undo step; resolves when built and checked
//   getDisplayedPositions() the Float32 array of the position attribute uploaded to the GPU
//   stats                   draw counts, GPU resource counts and timings
import * as core from '../core/index.js';
import { AddressIndex } from './addressIndex.js';
import { App, isShown } from './app.js';
import { Brush, MIN_BRUSH } from './brush.js';
import { el, format, icon, iconButton, segmented, slider, toggle } from './controls.js';
import { EXAMPLES, originalLeaf } from './examples.js';
import { download, exportOBJ, exportRecipe, exportSnapshot, fileName, makePreset, presetStore, readDocument } from './files.js';
import { addLayer, layersPanel } from './layersPanel.js';
import { measurePanel } from './measurePanel.js';
import { Overlay } from './overlay.js';
import { cutLeaf, SectionPlot, sectionPlane } from './section.js';
import { shapePanel } from './shapePanel.js';
import { Viewport } from './viewport.js';
import { branchName, explain, STATUS } from './words.js';

const root = document.getElementById('app');
const app = new App();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- page --------------------------------------------------------------------

const stage = el('div.stage', { id: 'stage' });
let viewport;
try { viewport = new Viewport(stage); } catch (err) {
  root.replaceChildren(el('div.fatal', {}, el('h1', { text: 'The 3D view could not start' }), el('p', { text: 'This browser did not provide WebGL 2. Turn on hardware acceleration, or open the page in a current version of Chrome, Edge, Firefox or Safari.' })));
  throw err;
}
viewport.canvas.tabIndex = 0;
viewport.canvas.setAttribute('role', 'application');
viewport.canvas.setAttribute('aria-label', '3D leaf. Arrow keys turn it, plus and minus zoom, F fits it to the view.');
const overlay = new Overlay(stage, viewport);
const brush = new Brush(app, viewport);

const live = el('div.sr', { 'aria-live': 'polite' });
const note = el('div.note', { hidden: true, role: 'status' });
const alertBox = el('div.alert', { hidden: true, role: 'alert' });
const label = el('button.sheet-label', { type: 'button', title: 'Open measurements', onclick: () => openTab('measure') });
stage.append(alertBox, note, label);

const undoButton = iconButton('undo', 'Undo', () => app.undo(), { id: 'undo' });
const redoButton = iconButton('redo', 'Redo', () => app.redo(), { id: 'redo' });
const resetButton = el('button.plain', { type: 'button', id: 'reset', title: 'Return to the original leaf. You can undo this.', text: 'Reset', onclick: () => { stopDemo(); app.load({ ...originalLeaf(), label: 'Reset' }).then(() => viewport.fit()); } });
const demoButton = el('button.primary', { type: 'button', id: 'demo', onclick: () => (demo ? stopDemo() : runDemo()) });
const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'open-file', onchange: async () => { const f = fileInput.files[0]; fileInput.value = ''; if (f) await openText(await f.text(), plainName(f.name)); } });

/** "oak.preset.json" -> "oak" */
function plainName(file) { return file.replace(/\.json$/i, '').replace(/\.(preset|recipe|snapshot)$/i, ''); }

function menu(id, text, build) {
  const pop = el('div.menu', { id: `${id}-menu`, popover: 'auto' });
  const button = el('button.plain', { type: 'button', id, popovertarget: `${id}-menu`, 'aria-expanded': 'false' }, text, el('span.caret', { 'aria-hidden': 'true', text: '▾' }));
  pop.addEventListener('beforetoggle', (e) => { if (e.newState === 'open') { pop.replaceChildren(...build(pop)); const r = button.getBoundingClientRect(); pop.style.top = `${r.bottom + 6}px`; pop.style.right = `${Math.max(8, innerWidth - r.right)}px`; } });
  pop.addEventListener('toggle', (e) => { button.setAttribute('aria-expanded', String(e.newState === 'open')); if (e.newState === 'open') pop.querySelector('button, input')?.focus(); });
  return [button, pop];
}
const item = (pop, text, hint, action, props = {}) => el('button.menu-item', { type: 'button', ...props, onclick: () => { pop.hidePopover(); action(); } }, el('span', { text }), hint ? el('small', { text: hint }) : null);

const examplesMenu = menu('examples', 'Examples', (pop) => {
  const out = [];
  let group = '';
  for (const e of EXAMPLES) {
    if (e.group !== group) { group = e.group; out.push(el('h4', { text: group })); }
    out.push(item(pop, e.name, e.text, () => openExample(e), { 'data-example': e.id }));
  }
  return out;
});
const saveMenu = menu('save', 'Save and open', (pop) => {
  const name = el('input', { type: 'text', value: app.title ?? 'My leaf', 'aria-label': 'Name', maxLength: 60 });
  const wanted = () => name.value.trim() || 'My leaf';
  const saved = presetStore.list();
  const clash = el('div.menu-clash', { hidden: true, role: 'alert' });
  const keep = (title) => {
    const preset = makePreset(app, title);
    pop.hidePopover();
    if (!presetStore.save(preset)) { say('This browser does not allow saving here. Save a preset file instead.', 9000); return; }
    afterSaving(title, `Saved “${title}” in this browser.`);
  };
  const saveHere = () => {
    const title = wanted();
    if (!presetStore.has(title)) { keep(title); return; }
    let n = 2; while (presetStore.has(`${title} ${n}`)) n++;
    clash.replaceChildren(el('p', { text: `“${title}” is already saved here.` }), el('div.button-row', {},
      el('button.small', { type: 'button', id: 'save-replace', text: 'Replace it', onclick: () => keep(title) }),
      el('button.small', { type: 'button', id: 'save-both', text: `Save as “${title} ${n}”`, onclick: () => keep(`${title} ${n}`) })));
    clash.hidden = false;
    clash.querySelector('button').focus();
  };
  name.addEventListener('input', () => { clash.hidden = true; });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveHere(); });
  return [
    el('h4', { text: 'This leaf' }),
    app.attempt && !app.attempt.ok ? el('p.menu-warning', {}, icon('warn'), el('span', { text: 'The current settings cannot be built. You can save them to work on later, but they will open with the same problem.' })) : null,
    el('div.menu-row', {}, name, el('button.small', { type: 'button', id: 'save-browser', text: 'Save in this browser', onclick: saveHere })), clash,
    item(pop, 'Save preset file', 'Leaf, layers and settings, to reopen later', () => { const title = wanted(); download(fileName(title, '.preset.json'), JSON.stringify(makePreset(app, title), null, 1)); afterSaving(title, 'Preset file saved.'); }, { id: 'save-preset' }),
    item(pop, 'Open a file…', 'Preset, recipe or snapshot', () => fileInput.click(), { id: 'open' }),
    saved.length ? el('h4', { text: 'Saved in this browser' }) : null,
    ...saved.map((p) => el('div.menu-row', {}, el('button.menu-item', { type: 'button', 'data-preset': p.name, onclick: () => { pop.hidePopover(); openText(JSON.stringify(p), p.name); } }, el('span', { text: p.name })),
      iconButton('trash', `Remove ${p.name}`, (e) => { presetStore.remove(p.name); e.currentTarget.parentElement.remove(); }))),
    el('h4', { text: 'Export' }),
    item(pop, 'Layer recipe', 'Layers only, to use on other leaves', () => { download(fileName(app.title, '.recipe.json'), exportRecipe(app)); say('Recipe saved.'); }, { id: 'export-recipe' }),
    item(pop, 'Snapshot', 'The evaluated mesh with all its data (JSON)', () => exportGood('.snapshot.json', exportSnapshot), { id: 'export-snapshot' }),
    item(pop, 'OBJ mesh', 'For other 3D programs, in mm. Shading detail is not included.', () => exportGood('.obj', exportOBJ), { id: 'export-obj' }),
  ].filter(Boolean);
});

/** Name the leaf after its file, and say so if what was saved has no valid surface yet. */
async function afterSaving(title, text) {
  app.title = title; app.markSaved();
  const attempt = await app.settled();
  if (attempt?.ok && app.showsOwnLeaf) app.goodTitle = title;
  updateLabel();
  say(attempt?.ok ? text : `${text} These settings cannot be built yet, so they will open with the same problem.`, attempt?.ok ? 5000 : 9000);
}

function exportGood(suffix, make) {
  if (!app.result) return;
  download(fileName(app.shownTitle, suffix), make(app), suffix === '.obj' ? 'text/plain' : 'application/json');
  say(app.attempt.ok ? 'Export saved.' : `Exported “${app.shownTitle}” as it is on screen, because the current settings cannot be built.`);
}

const header = el('header.top', {},
  el('h1', {}, 'Botanical Surface Sculptor'),
  el('div.actions', {}, undoButton, redoButton, resetButton, el('span.divider'), ...examplesMenu, ...saveMenu, demoButton), fileInput);

// View controls: what is drawn, above the leaf; where it is seen from, below it.
const surfaceControl = segmented({ label: 'Surface shown', name: 'surface', value: app.view.surface, options: [['base', 'Base surface', 'The smooth form without patterns'], ['geometry', 'True geometry', 'Exactly the mesh that is exported'], ['detail', 'Geometry + shading detail', 'Adds fine detail that exists only in the picture']], onChange: (v) => app.setView({ surface: v }) });
const lookControl = segmented({ label: 'Look', name: 'look', value: app.view.look, options: [['natural', 'Natural'], ['blue', 'Matte blue'], ['wire', 'Wire'], ['unlit', 'Unlit', 'Flat colour with no lighting; use it with the section']], onChange: (v) => app.setView({ look: v, ...(v === 'unlit' ? { section: true } : {}) }) });
const toolControl = segmented({ label: 'Tool', name: 'tool', value: 'move', options: [['move', 'Turn', 'Drag to turn the leaf, click a vein to edit it'], ['paint', 'Paint', 'Drag on the leaf to paint relief']], onChange: (v) => app.setTool(v) });
const VIEW_NAMES = [['perspective', 'Perspective'], ['top', 'Top'], ['side', 'Side'], ['front', 'Front']];
const cameraButtons = el('div.button-set', { role: 'group', 'aria-label': 'View from' }, VIEW_NAMES.map(([k, t]) => el('button', { type: 'button', 'data-view': k, text: t, title: k === 'perspective' ? 'Perspective view' : `${t} view, true to scale`, onclick: () => goTo(k) })));
const zoomButtons = el('div.button-set', { role: 'group', 'aria-label': 'Zoom' }, iconButton('minus', 'Zoom out', () => viewport.nudge({ zoom: 1 / 1.25 })), el('button', { type: 'button', id: 'fit', text: 'Fit', title: 'Fit the leaf to the view (F)', onclick: () => viewport.fit() }), iconButton('plus', 'Zoom in', () => viewport.nudge({ zoom: 1.25 })));
const TOGGLES = [['hold', 'Hold camera', 'Keep this exact view while you edit'], ['landmarks', 'Landmarks', 'Ten points to follow through every change'], ['compare', 'Smooth leaf', 'The same form without patterns, at the same angle'], ['section', 'Section', 'Cut the leaf and draw the cut to scale'], ['grazing', 'Grazing light', 'Light from close to the surface, to show relief'], ['diagnostics', 'Problem areas', 'Mark detail that is too fine and triangles that fold']];
const toggles = Object.fromEntries(TOGGLES.map(([k, t, title]) => [k, toggle({ label: t, name: k, title, value: app.view[k], onChange: (v) => app.setView({ [k]: v }) })]));
const lightControl = slider({ label: 'Light from', unit: '°', min: 0, max: 360, step: 1, value: app.view.lightAzimuth, name: 'light', onLive: (v) => app.setView({ lightAzimuth: v }), onCommit: (v) => app.setView({ lightAzimuth: v }) });
lightControl.classList.add('inline-slider');

// Section dock
const plot = new SectionPlot();
const cutSliders = {
  u: slider({ label: 'Position', unit: '%', min: 0, max: 100, step: 0.5, scale: 100, value: app.view.cut.u, name: 'cut.u', onLive: (u) => app.setView({ cut: { u } }), onCommit: (u) => app.setView({ cut: { u } }) }),
  v: slider({ label: 'Sideways', unit: '%', min: -95, max: 95, step: 1, scale: 100, value: app.view.cut.v, name: 'cut.v', onLive: (v) => app.setView({ cut: { v } }), onCommit: (v) => app.setView({ cut: { v } }) }),
  angle: slider({ label: 'Turn', unit: '°', min: -90, max: 90, step: 1, value: app.view.cut.angle, name: 'cut.angle', onLive: (angle) => app.setView({ cut: { angle } }), onCommit: (angle) => app.setView({ cut: { angle } }) }),
};
const cutAway = toggle({ label: 'Hide near part', name: 'cutaway', value: false, title: 'Hide the part of the leaf before the cut', onChange: (v) => app.setView({ cut: { cutAway: v } }) });
const dock = el('section.dock', { hidden: true, 'aria-label': 'Section' },
  el('div.dock-controls', {}, el('div.group-head', {}, el('h3', { text: 'Section' }), el('div.button-set', {}, el('button', { type: 'button', text: 'Across', onclick: () => app.setView({ cut: { angle: 0 } }) }), el('button', { type: 'button', text: 'Lengthwise', onclick: () => app.setView({ cut: { angle: 90 } }) }))),
    cutSliders.u, cutSliders.v, cutSliders.angle, cutAway),
  el('div.dock-plot', {}, plot.node, el('div.plot-foot', {}, plot.readout, el('p.legend', {}, el('span.key-surface'), 'surface', el('span.key-base'), 'smooth form'))));

const viewer = el('main.viewer', {},
  el('div.bar.bar-top', {}, toolControl, surfaceControl, lookControl),
  stage, dock,
  el('div.bar.bar-bottom', {}, cameraButtons, zoomButtons, el('div.toggles', {}, Object.values(toggles)), lightControl));

// Panel with tabs
const panels = { shape: shapePanel(app), layers: layersPanel(app, brush), measure: measurePanel(app, { showProblem }) };
const TABS = [['shape', 'Leaf shape'], ['layers', 'Layers'], ['measure', 'Measurements']];
const tabList = el('div.tabs', { role: 'tablist', 'aria-label': 'Controls' }, TABS.map(([k, t]) => el('button', { type: 'button', role: 'tab', id: `tab-${k}-button`, 'aria-controls': `tab-${k}`, text: t, onclick: () => openTab(k) })));
tabList.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!d) return;
  const i = (TABS.findIndex(([k]) => k === tab) + d + TABS.length) % TABS.length;
  openTab(TABS[i][0]); document.getElementById(`tab-${TABS[i][0]}-button`).focus();
});
let tab = 'layers';
function openTab(k) {
  tab = k;
  for (const [key] of TABS) {
    const b = tabList.querySelector(`#tab-${key}-button`);
    b.setAttribute('aria-selected', String(key === k)); b.tabIndex = key === k ? 0 : -1;
    panels[key].hidden = key !== k;
  }
  panels[k].redraw?.();
}
root.replaceChildren(header, el('div.work', {}, viewer, el('aside.panel', { 'aria-label': 'Leaf controls' }, tabList, ...Object.values(panels))), live);
openTab('shape');

// ---- messages ----------------------------------------------------------------

let noteTimer = 0;
function say(text, ms = 5000) {
  note.textContent = text; note.hidden = false; live.textContent = text;
  clearTimeout(noteTimer);
  if (ms) noteTimer = setTimeout(() => { note.hidden = true; }, ms);
}
app.on('note', (e) => say(e.detail));

/** The label always describes the leaf on screen, also while a newer one is refused. */
function updateLabel() {
  const a = app.attempt, form = { ...(app.goodFixture ?? app.fixture).form, ...(app.goodRequest ?? app.request).form };
  const shaping = app.phase === 'shaping' || a?.live;
  const s = a ? STATUS[a.status] ?? STATUS['numerical-failure'] : null;
  const width = form.widthLeft + form.widthRight, refused = !!a && !a.ok && !shaping, idle = !shaping && app.phase !== 'checking';
  const wanted = app.title ?? app.fixture.name, other = refused && wanted !== app.shownTitle;
  const counts = app.rebind?.from ? app.rebind.vertices : null;
  label.className = `sheet-label ${shaping ? 'shaping' : a?.status ?? ''}`;
  label.replaceChildren(
    el('span.label-title', { text: app.shownTitle ?? 'Untitled leaf' }),
    el('span.label-size', { text: `${format(form.length, 1)} × ${format(width, 1)} mm` }),
    refused && idle ? el('span.label-kept', { text: 'Last good leaf' }) : '',
    s ? el('span.label-status', {}, shaping ? el('span.dot') : icon(s.icon), el('span', { text: shaping ? 'Shaping…' : !idle ? 'Checking…' : other ? `“${wanted}” cannot be built` : s.label })) : '',
    idle && a?.ok && (counts?.added || counts?.removed) ? el('span.label-rebind', { title: 'The mesh was laid out again to follow your change. Measurements has the exact numbers.', text: 'Surface re-fitted to your change' }) : '');
}

function updateAlert() {
  const a = app.attempt;
  if (!a || a.ok) { alertBox.hidden = true; return; }
  const errors = a.diagnostics.filter((d) => d.severity === 'error');
  const first = errors[0] ?? a.diagnostics[0];
  const t = first ? explain(first, app.layerName) : { title: STATUS[a.status].label, body: STATUS[a.status].text };
  const key = `${a.status}|${t.title}|${t.body}|${errors.length}|${app.showsOwnLeaf || app.shownTitle}`;
  alertBox.hidden = false;
  if (alertBox.dataset.key === key) return;
  alertBox.dataset.key = key;
  alertBox.replaceChildren(icon(a.status === 'infeasible' ? 'cross' : 'warn'), el('div', {},
    el('strong', { text: `${STATUS[a.status].label}: ${t.title.charAt(0).toLowerCase()}${t.title.slice(1)}` }), el('p', { text: `${t.body} ${app.showsOwnLeaf ? 'You are still seeing the last good leaf.' : `You are still seeing the previous leaf, “${app.shownTitle}”.`}${errors.length > 1 ? ` ${errors.length - 1} more in Measurements.` : ''}` }),
    el('div.button-row', {}, el('button.small', { type: 'button', id: 'back-to-good', text: 'Return to last good leaf', onclick: () => { note.hidden = true; app.backToGood(); } }),
      app.showsOwnLeaf && first?.witness?.triangles?.length ? el('button.small', { type: 'button', text: 'Show where', onclick: () => showProblem(first) }) : null)));
}
viewport.onContextLost = (lost) => say(lost ? 'The graphics card paused this page. Your work is kept; the view returns by itself.' : 'The view is back.', lost ? 0 : 3000);

// ---- showing results -----------------------------------------------------------

let index = null;
function addressIndex() {
  const m = app.result?.mesh;
  if (!m) return null;
  if (index?.topologyId !== m.topologyId || index.indices !== m.indices) index = new AddressIndex(m);
  return index;
}

let shownResult = null;
app.on('result', () => {
  const { result, attempt } = app;
  if (result && result !== shownResult) {
    shownResult = result;
    viewport.setMesh(result.mesh);
    drawTints(true);
    const ix = addressIndex();
    overlay.setLandmarks((result.landmarks ?? []).map((l) => ({ ...l, basePosition: l.address.region === 'stem' ? l.position : ix.read(l.address.u, l.address.v, result.mesh.basePositions, 3) ?? l.position })));
    drawSection();
  } else drawTints(false);
  const mark = !attempt.ok && app.showsOwnLeaf; // on another leaf the marks would mean nothing
  viewport.setRejected(mark ? attempt.rejected : null, mark ? rejectedTriangles(attempt) : []);
  viewport.setRejectedVisible(app.view.diagnostics);
  updateLabel(); updateAlert();
  if (!attempt.live) bakeDetail();
});

/** The core's witnesses, plus every triangle that faces against the smooth surface below it. */
function rejectedTriangles({ rejected, diagnostics }) {
  const found = new Set(diagnostics.filter((d) => d.severity === 'error').flatMap((d) => d.witness?.triangles ?? []));
  if (rejected && diagnostics.some((d) => d.code === 'FOLDED')) {
    const { positions: p, baseNormals: n, indices } = rejected;
    for (let t = 0; t < indices.length; t += 3) {
      const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const facing = (uy * vz - uz * vy) * (n[a] + n[b] + n[c]) + (uz * vx - ux * vz) * (n[a + 1] + n[b + 1] + n[c + 1]) + (ux * vy - uy * vx) * (n[a + 2] + n[b + 2] + n[c + 2]);
      if (facing < 0) found.add(t / 3);
    }
  }
  return [...found];
}

// Vein pigment, selected branch and undersampled areas, per vertex.
let markKey = '';
function drawTints(force) {
  const { result } = app;
  if (!result) return;
  const { mesh } = result, n = mesh.height.length;
  let vein = null;
  if (force) {
    vein = new Float32Array(n);
    for (const l of app.goodRequest.layers) {
      const h = l.type === 'veins' ? mesh.layerHeights?.[l.id] : null;
      if (!h || !(l.strength > 0)) continue;
      const k = 1 / Math.max(0.12, l.strength);
      for (let i = 0; i < n; i++) if (h[i]) vein[i] = Math.max(vein[i], Math.min(1, Math.abs(h[i]) * k));
    }
  }
  const key = JSON.stringify([app.layerId, app.branchId]);
  if (force || key !== markKey) {
    markKey = key;
    const mark = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) mark[2 * i + 1] = mesh.undersampled?.[i] ? 1 : 0;
    const path = selectedPath();
    if (path) {
      const line = restLine(path), half = Math.max(0.7, path.width0 * 0.5);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (let i = 0; i < n; i++) {
        const x = mesh.rest[2 * i], y = mesh.rest[2 * i + 1];
        if (x < x0 - half || x > x1 + half || y < y0 - half || y > y1 + half) continue;
        mark[2 * i] = Math.max(0, 1.15 - distanceToLine(line, x, y) / half);
      }
    }
    viewport.setTints({ vein, mark });
  }
  // On the smooth form only problems of the form itself are marked.
  const ofForm = result.diagnostics.some((d) => d.code === 'UNDERSAMPLED' && !d.layers?.length);
  viewport.setMarkVisibility({ under: app.view.diagnostics && (app.view.surface !== 'base' || ofForm), selected: !!app.branchId });
}

const selectedPath = () => (app.branchId ? app.result?.networks?.[app.layerId]?.paths.find((p) => p.id === app.branchId) : null);
const restLines = new WeakMap();
/** A vein path in the leaf's flattened layout, in mm. */
function restLine(path) {
  const cached = restLines.get(path);
  if (cached) return cached;
  const ix = addressIndex(), out = [];
  for (const [u, v] of path.points) { const p = ix.read(u, v, app.result.mesh.rest, 2); if (p) out.push(p); }
  restLines.set(path, out);
  return out;
}
function distanceToLine(line, x, y) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, l2 = dx * dx + dy * dy || 1e-12;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
    best = Math.min(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
  }
  return Math.sqrt(best);
}

/** The visible vein nearest to a picked point, if the point lies on or right beside it. */
function veinAt(hit) {
  if (!app.showsOwnLeaf) return null; // its veins are not the ones being edited
  const { mesh, networks } = app.result, ids = [0, 1, 2].map((c) => mesh.indices[3 * hit.triangle + c]);
  const at = [0, 1].map((k) => ids.reduce((a, id, c) => a + hit.weights[c] * mesh.rest[2 * id + k], 0));
  if (ids.every((id) => mesh.addresses[2 * id] <= 0)) return null;
  let best = null;
  const slack = Math.min(1.2, 6 / viewport.pixelsPerMm());
  for (const l of app.goodRequest.layers) {
    if (l.type !== 'veins' || !isShown(l, app.goodRequest.layers)) continue;
    for (const p of networks[l.id]?.paths ?? []) {
      const d = distanceToLine(restLine(p), ...at) - p.width0 * 0.4;
      // The midrib is wide; a side vein leaving it should win close to the junction.
      const score = d + (/midrib/i.test(p.id) ? 0.3 : 0);
      if (d < slack && (!best || score < best.score)) best = { layer: l.id, id: p.id, score };
    }
  }
  return best;
}

// Shading detail is baked by the core on request and only affects the picture.
let bakedKey = null, baking = false;
async function bakeDetail() {
  if (app.view.surface !== 'detail' || baking || !app.goodRequest) return;
  const carried = app.goodRequest.layers.some((l) => l.carrier === 'shading' && isShown(l, app.goodRequest.layers));
  const key = carried ? JSON.stringify([app.goodRequest.layers, app.goodRequest.form, app.goodFixture.id]) : 'none';
  if (key === bakedKey) return;
  baking = true;
  try {
    const bake = carried ? await app.engine.call('bake', [app.goodRequest, app.goodFixture, { nu: 2048, nv: 512 }]) : null;
    viewport.setDetail(bake);
    bakedKey = key;
  } catch (err) { say(`Shading detail could not be drawn: ${err.message}`); bakedKey = key; } finally { baking = false; }
  bakeDetail();
}

// ---- section -------------------------------------------------------------------

function drawSection() {
  const { section, cut, surface } = app.view, mesh = app.result?.mesh;
  if (!section || !mesh) { viewport.setSection(null); return; }
  const plane = sectionPlane(addressIndex(), mesh, cut);
  if (!plane) return;
  const result = cutLeaf(mesh, plane, surface === 'base');
  viewport.setSection(plane, { polylines: result.polylines3d, cutAway: cut.cutAway });
  const lengthwise = Math.abs(cut.angle) > 45;
  plot.set(result, lengthwise ? (cut.angle > 0 ? ['Base side', 'Tip side'] : ['Tip side', 'Base side']) : ['Left half', 'Right half']);
}

// ---- view state ------------------------------------------------------------------

function goTo(name) {
  if (viewport.hold) { say('The camera is held. Release “Hold camera” to change the view.'); return; }
  viewport.setView(name);
  markCamera();
}
function markCamera() { for (const b of cameraButtons.children) b.setAttribute('aria-pressed', String(b.dataset.view === (viewport.viewName ?? (viewport.camera === viewport.perspective ? 'perspective' : '')))); }
viewport.onRender(markCamera);

function applyView(patch = app.view) {
  const v = app.view;
  surfaceControl.set(v.surface); lookControl.set(v.look);
  for (const [k, t] of Object.entries(toggles)) t.set(v[k]);
  if ('look' in patch) viewport.setLook(v.look);
  if ('surface' in patch) { viewport.setSurface(v.surface); drawTints(false); bakeDetail(); }
  if ('compare' in patch && viewport.comparing !== v.compare) { viewport.setComparing(v.compare); if (viewport.viewName) viewport.fit(); }
  if ('hold' in patch) viewport.setHold(v.hold);
  if ('landmarks' in patch) { overlay.showLandmarks = v.landmarks; viewport.requestRender(); }
  if ('grazing' in patch || 'lightAzimuth' in patch) viewport.setLight({ grazing: v.grazing, azimuth: v.lightAzimuth });
  if ('diagnostics' in patch) { viewport.setRejectedVisible(v.diagnostics); drawTints(false); }
  lightControl.set(v.lightAzimuth); lightControl.hidden = !v.grazing;
  if ('section' in patch || 'cut' in patch || 'surface' in patch) {
    if (dock.hidden === v.section) {
      const named = viewport.viewName;
      dock.hidden = !v.section;
      if (named) requestAnimationFrame(() => { viewport.resize(); viewport.fit(); });
    }
    for (const k of ['u', 'v', 'angle']) cutSliders[k].set(v.cut[k]);
    cutAway.set(v.cut.cutAway);
    drawSection();
  }
}
app.on('view', (e) => applyView(e.detail));
app.on('selection', () => { drawTints(false); if (app.branchId) openTab('layers'); });
app.on('tool', () => { toolControl.set(app.tool); viewport.setPainting(app.tool === 'paint'); stage.classList.toggle('painting', app.tool === 'paint'); if (app.tool === 'paint') { const t = brush.target(); if (t) app.select(t.id); else addLayer(app, 'strokes'); openTab('layers'); if (!sessionHint.paint) { sessionHint.paint = true; say('Drag on the leaf to paint. Drag with the right button, or hold Space, to turn it.', 6000); } } });
const sessionHint = {};
app.on('request history', () => {
  undoButton.disabled = !app.canUndo; redoButton.disabled = !app.canRedo;
  undoButton.title = app.canUndo ? `Undo: ${app.undoLabel}` : 'Nothing to undo';
  redoButton.title = app.canRedo ? `Redo: ${app.redoLabel}` : 'Nothing to redo';
  updateLabel();
});
app.on('fixture', () => { index = null; bakedKey = null; refit = true; remember(app.fixture); });
let refit = true;
app.on('result', () => { if (refit && app.attempt.ok && !app.attempt.live) { refit = false; if (!viewport.hold) viewport.setView(viewport.viewName ?? 'perspective'); } });

function showProblem(d) {
  const mesh = app.attempt.ok ? app.result.mesh : app.attempt.rejected ?? app.result.mesh;
  const ids = d.witness?.triangles?.length ? d.witness.triangles.slice(0, 400).flatMap((t) => [0, 1, 2].map((c) => mesh.indices[3 * t + c])) : (d.witness?.vertices ?? []).slice(0, 1200);
  if (!ids.length) return;
  if (viewport.hold) { say('The camera is held. Release “Hold camera” to move to the problem.'); return; }
  app.setView({ diagnostics: true });
  const points = [];
  // A small ball around each witness keeps some context in view.
  for (const id of ids) for (const [x, y, z] of [[4, 0, 0], [-4, 0, 0], [0, 4, 0], [0, -4, 0], [0, 0, 4]]) points.push(mesh.positions[3 * id] + x, mesh.positions[3 * id + 1] + y, mesh.positions[3 * id + 2] + z);
  viewport.frame(viewport.camera.position.clone().sub(viewport.controls.target).normalize(), points, 1.4);
}

// ---- pointer and keyboard ----------------------------------------------------------

const { canvas } = viewport;
let pointer = null, hoverQueued = null, spaceHeld = false;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (viewport.overSectionHandle(e.clientX, e.clientY)) {
    pointer = { kind: 'section', x: e.clientX, y: e.clientY };
    viewport.controls.enabled = false; canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation();
    return;
  }
  if (app.tool === 'paint' && !(spaceHeld || e.altKey)) {
    const hit = viewport.pick(e.clientX, e.clientY);
    if (hit && brush.begin(hit)) { pointer = { kind: 'paint' }; canvas.setPointerCapture(e.pointerId); }
    e.stopImmediatePropagation();
    return;
  }
  pointer = { kind: 'click', x: e.clientX, y: e.clientY, moved: false };
}, true);
// The page's own listener is registered before the camera's would matter: hand over the left button in time.
stage.addEventListener('pointerdown', (e) => viewport.setLeftOrbits(spaceHeld || e.altKey), true);
canvas.addEventListener('pointermove', (e) => {
  if (pointer?.kind === 'section') {
    const mm = viewport.sectionDrag(e.clientX - pointer.x, e.clientY - pointer.y);
    pointer.x = e.clientX; pointer.y = e.clientY;
    const { cut } = app.view, across = Math.cos((cut.angle * Math.PI) / 180), side = Math.sin((cut.angle * Math.PI) / 180);
    const length = app.result.metrics?.length?.achieved ?? app.request.form.length ?? app.fixture.form.length;
    const half = app.request.form.widthLeft ?? app.fixture.form.widthLeft;
    app.setView({ cut: { u: Math.min(1, Math.max(0, cut.u + (mm * across) / length)), v: Math.min(0.95, Math.max(-0.95, cut.v + (mm * side) / half)) } });
    return;
  }
  if (pointer?.kind === 'click' && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 4) pointer.moved = true;
  const queued = !!hoverQueued;
  hoverQueued = { x: e.clientX, y: e.clientY, buttons: e.buttons };
  if (!queued) requestAnimationFrame(() => {
    const h = hoverQueued; hoverQueued = null;
    if (!h || !app.result) return;
    if (pointer?.kind === 'paint') { const hit = viewport.pick(h.x, h.y); brush.hover(hit); brush.extend(hit); return; }
    if (h.buttons) return;
    if (viewport.overSectionHandle(h.x, h.y)) { canvas.style.cursor = 'grab'; return; }
    const hit = viewport.pick(h.x, h.y);
    if (app.tool === 'paint') { brush.hover(hit); canvas.style.cursor = hit ? 'none' : 'default'; } else canvas.style.cursor = hit && veinAt(hit) ? 'pointer' : 'default';
  });
});
const release = (e) => {
  const p = pointer; pointer = null;
  if (p?.kind === 'section') viewport.controls.enabled = !viewport.hold;
  if (p?.kind === 'paint') brush.end();
  if (p?.kind === 'click' && !p.moved && e.type === 'pointerup' && app.tool === 'move') {
    const hit = viewport.pick(e.clientX, e.clientY), vein = hit && veinAt(hit);
    if (vein) app.select(vein.layer, vein.id); else if (app.branchId) app.select(app.layerId);
  }
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { if (!pointer) viewport.setCursor(null); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

const typing = (t) => t instanceof HTMLElement && (t.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]), select, textarea') || t.isContentEditable);
addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (typing(e.target) || document.querySelector('dialog[open]')) return;
  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); app.redo(); return; }
  if (mod) return;
  if (e.target === canvas) {
    const turn = { arrowleft: { azimuth: -7.5 }, arrowright: { azimuth: 7.5 }, arrowup: { tilt: -6 }, arrowdown: { tilt: 6 }, '+': { zoom: 1.2 }, '=': { zoom: 1.2 }, '-': { zoom: 1 / 1.2 } }[k];
    if (turn) { e.preventDefault(); viewport.nudge(turn); return; }
  }
  if (k === ' ' && (e.target === canvas || e.target === document.body) && app.tool === 'paint') { spaceHeld = true; e.preventDefault(); return; }
  if (e.target.matches?.('button, input, select, summary') && k !== 'escape') return;
  if (k === 'f') viewport.fit();
  if (k === 'b') app.setTool('paint');
  if (k === 'v') app.setTool('move');
  if (k === '[' || k === ']') { app.brush.radius = Math.min(6, Math.max(MIN_BRUSH, app.brush.radius * (k === ']' ? 1.2 : 1 / 1.2))); app.emit('brush'); if (viewport.cursor.visible) viewport.cursor.scale.setScalar(app.brush.radius); viewport.requestRender(); }
  if (k === 'escape') { if (brush.stroke) { pointer = null; brush.cancel(); } else if (app.branchId) app.select(app.layerId); else app.setTool('move'); }
});
addEventListener('keyup', (e) => { if (e.key === ' ') spaceHeld = false; });
addEventListener('blur', () => { spaceHeld = false; });

// ---- demonstration -------------------------------------------------------------------

let demo = null;
const demoLabel = () => demoButton.replaceChildren(icon(demo ? 'stop' : 'play'), demo ? 'Stop' : 'Widen and curl');
demoLabel();
demoButton.title = 'Widens the left half and curls the tip, with the ten landmarks on';

async function runDemo() {
  if (app.fixture.kind !== 'blade') await app.load({ ...originalLeaf(), label: 'Original leaf' });
  const run = (demo = { stop: false });
  demoLabel();
  app.setTool('move');
  app.setView({ landmarks: true, surface: app.view.surface === 'base' ? 'geometry' : app.view.surface });
  openTab('shape');
  const start = { ...app.fixture.form, ...app.request.form };
  const end = { widthLeft: Math.min(start.widthLeft * 1.7, 60), tipCurl: start.tipCurl + 110 > 170 ? 170 : start.tipCurl + 110 };
  const shape = (k1, k2) => (r) => { r.form = { ...r.form, widthLeft: start.widthLeft + (end.widthLeft - start.widthLeft) * k1, tipCurl: start.tipCurl + (end.tipCurl - start.tipCurl) * k2 }; };
  const ease = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
  if (!viewport.hold) { viewport.setView('perspective', { frame: false }); viewport.frame(viewport.constructor.direction('perspective'), undefined, 1.38); viewport.viewName = 'perspective'; }
  say('Watch the ten landmarks: the left half widens, then the tip curls. The right half keeps its shape.', 0);
  const total = reducedMotion() ? 0 : 5200, t0 = performance.now();
  let last = null;
  const step = () => new Promise((done) => { const on = () => { app.removeEventListener('result', on); done(); }; app.addEventListener('result', on); });
  while (!run.stop && total) {
    const t = (performance.now() - t0) / total;
    if (t >= 1) break;
    last = shape(ease(t / 0.48), ease((t - 0.44) / 0.56));
    const drawn = step();
    app.live(last);
    await drawn;
    await new Promise(requestAnimationFrame);
  }
  const outcome = await app.commit('Widen and curl', run.stop ? () => {} : shape(1, 1));
  demo = null; demoLabel();
  if (outcome?.ok) say(run.stop ? 'Stopped here. Undo returns to where you started.' : 'Every vein and landmark kept its place on the leaf. Undo returns to where you started.', 8000);
  else note.hidden = true;
}
function stopDemo() { if (demo) demo.stop = true; }

// ---- examples, files and transfer ------------------------------------------------------

async function openExample(e) {
  stopDemo();
  note.hidden = true;
  const x = e.make();
  if (e.dialog === 'transfer') {
    const source = app.fixture, target = x.fixture;
    if (source.id === target.id) { say(`This already is the leaf “${target.name}”.`); return; }
    if (source.kind !== target.kind) { say('Open a leaf with landmarks first; a test patch has none in common.'); return; }
    openTransfer({ recipe: core.toRecipe(app.request, source), source, target, base: { ...core.defaultRequest(), form: { ...target.form } }, title: null, label: 'Move layers to another leaf', intro: 'Say which point on the new leaf corresponds to each point on this one. The veins and strokes follow these pairs.' });
    return;
  }
  const fixture = x.fixture ?? originalLeaf().fixture;
  if (app.view.hold) app.setView({ hold: false });
  app.setTool('move');
  app.setView({ landmarks: true, ...x.view });
  if (x.first) await app.load({ request: x.first, fixture, title: e.name, label: e.name });
  await app.load({ request: x.request, fixture, title: e.name, label: e.name });
  viewport.setView(x.camera ?? 'perspective');
  if (x.close) lookAt(x);
  openTab(app.attempt.ok ? 'layers' : 'measure');
  if (app.attempt.ok) say(e.text, 7000);
}

/** Frame a small area around an address; for a junction, the nearest one to that address. */
function lookAt({ close, junction }) {
  let { u, v } = close;
  if (junction) {
    const starts = Object.values(app.result.networks).flatMap((n) => n.paths).filter((p) => p.parent).map((p) => p.points[0]);
    if (starts.length) [u, v] = starts.reduce((a, b) => (Math.abs(b[0] - u) < Math.abs(a[0] - u) ? b : a));
    app.setView({ cut: { u: Math.min(1, u + 0.01), v: 0, angle: 0 } });
  }
  const c = addressIndex().read(u, v, app.result.mesh.positions, 3), r = close.radius;
  if (!c) return;
  const points = [];
  for (let i = 0; i < 12; i++) points.push(c[0] + r * Math.cos((i * Math.PI) / 6), c[1] + r * Math.sin((i * Math.PI) / 6), c[2]);
  viewport.frame(viewport.constructor.direction('perspective'), points, 1.05);
}

async function openText(text, name) {
  stopDemo();
  note.hidden = true;
  try {
    if (text.length > 2e6) say('Opening and checking the file…', 0);
    const doc = await readDocument(text, app, name);
    note.hidden = true;
    if (doc.match) { matchRecipe(doc.match, name); return doc; }
    await app.load({ request: doc.request, fixture: doc.fixture, title: doc.title, label: `Open ${doc.kind}` });
    if (!viewport.hold) viewport.fit();
    if (app.attempt.ok) say(`Opened ${doc.kind}${doc.title ? ` “${doc.title}”` : ''}.${doc.snapshot ? ` ${compareWithSnapshot(doc.snapshot)}` : ''}`, doc.snapshot ? 9000 : 5000);
    return doc;
  } catch (err) { say(err.message, 9000); return null; }
}
/** The leaf is rebuilt from the snapshot's settings; say whether that reproduces everything stored. */
function compareWithSnapshot({ same, differences, topologyId }) {
  if (same) return topologyId === app.result.mesh.topologyId ? 'The rebuilt leaf matches the stored one.' : 'Its stored surface was confirmed. The leaf shown has a freshly laid out mesh.';
  const moved = differences.find((d) => d.field === 'mesh.positions');
  if (moved && Number.isFinite(moved.largest)) return `The rebuilt leaf differs from the stored one by up to ${moved.largest < 0.0001 ? 'less than 0.0001' : format(moved.largest, 4)} mm.`;
  return moved ? 'The rebuilt leaf has a different mesh from the stored one.' : 'The surface matches the stored one, but some of the stored measurements or markings differ.';
}
addEventListener('beforeunload', (e) => { if (app.unsaved) e.preventDefault(); });
addEventListener('dragover', (e) => { if ([...e.dataTransfer?.types ?? []].includes('Files')) e.preventDefault(); });
addEventListener('drop', async (e) => { const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault(); openText(await f.text(), plainName(f.name)); });

/** Every leaf seen in this session, so that a recipe can be matched from the leaf it names. */
const leaves = new Map();
function remember(fixture) { leaves.set(fixture.id, fixture); }
for (const f of [core.defaultFixture(), core.heartFixture(), core.flatPatchFixture(), app.fixture]) remember(f);

/** A recipe from another leaf is never placed by guessing: its landmarks are matched by hand first. */
function matchRecipe(recipe, name) {
  const from = recipe.fixture ?? recipe.reference?.fixture, source = leaves.get(from), target = app.fixture;
  if (!source) { say(`This recipe was made on another leaf${from ? ` (“${from}”)` : ''}. Open a preset of that leaf first, then come back and open the recipe again. Nothing was changed.`, 12000); return; }
  if (source.kind !== target.kind) { say(`This recipe was made on “${source.name}”, which has no landmarks in common with “${target.name}”. Nothing was changed.`, 9000); return; }
  openTransfer({ recipe, source, target, base: app.request, title: app.title, label: `Open recipe “${name}”`, intro: `This recipe was made on “${source.name}”. Say which point on “${target.name}” corresponds to each of its points. The veins and strokes follow these pairs, and replace the layers on this leaf.` });
}

function openTransfer({ recipe, source, target, base, title, label: undoLabel, intro }) {
  const rows = source.landmarks.map((l) => {
    const pick = el('select', { 'aria-label': `Match for ${l.name}` }, el('option', { value: '', text: 'No match' }), target.landmarks.map((t) => el('option', { value: t.id, text: t.name, selected: t.id === l.id })));
    pick.dataset.source = l.id;
    return el('tr', {}, el('th', { scope: 'row' }, el('span.swatch', { style: `background:${l.color}` }), l.name), el('td', {}, pick));
  });
  const outcome = el('div.transfer-outcome');
  const go = el('button.primary', { type: 'button', id: 'transfer-go', text: 'Move the layers', onclick: async () => {
    const pairs = [...dialog.querySelectorAll('select')].filter((s) => s.value).map((s) => ({ source: s.dataset.source, target: s.value }));
    go.disabled = true;
    let r;
    try { r = await app.engine.call('transferRecipe', [recipe, source, target, pairs]); } catch (err) { r = { diagnostics: [{ code: 'STOPPED', severity: 'error', message: err.message }] }; }
    go.disabled = false;
    if (!r.recipe) { outcome.replaceChildren(...r.diagnostics.map((d) => { const t = explain(d, app.layerName); return el('div.message.error', {}, el('strong', { text: t.title }), el('p', { text: t.body })); })); return; }
    dialog.close();
    await app.load({ request: core.applyRecipe(base, r.recipe, target), fixture: target, title, label: undoLabel });
    showTransferNotes(r);
  } });
  const dialog = el('dialog.sheet-dialog', { 'aria-labelledby': 'transfer-title', onclose: () => dialog.remove() },
    el('h2', { id: 'transfer-title', text: 'Match the landmarks' }),
    el('p', { text: intro }),
    el('div.scroll', {}, el('table.match', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: source.name }), el('th', { scope: 'col', text: target.name }))), el('tbody', {}, rows))),
    outcome, el('div.button-row', {}, el('button.plain', { type: 'button', text: 'Cancel', onclick: () => dialog.close() }), go));
  document.body.append(dialog);
  dialog.showModal();
}
function showTransferNotes({ ambiguous = [], clipped = [] }) {
  const lines = [
    ...ambiguous.map((a) => `${a.side === 'L' ? 'Left' : a.side === 'R' ? 'Right' : 'Both'}, ${format(a.uRange[0] * 100, 0)}–${format(a.uRange[1] * 100, 0)} % from the base: ${a.reason}`),
  ];
  const cut = clipped.map((c) => `${branchName(c.motifId)}: ${c.reason}${Number.isFinite(c.amount) ? ` (${format(c.amount, 2)} ${c.units ?? ''})` : ''}`);
  if (!lines.length && !cut.length) { say('Everything found a place on the new leaf.'); return; }
  const dialog = el('dialog.sheet-dialog', { 'aria-labelledby': 'notes-title', onclose: () => dialog.remove() }, el('h2', { id: 'notes-title', text: 'What did not carry over exactly' }),
    el('div.scroll', {}, lines.length ? el('h3', { text: 'Areas without a clear match' }) : null, el('ul', {}, lines.map((t) => el('li', { text: t }))), cut.length ? el('h3', { text: 'Veins and strokes that meet the edge' }) : null, el('ul', {}, cut.map((t) => el('li', { text: t })))),
    el('div.button-row', {}, el('button.primary', { type: 'button', text: 'Close', onclick: () => dialog.close() })));
  document.body.append(dialog);
  dialog.showModal();
}

// ---- start -----------------------------------------------------------------------------

window.__bss = {
  getState: () => ({ request: structuredClone(app.request), fixture: structuredClone(app.fixture), status: app.attempt?.status ?? null, phase: app.phase, displayed: !!app.attempt?.ok, layerId: app.layerId, branchId: app.branchId, tool: app.tool, view: structuredClone(app.view), brush: { ...app.brush }, canUndo: app.canUndo, canRedo: app.canRedo }),
  getResult: () => app.result,
  getAttempt: () => app.attempt,
  setRequest: (r) => app.commit('Set request', (now) => { for (const k of Object.keys(now)) delete now[k]; Object.assign(now, structuredClone(r)); }),
  settled: () => app.settled(),
  getDisplayedPositions: () => viewport.displayedPositions(),
  get stats() { return { ...viewport.stats, gpu: viewport.gpuMemory(), engine: app.engine.mode, buildMs: { live: [...app.timings.live], settle: [...app.timings.settle] }, core: app.result?.timings ?? null }; },
  view: (patch) => app.setView(patch),
  camera: (name) => goTo(name),
  viewport,
};
applyView({ ...app.view });
app.start();
