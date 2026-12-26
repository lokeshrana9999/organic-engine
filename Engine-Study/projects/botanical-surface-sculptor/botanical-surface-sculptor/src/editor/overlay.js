// Labels drawn over the 3D view: landmarks, the section handle, the scale bar and pane titles.
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.append(n);
  return n;
};
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const ANGLES = [0, 28, -28, 58, -58, 90, -90, 125, -125, 180].map((d) => (d * Math.PI) / 180);

export class Overlay {
  constructor(container, viewport) {
    this.viewport = viewport;
    this.svg = s('svg', { class: 'overlay', 'aria-hidden': 'true' });
    container.append(this.svg);
    this.paneTitles = s('g', {}, this.svg);
    this.marks = s('g', {}, this.svg);
    this.handle = s('g', { class: 'section-handle' }, this.svg);
    s('circle', { r: 11 }, this.handle);
    this.arrow = s('path', { d: 'M-6 0H6M-6 0l3-3M-6 0l3 3M6 0 3-3M6 0 3 3' }, this.handle);
    this.scale = s('g', { class: 'scale-bar' }, this.svg);
    this.scaleLine = s('path', {}, this.scale);
    this.scaleText = s('text', {}, this.scale);
    this.landmarks = []; this.choice = new Map(); this.widths = new Map();
    this.showLandmarks = true;
    viewport.onRender(() => this.draw());
  }

  /** @param {{name,color,position,basePosition,normal}[]} landmarks */
  setLandmarks(landmarks) { this.landmarks = landmarks; this.viewport.requestRender(); }

  #labelWidth(text) {
    if (!this.widths.has(text)) {
      const t = s('text', { class: 'mark-label' }, this.svg);
      t.textContent = text;
      this.widths.set(text, t.getComputedTextLength() || text.length * 7);
      t.remove();
    }
    return this.widths.get(text);
  }

  draw() {
    const vp = this.viewport, panes = vp.panes(), { width, height } = vp.size();
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.paneTitles.replaceChildren();
    if (panes.length === 2) {
      for (const p of panes) {
        const t = s('text', { x: p.x + 16, y: p.y + 26, class: 'pane-title' }, this.paneTitles);
        t.textContent = p.kind === 'leaf' ? 'Your leaf' : 'Smooth comparison: same form, no patterns';
      }
      const q = panes[1];
      s('path', { d: q.x ? `M${q.x} 0V${height}` : `M0 ${q.y}H${width}`, class: 'pane-rule' }, this.paneTitles);
    }
    this.marks.replaceChildren();
    if (this.showLandmarks) for (const p of panes) this.#drawLandmarks(p);

    const on = vp.sectionOn;
    this.handle.style.display = on ? '' : 'none';
    if (on) {
      const c = vp.toScreen(vp.sectionHandle.toArray()), d = vp.toScreen(vp.sectionHandle.clone().add(vp.sectionNormal).toArray());
      this.handle.setAttribute('transform', `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${((Math.atan2(d.y - c.y, d.x - c.x) * 180) / Math.PI).toFixed(1)})`);
    }
    this.#drawScale(height);
  }

  #drawScale(height) {
    const ppm = this.viewport.pixelsPerMm();
    if (!Number.isFinite(ppm) || ppm <= 0) return;
    const mm = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].findLast((v) => v * ppm <= 150) ?? 0.1;
    const w = mm * ppm, x = 18, y = height - 20;
    this.scaleLine.setAttribute('d', `M${x} ${y - 7}V${y}H${(x + w).toFixed(1)}V${y - 7}`);
    this.scaleText.setAttribute('x', x + w + 9); this.scaleText.setAttribute('y', y + 1);
    this.scaleText.textContent = `${mm} mm${this.viewport.camera.isPerspectiveCamera ? ' at the centre' : ''}`;
  }

  #drawLandmarks(pane) {
    const vp = this.viewport, smooth = pane.kind === 'smooth';
    const items = this.landmarks.map((l, i) => {
      const at = smooth || vp.surface === 'base' ? l.basePosition : l.position;
      return { l, i, ...vp.toScreen(at, pane), front: vp.facing(at, l.normal) > -0.02, hidden: !smooth && vp.cutOff(at) };
    }).filter((m) => m.visible && !m.hidden && m.x > pane.x - 5 && m.x < pane.x + pane.width + 5 && m.y > pane.y - 5 && m.y < pane.y + pane.height + 5);
    if (!items.length) return;
    const cx = items.reduce((a, m) => a + m.x, 0) / items.length, cy = items.reduce((a, m) => a + m.y, 0) / items.length;
    const taken = items.map((m) => ({ x: m.x - 9, y: m.y - 9, w: 18, h: 18, own: m.i }));
    if (panes2(vp)) taken.push({ x: pane.x, y: pane.y, w: 330, h: 36 });
    for (const m of items) {
      const text = m.l.name, w = this.#labelWidth(text) + 12, h = 20;
      const out = Math.atan2(m.y - cy, m.x - cx), key = pane.kind + m.l.id;
      const tries = [];
      for (const r of [22, 40, 62]) for (const a of ANGLES) tries.push([r, a]);
      const place = ([r, a]) => {
        const ex = m.x + Math.cos(out + a) * r, ey = m.y + Math.sin(out + a) * r, side = Math.cos(out + a);
        return { ex, ey, x: side > 0.35 ? ex : side < -0.35 ? ex - w : ex - w / 2, y: Math.abs(side) > 0.35 ? ey - h / 2 : Math.sin(out + a) > 0 ? ey : ey - h, w, h };
      };
      const free = (b) => b.x > pane.x + 4 && b.y > pane.y + 4 && b.x + w < pane.x + pane.width - 4 && b.y + h < pane.y + pane.height - 4 && !taken.some((t) => hits(b, t));
      const last = smooth ? null : this.choice.get(key);
      let box = last && place(last);
      if (!box || !free(box)) {
        const pickTry = smooth ? null : tries.find((t) => free(place(t))); // names once, numbers in both panes
        box = pickTry ? place(pickTry) : null;
        if (pickTry) this.choice.set(key, pickTry);
      }
      const g = s('g', { class: m.front ? 'mark' : 'mark behind' }, this.marks);
      if (box) {
        taken.push(box);
        s('path', { d: `M${m.x.toFixed(1)} ${m.y.toFixed(1)}L${box.ex.toFixed(1)} ${box.ey.toFixed(1)}`, class: 'leader' }, g);
        s('rect', { x: box.x.toFixed(1), y: box.y.toFixed(1), width: w.toFixed(1), height: h, rx: 3, class: 'mark-box' }, g);
        const t = s('text', { x: (box.x + 6).toFixed(1), y: (box.y + 14.5).toFixed(1), class: 'mark-label' }, g);
        t.textContent = text;
      }
      s('circle', { cx: m.x.toFixed(1), cy: m.y.toFixed(1), r: 8, fill: m.l.color, class: 'mark-dot' }, g);
      const n = s('text', { x: m.x.toFixed(1), y: (m.y + 3.6).toFixed(1), class: 'mark-number', fill: inkOn(m.l.color) }, g);
      n.textContent = String(m.i + 1);
    }
  }
}

const panes2 = (vp) => vp.panes().length === 2;

/** Black or white text, whichever reads better on a colour. */
export function inkOn(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map((c) => { const x = c / 255; return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.3 ? '#1b1b16' : '#ffffff';
}
