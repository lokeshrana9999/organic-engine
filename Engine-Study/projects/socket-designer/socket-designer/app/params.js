// Left panel: parameters, wall mode and bind settings.
import { h, fieldText, num } from './format.js';
import { getKey } from './workbench.js';

const unitText = (unit) => (!unit || unit === '–' || unit === '-' || unit === '—' ? '' : unit === 'deg' ? '°' : unit);

export class ParameterPanel {
  constructor(host, bench) {
    this.host = host;
    this.bench = bench;
    this.rows = new Map();
    this.staged = {};
  }

  /** Rebuilds every control for the current fixture. */
  build() {
    const { bench } = this, groups = new Map();
    this.rows.clear();
    for (const p of bench.spec) {
      if (p.key.startsWith('wall.')) continue;
      const name = p.group || 'Parameters';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(this.row(p));
    }
    const nodes = [...groups].map(([name, rows]) => h('fieldset', {}, h('legend', {}, name[0].toUpperCase() + name.slice(1)), rows));
    if (bench.spec.length) nodes.push(this.wall(), this.bind());
    else nodes.push(h('p', { class: 'empty pad' }, 'No parameters: the supplied parts could not be read.'));
    this.host.replaceChildren(...nodes);
    this.sync();
  }

  row(p) {
    const id = `p-${p.key.replace('.', '-')}`;
    const number = h('input', { id, type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, 'aria-describedby': `${id}-note` });
    const slider = h('input', { type: 'range', min: p.min, max: p.max, step: p.step || 'any', 'aria-label': `${p.label} slider` });
    slider.dataset.key = number.dataset.key = p.key;
    const reset = h('button', { type: 'button', class: 'mini icon', title: `Set back to ${num(p.default)} ${unitText(p.unit)}`, 'aria-label': `Set ${p.label} back to its default`, onclick: () => this.onCommit({ [p.key]: p.default }) });
    reset.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.500 5.500A5.300 5.300 0 1 1 2.700 8.500M3.200 2v3.700H7"/></svg>';
    const note = h('p', { class: 'field-note', id: `${id}-note`, hidden: true });
    const row = h('div', { class: 'param' },
      h('div', { class: 'param-head' }, h('label', { htmlFor: id }, p.label), reset, h('span', { class: 'entry' }, number, h('span', { class: 'unit' }, unitText(p.unit)))),
      slider, note);

    slider.addEventListener('input', () => { this.dragging = p.key; this.onPreview({ [p.key]: Number(slider.value) }); number.value = fieldText(Number(slider.value)); });
    slider.addEventListener('change', () => { this.dragging = null; this.onCommit({ [p.key]: Number(slider.value) }); });
    const accept = () => {
      const text = number.value.trim().replace('−', '-').replace(',', '.');
      if (number.value === number.dataset.shown) return;
      const value = Number(text);
      if (text === '' || Number.isNaN(value)) {
        note.textContent = `"${number.value}" is not a number, so nothing was sent.`;
        note.hidden = false;
        number.setAttribute('aria-invalid', 'true');
        return;
      }
      this.onCommit({ [p.key]: value }); // sent exactly as typed, even outside the slider range
    };
    number.addEventListener('change', accept);
    number.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { accept(); number.select(); }
      if (e.key === 'Escape') { number.value = number.dataset.shown; number.removeAttribute('aria-invalid'); this.sync(); }
    });
    this.rows.set(p.key, { p, number, slider, reset, note, row });
    return row;
  }

  wall() {
    const p = this.bench.spec.find((s) => s.key === 'wall.thickness') ?? { key: 'wall.thickness', label: 'Wall thickness', unit: 'mm', min: 0.2, max: 6, step: 0.1, default: this.bench.defaults.wall?.thickness ?? 1.5 };
    const radio = (value, text) => h('label', {}, h('input', { type: 'radio', name: 'wall-mode', value, onchange: () => this.onCommit({ 'wall.mode': value }) }), h('span', {}, text));
    this.wallMode = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Wall' }, radio('lining', 'Lining only'), radio('solid', 'Solid wall'));
    return h('fieldset', {}, h('legend', {}, 'Wall'), this.wallMode, this.row(p));
  }

  bind() {
    const select = (key, label, options) => {
      const el = h('select', { id: `b-${key}`, onchange: () => { this.staged[key] = typeof options[0][0] === 'number' ? Number(el.value) : el.value; this.syncBind(); } },
        options.map(([value, text]) => h('option', { value }, text)));
      this.bindInputs[key] = el;
      return h('div', { class: 'bind-row' }, h('label', { htmlFor: el.id }, label), el);
    };
    this.bindInputs = {};
    const check = (key, text) => {
      const el = h('input', { type: 'checkbox', onchange: () => { this.staged.repair = { ...(this.staged.repair ?? this.bench.request.repair), [key]: el.checked }; this.syncBind(); } });
      this.bindInputs[`repair.${key}`] = el;
      return h('label', { class: 'check' }, el, text);
    };
    this.bindNote = h('p', { class: 'bind-note', role: 'status' });
    this.bindButton = h('button', { type: 'button', id: 'rebind', onclick: () => { const patch = this.staged; this.staged = {}; this.onRebind(patch); } }, 'Rebind');
    return h('fieldset', {}, h('legend', {}, 'Bind settings'),
      select('correspondence', 'Correspondence', [['auto', 'Auto'], ['arc', 'Arc length'], ['monotone', 'Monotone']]),
      select('sampling', 'Sampling', [[1, '1× (base)'], [2, '2× (refined)']]),
      h('div', { class: 'checks', role: 'group', 'aria-label': 'Repairs allowed at bind' }, h('span', {}, 'Allow repair of'), check('winding', 'winding'), check('units', 'units'), check('lid', 'lid')),
      h('div', { class: 'bind-row' }, this.bindNote, this.bindButton));
  }

  /** Writes the current request into the controls. */
  sync() {
    const { bench } = this, readOnly = bench.mode === 'snapshot', request = readOnly ? bench.snapshot.request : bench.request;
    for (const [key, r] of this.rows) {
      const value = getKey(request, key);
      if (value === undefined) continue;
      r.number.value = fieldText(value);
      r.number.dataset.shown = fieldText(value);
      if (this.dragging !== key) r.slider.value = value;
      const outside = value < r.p.min || value > r.p.max, invalid = bench.failed && bench.attempt.reasons.some((x) => x.parameter === key || x.parameter === key.split('.').at(-1));
      r.note.hidden = !outside;
      r.note.textContent = outside ? `Outside the slider range (${num(r.p.min)} to ${num(r.p.max)}). Sent as typed.` : '';
      r.row.classList.toggle('at-fault', invalid);
      if (invalid) r.number.setAttribute('aria-invalid', 'true'); else r.number.removeAttribute('aria-invalid');
      r.reset.hidden = Math.abs(value - r.p.default) < 1e-12;
      r.reset.disabled = r.number.disabled = r.slider.disabled = readOnly;
    }
    if (this.wallMode && request?.wall) {
      for (const input of this.wallMode.querySelectorAll('input')) { input.checked = input.value === request.wall.mode; input.disabled = readOnly; }
      const t = this.rows.get('wall.thickness');
      if (t && request.wall.mode !== 'solid') t.number.disabled = t.slider.disabled = t.reset.disabled = true;
    }
    this.syncBind();
  }

  syncBind() {
    const { bench } = this;
    if (!this.bindInputs || !bench.request) return;
    const readOnly = bench.mode === 'snapshot', current = { ...bench.request, ...this.staged };
    this.bindInputs.correspondence.value = current.correspondence;
    this.bindInputs.sampling.value = String(current.sampling);
    for (const key of ['winding', 'units', 'lid']) this.bindInputs[`repair.${key}`].checked = !!current.repair?.[key];
    for (const el of Object.values(this.bindInputs)) el.disabled = readOnly;
    const dirty = Object.keys(this.staged).some((k) => JSON.stringify(this.staged[k]) !== JSON.stringify(bench.request[k]));
    this.bindButton.disabled = readOnly || !dirty;
    const revision = bench.visible?.model?.bindRevision;
    this.bindNote.textContent = `${revision === undefined ? 'Not bound' : `Bind revision ${revision}`}${dirty ? ', changes not applied' : ''}`;
  }
}
