// Small DOM helpers. Text always goes in as text nodes, so names from loaded files cannot inject markup.
const SVG = 'http://www.w3.org/2000/svg';

function fill(el, props, children) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const h = (tag, props, ...children) => fill(document.createElement(tag), props, children);
export const sv = (tag, props, ...children) => fill(document.createElementNS(SVG, tag), props, children);

/** Fixed-point number with a true minus sign and no negative zero. */
export function fmt(v, digits = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'none';
  const t = v.toFixed(digits);
  return (Number(t) === 0 ? t.replace('-', '') : t).replace('-', '\u2212');
}
const UNITS = { du: 'du', 'du^2': 'du²', deg: '°', ratio: '', samples: 'samples' };
export const unitText = (u) => UNITS[u] ?? u ?? '';
export const stationText = (s) => (Number.isInteger(s) ? String(s) : s.toFixed(2).replace(/^0/, ''));

export const button = (label, onclick, props = {}) => h('button', { type: 'button', ...props, onclick }, label);

/** Replace children but keep keyboard focus on the element with the same data-grip key. */
export function redraw(root, nodes) {
  const active = root.contains(document.activeElement) ? document.activeElement.dataset.grip : null;
  root.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  if (active) root.querySelector(`[data-grip="${active}"]`)?.focus();
}

/** One-of-several control. `options` is [value, label, title?][]. */
export function segmented({ label, options, get, set }) {
  const buttons = options.map(([value, text, title]) => button(text, () => set(value), { title, 'data-value': value }));
  const el = h('div', { class: 'segmented', role: 'group', 'aria-label': label }, buttons);
  return { el, update() { const v = get(); buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v))); } };
}

export function toggle({ label, get, set, title }) {
  const input = h('input', { type: 'checkbox', onchange: () => set(input.checked) });
  const el = h('label', { class: 'toggle', title }, input, h('span', {}, label));
  return { el, input, update() { input.checked = get(); } };
}

let serial = 0;
/**
 * Slider and number field for one scalar. The slider covers the useful range; the field takes any number
 * and passes it on unchanged, so an out-of-range value is refused by the core and never clamped here.
 */
export function pair({ app, label, unit = 'du', min, max, step = 0.01, get, set, lock }) {
  const id = `f${++serial}`;
  const slider = h('input', { type: 'range', min, max, step, 'aria-label': `${label} slider`, tabindex: -1 });
  const field = h('input', { type: 'text', inputmode: 'decimal', id, autocomplete: 'off', spellcheck: 'false' });
  const el = h('div', { class: 'row', 'data-lock': lock }, h('label', { for: id }, label), slider, field, h('span', { class: 'unit' }, unit));
  const text = (v) => String(Number(v.toFixed(4)));
  const commit = () => {
    const raw = field.value.trim().replace('\u2212', '-'), v = Number(raw);
    if (raw === '' || !Number.isFinite(v)) {
      field.setAttribute('aria-invalid', 'true');
      app.say(`"${field.value}" is not a number, so ${label.toLowerCase()} was not changed.`);
      return;
    }
    field.removeAttribute('aria-invalid');
    if (raw !== text(get())) app.edit((doc) => set(doc, v));
  };
  slider.addEventListener('input', () => { const v = Number(slider.value); app.live((doc) => set(doc, v), id); });
  slider.addEventListener('change', () => app.settle());
  field.addEventListener('change', commit);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') { field.value = text(get()); field.removeAttribute('aria-invalid'); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const v = Number((get() + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)).toFixed(6));
      app.edit((doc) => set(doc, v));
      field.value = text(v);
    }
  });
  return { el, update() {
    const v = get();
    slider.value = v;
    slider.classList.toggle('off-scale', v < min || v > max);
    if (document.activeElement !== field || field.dataset.shown !== text(v)) { field.value = text(v); field.removeAttribute('aria-invalid'); }
    field.dataset.shown = text(v);
  } };
}
