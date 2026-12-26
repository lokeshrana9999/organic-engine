// Small DOM helpers shared by the panels. Text always goes in through text nodes.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, value);
  el.append(...children.flat().filter((c) => c !== null && c !== undefined));
  return el;
}

/** A row of mutually exclusive buttons with radio semantics and arrow-key movement. */
export function segmented({ label, options, value, onChange }) {
  const buttons = options.map((option) =>
    h('button', {
      type: 'button',
      role: 'radio',
      title: option.title,
      'data-value': option.value,
      onclick: () => onChange(option.value),
    }, option.label));
  const root = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label }, buttons);
  root.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const live = buttons.filter((b) => !b.disabled);
    const next = live[(live.indexOf(document.activeElement) + step + live.length) % live.length];
    next.focus();
    next.click();
  });
  const set = (current) => {
    const known = options.some((o) => o.value === current);
    buttons.forEach((b, i) => {
      const on = b.dataset.value === current;
      b.setAttribute('aria-checked', on);
      b.tabIndex = on || (!known && i === 0) ? 0 : -1;
    });
  };
  set(value);
  return { root, set, buttons };
}

/** Button that opens a list below it. Closes on outside click, Escape, or after an item runs. */
export function menu(label, items, { stayOpen = false } = {}) {
  const list = h('div', { class: 'menu-list', hidden: true }, items);
  const button = h('button', { type: 'button', 'aria-expanded': 'false' }, label);
  const root = h('div', { class: 'menu' }, button, list);
  const show = (open) => {
    list.hidden = !open;
    button.setAttribute('aria-expanded', open);
  };
  button.addEventListener('click', () => show(list.hidden));
  list.addEventListener('click', (event) => { if (!stayOpen && event.target.closest('button')) show(false); });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || list.hidden) return;
    show(false);
    button.focus();
  });
  document.addEventListener('pointerdown', (event) => { if (!root.contains(event.target)) show(false); });
  root.addEventListener('focusout', (event) => { if (event.relatedTarget && !root.contains(event.relatedTarget)) show(false); });
  return root;
}

export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      resolve(file ? { name: file.name, text: await file.text() } : null);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

export const formatNumber = (value, digits) =>
  Number.isFinite(value)
    ? (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '–';
