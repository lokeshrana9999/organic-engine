// Relief for the bud tests: the vein field of the botanical prototype, the same one that
// Engine-Study/experiments/combos/e1-relief-on-bud.mjs put on every petal's outer face, scaled to a
// chosen height. Its midrib is the full height and its side veins about 60% of it.
import type { DetailLayer } from '../../../src/contract/types.ts';
import { bakeShadingDetail, defaultFixture, defaultRequest } from '../../../vendor/study/botanical/core/index.js';

const NU = 512, NV = 128;

interface Baked { left: Float32Array; right: Float32Array; nu: number; nv: number }

function bake(): { left: ArrayLike<number>; right: ArrayLike<number>; max: number } {
  const fixture = defaultFixture(), request = defaultRequest();
  request.layers = request.layers.filter((l: { type: string }) => l.type === 'veins');
  for (const l of request.layers) l.carrier = 'shading';
  const b = bakeShadingDetail(request, fixture, { nu: NU, nv: NV }) as Baked;
  let max = 0;
  // The field is tallest near the base, where it is faded out. What is left is scaled to the full height.
  for (const g of [b.left, b.right]) g.forEach((x, k) => {
    const v = (k % NU) / (NU - 1), across = Math.floor(k / NU) / (NV - 1);
    max = Math.max(max, Math.abs(x) * rise(v) * tip(v) * margin(across));
  });
  return { left: b.left, right: b.right, max };
}

let baked: ReturnType<typeof bake> | undefined;

const step = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/** The study cut the relief off with a step at 20% of the length. Here it rises smoothly from there. */
const rise = (v: number): number => step((v - 0.2) / 0.08);
/** The rim carries no relief, so the faces end at 0. */
const tip = (v: number): number => step((1 - v) / 0.03);
const margin = (across: number): number => step((1 - across) / 0.04);

/** Veins of `amplitude` mm on one face of one petal. */
export function veins(part: string, amplitude: number, chart: 'front' | 'back' = 'back'): DetailLayer {
  baked ??= bake();
  const { left, right, max } = baked;
  const raw = (g: ArrayLike<number>, along: number, across: number): number => {
    const x = along * (NU - 1), y = across * (NV - 1), i = Math.min(NU - 2, Math.floor(x)), j = Math.min(NV - 2, Math.floor(y));
    const a = x - i, c = y - j, o = j * NU + i;
    return ((1 - c) * ((1 - a) * g[o] + a * g[o + 1]) + c * ((1 - a) * g[o + NU] + a * g[o + NU + 1])) / max;
  };
  const height = (u: number, v: number): number => {
    const q = 2 * u - 1, across = Math.abs(q);
    return amplitude * raw(q >= 0 ? left : right, v, across) * rise(v) * tip(v) * margin(across);
  };
  return {
    id: `veins-${part}-${chart}`, part, wavelength: 1,
    height(c, u, v) {
      if (c !== chart) return { h: 0, slope: [0, 0] };
      const e = 1e-5, d = (f: (x: number) => number, x: number) => (f(Math.min(1, x + e)) - f(Math.max(0, x - e))) / (Math.min(1, x + e) - Math.max(0, x - e));
      return { h: height(u, v), slope: [d((x) => height(x, v), u), d((x) => height(u, x), v)] };
    },
    bound(r) {
      if (r.chart !== chart) return 0;
      const q0 = 2 * r.u[0] - 1, q1 = 2 * r.u[1] - 1;
      const i0 = Math.floor(r.v[0] * (NU - 1)), i1 = Math.ceil(r.v[1] * (NU - 1));
      let most = 0;
      for (const [g, lo, hi] of [[left, Math.max(0, q0), q1], [right, Math.max(0, -q1), -q0]] as const) {
        if (hi < 0 || lo > hi) continue;
        // A bilinear table is nowhere above the largest of the values around the place.
        const j1 = Math.ceil(hi * (NV - 1));
        for (let j = Math.floor(lo * (NV - 1)); j <= j1; j++) for (let i = i0; i <= i1; i++) most = Math.max(most, Math.abs(g[j * NU + i]));
      }
      const outer = q0 <= 0 && q1 >= 0 ? 0 : Math.min(Math.abs(q0), Math.abs(q1));
      // The rounding of the table lookup must not lift a height past its bound.
      return amplitude === 0 ? 0 : ((amplitude * most) / max) * rise(r.v[1]) * tip(r.v[0]) * margin(outer) * (1 + 1e-12);
    },
  };
}
