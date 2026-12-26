// The movable cut: where the plane stands, and the flat drawing of what it cuts, to scale in mm.
import { sectionMesh } from '../core/index.js';
import { el, format, iconButton } from './controls.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

/** Plane through address (u, v) of the smooth form, turned by `angle` degrees from straight across. */
export function sectionPlane(index, mesh, { u, v, angle }) {
  const at = (uu) => index.read(Math.min(1, Math.max(0, uu)), v, mesh.basePositions, 3);
  const c = Math.min(0.999, Math.max(0.001, u));
  const origin = at(c), a = at(c - 0.012), b = at(c + 0.012);
  let up = index.read(c, v * 0.5, mesh.baseNormals, 3);
  if (!origin || !a || !b || !up) return null;
  const along = unit(sub(b, a));
  up = unit(sub(up, along.map((x) => x * dot(up, along))));
  const side = cross(up, along), t = (angle * Math.PI) / 180;
  const normal = unit(along.map((x, i) => x * Math.cos(t) + side[i] * Math.sin(t)));
  return { origin, normal, up };
}

/** Cut both surfaces and project them into the plane: x to the viewer's right, y up. */
export function cutLeaf(mesh, plane, baseOnly) {
  const x = cross(plane.normal, plane.up);
  const flat = ({ polylines }) => polylines.map((p) => {
    const out = [];
    for (let i = 0; i < p.length; i += 3) { const q = [p[i] - plane.origin[0], p[i + 1] - plane.origin[1], p[i + 2] - plane.origin[2]]; out.push([dot(q, x), dot(q, plane.up)]); }
    return out;
  });
  const base = sectionMesh(mesh, plane, { base: true });
  const surface = baseOnly ? base : sectionMesh(mesh, plane);
  return { polylines3d: surface.polylines, surface: flat(surface), base: flat(base) };
}

/** Largest distance of the cut surface above and below the smooth line, in mm. */
function reliefRange(surface, base) {
  let high = 0, low = 0;
  for (const line of surface) for (const [px, py] of line) {
    let best = Infinity, sign = 0;
    for (const b of base) for (let i = 1; i < b.length; i++) {
      const [ax, ay] = b[i - 1], dx = b[i][0] - ax, dy = b[i][1] - ay;
      const l2 = dx * dx + dy * dy || 1e-12, t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2));
      const ex = px - ax - t * dx, ey = py - ay - t * dy, d = ex * ex + ey * ey;
      if (d < best) { best = d; sign = (dx * ey - dy * ex) * (dx >= 0 ? 1 : -1) >= 0 ? 1 : -1; if (Math.abs(dx) < Math.abs(dy)) sign = ey >= 0 ? 1 : -1; }
    }
    const h = Math.sqrt(best) * sign;
    high = Math.max(high, h); low = Math.min(low, h);
  }
  return { high, low };
}

const NS = 'http://www.w3.org/2000/svg';

export class SectionPlot {
  constructor() {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'section-plot');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', 'Section drawing, to scale in millimetres');
    this.readout = el('p.plot-readout');
    this.zoomLevel = 1; this.pan = [0, 0];
    this.node = el('div.plot-box', {}, this.svg,
      el('div.plot-tools', {},
        iconButton('plus', 'Enlarge the section drawing', () => this.zoom(1.6)),
        iconButton('minus', 'Reduce the section drawing', () => this.zoom(1 / 1.6)),
        el('button.small', { type: 'button', text: 'Fit', title: 'Fit the whole section', onclick: () => { this.zoomLevel = 1; this.pan = [0, 0]; this.draw(); } })));
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.svg.getBoundingClientRect();
      this.zoom(e.deltaY < 0 ? 1.18 : 1 / 1.18, [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]);
    }, { passive: false });
    this.svg.addEventListener('pointerdown', (e) => {
      this.svg.setPointerCapture(e.pointerId);
      let [x, y] = [e.clientX, e.clientY];
      const move = (m) => { this.pan = [this.pan[0] + m.clientX - x, this.pan[1] + m.clientY - y]; [x, y] = [m.clientX, m.clientY]; this.draw(); };
      this.svg.addEventListener('pointermove', move);
      this.svg.addEventListener('pointerup', () => this.svg.removeEventListener('pointermove', move), { once: true });
    });
    new ResizeObserver(() => this.draw()).observe(this.svg);
  }

  zoom(f, about = [0, 0]) {
    const z = Math.min(80, Math.max(0.5, this.zoomLevel * f)), k = z / this.zoomLevel;
    this.pan = [about[0] + (this.pan[0] - about[0]) * k, about[1] + (this.pan[1] - about[1]) * k];
    this.zoomLevel = z;
    this.draw();
  }

  set(cut, ends) {
    this.cut = cut; this.ends = ends;
    if (cut) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const line of cut.surface) for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      this.bounds = [x0, x1, y0, y1];
      const { high, low } = reliefRange(cut.surface, cut.base);
      this.measure = { width: x1 - x0, high, low };
      this.readout.textContent = Number.isFinite(x0)
        ? `${format(x1 - x0, 1)} mm wide. Relief: ${format(high, 2)} mm above and ${format(-low, 2)} mm below the smooth surface.`
        : 'The plane does not cross the leaf here.';
    }
    this.draw();
  }

  draw() {
    const { svg, cut } = this, w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h) return;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.replaceChildren();
    if (!cut || !Number.isFinite(this.bounds[0])) return;
    const add = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; svg.append(n); return n; };
    const [x0, x1, y0, y1] = this.bounds;
    const fit = Math.min((w - 90) / Math.max(1, x1 - x0), (h - 44) / Math.max(1, y1 - y0));
    const k = fit * this.zoomLevel; // same scale on both axes
    this.pixelsPerMm = k;
    const X = (x) => w / 2 + this.pan[0] + (x - (x0 + x1) / 2) * k, Y = (y) => h / 2 - 5 + this.pan[1] - (y - (y0 + y1) / 2) * k;
    const step = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((v) => v * k >= 34) ?? 100;
    const gx = [], gy = [], digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
    const left = (0 - w / 2 - this.pan[0]) / k + (x0 + x1) / 2, right = (w - w / 2 - this.pan[0]) / k + (x0 + x1) / 2;
    const top = (y0 + y1) / 2 + (h / 2 - 5 + this.pan[1]) / k, bottom = top - h / k;
    for (let g = Math.ceil(left / step); g * step <= right; g++) { const x = X(g * step); gx.push(`M${x.toFixed(1)} 0V${h}`); if (x > 40 && x < w - 60) add('text', { x: x.toFixed(1), y: h - 5, class: 'tick' }, (g * step).toFixed(digits)); }
    for (let g = Math.ceil(bottom / step); g * step <= top; g++) { const y = Y(g * step); gy.push(`M0 ${y.toFixed(1)}H${w}`); if (y > 12 && y < h - 20) add('text', { x: 5, y: (y - 3).toFixed(1), class: 'tick start' }, (g * step).toFixed(digits)); }
    svg.prepend(add('path', { d: gx.join('') + gy.join(''), class: 'grid' }));
    const path = (lines) => lines.map((l) => l.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(2)} ${Y(y).toFixed(2)}`).join('')).join('');
    add('path', { d: path(cut.base), class: 'cut-base' });
    add('path', { d: path(cut.surface), class: 'cut-surface' });
    add('text', { x: w - 6, y: h - 5, class: 'tick end' }, 'mm');
    if (this.ends) {
      add('text', { x: 40, y: 18, class: 'plot-end' }, this.ends[0]);
      add('text', { x: w - 142, y: 18, class: 'plot-end end' }, this.ends[1]);
    }
  }
}
