// Numbers and words shown to the user.
import { CLASSES } from './palette.js';

const MINUS = '\u2212';
/** Plain number with enough digits to see hairline values. No unit. */
export function num(x, digits = 4) {
  if (x === null || x === undefined) return 'n/a';
  if (typeof x !== 'number') return String(x);
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'not a number' : x > 0 ? 'infinite' : `${MINUS}infinite`;
  if (x === 0) return '0';
  const a = Math.abs(x);
  const text = a < 1e-3 || a >= 1e5 ? a.toExponential(2).replace('e+', 'e').replace('e-', `e${MINUS}`) : a.toFixed(a >= 100 ? 1 : a >= 10 ? 2 : digits);
  return (x < 0 ? MINUS : '') + text;
}
/** As `num`, up to six decimals with trailing zeros dropped, so 0.49995 never reads as 0.5. */
export const fine = (x) => (typeof x === 'number' && Math.abs(x) >= 1e-3 && Math.abs(x) < 1e5 ? `${x < 0 ? MINUS : ''}${Number(Math.abs(x).toFixed(6))}` : num(x));
export const du = (x, digits) => (x === null || x === undefined ? 'n/a' : `${num(x, digits)} du`);
/** Percent that never rounds an incomplete value up to 100 or a small one down to 0. */
export function percent(f) {
  if (f === null || f === undefined || !Number.isFinite(f)) return 'n/a';
  if (f === 1) return '100%';
  if (f === 0) return '0%';
  const p = f * 100;
  if (p >= 99.995) return '> 99.99%';
  if (p < 0.005) return '< 0.01%';
  return `${p.toFixed(2)}%`;
}
export const ms = (x) => (x === null || x === undefined ? 'n/a' : x < 10 ? `${x.toFixed(1)} ms` : x < 10000 ? `${Math.round(x)} ms` : `${(x / 1000).toFixed(1)} s`);
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const VERDICTS = {
  closed: { word: 'Contact closed', tone: 'closed', text: 'The contact strip is unbroken over the declared span and no route crosses it in this mesh. Geometry only, not a statement about fluid tightness.' },
  open: { word: 'Open', tone: 'open', text: 'The contact strip has a break, or a route crosses from inside to outside.' },
  fault: { word: 'Fault', tone: 'fault', text: 'Surfaces cross or coincide where they must not. Contact here cannot be trusted.' },
  unresolved: { word: 'Unresolved', tone: 'unresolved', text: 'The inspector could not certify contact or a gap. Treat as not closed.' },
  'invalid-input': { word: 'Invalid input', tone: 'invalid', text: 'The mesh or its declarations cannot be inspected.' },
};
/** Longest break in contact, joining stretches that touch. Works with any report that lists interruptions. */
export function largestBreak(coverage) {
  const holes = [];
  for (const g of [...(coverage?.interruptions ?? [])].sort((a, b) => a.s0 - b.s0)) {
    const last = holes.at(-1);
    if (last && g.s0 <= last.s1) { last.s1 = Math.max(last.s1, g.s1); last.nearEnd ??= g.nearEnd; } else holes.push({ s0: g.s0, s1: g.s1, nearEnd: g.nearEnd });
  }
  return holes.map((h) => ({ ...h, length: h.s1 - h.s0 })).sort((a, b) => b.length - a.length)[0] ?? null;
}
export const verdictWord = (v) => VERDICTS[v]?.word ?? (v ? String(v) : 'Not inspected');

export const PATH_WORDS = { sealed: 'No route found, blocked from both sides', leak: 'Route found, inside to outside', unresolved: 'Not certified, thin channel possible', 'not-run': 'Not run' };

export const INTERVAL_STATES = {
  clear: { label: 'Clear', cls: 'separated' },
  'allowed-contact': { label: 'Contact', cls: 'allowed-contact' },
  crossing: { label: 'Crossing', cls: 'crossing' },
  'invalid-coincidence': { label: 'Invalid coincidence', cls: 'invalid-coincidence' },
  unresolved: { label: 'Unresolved', cls: 'unresolved' },
};
/** 'sub-tolerance-gap' -> 'sub-tolerance gap' */
export const codeWords = (code) => (code ? code.replace(/^sub-tolerance-/, 'sub-tolerance ').replace(/^below-floor$/, 'below rounding floor').replace(/^(?!sub-)(.*)$/, (m) => m.replace(/-/g, ' ')) : '');
export const classLabel = (cls) => CLASSES[cls]?.label ?? cls;

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k in node && k !== 'list' && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
