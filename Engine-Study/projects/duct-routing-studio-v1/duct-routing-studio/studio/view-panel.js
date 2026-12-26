// Chrome around the 3D view: camera and layer controls, the refusal banner, the section cut bar.
import { createView3d } from './view3d.js';
import { STEPS } from './steps.js';
import { plainLock } from './locks.js';
import { button, fmt, h, segmented, stationText, sv, toggle, unitText } from './dom.js';

const LAYERS = [
  ['seam', 'Seam', 'Marked start of the material coordinate, along the crown'],
  ['flanges', 'Flanges', 'Fixed end loops'],
  ['beam', 'Beam', 'The obstruction'],
  ['envelope', 'Envelope', 'Clearance envelope: wall offset outward by the required clearance. Not a wall thickness.'],
  ['stations', 'Stations', 'The five control stations'],
  ['frames', 'Frames', 'Section frames: dark lines point to the crown, grey lines to the right'],
  ['diagnostics', 'Diagnostics', 'Witness points and the refused attempt'],
];

export function createViewPanel(app, host) {
  const stage = h('div', { class: 'stage' }), toolbar = h('div', { class: 'toolbar' }), cutBar = h('div', { class: 'cutbar' }), situation = h('div', { role: 'status', 'aria-live': 'polite' });
  host.append(toolbar, h('div', { class: 'situation' }, situation), stage, cutBar);
  const view = createView3d(app, stage);

  const views = segmented({ label: 'View direction', get: () => view.view, set: (v) => { view.setView(v); views.update(); },
    options: [['perspective', 'Perspective'], ['side', 'Side', 'Orthographic, looking along +y'], ['top', 'Top', 'Orthographic, looking down'], ['end', 'End', 'Orthographic, looking downstream']] });
  const hold = toggle({ label: 'Hold camera', title: 'While on, no edit, preset or review step moves the camera. View buttons still do.', get: () => view.held, set: (v) => { view.held = v; } });
  const style = segmented({ label: 'Surface style', get: () => view.layers.surface, set: (v) => { view.setLayer('surface', v); style.update(); }, options: [['surface', 'Surface'], ['wire', 'Wire', 'Triangle edges with hidden lines removed']] });
  const layers = LAYERS.map(([name, label, title]) => toggle({ label, title, get: () => view.layers[name], set: (v) => { view.setLayer(name, v); shellNote.hidden = !view.layers.envelope; } }));
  // On a narrow window the layer toggles fold into a menu behind this button.
  const layersBox = h('div', { class: 'layers', role: 'group', 'aria-label': 'Layers' }, layers.map((l) => l.el));
  const layersButton = button('Layers', () => layersButton.setAttribute('aria-expanded', String(layersBox.classList.toggle('open'))), { class: 'layers-button', 'aria-expanded': 'false' });
  document.addEventListener('pointerdown', (e) => { if (!layersBox.parentElement.contains(e.target)) { layersBox.classList.remove('open'); layersButton.setAttribute('aria-expanded', 'false'); } });
  toolbar.append(views.el, button('Fit', () => view.fit(), { title: 'Frame the whole scene from this direction' }), hold.el, style.el, h('div', { class: 'layers-host' }, layersButton, layersBox));
  view.onCamera(() => views.update());

  const shellNote = h('p', { class: 'shellnote', hidden: true });
  const axes = sv('svg', { class: 'axes', viewBox: '-26 -26 52 52', 'aria-hidden': 'true' });
  stage.append(shellNote, axes);
  const arms = ['x', 'y', 'z'].map((name) => { const line = sv('line'), text = sv('text', {}, name); axes.append(line, text); return { line, text }; });
  view.axes = (camera) => {
    const e = camera.matrixWorldInverse.elements;
    arms.forEach(({ line, text }, k) => {
      const X = e[4 * k] * 15, Y = -e[4 * k + 1] * 15, short = Math.hypot(X, Y) < 3;
      line.setAttribute('x2', X); line.setAttribute('y2', Y);
      text.setAttribute('x', X * 1.45); text.setAttribute('y', Y * 1.45);
      text.style.display = short ? 'none' : '';
    });
  };

  // Section cut
  const cutOn = toggle({ label: 'Section cut', get: () => app.cut.on, set: (v) => app.setCut({ on: v }) });
  const slider = h('input', { type: 'range', min: 0.005, max: 0.995, step: 0.005, 'aria-label': 'Section cut position along the duct', oninput: () => app.setCut({ s: Number(slider.value), on: true }) });
  const keep = segmented({ label: 'Side to keep', get: () => app.cut.keep, set: (v) => app.setCut({ keep: v }), options: [['upstream', 'Keep inlet'], ['downstream', 'Keep outlet']] });
  const at = h('output', { class: 'at' }), reading = h('output', { class: 'reading' });
  cutBar.append(cutOn.el, slider, at, keep.el, reading);

  function updateCut() {
    const { cut } = view;
    cutOn.update(); keep.update();
    slider.value = app.cut.s;
    at.textContent = `s ${fmt(app.cut.s)}`;
    if (!cut) reading.textContent = 'Slide to cut the displayed triangles';
    else if (!cut.closed) reading.textContent = 'The plane does not cut a closed outline here.';
    else reading.replaceChildren('Cut perimeter ', h('b', {}, `${fmt(cut.perimeter)} du`), ', area ', h('b', {}, `${fmt(cut.area)} du²`), `, ${cut.triangles} triangles${cut.loops > 1 ? `, nearest of ${cut.loops} outlines` : ''}`);
  }

  function update() {
    const { attempt } = app.session, { stale } = app;
    situation.classList.toggle('refused', stale);
    if (stale) {
      const issue = attempt.issues[0], numbers = refusalNumbers(issue);
      situation.replaceChildren(h('strong', {}, 'Showing last valid result', numbers && h('span', { class: 'numbers' }, numbers)), h('p', {}, issue.message, attempt.mesh ? ' The refused attempt is drawn as red wire.' : ''));
    } else {
      const { step, name } = app.origin, note = app.edited ? 'Your own version. Pick a review step to load it fresh, or keep designing.' : STEPS[step]?.note ?? 'Loaded from outside the review sequence.';
      situation.replaceChildren(h('strong', {}, name, app.edited && ', changed'), h('p', {}, note));
    }
    shellNote.textContent = `Grey shell: wall offset by ${fmt(app.valid.result.requested.requirements.clearance)} du of clearance. Not a wall thickness.`;
    updateCut();
  }
  for (const c of [views, hold, style, ...layers]) c.update();
  app.subscribe(update);
  update();
  return view;
}

/** "Requested 8.000 du, limit 10.000 du", or null when the issue carries no numbers. */
function refusalNumbers(issue) {
  const one = (v) => (typeof v === 'number' ? `${fmt(v)} ${unitText(issue.unit)}`.trim() : null);
  const asked = one(issue.requested), limit = Array.isArray(issue.achieved) ? `${issue.achieved.map((v) => fmt(v)).join(' to ')} ${unitText(issue.unit)}`.trim() : one(issue.achieved);
  const station = issue.locks.find((l) => l.startsWith('station ')), what = station && asked ? `${plainLock(station)}: requested` : 'Requested';
  if (issue.stage === 'validate' && limit) return `Measured ${limit}${issue.witness?.stations ? ` between s ${issue.witness.stations.map(stationText).join(' and s ')}` : ''}`;
  return asked && limit ? `${what} ${asked}, limit ${limit}` : asked ? `${what} ${asked}` : null;
}
