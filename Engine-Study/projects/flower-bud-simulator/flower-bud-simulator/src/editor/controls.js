// Form controls used by the panels. Each returns { node, update(state) }.
import { el, icon, num } from './util.js';

/** Reads "42", "42,5" or "42 mm". Anything else is NaN, never a silent zero. */
export function parseNumber(text) {
  const m = String(text).trim().replace(',', '.').match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:%|°|mm|s)?$/);
  return m ? Number(m[1]) : NaN;
}
let ids = 0;
const nextId = (p) => `${p}-${++ids}`;

/**
 * Slider with a numeric field and unit. Values outside the range are allowed in the numeric field:
 * they go to the solver, which answers "invalid" and names the field. Nothing is clamped on the way.
 */
export function field({ label, unit = '', min, max, step = 1, digits = 0, get, set, reset, name, hint, disabled }) {
  const id = nextId('f');
  const range = el('input', { type: 'range', min, max, step, id: `${id}-r`, 'aria-label': `${label} slider`, tabIndex: -1 });
  const box = el('input', { type: 'text', inputMode: 'decimal', id, autocomplete: 'off', spellcheck: false, 'data-field': name ?? label });
  const dot = el('button', { class: 'reset-dot', type: 'button', title: `Reset ${label.toLowerCase()}`, 'aria-label': `Reset ${label.toLowerCase()}`, on: { click: () => { set(reset?.(), true); } } });
  const note = el('p', { class: 'field-note', hidden: true, id: `${id}-n` });
  range.addEventListener('input', () => set(Number(range.value), false));
  range.addEventListener('change', () => set(Number(range.value), true));
  const commit = () => {
    if (!box.dataset.dirty) return;
    const v = parseNumber(box.value);
    delete box.dataset.dirty;
    if (!Number.isFinite(v)) { box.value = box.dataset.shown; return; }
    set(v, true);
  };
  box.addEventListener('input', () => { box.dataset.dirty = '1'; });
  box.addEventListener('blur', commit);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { commit(); box.select(); }
    else if (e.key === 'Escape') { delete box.dataset.dirty; box.value = box.dataset.shown; box.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); commit();
      const v = get() + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      set(Number(v.toFixed(6)), true);
    }
  });
  const node = el('div', { class: 'field' },
    el('label', { for: id, title: hint }, label), dot, range,
    el('span', { class: 'numeric' }, box, el('span', { class: 'unit', text: unit })), note);
  return {
    node,
    update() {
      const v = get(), off = disabled?.() ?? false, known = Number.isFinite(v);
      range.disabled = box.disabled = off || !known;
      const text = known ? num(v, digits) : '';
      box.dataset.shown = text;
      if (!box.dataset.dirty && box.value !== text) box.value = text;
      if (known) { range.value = v; range.style.setProperty('--fill', `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`); }
      const bad = known && (v < min - 1e-9 || v > max + 1e-9);
      node.classList.toggle('bad', bad);
      note.hidden = !bad;
      if (bad) { note.textContent = `Allowed: ${num(min, digits)} to ${num(max, digits)}${unit ? ` ${unit}` : ''}`; box.setAttribute('aria-describedby', note.id); } else box.removeAttribute('aria-describedby');
      box.setAttribute('aria-invalid', bad ? 'true' : 'false');
      const r = reset?.();
      dot.hidden = off || r === undefined || !known || Math.abs(r - v) < 1e-9;
    },
  };
}

export function choice({ label, options, get, set, wide = false, hideLabel = false }) {
  const name = nextId('c');
  const buttons = options.map(([value, text, title]) => el('button', { type: 'button', role: 'radio', title, 'data-value': value, text, on: { click: () => set(value) } }));
  const group = el('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label, id: name }, buttons);
  group.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const i = buttons.indexOf(document.activeElement), next = buttons[(i + d + buttons.length) % buttons.length];
    next.focus(); next.click();
  });
  return {
    node: hideLabel ? group : el('div', { class: wide ? 'row stack' : 'row' }, el('span', { class: 'row-label', text: label }), group),
    update() {
      const v = get(); let any = false;
      for (const b of buttons) { const on = b.dataset.value === String(v); any ||= on; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
      if (!any) buttons[0].tabIndex = 0;
    },
  };
}

export function toggle({ label, get, set, hint, swatch, disabled }) {
  const input = el('input', { type: 'checkbox', role: 'switch', id: nextId('t'), on: { change: () => set(input.checked) } });
  const node = el('label', { class: 'toggle', title: hint }, input, el('span', { class: 'track' }), swatch && el('span', { class: 'swatch', style: { background: swatch } }), el('span', { class: 'toggle-text', text: label }));
  return { node, update() { input.checked = !!get(); input.disabled = disabled?.() ?? false; node.classList.toggle('off', input.disabled); } };
}

export function select({ label, options, get, set, hideLabel }) {
  const id = nextId('s');
  const node = el('select', { id, 'aria-label': hideLabel ? label : null, on: { change: () => set(node.value) } });
  let last = '';
  return {
    node: hideLabel ? node : el('div', { class: 'row' }, el('label', { class: 'row-label', for: id, text: label }), node),
    update() {
      const list = typeof options === 'function' ? options() : options, key = JSON.stringify(list);
      if (key !== last) { last = key; node.replaceChildren(...list.map(([v, t]) => el('option', { value: v, text: t }))); }
      node.value = get() ?? '';
    },
  };
}

/** Collapsible group. Remembers whether it was open while the page is loaded. */
const openGroups = new Map();
export function group(title, items, { open = true, key = title } = {}) {
  const body = el('div', { class: 'group-body' }, items.map((i) => i.node ?? i));
  const node = el('details', { class: 'group', open: openGroups.get(key) ?? open }, el('summary', {}, icon('chevron'), title), body);
  node.addEventListener('toggle', () => openGroups.set(key, node.open));
  return { node, update(s) { for (const i of items) i.update?.(s); } };
}

export const button = (text, onClick, props = {}) => el('button', { type: 'button', class: 'button', text, on: { click: onClick }, ...props });
export const iconButton = (name, label, onClick, props = {}) => el('button', { type: 'button', class: 'icon-button', title: label, 'aria-label': label, on: { click: onClick }, ...props }, icon(name));

/** Menu that opens under a button. */
export function popover(trigger, content, { onOpen } = {}) {
  const pop = el('div', { class: 'popover', hidden: true }, content);
  const wrap = el('div', { class: 'popover-wrap' }, trigger, pop);
  const close = (focus) => { if (pop.hidden) return; pop.hidden = true; trigger.setAttribute('aria-expanded', 'false'); if (focus) trigger.focus(); };
  trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-haspopup', 'true');
  trigger.addEventListener('click', () => { if (pop.hidden) { onOpen?.(); pop.hidden = false; trigger.setAttribute('aria-expanded', 'true'); pop.querySelector('button,input,select')?.focus(); } else close(); });
  document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) close(); });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } });
  return { node: wrap, close };
}
