// Section and side-bulge plots in SVG, with millimetre axes and a shared hover readout.
import { h, s, formatNumber } from './dom.js';
import { SAMPLE, niceCeil, ticks } from './colour.js';

const mm = (value) => `${formatNumber(value, 1)} mm`;

class Plot {
  constructor(host, label) {
    this.host = host;
    this.svg = s('svg', { role: 'img', tabindex: 0, 'aria-label': label });
    this.tip = h('div', { class: 'plot-tip', hidden: true });
    host.append(this.svg, this.tip);
    this.svg.addEventListener('pointermove', (event) => this.hover(event.clientX - this.svg.getBoundingClientRect().left));
    this.svg.addEventListener('pointerleave', () => this.leave());
    this.svg.addEventListener('blur', () => this.leave());
    this.svg.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (event.key === 'Escape') this.leave();
      if (!step || !this.frame) return;
      event.preventDefault();
      this.hover((this.cursor ?? this.frame.left + this.frame.width / 2) + step * 6);
    });
    new ResizeObserver(() => this.draw()).observe(host);
  }

  leave() {
    this.cursor = null;
    this.tip.hidden = true;
    this.crosshair?.setAttribute('visibility', 'hidden');
  }

  /** Show the readout at pixel x. rows(u) gives [sample, text] pairs for the data coordinate u. */
  hover(x) {
    if (!this.frame) return;
    const { left, width, top, height, toData } = this.frame;
    this.cursor = Math.min(left + width, Math.max(left, x));
    const u = toData(this.cursor);
    this.crosshair.setAttribute('x1', this.cursor);
    this.crosshair.setAttribute('x2', this.cursor);
    this.crosshair.setAttribute('visibility', 'visible');
    this.tip.replaceChildren(h('div', { class: 'tip-head' }, `${this.axisName} ${mm(u)}`), ...this.rows(u).map(([name, value, note]) =>
      h('div', { class: 'tip-row' }, lineKey(name), h('strong', {}, value), h('span', {}, note))));
    this.tip.hidden = false;
    const flip = this.cursor > left + width / 2;
    this.tip.style.left = flip ? 'auto' : `${this.cursor + 10}px`;
    this.tip.style.right = flip ? `${this.svg.clientWidth - this.cursor + 10}px` : 'auto';
    this.tip.style.top = `${Math.max(0, top + height / 2 - this.tip.offsetHeight / 2)}px`;
  }

  axes({ x, y, xTicks, yTicks, left, top, width, height, xLabel, yLabel }) {
    const g = s('g', { class: 'axes' });
    for (const v of xTicks) {
      g.append(s('line', { x1: x(v), x2: x(v), y1: top, y2: top + height }), s('text', { x: x(v), y: top + height + 13, 'text-anchor': 'middle' }, formatNumber(v, 0)));
    }
    for (const v of yTicks) {
      g.append(s('line', { x1: left, x2: left + width, y1: y(v), y2: y(v) }), s('text', { x: left - 5, y: y(v) + 3.5, 'text-anchor': 'end' }, formatNumber(v, Number.isInteger(v) ? 0 : 1)));
    }
    g.append(s('line', { class: 'baseline', x1: left, x2: left + width, y1: y(0), y2: y(0) }));
    if (xLabel) g.append(s('text', { class: 'axis-title', x: left + width, y: top + height + 26, 'text-anchor': 'end' }, xLabel));
    if (yLabel) g.append(s('text', { class: 'axis-title', x: 2, y: 9 }, yLabel));
    this.crosshair = s('line', { class: 'crosshair', y1: top, y2: top + height, visibility: 'hidden' });
    this.svg.append(g, this.crosshair);
  }
}

/** Short stroke that identifies a sample by hue and by line style. */
export function lineKey(name) {
  const { colour, dash } = SAMPLE[name];
  return s('svg', { class: 'line-key', width: 20, height: 8, 'aria-hidden': 'true' }, s('line', { x1: 0, x2: 20, y1: 4, y2: 4, stroke: colour, 'stroke-width': 2.2, 'stroke-dasharray': dash }));
}

export class SectionPlot extends Plot {
  constructor(host) {
    super(host, 'Section outlines at rest and now');
    this.series = [];
  }

  /** series: [{name, rest: loops, current: loops}]; axis is the section normal. */
  update(axis, series) {
    this.across = axis === 'x' ? 1 : 0;
    this.axisName = axis === 'x' ? 'Y' : 'X';
    this.series = series;
    this.draw();
  }

