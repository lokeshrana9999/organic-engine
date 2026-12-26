// Two small SVG plots: the section view and the correspondence map.
import { h, num, svg } from './format.js';

const niceStep = (span, target) => {
  const raw = span / target, power = 10 ** Math.floor(Math.log10(raw)), f = raw / power;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * power;
};
const ticks = (min, max, count) => {
  const step = niceStep(max - min || 1, count), out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
};

function tooltip(host) {
  const tip = h('div', { class: 'plot-tip', hidden: true });
  host.append(tip);
  return {
    show(x, y, ...lines) {
      tip.replaceChildren(...lines.map((l) => h('div', {}, l)));
      tip.hidden = false;
      const w = tip.offsetWidth;
      tip.style.left = `${Math.min(Math.max(x + 10, 0), host.clientWidth - w)}px`;
      tip.style.top = `${Math.max(y - tip.offsetHeight - 8, 0)}px`;
    },
    hide() { tip.hidden = true; },
  };
}

/** Section contours to scale. contours: [{points:[[x,y]..], closed}] in mm; solid draws a filled wall. */
export function sectionPlot(contours, { width = 296, height = 210, solid = false, crop = null } = {}) {
  const host = h('div', { class: 'plot' });
  const all = contours.flatMap((c) => c.points);
  if (!all.length) { host.append(h('p', { class: 'empty' }, 'The plane does not cut the part.')); return host; }
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const full = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const box = crop ?? full;
  const m = { l: 34, r: 8, t: 8, b: 32 }, iw = width - m.l - m.r, ih = height - m.t - m.b;
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const scale = Math.min(iw / (box.x1 - box.x0 || 1), ih / (box.y1 - box.y0 || 1)) * 0.94;
  const X = (x) => m.l + iw / 2 + (x - cx) * scale, Y = (y) => m.t + ih / 2 - (y - cy) * scale;
  const span = (px) => px / scale;
  const id = `clip${Math.random().toString(36).slice(2)}`;
  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': `Section view, ${num(full.x1 - full.x0, 1)} by ${num(full.y1 - full.y0, 1)} millimetres` });
  root.append(svg('clipPath', { id }, svg('rect', { x: m.l, y: m.t, width: iw, height: ih })));
  const count = Math.max(2, Math.round(iw / 60));
  for (const t of ticks(cx - span(iw / 2), cx + span(iw / 2), count)) {
    root.append(svg('line', { class: 'grid', x1: X(t), x2: X(t), y1: m.t, y2: m.t + ih }), svg('text', { x: X(t), y: height - 19, 'text-anchor': 'middle' }, num(t, 1)));
  }
  for (const t of ticks(cy - span(ih / 2), cy + span(ih / 2), Math.max(2, Math.round(ih / 45)))) {
    root.append(svg('line', { class: 'grid', x1: m.l, x2: m.l + iw, y1: Y(t), y2: Y(t) }), svg('text', { x: m.l - 5, y: Y(t) + 3.5, 'text-anchor': 'end' }, num(t, 1)));
  }
  root.append(svg('text', { x: m.l + iw / 2, y: height - 4, 'text-anchor': 'middle' }, 'mm from aperture centre'));
  const d = contours.map(({ points, closed }) => `M${points.map((p) => `${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`).join('L')}${closed ? 'Z' : ''}`).join('');
  root.append(svg('path', { class: solid ? 'cut solid' : 'cut', d, 'fill-rule': 'evenodd', 'clip-path': `url(#${id})` }));
  const dot = svg('circle', { class: 'cursor', r: 4, visibility: 'hidden' });
  root.append(dot);
  host.append(root);
  const tip = tooltip(host);
  root.addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect(), k = width / r.width, px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
    let best = null, far = 24 ** 2;
    for (const p of all) { const q = (X(p[0]) - px) ** 2 + (Y(p[1]) - py) ** 2; if (q < far) { far = q; best = p; } }
    if (!best) { tip.hide(); dot.setAttribute('visibility', 'hidden'); return; }
    dot.setAttribute('cx', X(best[0])); dot.setAttribute('cy', Y(best[1])); dot.setAttribute('visibility', 'visible');
    tip.show(X(best[0]) / k, Y(best[1]) / k, `${num(best[0], 2)}, ${num(best[1], 2)} mm`);
  });
  root.addEventListener('pointerleave', () => { tip.hide(); dot.setAttribute('visibility', 'hidden'); });
  const closed = contours.filter((c) => c.closed).length;
  host.append(h('p', { class: 'plot-note' },
    `Extents ${num(full.x1 - full.x0, 2)} × ${num(full.y1 - full.y0, 2)} mm. ${closed} closed and ${contours.length - closed} open contour${contours.length - closed === 1 ? '' : 's'}.`));
  return host;
}

