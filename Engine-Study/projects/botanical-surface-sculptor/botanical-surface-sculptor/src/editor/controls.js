// Small DOM helpers and the labelled controls used throughout the panel.
let uid = 0;
export const nextId = (p = 'c') => `${p}-${++uid}`;

/** el('div.row', {onclick}, child, 'text') */
export function el(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else if (key === 'style') node.style.cssText = value;
    else if (key in node && !key.startsWith('aria') && key !== 'list' && key !== 'form') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

const ICONS = {
  undo: 'M7 5 3.5 8.5 7 12M4 8.5h7a4 4 0 0 1 0 8H8',
  redo: 'm13 5 3.5 3.5L13 12M16 8.5H9a4 4 0 0 0 0 8h3',
  up: 'm5 12 5-5 5 5', down: 'm5 8 5 5 5-5',
  copy: 'M7 7h9v9H7zM4 13V4h9', trash: 'M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M8.7 9v4.5M11.3 9v4.5',
  eye: 'M2.5 10S5.5 5 10 5s7.5 5 7.5 5-3 5-7.5 5-7.5-5-7.5-5ZM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
  eyeOff: 'M3 3l14 14M8 5.3A7 7 0 0 1 10 5c4.5 0 7.5 5 7.5 5a13 13 0 0 1-2.3 2.8M12.2 14.7A7 7 0 0 1 10 15c-4.5 0-7.5-5-7.5-5A13 13 0 0 1 5.5 6.7',
  grip: 'M7.5 5v.01M12.5 5v.01M7.5 10v.01M12.5 10v.01M7.5 15v.01M12.5 15v.01',
  dice: 'M4 4h12v12H4zM7.5 7.5v.01M12.5 7.5v.01M10 10v.01M7.5 12.5v.01M12.5 12.5v.01',
  veins: 'M3 17 17 3M8 12V6M12 8V3.5M8 12h6M12 8h5M5 15v-4M5 15h5',
  undulation: 'M2 8c2.7-4 5.3-4 8 0s5.3 4 8 0M2 14c2.7-4 5.3-4 8 0s5.3 4 8 0',
  grain: 'M4 5v.01M8 4v.01M13 5v.01M16 8v.01M5 9v.01M10 8v.01M13 11v.01M4 14v.01M8 12.5v.01M10 16v.01M15 15v.01',
  strokes: 'M12.5 3.5 16.5 7.5 9 14l-3-3zM6 11c-2.5.5-1.5 4-4 5 3 1.5 6.5.5 7-2',
  orbit: 'M10 10m-2.2 0a2.2 2.2 0 1 0 4.4 0 2.2 2.2 0 1 0-4.4 0M3 12.5C1.5 8 9 4.5 14 6.5s4 7.5-1.5 8.5M12.5 15l2.3-1.9M12.5 15l2 1.8',
  warn: 'M10 3.5 17.5 16.5h-15zM10 8.5v4M10 14.5v.01',
  ok: 'm4 10.5 4 4 8-9', cross: 'M5 5l10 10M15 5 5 15', question: 'M7.5 7.5a2.5 2.5 0 1 1 3.7 2.2c-.9.5-1.2 1-1.2 1.8M10 14.5v.01',
  play: 'M6 4l10 6-10 6z', stop: 'M5.5 5.5h9v9h-9z', plus: 'M10 4v12M4 10h12', minus: 'M4 10h12',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function iconButton(name, label, onclick, props = {}) {
  return el('button.icon-button', { type: 'button', title: label, 'aria-label': label, onclick, ...props }, icon(name));
}

export const decimals = (step) => (String(step).split('.')[1] ?? '').length;
export const format = (value, digits = 2) => (Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '–');

/**
 * Slider with a number field. `onLive` fires while dragging, `onCommit` when the change is finished.
 * The slider covers a comfortable range; the number field accepts anything and the core decides.
 */
export function slider({ label, unit = '', min, max, step, value, scale = 1, onLive, onCommit, hint, name, measured = false }) {
  const id = nextId('s');
  const digits = decimals(step);
  const range = el('input', { type: 'range', id, min, max, step: 'any', 'aria-describedby': hint ? `${id}-h` : null });
  const number = el('input.number', { type: 'text', inputMode: 'decimal', 'aria-label': `${label}${unit ? `, ${unit}` : ''}`, autocomplete: 'off', spellcheck: false });
  const got = measured ? el('output.measured', { for: id }) : null;
  const row = el('div.slider-row', { 'data-control': name },
    el('label', { htmlFor: id, text: label }), got,
    el('span.number-box', {}, number, el('span.unit', { text: unit })),
    range, hint ? el('p.hint', { id: `${id}-h`, text: hint }) : null);
  let current = value, dirty = false, nudged = false;
  const paint = () => {
    const shown = current * scale;
    if (document.activeElement !== number || !number.dataset.editing) number.value = format(shown, digits);
    range.value = shown;
    range.setAttribute('aria-valuetext', `${format(shown, digits)} ${unit}`);
    range.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((shown - min) / (max - min)) * 100))}%`);
  };
  const snap = (x) => Number((Math.round(x / step) * step).toFixed(digits + 2));
  range.addEventListener('input', () => { current = snap(range.valueAsNumber) / scale; dirty = true; paint(); onLive?.(current); });
  range.addEventListener('change', () => { if (dirty) { dirty = false; onCommit(current); } });
  range.addEventListener('keydown', (e) => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (!dir) return;
    e.preventDefault();
    current = Math.min(max, Math.max(min, snap(current * scale + dir * step))) / scale;
    nudged = true;
    paint(); (onLive ?? onCommit)(current);
  });
  // A held key previews like a drag; letting go finishes the change as one undo step.
  const finishKey = () => { if (nudged) { nudged = false; onCommit(current); } };
  range.addEventListener('keyup', finishKey);
  range.addEventListener('blur', finishKey);
  number.addEventListener('focus', () => number.select());
  number.addEventListener('input', () => { number.dataset.editing = '1'; });
  const accept = () => {
    if (!number.dataset.editing) return;
    delete number.dataset.editing;
    const parsed = Number(number.value.trim().replace(',', '.').replace(/[^\d.eE+-]/g, ''));
    if (number.value.trim() !== '' && Number.isFinite(parsed) && parsed / scale !== current) { current = parsed / scale; paint(); onCommit(current); } else paint();
  };
  number.addEventListener('change', accept);
  number.addEventListener('blur', accept);
  number.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { accept(); number.select(); }
    if (e.key === 'Escape') { delete number.dataset.editing; paint(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); delete number.dataset.editing;
      current = snap(current * scale + (e.key === 'ArrowUp' ? step : -step)) / scale; paint(); onCommit(current);
    }
  });
  paint();
  row.set = (v) => { if (v !== current && Number.isFinite(v)) { current = v; } paint(); };
  row.setMeasured = (metric) => {
    if (!got) return;
    got.textContent = metric && Number.isFinite(metric.achieved) ? `measured ${format(metric.achieved, Math.max(1, digits))}` : '';
  };
  return row;
}

/** Radio group drawn as joined buttons. */
export function segmented({ label, options, value, onChange, name }) {
  const group = nextId('g');
  const box = el('div.segmented', { role: 'radiogroup', 'aria-label': label, 'data-control': name });
  const inputs = options.map(([val, text, title]) => {
    const input = el('input', { type: 'radio', name: group, value: val, checked: val === value });
    input.addEventListener('change', () => { if (input.checked) onChange(val); });
    box.append(el('label', { title }, input, el('span', { text })));
    return input;
  });
  box.set = (v) => { for (const i of inputs) i.checked = i.value === v; };
  return box;
}

export function toggle({ label, value, onChange, name, title }) {
  const button = el('button.toggle', { type: 'button', 'aria-pressed': String(!!value), title, 'data-control': name }, el('span.lamp'), label);
  button.addEventListener('click', () => onChange(button.getAttribute('aria-pressed') !== 'true'));
  button.set = (v) => button.setAttribute('aria-pressed', String(!!v));
  return button;
}

export function checkbox({ label, value, onChange, name }) {
  const input = el('input', { type: 'checkbox', checked: !!value });
  input.addEventListener('change', () => onChange(input.checked));
  const row = el('label.check', { 'data-control': name }, input, el('span', { text: label }));
  row.set = (v) => { input.checked = !!v; };
  return row;
}

export function select({ label, options, value, onChange, name, hint }) {
  const id = nextId('sel');
  const input = el('select', { id }, options.map(([v, text]) => el('option', { value: v, text, selected: v === value })));
  input.addEventListener('change', () => onChange(input.value));
  const row = el('div.select-row', { 'data-control': name }, el('label', { htmlFor: id, text: label }), input, hint ? el('p.hint', { text: hint }) : null);
  row.set = (v) => { input.value = v; };
  row.input = input;
  return row;
}
