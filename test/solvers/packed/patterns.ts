// Relief and flowers that the bud solver was not tuned on. The first ones that broke it came from an
// independent check of experiment 1, the ridges, cones and the wild flower from a second one; the seeds
// and shapes are kept as they were.
import type { DetailLayer } from '../../../src/contract/types.ts';
import { defaultRequest, type PackedRequest } from '../../../src/solvers/packed/index.ts';
import { random } from '../../support.ts';
import { partsOf, veined } from './measure.ts';

type Field = (u: number, v: number) => number;
interface Table { values: Float64Array; nu: number; nv: number; max: number }

const step = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
/** 0 at the rim and on the first 20% of the length. */
const fade: Field = (u, v) => step((v - 0.2) / 0.08) * step((1 - v) / 0.04) * step(Math.min(u, 1 - u) / 0.03);

/** The same, but free from `from` of the length on, with shorter ramps. */
const fadeFrom = (from: number): Field => (u, v) => step((v - from) / 0.06) * step((1 - v) / 0.04) * step(Math.min(u, 1 - u) / 0.03);

function table(f: Field, nu = 257, nv = 512): Table {
  const values = new Float64Array(nu * nv);
  let max = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) max = Math.max(max, Math.abs(values[j * nu + i] = f(i / (nu - 1), j / (nv - 1))));
  return { values, nu, nv, max };
}

/** The table as relief on one face, `amplitude` mm at its tallest. Its bound is the largest value around the region. */
function layer(part: string, { values, nu, nv, max }: Table, amplitude: number, face: 'front' | 'back' = 'back'): DetailLayer {
  const k = amplitude / max;
  const h: Field = (u, v) => {
    const x = Math.min(1, Math.max(0, u)) * (nu - 1), y = Math.min(1, Math.max(0, v)) * (nv - 1), i = Math.min(nu - 2, Math.floor(x)), j = Math.min(nv - 2, Math.floor(y));
    const a = x - i, b = y - j, o = j * nu + i;
    return k * ((1 - b) * ((1 - a) * values[o] + a * values[o + 1]) + b * ((1 - a) * values[o + nu] + a * values[o + nu + 1]));
  };
  return {
    id: `pattern-${part}`, part, wavelength: 1,
    height: (chart, u, v) => {
      const e = 1e-5;
      return chart === face ? { h: h(u, v), slope: [(h(u + e, v) - h(u - e, v)) / (2 * e), (h(u, v + e) - h(u, v - e)) / (2 * e)] } : { h: 0, slope: [0, 0] };
    },
    bound: ({ chart, u, v }) => {
      if (chart !== face) return 0;
      let most = 0;
      for (let j = Math.floor(v[0] * (nv - 1)); j <= Math.ceil(v[1] * (nv - 1)); j++) for (let i = Math.floor(u[0] * (nu - 1)); i <= Math.ceil(u[1] * (nu - 1)); i++) most = Math.max(most, Math.abs(values[j * nu + i]));
      return most * k * (1 + 1e-12);
    },
  };
}

/** A midrib and `n` narrow side veins a side, `side` as tall as the midrib. */
const straightVeins = (n: number, side: number, wide: number, lean: number): Table => table((u, v) => {
  const q = Math.abs(2 * u - 1);
  let h = Math.exp(-((q / wide / 2) ** 2));
  for (let i = 0; i < n; i++) h = Math.max(h, side * (1 - 0.5 * q) * Math.exp(-(((v - (0.22 + (0.62 * i) / n + lean * q)) / wide) ** 2)));
  return h * fade(u, v);
});

/** 25 round bumps at random places. */
function bumps(seed: number): Table {
  const next = random(seed), at = Array.from({ length: 25 }, () => [next(), 0.25 + 0.7 * next(), 0.4 + 0.6 * next()]);
  return table((u, v) => fade(u, v) * at.reduce((most, [a, b, h]) => Math.max(most, h * Math.exp(-(((u - a) / 0.064) ** 2) - (((v - b) / 0.04) ** 2))), 0));
}

/** `k` parallel ridges across the petal, turned by `turn`. */
const ridges = (k: number, turn: number, from = 0.2): Table =>
  table((u, v) => fadeFrom(from)(u, v) * Math.abs(Math.cos(Math.PI * k * (Math.cos(turn) * (u - 0.5) * 0.5 + Math.sin(turn) * v))) ** 4, 385, 769);

/** `n` pointed cones at random places. */
function cones(seed: number, n = 40, r = 0.02): Table {
  const next = random(seed), at = Array.from({ length: n }, () => [0.06 + 0.88 * next(), 0.26 + 0.68 * next(), 0.5 + 0.5 * next()]);
  return table((u, v) => fadeFrom(0.2)(u, v) * at.reduce((most, [a, b, h]) => Math.max(most, h * Math.max(0, 1 - Math.hypot((u - a) / 1.8, v - b) / r)), 0), 385, 769);
}