/**
 * Line plot of several series over 0..1. series: [{name, slot, points:[[x,y]..]}].
 * Used for the correspondence map (y = tube position) and its difference from arc length.
 */
export function mapPlot(series, { width = 296, height = 200, xLabel, yLabel, yRange, format = (v) => num(v, 3), aria }) {
  const host = h('div', { class: 'plot' });
  const m = { l: 40, r: 10, t: 18, b: 32 }, iw = width - m.l - m.r, ih = height - m.t - m.b;
  const ys = series.flatMap((s) => s.points.map((p) => p[1]));
  let [y0, y1] = yRange ?? [Math.min(0, ...ys), Math.max(0, ...ys)];
  if (y1 - y0 < 1e-9) { y0 -= 0.01; y1 += 0.01; }
  const X = (x) => m.l + x * iw, Y = (y) => m.t + ih - ((y - y0) / (y1 - y0)) * ih;
  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': aria });
  for (const t of [0, 0.25, 0.5, 0.75, 1]) root.append(svg('line', { class: 'grid', x1: X(t), x2: X(t), y1: m.t, y2: m.t + ih }), svg('text', { x: X(t), y: height - 19, 'text-anchor': 'middle' }, num(t, 2)));
  for (const t of ticks(y0, y1, 4)) root.append(svg('line', { class: 'grid', x1: m.l, x2: m.l + iw, y1: Y(t), y2: Y(t) }), svg('text', { x: m.l - 5, y: Y(t) + 3.5, 'text-anchor': 'end' }, format(t)));
  root.append(svg('text', { x: m.l + iw / 2, y: height - 4, 'text-anchor': 'middle' }, xLabel), svg('text', { x: 2, y: 10 }, yLabel));
  for (const s of series) root.append(svg('path', { class: `series s${s.slot}`, d: `M${s.points.map((p) => `${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`).join('L')}` }));
  const hair = svg('line', { class: 'hair', y1: m.t, y2: m.t + ih, visibility: 'hidden' });
  root.append(hair);
  host.append(root);
  const tip = tooltip(host);
  const sample = (points, x) => {
    let i = points.findIndex((p) => p[0] >= x);
    if (i < 0) return points.at(-1)[1];
    if (i === 0) return points[0][1];
    const [a, b] = [points[i - 1], points[i]];
    return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1);
  };
  root.addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect(), k = width / r.width, x = Math.min(1, Math.max(0, ((e.clientX - r.left) * k - m.l) / iw));
    hair.setAttribute('x1', X(x)); hair.setAttribute('x2', X(x)); hair.setAttribute('visibility', 'visible');
    tip.show(X(x) / k, (e.clientY - r.top), `Aperture ${num(x, 3)}`, ...series.map((s) => `${s.name}: ${format(sample(s.points, x))}`));
  });
  root.addEventListener('pointerleave', () => { tip.hide(); hair.setAttribute('visibility', 'hidden'); });
  if (series.length > 1) host.append(h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('i', { class: `key s${s.slot}` }), s.name))));
  return host;
}
