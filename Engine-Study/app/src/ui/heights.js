// Colour maps of relief height, sampled from the same address function that moves the vertices.
import { heightAt } from '../core/detail.js';
import { spine } from '../core/body.js';
import { hashOf } from '../core/recipe.js';
const SIZE = { skin: [960, 600], 'S-L': [600, 340], 'S-R': [600, 340], well: [420, 360], 'R-1': [1300, 100], leaf: [300, 220] };
const memo = new Map();
/** Charts whose inputs changed since the last call, as a list of thunks so a caller can yield between them. */
export function mapJobs(recipe) {
  const S = recipe.surface, Z = S.zones, on = (z) => z.mode !== 'smooth' && z.strength > 0, jobs = [];
  const add = (key, size, U, V, scale, inputs, active, tint = 1) => {
    const marks = [S.strokes.filter((s) => s.chart === key), (S.protect ?? []).filter((s) => s.chart === key)], sign = active || marks[0].length ? hashOf([inputs, marks, size]) : 'none';
    if (memo.get(key) === sign) return;
    jobs.push(() => {
      memo.set(key, sign); if (sign === 'none') return { key, data: null };
      const [w, h] = size, u = new Float64Array(w * h), v = new Float64Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { u[j * w + i] = U((i + 0.5) / w); v[j * w + i] = V((j + 0.5) / h); }
      return { key, data: Float32Array.from(heightAt(recipe, key, u, v)), w, h, scale: Math.max(0.05, scale), tint }; // heights stay in millimetres
    });
  };
  add('skin', SIZE.skin, (x) => x * spine.S, (y) => (y - 0.5) * 2 * Math.PI, Z.skin.strength, Z.skin, on(Z.skin), Z.skin.mode === 'veins' ? 1 : 0.22);
  for (const s of ['S-L', 'S-R']) add(s, SIZE[s], (x) => x, (y) => y, Z.skin.strength, Z.skin, on(Z.skin), Z.skin.mode === 'veins' ? 1 : 0.22);
  for (const id of ['S-H', 'I-3', 'I-1', 'I-2', 'I-4', 'I-5', 'R-1']) { const q = recipe.leaves[id]; add(id, SIZE[id] ?? SIZE.leaf, (x) => x, (y) => 2 * y - 1, Z.leaves.strength, [Z.leaves, q.length, q.width, q.rest], on(Z.leaves), Z.leaves.mode === 'veins' ? 1 : 0.3); }
  add('well', SIZE.well, (x) => x, (y) => y, 0.42, [Object.entries(Z).filter(([k]) => k.startsWith('well')), recipe.well.length, recipe.well.stations, recipe.well.entry, recipe.well.terminal], true, 0.55);
  return jobs;
}
/** All charts at once, for the comparison grid and tools. */
export function heightMaps(recipe) { memo.clear(); const out = {}; for (const j of mapJobs(recipe)) { const { key, ...m } = j(); if (m.data) out[key] = m; } memo.clear(); return out; }
