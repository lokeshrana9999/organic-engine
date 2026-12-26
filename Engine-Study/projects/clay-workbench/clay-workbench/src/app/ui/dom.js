export function h(tag, props, ...children) {
  const el = tag === 'svg' || svgTags.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.setAttribute('class', value);
    else if (key === 'text') el.textContent = value;
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const svgTags = new Set(['path', 'circle', 'rect', 'line', 'g', 'ellipse', 'polyline']);

const shapes = {
  orbit: 'M8 2.5a5.5 5.5 0 1 0 5.5 5.5M8 2.5c-1.9 0-3 2.6-3 5.5s1.100 5.500 3 5.500M2.500 8c0 1.700 2.600 2.800 5.500 2.800M11 2.200l2.300 1.900-2.600 1.500',
  groove: 'M1.500 5h3c1.600 0 1.800 6 3.500 6s1.900-6 3.500-6h3',
  ridge: 'M1.500 11h3c1.600 0 1.800-6 3.500-6s1.900 6 3.500 6h3',
  stamp: 'M8 3.200a4.800 4.800 0 1 0 0 9.600 4.800 4.800 0 0 0 0-9.600M8 6.200a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600',
  select: 'M4 2.500v10l2.700-2.500 1.600 3.500 1.700-.8-1.600-3.400H12z',
  undo: 'M6 3.500 3 6.500l3 3M3.300 6.500H9a3.500 3.500 0 0 1 0 7H6.500',
  redo: 'm10 3.500 3 3-3 3M12.700 6.500H7a3.500 3.500 0 0 0 0 7h2.500',
  reset: 'M3.200 6.500A5.200 5.200 0 1 1 2.800 9M3 3v3.700h3.700',
  light: 'M8 5.300a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400M8 1.500v1.700M8 12.800v1.700M1.500 8h1.700M12.800 8h1.700M3.400 3.400l1.200 1.200M11.400 11.400l1.200 1.200M12.600 3.400l-1.200 1.200M4.600 11.400l-1.200 1.200',
  hold: 'M2 5.500v-2h2.500M11.500 3.500H14v2M14 10.500v2h-2.500M4.500 12.500H2v-2M8 6.300v3.400M6.300 8h3.400',
  section: 'M2 11.500 14 4.500M3 4.500h4M9 11.500h4',
  home: 'M2.500 8 8 3l5.500 5M4 7v6h8V7',
  help: 'M6 6.100a2 2 0 1 1 2.900 1.800c-.7.3-.9.7-.9 1.500M8 11.700v.3M8 1.800a6.200 6.200 0 1 0 0 12.400A6.200 6.200 0 0 0 8 1.800',
  panel: 'M2.500 3.500h11v9h-11zM10 3.500v9',
  close: 'm4 4 8 8M12 4l-8 8',
  ok: 'm3.500 8.500 3 3 6-7',
  bad: 'M8 3.500v5.300M8 11.500v.5',
  unknown: 'M4 8h8',
  trash: 'M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.6 8.500h5.800l.6-8.500',
  grip: 'M6 4v8M10 4v8',
  down: 'm4.500 6.500 3.500 3.500 3.500-3.500',
};
export function icon(name, size = 16) {
  return h('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true', class: 'icon' },
    h('path', { d: shapes[name], fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

const seq = (() => { let n = 0; return () => `u${++n}`; })();

export function segmented(label, options, onChange, extra = '') {
  const el = h('div', { class: `seg ${extra}`, role: 'group', 'aria-label': label },
    options.map(([value, text, title]) => h('button', { type: 'button', 'data-value': value, title, 'aria-pressed': 'false', onclick: () => onChange(value) }, text)));
  el.setValue = (value) => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); };
  el.setEnabled = (on) => { for (const b of el.children) b.disabled = !on; };
  return el;
}

export function toggle(label, onChange, title) {
  const input = h('input', { type: 'checkbox', role: 'switch', onchange: () => onChange(input.checked) });
  const el = h('label', { class: 'switch', title }, h('span', { text: label }), input);
  el.setValue = (v) => { input.checked = v; };
  el.input = input;
  return el;
}

// The slider covers the useful range, the number field accepts anything finite: out-of-range requests go to the
// core and come back as a status, instead of being clamped here.
export function slider({ label, unit = '', min, max, step, log = false, digits = 3, onInput, onCommit, title }) {
  const id = seq();
  const steps = 1000;
  const to = (v) => log ? Math.log(v / min) / Math.log(max / min) * steps : (v - min) / (max - min) * steps;
  const from = (t) => {
    const raw = log ? min * (max / min) ** (t / steps) : min + (max - min) * t / steps;
    return Math.min(max, Math.max(min, Number((Math.round(raw / step) * step).toFixed(6))));
  };
  let value = min;
  const show = (v) => digits === 0 ? String(Math.round(v)) : String(Number(v.toFixed(digits)));
  const range = h('input', { type: 'range', id, min: 0, max: steps, step: 'any', 'aria-describedby': `${id}u` });
  const number = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': `${label} value${unit ? ` in ${unit}` : ''}`, autocomplete: 'off', spellcheck: 'false' });
  const paint = () => {
    const t = Math.min(steps, Math.max(0, to(value)));
    range.value = t;
    range.style.setProperty('--fill', `${t / steps * 100}%`);
    range.setAttribute('aria-valuetext', `${show(value)} ${unit}`);
    if (document.activeElement !== number) number.value = show(value);
    number.removeAttribute('aria-invalid');
  };
  range.addEventListener('input', () => { value = from(Number(range.value)); paint(); onInput?.(value); });
  range.addEventListener('change', () => onCommit?.(value));
  range.addEventListener('keydown', (e) => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const size = e.shiftKey ? 100 : 10;
    let next = from(Math.min(steps, Math.max(0, to(value) + dir * size)));
    if (next === value) next = Math.min(max, Math.max(min, Number((value + dir * step).toFixed(6))));
    value = next; paint(); onInput?.(value); onCommit?.(value);
  });
  const enter = () => {
    const v = Number(number.value.replace(/[, ]/g, ''));
    if (number.value.trim() === '' || !Number.isFinite(v)) { number.setAttribute('aria-invalid', 'true'); return; }
    if (v === Number(show(value))) return;
    value = v; paint(); onInput?.(value); onCommit?.(value);
  };
  number.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); if (e.key === 'Escape') { number.value = show(value); number.blur(); } e.stopPropagation(); });
  number.addEventListener('blur', () => { enter(); if (!number.hasAttribute('aria-invalid')) number.value = show(value); });
  const el = h('div', { class: 'slider', title }, h('label', { for: id, text: label }), range,
    h('span', { class: 'num' }, number, h('span', { class: 'unit', id: `${id}u`, text: unit })));
  el.setValue = (v) => { if (Number.isFinite(v)) { value = v; paint(); } };
  el.getValue = () => value;
  el.setEnabled = (on) => { range.disabled = number.disabled = !on; };
  return el;
}

export const fmt = {
  int: (n) => Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : 'n/a',
  num: (n, digits = 3) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return n === Infinity ? 'unbounded' : 'n/a';
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return n.toLocaleString('en-US');
    const a = Math.abs(n);
    if (a >= 1000) return Math.round(n).toLocaleString('en-US');
    if (a < 0.001) return n.toExponential(1).replace('e-', 'e\u2212');
    return String(Number(n.toPrecision(digits)));
  },
  ms: (n) => Number.isFinite(n) ? (n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`) : 'n/a',
};

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
