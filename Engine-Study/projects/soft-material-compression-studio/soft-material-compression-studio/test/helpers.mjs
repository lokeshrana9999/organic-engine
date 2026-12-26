import { build, createSample, defaultRequest } from '../core/index.js';

const cache = new Map();

/** Fixtures are immutable, so tests share them (and with them the prepared rest data). */
export function sample(kind, level = 0) {
  const key = `${kind}/${level}`;
  if (!cache.has(key)) cache.set(key, createSample(kind, { level }));
  return cache.get(key);
}

export const pose = (overrides, kind = 'rounded-block', level = 0, options) =>
  build(defaultRequest(overrides), sample(kind, level), options);

export const stops = (gaps) => Object.fromEntries(Object.entries(gaps).map(([side, gap]) => [side, { enabled: true, gap }]));

export const checkOf = (result, id) => result.checks.find((c) => c.id === id);

/** Axis-aligned box as {positions, indices}, outward oriented. */
export function box([x0, y0, z0], [x1, y1, z1]) {
  const positions = Float64Array.from([
    x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
  ]);
  const indices = Uint32Array.from([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
  ]);
  return { positions, indices };
}

export function merge(a, b) {
  const shift = a.positions.length / 3;
  return {
    positions: Float64Array.from([...a.positions, ...b.positions]),
    indices: Uint32Array.from([...a.indices, ...Array.from(b.indices, (i) => i + shift)]),
  };
}
