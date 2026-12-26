// Small DOM helpers and the icon set (drawn for this app, 16 px grid).
export const $ = (s, root = document) => root.querySelector(s);
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false)); return e;
}
const paths = {
  undo: '<path d="M6 3 2.8 6.2 6 9.4M3 6.2h6.3a3.6 3.6 0 0 1 0 7.2H6"/>', redo: '<path d="m10 3 3.2 3.2L10 9.4M13 6.2H6.7a3.6 3.6 0 0 0 0 7.2H10"/>',
  reset: '<path d="M13.2 8a5.2 5.2 0 1 1-1.7-3.9M13.4 1.8v3h-3"/>', mirror: '<path d="M8 2v12M5.8 4.5v7L1.8 11.5zM10.2 4.5v7h4z"/>', reverse: '<circle cx="8" cy="8.6" r="2.2"/><path d="M2.5 9a5.5 5.5 0 0 1 11 0M13.5 9l-2-1.8M13.5 9l1.5-2.2"/>',
  down: '<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>', hold: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>', eye: '<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.9"/>',
  cut: '<path d="M2 11.5 14 4.5"/><path d="M3 6.5 8 3l5 3.5v5L8 14l-5-2.5z" opacity=".55"/>', move: '<path d="M8 1.8v12.4M1.8 8h12.4M6 3.6l2-1.9 2 1.9M6 12.4l2 1.9 2-1.9M3.6 6 1.7 8l1.9 2M12.4 6l1.9 2-1.9 2"/>', turn: '<path d="M13 8a5 5 0 1 1-2-4M11.2 1.6V4.3H8.5"/><circle cx="8" cy="8" r="1"/>',
  play: '<path d="M5 3.2v9.6L12.5 8z"/>', pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>', add: '<path d="M8 3.2v9.6M3.2 8h9.6"/>', trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>', file: '<path d="M8 2v7.5M5 7l3 3 3-3M3 12.5h10"/>', flip: '<path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13"/>', help: '<path d="M6 6.2a2.1 2.1 0 1 1 3 1.9c-.7.4-1 .8-1 1.6M8 12v.1"/>', close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  ok: '<circle cx="8" cy="8" r="6.7" fill="currentColor" stroke="none"/><path d="m5 8.2 2.1 2.1L11.1 6" stroke="#fff" stroke-width="1.7"/>', infeasible: '<path d="M8 1.3 15.2 14H.8z" fill="currentColor" stroke="none"/><path d="M8 6v3.6M8 11.7v.1" stroke="#fff" stroke-width="1.7"/>',
  'numerical-failure': '<rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="currentColor" stroke="none"/><path d="m5.3 5.3 5.4 5.4M10.7 5.3l-5.4 5.4" stroke="#fff" stroke-width="1.7"/>', unverified: '<path d="M8 .9 15.1 8 8 15.1.9 8z" fill="currentColor" stroke="none"/><path d="M6.5 6.6a1.5 1.5 0 1 1 2.2 1.4c-.5.3-.7.5-.7 1M8 11v.1" stroke="#fff" stroke-width="1.5"/>',
};
export const icon = (name, size = 16) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
export const fmt = (v, d = 1) => (Number.isFinite(v) ? (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d) : 'none').replace('-', '\u2212');
export const UNIT = { deg: '°', mm: ' mm', ratio: '', 'mm/mm': '', '1/mm': '' };
export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type })), a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