  draw() {
    const { clientWidth: w, clientHeight: hgt } = this.host;
    this.svg.replaceChildren();
    this.frame = null;
    if (!w || !hgt || !this.series.length) return;
    let low = Infinity;
    let high = -Infinity;
    let top = 0;
    for (const { rest, current } of this.series) {
      for (const loop of [...rest, ...current]) {
        for (let i = 0; i < loop.length; i += 3) {
          low = Math.min(low, loop[i + this.across]);
          high = Math.max(high, loop[i + this.across]);
          top = Math.max(top, loop[i + 2]);
        }
      }
    }
    if (low > high) {
      this.svg.append(s('text', { class: 'empty', x: w / 2, y: hgt / 2, 'text-anchor': 'middle' }, 'The section plane does not cross a sample here.'));
      return;
    }
    const margin = { left: 30, right: 10, top: 16, bottom: 30 };
    const width = w - margin.left - margin.right;
    const height = hgt - margin.top - margin.bottom;
    const scale = Math.min(width / (high - low + 12), height / (top + 3));
    const middle = (low + high) / 2;
    const x = (v) => margin.left + width / 2 + (v - middle) * scale;
    const y = (v) => margin.top + height - v * scale;
    const toData = (px) => (px - margin.left - width / 2) / scale + middle;
    this.frame = { left: margin.left, top: margin.top, width, height, toData };
    this.axes({
      x, y, ...this.frame,
      xTicks: ticks(toData(margin.left), toData(margin.left + width), width / 55),
      yTicks: ticks(0, height / scale, height / 30),
      xLabel: `${this.axisName}, mm`,
      yLabel: 'Height, mm',
    });
    const path = (loops) => loops.map((loop) => {
      let d = '';
      for (let i = 0; i < loop.length; i += 3) d += `${i ? 'L' : 'M'}${x(loop[i + this.across]).toFixed(2)} ${y(loop[i + 2]).toFixed(2)}`;
      return `${d}Z`;
    }).join('');
    for (const { name, rest } of this.series) this.svg.append(s('path', { class: 'rest-line', d: path(rest), 'stroke-dasharray': SAMPLE[name].dash && '3 3' }));
    for (const { name, current } of this.series) {
      this.svg.append(s('path', { class: 'data-line', d: path(current), stroke: SAMPLE[name].colour, 'stroke-dasharray': SAMPLE[name].dash }));
    }
  }

  rows(u) {
    return this.series.map(({ name, rest, current }) => {
      const now = topAt(current, this.across, u);
      const before = topAt(rest, this.across, u);
      return [name, now === null ? 'no material' : mm(now), before === null ? '' : `high, rest ${mm(before)}`];
    });
  }
}

/** Highest point of closed loops above coordinate u, or null where there is no material. */
function topAt(loops, across, u) {
  let best = null;
  for (const loop of loops) {
    const n = loop.length / 3;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = loop[3 * i + across];
      const b = loop[3 * j + across];
      if (a > u === b > u) continue;
      const z = loop[3 * i + 2] + ((loop[3 * j + 2] - loop[3 * i + 2]) * (u - a)) / (b - a);
      if (best === null || z > best) best = z;
    }
  }
  return best;
}

export class BulgePlot extends Plot {
  constructor(host, side, axisName) {
    super(host, `Outward bulge on the ${side} side`);
    this.side = side;
    this.axisName = axisName;
    this.series = [];
  }

  /** series: [{name, along, outward}]; range: shared [low, high] in mm for all four sides. */
  update(series, range) {
    this.series = series;
    this.range = range;
    this.draw();
  }

  draw() {
    const { clientWidth: w, clientHeight: hgt } = this.host;
    this.svg.replaceChildren();
    this.frame = null;
    if (!w || !hgt || !this.series.length) return;
    const margin = { left: 26, right: 6, top: 6, bottom: 17 };
    const width = w - margin.left - margin.right;
    const height = hgt - margin.top - margin.bottom;
    const all = this.series.flatMap((d) => Array.from(d.along));
    const low = Math.min(...all);
    const high = Math.max(...all);
    const [bottom, top] = this.range;
    const x = (v) => margin.left + ((v - low) / (high - low)) * width;
    const y = (v) => margin.top + ((top - v) / (top - bottom)) * height;
    this.frame = { left: margin.left, top: margin.top, width, height, toData: (px) => low + ((px - margin.left) / width) * (high - low) };
    this.axes({ x, y, ...this.frame, xTicks: ticks(low, high, width / 30), yTicks: ticks(bottom, top, height / 24) });
    for (const { name, along, outward } of this.series) {
      // Stations without any surface facing this side are null and leave a gap in the line.
      let d = '';
      for (let i = 0; i < along.length; i++) {
        if (outward[i] !== null) d += `${d && outward[i - 1] !== null ? 'L' : 'M'}${x(along[i]).toFixed(2)} ${y(outward[i]).toFixed(2)}`;
      }
      this.svg.append(s('path', { class: 'data-line', d, stroke: SAMPLE[name].colour, 'stroke-dasharray': SAMPLE[name].dash }));
    }
  }

  rows(u) {
    return this.series.map(({ name, along, outward }) => {
      let i = 1;
      while (i < along.length - 1 && along[i] < u) i++;
      if (outward[i - 1] === null || outward[i] === null) return [name, 'not facing', 'this side'];
      const f = Math.min(1, Math.max(0, (u - along[i - 1]) / (along[i] - along[i - 1])));
      return [name, mm(outward[i - 1] + (outward[i] - outward[i - 1]) * f), 'outward'];
    });
  }
}

/** One range for all bulge plots so the sides can be compared directly. */
export function bulgeRange(profiles) {
  const values = profiles.flatMap((p) => Array.from(p.outward)).filter((v) => v !== null);
  const top = niceCeil(Math.max(1, ...values));
  const low = Math.min(0, ...values);
  return [low < -0.05 ? -niceCeil(-low) : 0, top];
}