/** A flower whose inner petals, with cones on them, turn over within half a millimetre near the tip. */
function wildFlower(): PackedRequest {
  const next = random(424223), between = (a: number, b: number) => a + (b - a) * next(), request = defaultRequest(), size = between(0.8, 1.3);
  request.clearance = between(0.03, 0.12);
  request.apexLean = { amount: between(0, 4), direction: between(0, 360) };
  request.base.radiusX *= size;
  request.base.radiusY *= size;
  for (const r of request.rings) {
    r.count = Math.max(3, r.count + Math.floor(between(-2, 3)));
    r.radius *= size;
    r.angularOffset = between(0, 360);
    r.overlapDirection = next() < 0.4 ? -1 : 1;
    r.petal.length *= size * between(0.95, 1.05);
    r.petal.width *= size * between(0.8, 1.15);
    r.petal.thickness = between(0.3, 0.6);
    r.petal.taper = between(0.8, 1.5);
    r.closed.bellyRadius *= size;
    r.open.cup = between(-10, 30);
    r.open.edgeRoll = between(-15, 20);
  }
  return request;
}

/** The default flower with other sizes, counts, angles, thicknesses, directions and single edits. */
export function randomFlower(seed: number): PackedRequest {
  const next = random(seed * 7919 + 13), request = defaultRequest(), between = (a: number, b: number) => a + (b - a) * next();
  const size = between(0.85, 1.2);
  request.apexLean = { amount: between(0, 3.5), direction: Math.round(between(0, 360)) };
  request.clearance = [0.04, 0.06, 0.1][Math.floor(3 * next())];
  for (const r of request.rings) {
    r.count = Math.max(3, r.count + Math.floor(between(-2, 3)));
    r.overlapDirection = next() < 0.3 ? -1 : 1;
    r.angularOffset += Math.round(between(0, 60));
    r.petal.length *= size * between(0.93, 1.07);
    r.petal.width *= size * between(0.85, 1.15);
    r.petal.thickness = +between(0.35, 0.6).toFixed(2);
    r.closed.bellyRadius *= size;
    r.open.angle += between(-15, 15);
    r.open.cup = between(5, 25);
  }
  request.base.radiusX *= 1.05;
  request.base.radiusY *= 1.05;
  if (next() < 0.5) request.petals = { R0P1: { lengthScale: between(0.9, 1.15), cup: between(-15, 15) }, R1P2: { edgeRoll: between(-20, 20), sideBias: between(-0.3, 0.3) } };
  return request;
}

/**
 * Relief of `amplitude` mm on every outer face: 'veins' (the study's), 'seven', 'dense', 'plateau', 'bumps<seed>', 'cones<seed>',
 * 'lengthwise', 'slanted' and 'low' ridges, and 'front' ridges on every inner face; 'flower<seed>' is the study's veins
 * on a random flower, 'wild' has cones on another.
 */
export function sample(name: string, amplitude = 0.45): { request: PackedRequest; layers: DetailLayer[] } {
  const request = name.startsWith('flower') ? randomFlower(+name.slice(6)) : defaultRequest();
  if (name === 'veins' || name.startsWith('flower')) return { request, layers: veined(amplitude, request) };
  if (name === 'wild') {
    const wild = wildFlower(), table = cones(23, 30, 0.03);
    return { request: wild, layers: partsOf(wild).map((id) => layer(id, table, amplitude)) };
  }
  const ridged: Record<string, () => Table> = { lengthwise: () => ridges(9, 0), slanted: () => ridges(14, 0.5), front: () => ridges(12, 0.8), low: () => ridges(12, 0.8, 0.1) };
  if (ridged[name]) {
    const table = ridged[name]();
    return { request, layers: partsOf(request).map((id) => layer(id, table, amplitude, name === 'front' ? 'front' : 'back')) };
  }
  if (name.startsWith('cones')) return { request, layers: partsOf(request).map((id, i) => layer(id, cones(900 * +name.slice(5) + i), amplitude)) };
  const one = name === 'seven' ? straightVeins(7, 0.6, 0.02, 0.25) : name === 'dense' ? straightVeins(12, 1, 0.012, 0.2) : name === 'plateau' ? table(fade) : null;
  if (!one && !name.startsWith('bumps')) throw new Error(`No pattern '${name}'.`);
  return { request, layers: partsOf(request).map((id, i) => layer(id, one ?? bumps(100 * +name.slice(5) + i), amplitude)) };
}
