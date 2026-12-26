// Three small line charts over the opening for one petal: length, area, thinnest point. One series, one axis each.
import { el, svg, num } from './util.js';

const W = 280, H = 52, PAD = 4;
export function openingCharts({ onScrub }) {
  const node = el('div', { class: 'charts' });
  let key = null, parts = [];
  const measures = [
    ['spineLength', 'Spine length', 'mm', 2], ['area', 'Surface area', 'mm²', 1], ['minThickness', 'Thinnest point', 'mm', 3],
  ];
  function build(curves, id) {
    parts = measures.map(([name, label, unit, digits]) => {
      const pts = curves.samples.map((s) => ({ o: s.opening, v: s.petals[id]?.[name], ok: s.status === 'ok' })).filter((p) => Number.isFinite(p.v));
      const asked = curves.samples.find((s) => s.petals[id])?.petals[id].asked, ref = name === 'spineLength' ? asked?.spineLength : name === 'minThickness' ? asked?.thickness : undefined;
      let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
      const drift = (hi - lo) / (Math.abs(hi) || 1);
      if (Number.isFinite(ref)) { lo = Math.min(lo, ref); hi = Math.max(hi, ref); }
      const pad = Math.max((hi - lo) * 0.15, Math.abs(hi) * 0.005); lo -= pad; hi += pad;
      const x = (o) => PAD + o * (W - 2 * PAD), y = (v) => H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD);
      let d = ''; pts.forEach((p, i) => { d += `${i ? 'L' : 'M'}${num(x(p.o), 1)} ${num(y(p.v), 1)}`; });
      const failed = pts.filter((p) => !p.ok).map((p) => svg('circle', { cx: x(p.o), cy: y(p.v), r: 2.4, class: 'failed' }));
      const head = svg('line', { y1: 0, y2: H, class: 'chart-head' }), dot = svg('circle', { r: 4, class: 'chart-dot' });
      const value = el('span', { class: 'chart-value' });
      const plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${label} of ${id} over the opening, from ${num(lo + pad, digits)} to ${num(hi - pad, digits)} ${unit}` },
        svg('line', { x1: PAD, x2: W - PAD, y1: H - PAD, y2: H - PAD, class: 'axis' }), Number.isFinite(ref) && svg('line', { x1: PAD, x2: W - PAD, y1: y(ref), y2: y(ref), class: 'ref' }), svg('path', { d, class: 'line' }), failed, head, dot);
      const nearest = (o) => pts.reduce((a, b) => (Math.abs(b.o - o) < Math.abs(a.o - o) ? b : a), pts[0]);
      const show = (o, hover) => { const p = nearest(o); if (!p) return; head.setAttribute('x1', x(p.o)); head.setAttribute('x2', x(p.o)); dot.setAttribute('cx', x(p.o)); dot.setAttribute('cy', y(p.v)); value.textContent = `${num(p.v, digits)} ${unit} at ${num(p.o * 100, 0)}%${hover && !p.ok ? ', blocked' : ''}`; };
      return { label, plot, value, show, drift, node: el('figure', {}, el('figcaption', {}, el('span', { text: label }), value), plot, el('p', { class: 'chart-note', text: `Changes by ${num(drift * 100, 2)}% over the opening` })) };
    });
    for (const p of parts) {
      const at = (e) => { const r = p.plot.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
      p.plot.addEventListener('pointermove', (e) => { for (const q of parts) q.show(at(e), true); });
      p.plot.addEventListener('pointerleave', () => { for (const q of parts) q.show(current); });
      p.plot.addEventListener('click', (e) => onScrub(at(e)));
    }
    node.replaceChildren(...parts.map((p) => p.node), el('div', { class: 'chart-axis' }, el('span', { text: 'Closed' }), el('span', { text: 'Open' })));
  }
  let current = 0;
  return {
    node,
    update(curves, id, opening) {
      current = opening;
      const k = curves && id ? `${curves.stamp}|${id}` : null;
      if (k !== key) { key = k; if (k) build(curves, id); else { parts = []; node.replaceChildren(); } }
      for (const p of parts) p.show(opening);
    },
  };
}
