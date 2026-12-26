// Generator controls: what the user asks for, what was built, presets.
import { LIMITS } from '../src/build/index.js';
import { EditSession } from '../src/build/session.js';
import { el, fine } from './format.js';
import { PresetStore, download, fileName } from './store.js';

const SLIDERS = ['skewDeg', 'taper', 'crown', 'offset'];
const COUNTS = [['segmentsA', 'Cells A'], ['segmentsB', 'Cells B'], ['bandSegments', 'Band cells']];
const FIXTURES = [['flat', 'Flat'], ['curved20', 'Curved 20\u00b0']];
const STATUS = {
  ok: ['Built', 'good'], infeasible: ['Infeasible', 'bad'], 'numerical-failure': ['Numerical failure', 'bad'], unverified: ['Unverified', 'warn'],
};
const request = (name, description, r = {}, kind = 'flat') => ({
  schema: 'gasket-closure-preset', version: '1.0.0', name, description, fixture: { kind, scale: 1 },
  request: { approach: 0.7, skewDeg: 0, taper: 0, crown: 0, offset: 0, segmentsA: 48, segmentsB: 48, bandSegments: 8, sampling: 1, ...r },
});
export const BUILTIN = [
  request('Closed strip', 'Even contact along the whole seam.'),
  request('Hairline gap', 'Stops 2e-6 du short of contact.', { approach: 0.49995 }),
  request('End leak', 'Taper lifts the seam end.', { taper: 0.012 }),
  request('Closed strip, curved', 'The same on the 20 degree cover.', {}, 'curved20'),
];
const $ = (id) => document.getElementById(id);
/** A number typed by the user, minus sign and decimal comma included. NaN when it is not a number. */
const parse = (text) => { const t = text.trim().replace('\u2212', '-').replace(',', '.'); return t === '' ? NaN : Number(t); };
const show = (x) => (typeof x === 'number' ? String(Number(x.toPrecision(12))) : String(x));

export class GeneratorPanel {
  /** `onAttempt(attempt, session)` runs after every edit, valid or not. */
  constructor({ onAttempt }) {
    this.onAttempt = onAttempt;
    this.session = new EditSession();
    this.store = new PresetStore(BUILTIN);
    this.drag = 0;
    this.inputs = {};
    this.#controls();
    this.#presets();
  }

