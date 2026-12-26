// One place for semantic colours. Event classes were checked for colour-vision
// deficiency (worst pair, OKLab dE x100: 11.5 deutan, 13.9 tritan) and every class also has its own
// pattern (map), marker shape (3D) and written label.

export const CLASS_ORDER = ['crossing', 'invalid-coincidence', 'unresolved', 'allowed-contact', 'separated'];
export const CLASSES = {
  crossing: { label: 'Crossing', color: '#d9541e', pattern: 'cross', mark: 'x' },
  'invalid-coincidence': { label: 'Invalid coincidence', color: '#a3246e', pattern: 'diagonal', mark: 'diamond' },
  unresolved: { label: 'Unresolved', color: '#d6a310', pattern: 'dots', mark: 'triangle' },
  'allowed-contact': { label: 'Contact', color: '#2f6fb3', pattern: 'solid', mark: 'square' },
  separated: { label: 'Separated', color: '#d5dade', pattern: 'open', mark: 'circle' },
};
export const severity = (cls) => { const i = CLASS_ORDER.indexOf(cls); return i < 0 ? CLASS_ORDER.length : i; };

export const INK = '#17212b';
export const PAPER = '#ffffff';
export const GRID = '#e3e7ea';
export const MUTED = '#5a6772';
export const BODY = '#5b87b8';      // matte-blue gasket
export const BACKDROP = '#edf0f2';
export const CUT = { A: '#9dbbdb', B: '#6e97c4', none: '#b9c3cc', overlap: CLASSES.crossing.color };

const ROLE = {
  band: ['#3f78b5', '#28588c'], border: ['#7fb7b2', '#4f8f8a'], join: ['#c9b27a', '#a8905a'], inside: ['#8fa3b8', '#8fa3b8'],
  outside: ['#c3a4b8', '#c3a4b8'], back: ['#b8c2ca', '#9aa6b0'], post: ['#8a8f96', '#8a8f96'], body: ['#a9b4bd', '#a9b4bd'], debris: ['#d98a5a', '#d98a5a'],
};
export const materialColor = (m) => (ROLE[m?.role] ?? ['#aab3ba', '#8d979f'])[m?.side === 'B' ? 1 : 0];

/** Repeating canvas pattern for a class, in device pixels. */
export function classPattern(ctx, cls, scale = 1, alpha = 1) {
  const { color, pattern } = CLASSES[cls] ?? CLASSES.separated;
  if (pattern === 'solid' || pattern === 'open') return color;
  const n = Math.max(6, Math.round(8 * scale));
  const tile = new OffscreenCanvas(n, n), c = tile.getContext('2d');
  c.globalAlpha = alpha; c.fillStyle = color; c.fillRect(0, 0, n, n);
  c.globalAlpha = 1; c.strokeStyle = c.fillStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1, n / 8);
  c.beginPath();
  if (pattern === 'dots') { c.arc(n / 2, n / 2, n / 6, 0, 7); c.fill(); return ctx.createPattern(tile, 'repeat'); }
  const down = () => { c.moveTo(-1, n + 1); c.lineTo(n + 1, -1); c.moveTo(-1, 1); c.lineTo(1, -1); c.moveTo(n - 1, n + 1); c.lineTo(n + 1, n - 1); };
  down();
  if (pattern === 'cross') { c.moveTo(-1, -1); c.lineTo(n + 1, n + 1); c.moveTo(n - 1, -1); c.lineTo(n + 1, 1); c.moveTo(-1, n - 1); c.lineTo(1, n + 1); }
  c.stroke();
  return ctx.createPattern(tile, 'repeat');
}

/** Marker outline for a class, centred at x,y. */
export function traceMark(ctx, mark, x, y, r) {
  ctx.beginPath();
  if (mark === 'x') { const k = r * 0.8; ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); }
  else if (mark === 'diamond') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
  else if (mark === 'triangle') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); }
  else if (mark === 'square') ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
  else ctx.arc(x, y, r * 0.85, 0, 7);
}
