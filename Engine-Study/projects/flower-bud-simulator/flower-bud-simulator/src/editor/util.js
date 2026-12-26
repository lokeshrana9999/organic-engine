// Small helpers shared by the editor. No framework.

/** Create an element. Props: class, text, on:{event:fn}, data-*, aria-*, style object, or plain properties. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  applyProps(node, props);
  append(node, children);
  return node;
}
const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, props = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'on') for (const [e, f] of Object.entries(v)) node.addEventListener(e, f);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  append(node, children);
  return node;
}
function applyProps(node, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'on') for (const [e, f] of Object.entries(v)) node.addEventListener(e, f);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) node.style.setProperty(p, x); else node.style[p] = x; }
    else if (k.includes('-') || k === 'role' || k === 'for') node.setAttribute(k, v);
    else node[k] = v;
  }
}
function append(node, children) {
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c);
}
export const clear = (node, ...children) => { node.replaceChildren(); append(node, children); return node; };

/** Icons drawn as strokes on a 16 px grid. */
const ICONS = {
  play: 'M5 3.5v9l7.5-4.5z', pause: 'M5.5 3.5v9M10.5 3.5v9', undo: 'M6 3.5 3 6.5l3 3M3.2 6.5h6.3a3.5 3.5 0 0 1 0 7H7',
  redo: 'M10 3.5l3 3-3 3M12.8 6.5H6.5a3.5 3.5 0 0 0 0 7H9', reverse: 'M3 5.5h9M9.5 3 12 5.5 9.5 8M13 10.5H4M6.5 8 4 10.5 6.5 13',
  start: 'M4 3.5v9M12 3.5v9L6 8z', end: 'M12 3.5v9M4 3.5v9L10 8z', frame: 'M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3',
  lock: 'M4 7.5h8v5.5H4zM5.8 7.5V5.2a2.2 2.2 0 0 1 4.4 0v2.3', unlock: 'M4 7.5h8v5.5H4zM5.8 7.5V5.2a2.2 2.2 0 0 1 4.2-.9',
  close: 'M4 4l8 8M12 4l-8 8', chevron: 'M6 4l4 4-4 4', down: 'M4 6l4 4 4-4', plus: 'M8 3.5v9M3.5 8h9', repeat: 'M3 7.5V7a2.5 2.5 0 0 1 2.5-2.5H13M11 2.5l2 2-2 2M13 8.5V9a2.5 2.5 0 0 1-2.5 2.5H3M5 13.5l-2-2 2-2',
  swap: 'M5 3v10M5 3 3 5M5 3l2 2M11 13V3M11 13l-2-2M11 13l2-2',
};
export function icon(name) {
  const filled = name === 'play';
  return svg('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true', class: 'icon' },
    svg('path', { d: ICONS[name], fill: filled ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

export const clone = (v) => structuredClone(v);
export const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** Number for display: fixed decimals, no "-0". */
export function num(x, digits = 1) {
  if (x == null || !Number.isFinite(x)) return '–';
  const s = x.toFixed(digits);
  return Number(s) === 0 ? s.replace('-', '') : s;
}
export const pct = (x, digits = 1) => `${num(x * 100, digits)}%`;

/** 64-bit content hash over the raw bytes of a typed array. Equal bytes give an equal hash. */
export function hashBytes(typed) {
  const n = typed.byteLength;
  const words = new Uint32Array(typed.buffer, typed.byteOffset, n >>> 2);
  let a = 0x811c9dc5 ^ n, b = 0x9e3779b9;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    a = Math.imul(a ^ w, 0x01000193); a ^= a >>> 15;
    b = Math.imul(b ^ (w + i), 0x5bd1e995); b ^= b >>> 13;
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); b = Math.imul(b ^ (b >>> 16), 0xc2b2ae35);
  return ((a ^ (a >>> 13)) >>> 0).toString(16).padStart(8, '0') + ((b ^ (b >>> 16)) >>> 0).toString(16).padStart(8, '0');
}
/** True only if every byte matches. */
export function bitwiseEqual(a, b) {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function pickFile(accept = '.json,application/json') {
  return new Promise((done) => {
    const input = el('input', { type: 'file', accept, on: { change: () => done(input.files[0] ?? null), cancel: () => done(null) } });
    input.click();
  });
}
