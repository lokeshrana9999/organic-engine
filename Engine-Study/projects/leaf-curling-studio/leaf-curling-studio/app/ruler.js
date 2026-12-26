// Unrolled length ruler. The flat blade is drawn to one scale in both directions
// and shares stations, zones, hover and slider regions with the 3D view.
import { widthAt } from '../core/index.js';
import { ZONES, COLOR } from './theme.js';
import { fmt } from './dom.js';

const bump = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class Ruler extends EventTarget {
  constructor(svg) {
    super(); this.svg = svg; this.hover = null; this.region = null; this.k = 1; this.x0 = 14;
    svg.innerHTML = '<defs><pattern id="short" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#f7ddd6"/><path d="M0 0V6" stroke="#b8432f" stroke-width="2.4"/></pattern><pattern id="loose" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#a9c4ab"/><circle cx="1.5" cy="1.5" r=".8" fill="#5f7f63"/></pattern></defs><g data-k="body"></g><g data-k="region"></g><g data-k="hover"></g>';
    this.g = Object.fromEntries([...svg.querySelectorAll('g[data-k]')].map((g) => [g.dataset.k, g]));
    const at = (e) => { const b = svg.getBoundingClientRect(), s = (e.clientX - b.left - this.x0) / this.k; return this.result && s >= -1 && s <= this.L + 1 ? Math.max(0, Math.min(this.L, s)) : null; };
    svg.addEventListener('pointermove', (e) => this.#emit(at(e))); svg.addEventListener('pointerdown', (e) => this.#emit(at(e))); svg.addEventListener('pointerleave', () => this.#emit(null));
    svg.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 10, ArrowDown: -10, PageUp: 10, PageDown: -10 }[e.key]; if (!this.result) return;
      if (step) { e.preventDefault(); this.#emit(Math.max(0, Math.min(this.L, (this.hover ?? 0) + step))); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); this.#emit(e.key === 'Home' ? 0 : this.L); } else if (e.key === 'Escape') this.#emit(null);
    });
    svg.addEventListener('blur', () => this.#emit(null));
    new ResizeObserver(() => this.draw()).observe(svg.parentElement);
  }
  #emit(s) { this.dispatchEvent(new CustomEvent('hover', { detail: s })); }
  update(result, { diagnostics = false } = {}) { this.result = result; this.diagnostics = diagnostics; this.draw(); }
  zoneAt(s) { const r = this.result; if (!r?.spine) return null; return r.spine.zones[Math.round(s / this.L * (r.spine.zones.length - 1))]; }
  #outline(a, b, grow = 0) {
    const { blade } = this, n = Math.max(2, Math.ceil((b - a) / 1.5)), up = [], down = [];
    for (let i = 0; i <= n; i++) { const s = a + (b - a) * i / n, h = widthAt(blade, s) / 2 * this.k + grow, x = this.x(s); up.push(`${x.toFixed(1)},${(this.mid - h).toFixed(1)}`); down.unshift(`${x.toFixed(1)},${(this.mid + h).toFixed(1)}`); }
    return `M${[...up, ...down].join('L')}Z`;
  }
  x(s) { return this.x0 + s * this.k; }
  draw() {
    const r = this.result, W = this.svg.parentElement.clientWidth; if (!W || !r) return;
    const blade = this.blade = r.fixture.blade, L = this.L = blade.length, b = r.budget, need = b ? b.required : 0, span = Math.max(L, Math.min(need, L * 1.9)) + 4, maxH = Math.max(52, Math.min(150, innerHeight * 0.125 - 7));
    const k = this.k = Math.min((W - 2 * this.x0) / span, need > 0.75 * L ? (W - 2 * this.x0 - 128) / Math.min(need, L * 1.9) : Infinity, maxH / Math.max(blade.maxWidth, 16)), half = blade.maxWidth / 2 * k, top = 21, mid = this.mid = top + maxH / 2, base = mid + maxH / 2 + 5, H = Math.ceil(base + 53);
    this.top = top; this.base = base; this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`); this.svg.style.height = `${H}px`;
    const X = (s) => this.x(s).toFixed(1), o = [];
    // zones
    const zones = []; if (r.spine) { const z = r.spine.zones, n = z.length - 1; let from = 0; const edges = r.route ? { contact: r.route.contactStart, after: r.route.contactEnd } : null;
      for (let i = 1; i <= n + 1; i++) if (i > n || z[i] !== z[from]) { zones.push({ id: z[from], a: L * from / n, b: Math.min(L, L * i / n) }); from = i; }
      zones.forEach((q, i) => { if (q.id === 'pinned') q.b = blade.pinned; if (i && zones[i - 1].id === 'pinned') q.a = blade.pinned; if (q.id === 'contact') { q.a = edges.contact; q.b = Math.min(L, edges.after); if (zones[i - 1]) zones[i - 1].b = q.a; if (zones[i + 1]) zones[i + 1].a = q.b; } if (q.id === 'loose') { q.a = Math.max(q.a - L / n, L - r.request.controls.looseTip, zones[i - 1]?.a ?? 0); if (zones[i - 1]) zones[i - 1].b = q.a; } }); }
    else zones.push({ id: 'free', a: 0, b: L });
    for (const q of zones) o.push(`<path d="${this.#outline(q.a, q.b)}" fill="${q.id === 'loose' ? 'url(#loose)' : ZONES[q.id].fill}"/>`);
    // 10 mm marks on the blade and a scale below
    let marks = ''; for (let s = 10; s < L; s += 10) { const h = widthAt(blade, s) / 2 * k; marks += `M${X(s)} ${(mid - h).toFixed(1)}V${(mid + h).toFixed(1)}`; }
    o.push(`<path d="${marks}" stroke="#1d2a33" stroke-opacity=".28" fill="none"/>`, `<path d="${this.#outline(0, L)}" fill="none" stroke="#33444f" stroke-width="1.2"/>`);
    const margin = (sign, color) => { let d = ''; for (let i = 0; i <= 80; i++) { const s = L * i / 80; d += `${i ? 'L' : 'M'}${X(s)} ${(mid - sign * widthAt(blade, s) / 2 * k).toFixed(1)}`; } return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2"/>`; };
    o.push(margin(1, COLOR.left), margin(-1, COLOR.right));
    const last = Math.max(L, Math.min(need, L * 1.9)), every = k * 10 < 25 ? (k * 10 < 13 ? 5 : 2) : 1; let ticks = '';
    for (let s = 0, i = 0; s <= last + 1e-6; s += 10, i++) { ticks += `M${X(s)} ${base}v${i % 5 ? 4 : 7}`; if (i % every === 0) o.push(`<text x="${X(s)}" y="${base + 17}" text-anchor="middle" class="tick${s > L ? ' over' : ''}">${s}</text>`); }
    o.push(`<path d="M${X(0)} ${base}H${X(last)}${ticks}" stroke="#5a6a75" fill="none"/>`);
    // shortage: the route past the end of the blade
    if (b && b.shortage > 0) { const end = Math.min(need, L * 1.9), w = Math.max(8, blade.tipWidth * k, 14); o.push(`<rect x="${X(L)}" y="${mid - w}" width="${((end - L) * k).toFixed(1)}" height="${2 * w}" fill="url(#short)" stroke="#b8432f" stroke-width="1.2" stroke-dasharray="4 3"/>`, `<path d="M${X(L)} ${top - 6}V${base}" stroke="#b8432f" stroke-width="1.6"/>`, `<text x="${(this.x(L) + 6).toFixed(1)}" y="${(mid - w - 7).toFixed(1)}" class="short">${fmt(b.shortage)} mm short${b.requiredIsLowerBound ? ' or more' : ''}</text>`); }
    // contact start and end
    if (r.route) { const cs = r.route.contactStart, ce = r.route.contactEnd; o.push(`<path d="M${X(cs)} 6V${base}M${X(Math.min(ce, last))} 6V${base}" stroke="#8a5208" stroke-width="1.4"/>`, `<text x="${(this.x(cs) - 5).toFixed(1)}" y="13" text-anchor="end" class="flag">Contact starts ${fmt(cs)}</text>`, `<text x="${(this.x(Math.min(ce, last)) + 5).toFixed(1)}" y="13" class="flag">${ce > L ? 'would end' : 'ends'} ${fmt(ce)}</text>`); }
    if (this.diagnostics && r.contact) for (const [name, sign, c] of [['left', 1, COLOR.left], ['spine', 0, '#5b3503'], ['right', -1, COLOR.right]]) for (const q of r.contact.withinGap[name]) { const y = mid - sign * (half * 0.72); o.push(`<path d="M${X(q.start)} ${y.toFixed(1)}H${X(q.end)}" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M${X(q.start)} ${y.toFixed(1)}H${X(q.end)}" stroke="${c}" stroke-width="3" stroke-linecap="round"/>`); }
    // zone lengths, laid out so that neighbours never touch
    let free = this.x0; const y = base + 32, tight = W < 470; for (const q of zones) { const text = `${tight && q.id === 'loose' ? 'Loose' : ZONES[q.id].name} ${fmt(q.b - q.a, tight ? 0 : 1)}`, w = text.length * (tight ? 6.4 : 6.1) + 13, x = Math.max(free, Math.min(W - w, this.x((q.a + q.b) / 2) - w / 2)); if (q.b - q.a < 0.05) continue; free = x + w + (tight ? 2 : 8); if (free > W + 8) continue; o.push(`<rect x="${x.toFixed(1)}" y="${y - 8}" width="8" height="8" rx="1.5" fill="${q.id === 'loose' ? 'url(#loose)' : ZONES[q.id].fill}" stroke="#33444f" stroke-opacity=".45"/><text x="${(x + 12).toFixed(1)}" y="${y}" class="zone">${esc(text)}</text>`); }
    if (b) { const y2 = base + 43, end = this.x(Math.min(need, L * 1.9)), over = b.shortage > 0; o.push(`<path d="M${X(0)} ${y2}H${(over ? this.x(L) : end).toFixed(1)}" stroke="#33444f" stroke-width="3"/>`); if (over) o.push(`<path d="M${X(L)} ${y2}H${end.toFixed(1)}" stroke="#b8432f" stroke-width="3" stroke-dasharray="4 3"/>`); o.push(`<path d="M${end.toFixed(1)} ${y2 - 4}v8" stroke="${over ? '#b8432f' : '#33444f'}" stroke-width="1.6"/>`); const t = `Route needs ${fmt(need)} mm`, right = end + 8 + t.length * 6.2 < W; if (right) o.push(`<text x="${(end + 7).toFixed(1)}" y="${y2 + 4}" class="zone">${t}</text>`); } // otherwise the figures beside the ruler say it
    this.g.body.innerHTML = o.join(''); this.#region(); this.#hover();
    this.svg.setAttribute('aria-valuemax', L); 
  }
  setRegion(region) { this.region = region; this.#region(); }
  #region() {
    const q = this.region; if (!q || !this.blade || q.to <= q.from) { this.g.region.innerHTML = ''; return; }
    const x0 = this.x(q.from), x1 = this.x(q.to), n = 40, o = [];
    if (q.kind === 'bump') { let d = ''; const h = (this.base - this.top) * 0.9; for (let i = 0; i <= n; i++) d += `${i ? 'L' : 'M'}${(x0 + (x1 - x0) * i / n).toFixed(1)} ${(this.base - 4 - h * bump(i / n)).toFixed(1)}`; o.push(`<path d="${d}Z" fill="${COLOR.region}" fill-opacity=".55" stroke="#0b6f78" stroke-width="1.8"/>`); }
    else { const f = { left: [0.6, 1], right: [-1, -0.6], all: [-1, 1] }[q.kind], a = [], c = []; for (let i = 0; i <= n; i++) { const s = q.from + (q.to - q.from) * i / n, h = widthAt(this.blade, s) / 2 * this.k, x = this.x(s).toFixed(1); a.push(`${x},${(this.mid - f[1] * h).toFixed(1)}`); c.unshift(`${x},${(this.mid - f[0] * h).toFixed(1)}`); } o.push(`<path d="M${[...a, ...c].join('L')}Z" fill="${COLOR.region}" fill-opacity=".7" stroke="#0b6f78" stroke-width="1.5"/>`); }
    this.g.region.innerHTML = o.join('');
  }
  setHover(s) { this.hover = s; this.#hover(); }
  #hover() {
    const s = this.hover; if (s == null || !this.blade) { this.g.hover.innerHTML = ''; return; }
    const x = this.x(s), h = Math.max(widthAt(this.blade, s) / 2 * this.k + 5, 12), z = this.zoneAt(s), t = `${fmt(s)} mm${z ? `, ${ZONES[z].name.toLowerCase()}` : ''}`, w = t.length * 6.2 + 12, W = this.svg.parentElement.clientWidth, bx = Math.max(0, Math.min(W - w, x - w / 2));
    this.g.hover.innerHTML = `<path d="M${x.toFixed(1)} ${(this.mid - h).toFixed(1)}V${this.base}" stroke="#1d2a33" stroke-width="4.5"/><path d="M${x.toFixed(1)} ${(this.mid - h).toFixed(1)}V${this.base}" stroke="${COLOR.hover}" stroke-width="2.4"/><rect x="${bx.toFixed(1)}" y="${this.base + 5}" width="${w}" height="16" rx="3" fill="#1d2a33"/><text x="${(bx + w / 2).toFixed(1)}" y="${this.base + 17}" text-anchor="middle" class="tip">${t}</text>`;
    this.svg.setAttribute('aria-valuenow', s.toFixed(1)); this.svg.setAttribute('aria-valuetext', t);
  }
}
