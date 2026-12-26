// Plan diagram of the bud seen from above. Every petal is an arc; the end that lies on top is drawn
// further out, so neighbours visibly pass over and under each other. Click an arc to select a petal.
import { svg, clear } from './util.js';
import { petalColour } from './palette.js';

const SIZE = 240, C = SIZE / 2;

export function planMap({ onSelect, onToggleOrder, compact = false }) {
  const node = svg('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: `plan-map${compact ? ' compact' : ''}`, role: 'group', 'aria-label': 'Plan map of the petals' });
  let lastKey = '';
  function update({ doc, order, selected, hovered, blockers = [] }) {
    const key = JSON.stringify([doc.rings, doc.petals, doc.orderExceptions, order?.stamp, selected, hovered, blockers]);
    if (key === lastKey) return;
    lastKey = key;
    const rings = doc.rings, n = rings.length;
    const outer = C - (compact ? 14 : 24), inner = n > 1 ? 34 : 60, gap = n > 1 ? (outer - inner) / (n - 1) : 0;
    const arcs = [], marks = [], text = [], at = {};
    const angle = (r, i, id) => rings[r].angularOffset + (360 / rings[r].count) * i + (doc.petals?.[id]?.azimuthShift ?? 0);
    const xy = (deg, radius) => { const a = deg * Math.PI / 180; return [C + radius * Math.cos(a), C - radius * Math.sin(a)]; };
    const swapped = new Set((doc.orderExceptions ?? []).map((e) => `${e.above}>${e.below}`));
    const conflicted = new Set((order?.conflicts ?? []).flatMap((c) => c.ids ?? []));
    rings.forEach((ring, r) => {
      const R = n > 1 ? outer - gap * r : (outer + inner) / 2, pitch = 360 / ring.count;
      const spread = Math.min(gap || 40, 26) * 0.42;
      for (let i = 0; i < ring.count; i++) {
        const id = `${ring.id}P${i}`, mid = angle(r, i, id);
        const half = Math.min(0.92, 0.5 + 0.22 * (doc.petals?.[id]?.widthScale ?? 1)) * pitch;
        const next = `${ring.id}P${(i + 1) % ring.count}`, previous = `${ring.id}P${(i - 1 + ring.count) % ring.count}`;
        const dir = ring.overlapDirection;
        // an exception moves the affected end to the other side of its neighbour
        const lift = (side) => {
          const other = side > 0 ? next : previous;
          let up = side * dir;
          if (swapped.has(`${id}>${other}`)) up = 1; else if (swapped.has(`${other}>${id}`)) up = -1;
          return up * spread * 0.5;
        };
        const lo = lift(-1), hi = lift(1), pts = [];
        const steps = Math.max(12, Math.ceil(half / 3)); for (let k = 0; k <= steps; k++) { const t = (k / steps) * 2 - 1; const w = t < 0 ? lo * -t : hi * t; pts.push(xy(mid + t * half, R + w).map((x) => x.toFixed(1)).join(' ')); }
        const state = id === selected ? ' selected' : blockers.includes(id) ? ' blocker' : id === hovered ? ' hovered' : conflicted.has(id) ? ' conflict' : '';
        const path = `M${pts.join('L')}`;
        const hit = svg('path', {
          d: path, class: 'hit', tabindex: compact ? null : 0, role: 'button', 'aria-label': `Select petal ${id}`, 'aria-pressed': id === selected ? 'true' : 'false', 'data-petal': id,
          on: { click: () => onSelect(id), keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onSelect(id); } } },
        });
        arcs.push(svg('g', { class: `arc${state}` }, svg('path', { d: path, class: 'casing' }), svg('path', { d: path, class: 'stroke', stroke: petalColour(r, i) }), hit));
        at[id] = { mid, R };
        if (!compact) { const [x, y] = xy(mid, R + (r === 0 ? 14 : 0)); text.push(svg('text', { x, y: y + 3, class: r === 0 ? 'id' : 'id inside', text: String(i) })); }
        // where this petal meets the next one
        if (!compact && ring.count > 1 && dir) {
          let onTop = dir > 0 ? id : next, below = dir > 0 ? next : id, exception = false;
          if (swapped.has(`${below}>${onTop}`)) { [onTop, below] = [below, onTop]; exception = true; } else if (swapped.has(`${onTop}>${below}`)) exception = true;
          const [x, y] = xy(mid + pitch / 2, R);
          const label = `${onTop} lies over ${below}${exception ? ' (local exception)' : ''}. Press to swap.`;
          marks.push(svg('g', { class: `meet${exception ? ' exception' : ''}${conflicted.has(id) && conflicted.has(next) ? ' conflict' : ''}`, tabindex: 0, role: 'button', 'aria-label': label, 'data-meet': `${id}|${next}`,
            on: { click: () => onToggleOrder(onTop, below, exception), keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onToggleOrder(onTop, below, exception); } } } },
          svg('title', { text: label }), svg('circle', { cx: x, cy: y, r: 9, class: 'pad' }), svg('circle', { cx: x, cy: y, r: exception ? 4 : 2.6, class: 'dot' })));
        }
      }
    });
    const focused = node.contains(document.activeElement) ? document.activeElement : null;
    const back = focused?.dataset.petal ? `[data-petal="${focused.dataset.petal}"]` : focused?.dataset.meet ? `[data-meet="${focused.dataset.meet}"]` : null;
    clear(node, svg('circle', { cx: C, cy: C, r: inner - 18, class: 'core' }), arcs, marks, text);
    if (back) node.querySelector(back)?.focus();
  }
  return { node, update };
}
