// Number formatting, status wording and a tiny DOM helper.

/** Formats with up to `digits` decimals, no trailing zeros, true minus sign for display. */
export function num(value, digits = 3) {
  if (value === null || value === undefined) return '–';
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return String(value);
  if (value !== 0 && Math.abs(value) < 0.5 * 10 ** -digits) return value.toExponential(1).replace('-', '−').replace('e−', 'e−').replace('e-', 'e−');
  return String(Number(value.toFixed(digits))).replace('-', '−');
}

/** Same value as plain ASCII, for an editable field. */
export const fieldText = (value) => (typeof value === 'number' ? String(Number(value.toFixed(4))) : String(value ?? ''));

export const withUnit = (value, unit, digits) => (unit && unit !== '–' && unit !== '-' ? `${num(value, digits)} ${unit === 'deg' ? '°' : unit}`.replace(' °', '°') : num(value, digits));

export const ms = (value) => (typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(value < 10 ? 2 : 1)} ms` : 'unavailable');

/** Any expected/observed payload from the core as readable text. */
export function show(value, unit) {
  if (value === null || value === undefined) return '–';
  if (typeof value === 'number') return withUnit(value, unit);
  if (Array.isArray(value)) return `[${value.slice(0, 8).map((v) => show(v)).join(', ')}${value.length > 8 ? ', …' : ''}]${unit ? ` ${unit}` : ''}`;
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => `${k} ${show(v)}`).join(', ');
  return unit && typeof value === 'string' && /^[<>≤≥=\s\d.-]+$/.test(value) ? `${value} ${unit}` : String(value);
}

// Each status has its own shape and word, so colour is never the only cue.
export const STATUS = {
  ok: { label: 'OK', tone: 'good', note: 'All checks passed in full validation.', icon: '<circle cx="8" cy="8" r="6.5"/><path d="M5 8.2l2.1 2.1L11 6"/>' },
  unverified: { label: 'Unverified', tone: 'neutral', note: 'Some checks were not run.', icon: '<circle cx="8" cy="8" r="6.5" stroke-dasharray="2.6 2.2"/><path d="M6.2 6.4c.1-2.3 3.7-2.2 3.6 0-.1 1.300-1.800 1.300-1.800 2.700M8 11.400v.2"/>' },
  infeasible: { label: 'Infeasible', tone: 'warn', note: 'The input is valid, but no solution meets the constraints.', icon: '<path d="M8 1.800L14.600 13.500H1.400z"/><path d="M8 6v3.800M8 11.500v.2"/>' },
  numerical_failure: { label: 'Numerical failure', tone: 'serious', note: 'The solver or a mesh check failed. This does not prove the request impossible.', icon: '<rect x="1.800" y="1.800" width="12.400" height="12.400" rx="1.500"/><path d="M4 8.500h1.800L7 5l2 6 1.200-2.500H12"/>' },
  rejected: { label: 'Rejected input', tone: 'critical', note: 'The input itself is wrong. Nothing was solved.', icon: '<path d="M5.300 1.500h5.400l3.800 3.800v5.400l-3.800 3.800H5.300l-3.800-3.800V5.300z"/><path d="M5.600 5.600l4.800 4.800M10.400 5.600l-4.800 4.800"/>' },
  input: { label: 'Input only', tone: 'neutral', note: 'The supplied parts, not a result.', icon: '<rect x="2" y="2" width="12" height="12" stroke-dasharray="2.600 2.200"/>' },
};

export function statusIcon(status) {
  const span = document.createElement('span');
  span.className = 'status-icon';
  span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${(STATUS[status] ?? STATUS.unverified).icon}</svg>`;
  return span;
}

/** h('div', {class:'x', onclick}, child, ...). Children may be nodes, strings, arrays, or falsy. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key in el && !key.startsWith('aria') && key !== 'list' && key !== 'role') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

export function svg(tag, props = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(props)) if (value !== undefined && value !== null) el.setAttribute(key, value);
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// A page hosted on claude.ai may not start downloads itself; the host offers a save function instead.
let asked;
const hostDownloads = () => (asked ??= globalThis.claude?.use?.('downloads'));
hostDownloads();

export async function download(filename, data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  if (hostDownloads()) {
    const host = await hostDownloads();
    if (!host) throw new Error('Saving files is not available in this view.');
    await host.save({ filename, data: text });
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  h('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const readFile = (accept = '.json,application/json') => new Promise((resolve) => {
  const input = h('input', { type: 'file', accept });
  input.addEventListener('change', async () => resolve(input.files[0] ? { name: input.files[0].name, text: await input.files[0].text() } : null));
  input.addEventListener('cancel', () => resolve(null));
  input.click();
});
