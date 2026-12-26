import { h, segmented, slider, toggle, fmt } from './dom.js';

const COLORS = { A: '#1d3557', B: '#157067', ref: '#7b8797' };
// In-plane axes per cut: the long direction of the relief lies along the plot.
const FRAME = { x: [1, 2, 'y', 'z'], y: [0, 2, 'x', 'z'], z: [0, 1, 'x', 'y'] };

export function createSectionPanel(app) {
  const c = app.commands;
  const axis = segmented('Section axis', [['x', 'X'], ['y', 'Y'], ['z', 'Z']], (v) => c.setSection({ axis: v }));
  const offset = slider({ label: 'Offset', unit: 'du', min: -3, max: 3, step: 0.005, digits: 3, onInput: (v) => c.setSection({ offset: v }), onCommit: (v) => c.setSection({ offset: v }) });
  const cut = toggle('Cut away', (v) => c.setSection({ cutaway: v }), 'Hide the part in front of the plane');
  const fit = h('button', { type: 'button', class: 'btn small', onclick: () => { zoom = null; draw(); } }, 'Fit');
  const detail = h('button', { type: 'button', class: 'btn small', onclick: () => { zoomToFeature(); draw(); } }, 'Feature');
  const canvas = h('canvas', { class: 'plot', tabindex: '0', role: 'img', 'aria-label': 'Section profile of A, B and the dense reference. Ticks are real mesh vertices. Wheel zooms, drag pans.' });
  const numbers = h('table', { class: 'section-numbers' });
  const el = h('section', { class: 'section-panel', 'aria-label': 'Section', hidden: true },
    h('div', { class: 'section-controls' }, h('h2', { text: 'Section' }), axis, offset, cut, h('span', { class: 'grow' }), h('div', { class: 'keys' }, ['A', 'B', 'ref'].map((k) => h('span', { class: `key-${k}` }, h('i', { style: `background:${COLORS[k]}` }), k === 'ref' ? 'Reference' : k))), fit, detail),
    h('div', { class: 'section-body' }, canvas, numbers));

  let data = { A: null, B: null, ref: null }, frame = FRAME.x, zoom = null, base = null, feature = null;

  const bounds = (all) => {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of all) for (const p of s?.polylines ?? []) for (let i = 0; i < p.points.length; i += 3) {
      const u = p.points[i + frame[0]], v = p.points[i + frame[1]];
      b = [Math.min(b[0], u), Math.min(b[1], v), Math.max(b[2], u), Math.max(b[3], v)];
    }
    return Number.isFinite(b[0]) ? b : null;
  };

  function zoomToFeature() {
    if (!feature) { zoom = null; return; }
    const w = canvas.clientWidth, hh = canvas.clientHeight, span = feature.span;
    zoom = { cx: feature.u, cy: feature.v, scale: Math.min(w / span, hh / (span * 0.25)) };
  }

  function draw() {
    const w = canvas.clientWidth, hh = canvas.clientHeight, ratio = Math.min(2, devicePixelRatio || 1);
    if (!w || !hh) return;
    if (canvas.width !== w * ratio || canvas.height !== hh * ratio) { canvas.width = w * ratio; canvas.height = hh * ratio; }
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, hh);
    const b = bounds([data.A, data.B]);
    if (!b) { g.fillStyle = '#4a5a70'; g.font = '13px system-ui, sans-serif'; g.fillText('The plane does not cross the surface here.', 14, 26); return; }
    const pad = 16;
    base = { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, scale: Math.min((w - 2 * pad) / Math.max(1e-6, b[2] - b[0]), (hh - 2 * pad) / Math.max(1e-6, b[3] - b[1])) };
    const z = zoom ?? base, X = (u) => w / 2 + (u - z.cx) * z.scale, Y = (v) => hh / 2 - (v - z.cy) * z.scale;

    // scale bar and faint grid in round units
    const unit = [1, 2, 5].flatMap((m) => [-4, -3, -2, -1, 0].map((e) => m * 10 ** e)).sort((p, q) => p - q).find((s) => s * z.scale >= 64) ?? 1;
    g.lineWidth = 1; g.strokeStyle = '#dde3e9'; g.beginPath();
    for (let u = Math.ceil((z.cx - w / 2 / z.scale) / unit) * unit; X(u) < w; u += unit) { g.moveTo(Math.round(X(u)) + 0.5, 0); g.lineTo(Math.round(X(u)) + 0.5, hh); }
    for (let v = Math.ceil((z.cy - hh / 2 / z.scale) / unit) * unit; Y(v) > 0; v += unit) { g.moveTo(0, Math.round(Y(v)) + 0.5); g.lineTo(w, Math.round(Y(v)) + 0.5); }
    g.stroke();

    const path = (s, color, width, ticks, side) => {
      if (!s) return;
      g.strokeStyle = g.fillStyle = color; g.lineWidth = width; g.lineJoin = 'round';
      g.beginPath();
      for (const p of s.polylines) {
        for (let i = 0; i < p.points.length; i += 3) { const x = X(p.points[i + frame[0]]), y = Y(p.points[i + frame[1]]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
        if (p.closed && p.points.length) g.lineTo(X(p.points[frame[0]]), Y(p.points[frame[1]]));
      }
      g.stroke();
      if (!ticks) return;
      g.lineWidth = 1; g.beginPath();
      for (const p of s.polylines) {
        let lastX = -99, lastY = -99;
        for (let i = 0; i < p.points.length; i += 3) {
          const x = X(p.points[i + frame[0]]), y = Y(p.points[i + frame[1]]);
          if (x < -5 || x > w + 5 || Math.hypot(x - lastX, y - lastY) < 2.5) continue;
          g.moveTo(x, y); g.lineTo(x, y + side * 7); lastX = x; lastY = y;
        }
      }
      g.stroke();
    };
    path(data.ref, COLORS.ref, 4, false);
    g.globalAlpha = 0.95;
    path(data.B, COLORS.B, 1.5, true, 1);
    path(data.A, COLORS.A, 1.5, true, -1);
    g.globalAlpha = 1;
    const len = unit * z.scale;
    g.fillStyle = 'rgba(244,246,248,.86)'; g.fillRect(8, hh - 27, len + 74, 20);
    g.strokeStyle = g.fillStyle = '#16253b'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(14, hh - 12); g.lineTo(14 + len, hh - 12); g.moveTo(14, hh - 16); g.lineTo(14, hh - 8); g.moveTo(14 + len, hh - 16); g.lineTo(14 + len, hh - 8); g.stroke();
    g.font = '12px system-ui, sans-serif'; g.fillText(`${Number(unit.toPrecision(2))} du`, 20 + len, hh - 8);
    g.fillStyle = '#4a5a70'; g.textAlign = 'right'; g.fillText(`${frame[2]} right, ${frame[3]} up`, w - 8, 16); g.textAlign = 'left';
  }

  canvas.addEventListener('wheel', (e) => {
    if (!base) return;
    e.preventDefault();
    const z = zoom ?? base, r = canvas.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    const scale = Math.max(base.scale * 0.5, Math.min(base.scale * 400, z.scale * Math.exp(-e.deltaY * 0.002)));
    zoom = { cx: z.cx + dx / z.scale - dx / scale, cy: z.cy - dy / z.scale + dy / scale, scale };
    draw();
  }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => {
    if (!base) return;
    canvas.setPointerCapture(e.pointerId);
    let px = e.clientX, py = e.clientY;
    const move = (ev) => { const z = zoom ?? base; zoom = { ...z, cx: z.cx - (ev.clientX - px) / z.scale, cy: z.cy + (ev.clientY - py) / z.scale }; px = ev.clientX; py = ev.clientY; draw(); };
    const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up);
  });
  new ResizeObserver(draw).observe(canvas);

  return {
    el, zoomToFeature: () => { zoomToFeature(); draw(); },
    resetZoom() { zoom = null; },
    update(s) {
      el.hidden = !s.section.on;
      axis.setValue(s.section.axis); offset.setValue(s.section.offset); cut.setValue(s.section.cutaway);
      frame = FRAME[s.section.axis];
    },
    setData(patch) {
      Object.assign(data, patch);
      if ('feature' in patch) feature = patch.feature;
      draw();
    },
    setNumbers(compare, level) {
      const row = (k) => { const r = compare?.[k]; return h('tr', {}, h('th', { scope: 'row', text: k }), h('td', { text: r ? fmt.num(r.p95, 2) : 'n/a' }), h('td', { text: r ? fmt.num(r.max, 2) : 'n/a' })); };
      numbers.replaceChildren(h('caption', { text: `Deviation from the level ${level ?? 5} reference, du` }), h('tr', {}, h('th', {}), h('th', { scope: 'col', text: 'p95' }), h('th', { scope: 'col', text: 'Max' })), row('A'), row('B'));
    },
  };
}
