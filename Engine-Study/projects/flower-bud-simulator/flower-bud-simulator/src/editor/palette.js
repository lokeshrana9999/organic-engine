// All colours used in the viewport and the plan map.
import { Color } from 'three';

export const stateColours = {
  selected: '#1f6f63', blocker: '#d4502a', ghost: '#d4702a', left: '#2f6db3', right: '#b8547f',
  gap: '#c23b22', target: '#e8b400', baseCap: '#7d8a63',
};
/** Material ids: inner face, outer face, margin, tip, attachment, base. */
export const inspectionColours = { 1: '#e6b85c', 2: '#6f9bbf', 3: '#4a4642', 4: '#c8452f', 5: '#4f8a5b', 6: '#a9a297' };
export const inspectionNames = { 1: 'Inner face', 2: 'Outer face', 3: 'Margin', 4: 'Tip', 5: 'Attachment strip', 6: 'Base' };

const families = ['#c4694f', '#cf9f3e', '#4f8f86', '#5d7bab', '#94648f', '#7f8f4c'];
/** Flat identification colour: one hue per ring, three alternating depths inside a ring. */
export function petalColour(ring, index) {
  const c = new Color(families[ring % families.length]);
  const hsl = c.getHSL({});
  c.setHSL(hsl.h, hsl.s, Math.min(0.86, hsl.l + [0, 0.13, -0.08][index % 3]));
  return `#${c.getHexString()}`;
}

const mix = (stops, t) => {
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0] || i === stops.length - 1) {
    const [a, ca] = stops[i - 1], [b, cb] = stops[i];
    const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return ca.clone().lerp(cb, u * u * (3 - 2 * u));
  }
};
const stops = (...list) => list.map(([t, hex]) => [t, new Color(hex)]);
const outerRing = { inner: stops([0, '#eef0d2'], [0.28, '#f8ebe4'], [0.68, '#f3cfd0'], [1, '#e3a3ac']), outer: stops([0, '#c6d1a4'], [0.26, '#ecebd8'], [0.68, '#f4d9d8'], [1, '#e6b0b6']) };
const innerRing = { inner: stops([0, '#f3e9bd'], [0.28, '#f5d2c8'], [0.68, '#e6a0a8'], [1, '#c96b80']), outer: stops([0, '#e4e3b8'], [0.26, '#f3d8cd'], [0.68, '#e9b0b5'], [1, '#d2808f']) };

/** Vertex colours from rest coordinates: along the spine, across the blade, face, and ring depth. */
export function naturalColours(conn) {
  const out = new Float32Array(conn.owner.length * 3);
  const receptacle = new Color('#a3b283'), edge = new Color('#fdf1ec'), rib = new Color('#a9b783');
  for (let i = 0; i < conn.owner.length; i++) {
    const k = conn.owner[i];
    let c = receptacle;
    if (k < conn.petals.length) {
      const s = conn.info[3 * i], v = conn.info[3 * i + 1], face = conn.info[3 * i + 2];
      const depth = conn.ringCount > 1 ? conn.ringOf[k] / (conn.ringCount - 1) : 0;
      const inner = mix(outerRing.inner, s).lerp(mix(innerRing.inner, s), depth);
      const outer = mix(outerRing.outer, s).lerp(mix(innerRing.outer, s), depth);
      c = inner.lerp(outer, face);
      const a = Math.abs(v);
      c.lerp(edge, 0.42 * a ** 4 * (1 - s * 0.55));
      c.lerp(rib, 0.22 * face * (1 - depth) * Math.exp(-(v * v) / 0.03) * (1 - s) ** 1.5);
    }
    out[3 * i] = c.r; out[3 * i + 1] = c.g; out[3 * i + 2] = c.b;
  }
  return out;
}