  apply(partial, options) { return this.#done(this.session.apply(partial, options), Object.keys(partial)); }
  setFixture(kind) { return this.#done(this.session.setFixture(kind)); }
  undo() { return this.#done(this.session.undo()); }
  redo() { return this.#done(this.session.redo()); }
  reset() { return this.#done(this.session.reset()); }
  load(preset) { return this.#done(this.session.loadPreset(preset)); }
  /** Replace request and fixture in one step, as used by the tour and the test hook. */
  set(partial, kind) { const base = this.session; return this.load({ ...BUILTIN[0], name: 'request', request: { ...base.request, ...partial }, fixture: { ...base.fixture, ...(kind ? { kind } : {}) } }); }

  #done(attempt, edited = []) {
    this.sync(attempt, edited);
    this.onAttempt(attempt, this.session);
    return attempt;
  }

  /** Write session state into the controls. A refused value stays visible in its own field. */
  sync(attempt = this.session.lastAttempt, edited = []) {
    const { request: r, fixture: f } = this.session;
    const bad = new Set(attempt.ok ? [] : [...(attempt.violations ?? []).map((v) => v.parameter), ...edited].filter(Boolean));
    for (const [key, { range, text }] of Object.entries(this.inputs)) {
      const value = bad.has(key) && attempt.request ? attempt.request[key] : r[key];
      if (range) range.value = value;
      if (text) { if (text !== document.activeElement || !bad.has(key)) text.value = show(value); text.setAttribute('aria-invalid', String(bad.has(key))); }
    }
    for (const [name, value] of [['fixture', f.kind], ['sampling', String(r.sampling)]]) for (const i of document.querySelectorAll(`input[name="${name}"]`)) i.checked = i.value === value;
    $('undo').disabled = !this.session.canUndo;
    $('redo').disabled = !this.session.canRedo;
  }

  #param(key, { main = false } = {}) {
    const lim = LIMITS[key], id = `in-${key}`;
    const range = el('input', { type: 'range', id: `${id}-slider`, min: String(lim.min), max: String(lim.max), step: String(lim.step), 'aria-label': `${lim.label} slider`, title: lim.description,
      oninput: () => this.apply({ [key]: Number(range.value) }, { coalesce: `${key}-${this.drag}` }), onchange: () => { this.drag++; } });
    const text = this.#entry(key, id, lim);
    const entry = el('span', { class: 'entry' }, text, el('span', { class: 'unit' }, lim.unit));
    this.inputs[key] = { range, text };
    const label = el('label', { for: id, title: lim.description }, lim.label === 'Lateral offset' ? 'Offset' : lim.label);
    return main
      ? el('div', { class: 'param main' }, label, entry, range, el('div', { class: 'ends' }, el('span', {}, 'open'), el('span', {}, 'first contact'), el('span', {}, 'full compression')))
      : el('div', { class: 'param' }, label, range, entry);
  }

  #entry(key, id, lim) {
    const text = el('input', { type: 'text', id, inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', title: `${lim.description} Range ${lim.min} to ${lim.max}${lim.unit ? ` ${lim.unit}` : ''}.` });
    // Whatever was typed goes to the generator, which refuses it with a reason. Nothing is clamped here.
    text.addEventListener('change', () => { this.apply({ [key]: parse(text.value) }); });
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.sync({ ok: true }); return; }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const v = parse(text.value);
      if (Number.isFinite(v)) this.apply({ [key]: Number((v + (e.key === 'ArrowUp' ? 1 : -1) * lim.step * (e.shiftKey ? 10 : 1)).toPrecision(12)) });
    });
    return text;
  }

  #choice(name, legend, options, pick) {
    return el('div', { class: 'param pair' }, el('span', {}, legend), el('fieldset', { class: 'seg' }, el('legend', { class: 'sr' }, legend),
      options.map(([value, label]) => el('label', {}, el('input', { type: 'radio', name, value, onchange: () => pick(value) }), el('span', {}, label)))));
  }

  #controls() {
    const counts = COUNTS.map(([key, label]) => {
      const text = this.#entry(key, `in-${key}`, LIMITS[key]);
      this.inputs[key] = { text };
      return el('label', { class: 'count', title: LIMITS[key].description }, el('span', {}, label), text);
    });
    $('controls').append(this.#param('approach', { main: true }), ...SLIDERS.map((k) => this.#param(k)),
      this.#choice('fixture', 'Fixture', FIXTURES, (v) => this.setFixture(v)),
      el('div', { class: 'counts' }, counts),
      this.#choice('sampling', 'Sampling', [['1', '1\u00d7'], ['2', '2\u00d7']], (v) => this.#done(this.session.refine(Number(v)))));
    this.sync();
  }

  /** Status line and value table. `inspection` is 'pending', 'done' or 'failed' for the mesh on screen. */
  renderValues(inspection) {
    const a = this.session.lastAttempt, ok = a.ok, achieved = this.session.current?.achieved, asked = a.requested;
    const state = !ok ? a.status : inspection === 'done' ? 'ok' : 'unverified';
    const [word, tone] = STATUS[state] ?? [state, 'warn'];
    const note = !ok ? 'Showing the last valid mesh.' : inspection === 'done' ? 'and inspected.' : inspection === 'failed' ? 'Built, but the inspection did not finish.' : 'Built, inspection running.';
    $('build-status').replaceChildren(el('span', { class: `badge ${ok && inspection === 'pending' ? 'pend' : tone}` }, word), note);
    const value = (q) => (q === undefined ? '' : q.value === null ? 'none' : Array.isArray(q.value) ? q.value.map(fine).join(' to ') : fine(q.scaledValue ?? q.value));
    const row = (label, req, ach, unit) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', { class: !ok && req && (a.violations ?? []).some((v) => v.parameter === req.key) ? 'off' : '' }, req ? value(req) : ''), el('td', {}, value(ach)), el('td', { class: 'muted' }, unit));
    const q = (key) => (asked?.[key] ? { ...asked[key], key } : undefined), h = achieved ?? {};
    const rows = [
      row('Approach', q('approach'), undefined, ''), row('Closing travel', null, h.closingTravel, 'du'),
      row('Skew', q('skewDeg'), h.skewDeg, 'deg'), row('Taper', q('taper'), h.taper, 'du'), row('Crown', q('crown'), h.crown, 'du'), row('Offset', q('offset'), h.lateralShiftCentre, 'du'),
      row('Gap, start', null, h.gapStart, 'du'), row('Gap, centre', null, h.gapCentre, 'du'), row('Gap, end', null, h.gapEnd, 'du'),
      row('Contact, start', null, h.contactWidthStart, 'du'), row('Contact, centre', null, h.contactWidthCentre, 'du'), row('Contact, end', null, h.contactWidthEnd, 'du'),
      row('Contact length', null, h.contactLength, 'du'),
    ];
    $('values').replaceChildren(el('thead', {}, el('tr', {}, ...['', 'Requested', ok ? 'Achieved' : 'Last valid', ''].map((t) => el('th', { scope: 'col' }, t)))), el('tbody', {}, rows));
  }

  #presets() {
    const list = $('preset-list'), note = $('preset-note');
    const fill = (selected) => {
      const option = (name, p) => el('option', { value: name, title: p.description ?? '' }, name);
      const saved = [...this.store.saved].map(([n, p]) => option(n, p));
      list.replaceChildren(el('optgroup', { label: 'Supplied' }, [...this.store.builtin].filter(([n]) => !this.store.saved.has(n)).map(([n, p]) => option(n, p))), ...(saved.length ? [el('optgroup', { label: 'Saved here' }, saved)] : []));
      if (selected) list.value = selected;
      $('preset-delete').disabled = !this.store.saved.has(list.value);
    };
    const kept = (persistent, text) => { note.textContent = persistent ? text : `${text} The browser refused to store it, so it lasts until this tab closes. Export it to keep it.`; };
    list.addEventListener('change', () => { $('preset-delete').disabled = !this.store.saved.has(list.value); });
    $('preset-load').addEventListener('click', () => { const p = this.store.get(list.value); if (p && this.load(p).ok) note.textContent = `Loaded "${list.value}".`; });
    $('preset-delete').addEventListener('click', () => { const name = list.value; this.store.remove(name); fill(); note.textContent = `Deleted "${name}".`; });
    $('preset-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('preset-name').value.trim();
      if (!name) { note.textContent = 'Enter a name first.'; $('preset-name').focus(); return; }
      kept(this.store.set(this.session.savePreset(name)), `Saved "${name}".`);
      $('preset-name').value = '';
      fill(name);
    });
    $('preset-export').addEventListener('click', () => { const name = list.value, p = this.store.saved.get(name); download(fileName(p ? name : 'current', 'preset'), p ? JSON.stringify(p, null, 2) : this.session.exportPreset()); note.textContent = p ? `Exported "${name}".` : 'Exported the current request.'; });
    $('preset-import').addEventListener('click', () => $('preset-file').click());
    $('preset-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const name = this.session.importPreset(data);
        const persistent = this.store.set(data);
        fill(name);
        const attempt = this.load(data);
        kept(persistent, attempt.ok ? `Imported and loaded "${name}".` : `Imported "${name}", but it cannot be built.`);
      } catch (error) { note.textContent = `Could not import ${file.name}: ${error.message}`; }
    });
    fill('Closed strip');
  }
}
