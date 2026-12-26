// Painting on the leaf. A stroke is a list of addresses, so it follows the leaf through every edit.
import { PARAMETER_RANGES, defaultLayer, locate } from '../core/index.js';
import { isShown } from './app.js';
import { el, iconButton, segmented, slider } from './controls.js';
import { describeStroke } from './layersPanel.js';

const strokesOf = (layer) => layer.params.strokes ?? [];

/** Smallest brush the core accepts, as a radius in mm. */
export const MIN_BRUSH = PARAMETER_RANGES.strokes.radius.min;

export class Brush {
  constructor(app, viewport) {
    this.app = app; this.viewport = viewport;
    this.stroke = null;
    app.on('tool', () => { if (app.tool !== 'paint') { this.viewport.setCursor(null); this.cancel(); } });
  }

  /** The layer that receives strokes: the selected one, else the last strokes layer. */
  target() {
    const { app } = this, l = app.layer();
    return l?.type === 'strokes' ? l : app.request.layers.findLast((x) => x.type === 'strokes') ?? null;
  }

  hover(hit) {
    if (!hit) { this.viewport.setCursor(null); return; }
    this.viewport.setCursor(hit.point, hit.normal, this.app.brush.radius);
  }

  begin(hit) {
    const { app } = this;
    if (!app.showsOwnLeaf) { app.emit('note', 'The leaf on screen is the previous one. Solve the problem or return to it before you paint.'); return false; }
    const address = locate(this.viewport.mesh, hit.triangle, hit.weights);
    if (address.region === 'stem') { app.emit('note', 'The stem is protected. Paint on the blade.'); return false; }
    let layer = this.target(), isNew = false;
    if (!layer) {
      isNew = true;
      let n = 1; while (app.layer(`strokes-${n}`)) n++;
      layer = defaultLayer('strokes', `strokes-${n}`);
    }
    const used = new Set(strokesOf(layer).map((s) => s.id));
    let n = 1; while (used.has(`S${String(n).padStart(2, '0')}`)) n++;
    const { mode, radius, height } = app.brush;
    this.stroke = { id: `S${String(n).padStart(2, '0')}`, points: [], radius, height: mode === 'recessed' ? -height : height };
    this.layerId = layer.id;
    this.newLayer = isNew ? layer : null;
    this.trail = [];
    this.last = null;
    this.#add(address, hit);
    return true;
  }

  extend(hit) {
    if (!this.stroke || !hit) return;
    const step = Math.max(0.35, this.stroke.radius * 0.3);
    if (this.last && Math.hypot(...hit.point.map((x, i) => x - this.last[i])) < step) return;
    const address = locate(this.viewport.mesh, hit.triangle, hit.weights);
    if (address.region !== 'stem') this.#add(address, hit);
  }

  #add(address, hit) {
    this.last = hit.point;
    this.stroke.points.push([address.u, address.v]);
    this.trail.push(...hit.point.map((x, i) => x + hit.normal[i] * 0.2));
    this.viewport.setTrail(this.trail, this.stroke.height < 0);
    this.app.live((r) => this.#write(r));
  }

  #write(r) {
    let l = r.layers.find((x) => x.id === this.layerId);
    if (!l) { l = structuredClone(this.newLayer); r.layers.push(l); }
    l.visible = true;
    const rest = strokesOf(l).filter((s) => s.id !== this.stroke.id);
    l.params.strokes = [...rest, { ...this.stroke, points: this.stroke.points.map((p) => [...p]) }];
  }

  end() {
    if (!this.stroke) return;
    const { layerId } = this;
    this.app.commit('Paint stroke', (r) => this.#write(r));
    if (!isShown(this.app.layer(layerId), this.app.request.layers)) this.app.emit('note', 'The stroke is stored, but hidden while another layer is on solo.');
    this.stroke = null;
    this.viewport.setTrail(null);
    this.app.select(layerId);
  }

  cancel() {
    if (!this.stroke) return;
    const { id } = this.stroke, { layerId, newLayer } = this;
    this.stroke = null;
    this.viewport.setTrail(null);
    this.app.commit('Cancel stroke', (r) => {
      if (newLayer) r.layers = r.layers.filter((l) => l.id !== layerId);
      else { const l = r.layers.find((x) => x.id === layerId); l.params.strokes = strokesOf(l).filter((s) => s.id !== id); }
    });
  }

  /** Brush and stroke list for the layer editor. */
  settings(layer) {
    const { app } = this;
    const paint = el('button.toggle.paint-button', { type: 'button', 'data-control': 'paint', onclick: () => app.setTool(app.tool === 'paint' ? 'move' : 'paint') }, el('span.lamp'), 'Paint on the leaf');
    const mode = segmented({ label: 'Stroke direction', name: 'brush.mode', value: app.brush.mode, options: [['raised', 'Raised'], ['recessed', 'Recessed']], onChange: (v) => { app.brush.mode = v; } });
    const size = slider({ label: 'Brush size', name: 'brush.size', unit: 'mm', min: 2 * MIN_BRUSH, max: 12, step: 0.1, scale: 2, value: app.brush.radius, onLive: (v) => { app.brush.radius = v; app.emit('brush'); }, onCommit: (v) => { app.brush.radius = v; app.emit('brush'); } });
    const height = slider({ label: 'Stroke height', name: 'brush.height', unit: 'mm', min: 0.05, max: 2, step: 0.05, value: app.brush.height, onLive: (v) => { app.brush.height = v; }, onCommit: (v) => { app.brush.height = v; } });
    const list = el('ul.stroke-list', { 'aria-label': 'Strokes' });
    let key = '';
    const sync = (l) => {
      paint.setAttribute('aria-pressed', String(app.tool === 'paint'));
      mode.set(app.brush.mode); size.set(app.brush.radius);
      const strokes = strokesOf(l), now = strokes.map((s) => `${s.id}${s.height}${s.radius}`).join();
      if (now === key && list.children.length) return;
      key = now;
      list.replaceChildren(...(strokes.length ? strokes.map((s, i) => el('li', {}, el('span', { text: describeStroke(s, i) }),
        iconButton('trash', `Remove stroke ${i + 1}`, () => app.commit('Remove stroke', (r) => { const x = r.layers.find((q) => q.id === l.id); x.params.strokes = strokesOf(x).filter((q) => q.id !== s.id); }))))
        : [el('li.empty', { text: 'No strokes yet. Drag on the leaf to paint. Drag with the right button, or hold Space, to turn it.' })]));
    };
    app.on('tool', () => paint.setAttribute('aria-pressed', String(app.tool === 'paint')));
    app.on('brush', () => size.set(app.brush.radius));
    sync(layer);
    return { node: el('div.brush', {}, paint, mode, size, height, list), sync };
  }
}
