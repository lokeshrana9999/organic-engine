// Sole cushions. The soft-material core squeezes a closed bulk slice of each root foot; the resulting
// displacement is read back at the skin's own addresses. Only bulk solids are ever sent to that core.
import { build as squeeze, defaultRequest, signedVolume } from '../../vendor/src8/soft/index.js';
import { spine, sectionAt } from './body.js';
import { smooth } from './vec.js';
import { hashString } from '../../vendor/src8/bot/hash.js';
import { BAKED } from './pads.data.js'; // written by tools/bake-pads.mjs from the soft core; a test recomputes it

export const PAD_TOP = 30;                    // height of the bulk slice, mm
const NA = 40, NZ = 12, NR = 8, cache = new Map();
const STEPS = [0, 1.75, 3.5, 5.25, 7];

/** Closed slice of the left foot between the ground and PAD_TOP, standing on z = 0, centred on the sole. */
export function padSolid(kind = 'solid') {
  const P = [], I = [], V = (x, y, z) => (P.push(x, y, z), P.length / 3 - 1), rows = [];
  for (let r = 0; r <= NZ; r++) { const z = (PAD_TOP * r) / NZ, f = spine.at(z); rows.push(Array.from({ length: NA }, (_, j) => { const [on, oy] = sectionAt(f, (2 * Math.PI * j) / NA - Math.PI); return V(on, oy, z); })); }
  const lids = [0, NZ].map((r) => { const z = (PAD_TOP * r) / NZ, rings = [rows[r]]; for (let k = 1; k < NR; k++) { const s = 1 - k / NR; rings.push(rows[r].map((v) => V(P[3 * v] * s, P[3 * v + 1] * s, z))); } return { rings, c: V(0, 0, z) }; });
  const quad = (a, b, c, d, flip) => (flip ? I.push(a, c, b, a, d, c) : I.push(a, b, c, a, c, d));
  for (let r = 0; r < NZ; r++) for (let j = 0; j < NA; j++) { const k = (j + 1) % NA; quad(rows[r][j], rows[r][k], rows[r + 1][k], rows[r + 1][j], false); }
  lids.forEach(({ rings, c }, top) => { for (let k = 0; k + 1 < NR; k++) for (let j = 0; j < NA; j++) { const l = (j + 1) % NA; quad(rings[k][j], rings[k][l], rings[k + 1][l], rings[k + 1][j], top === 0); } for (let j = 0; j < NA; j++) { const l = (j + 1) % NA, last = rings[NR - 1]; top ? I.push(last[j], last[l], c) : I.push(last[l], last[j], c); } });
  let positions = Float64Array.from(P), indices = Uint32Array.from(I);
  if (signedVolume(positions, indices) < 0) for (let t = 0; t < indices.length; t += 3) { const x = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = x; }
  return { rows, lids, positions, indices, kind, id: `tide-pad-${kind}` };
}
const toFixture = (s) => ({ schema: 'smcs.fixture/1', id: s.id, name: s.id, units: 'mm', mesh: { positions: s.positions, indices: s.indices, materialIds: Uint32Array.from({ length: s.positions.length / 3 }, (_, i) => i), regionIds: new Uint16Array(s.indices.length / 3) }, regions: [{ id: 0, name: 'pad' }], anchors: [], refinement: { level: 0, parentTriangles: null, parentFixture: null } });

/** Domain gate. A body is bulk only when it has a single skin with no hollow under any of its columns. */
export function admitBulk(body) {
  const { positions: P, indices: I } = body, box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) { box[0] = Math.min(box[0], P[i]); box[1] = Math.min(box[1], P[i + 1]); box[2] = Math.max(box[2], P[i]); box[3] = Math.max(box[3], P[i + 1]); }
  let hollow = 0, columns = 0, at = null;
  for (let a = 1; a < 14; a++) for (let b = 1; b < 14; b++) {
    const x = box[0] + ((box[2] - box[0]) * (a + 0.137)) / 14, y = box[1] + ((box[3] - box[1]) * (b + 0.211)) / 14; let hits = 0;
    for (let t = 0; t < I.length; t += 3) { const [p, q, r] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]], d = (P[q] - P[p]) * (P[r + 1] - P[p + 1]) - (P[r] - P[p]) * (P[q + 1] - P[p + 1]); if (Math.abs(d) < 1e-12) continue; const u = ((x - P[p]) * (P[r + 1] - P[p + 1]) - (P[r] - P[p]) * (y - P[p + 1])) / d, v = ((P[q] - P[p]) * (y - P[p + 1]) - (x - P[p]) * (P[q + 1] - P[p + 1])) / d; if (u >= 0 && v >= 0 && u + v <= 1) hits++; }
    if (hits) columns++; if (hits > 2) { hollow++; at ??= [x, y]; }
  }
  return hollow ? { status: 'invalid-input', code: 'not-bulk', message: `${hollow} of ${columns} vertical columns cross more than one layer of material. The cushion solver only accepts solid bodies.`, witness: at } : { status: 'valid', columns };
}

function solveStep(depth) {
  const key = depth.toFixed(3); if (cache.has(key)) return cache.get(key);
  const solid = padSolid(), out = { depth, d: new Float64Array(solid.positions.length), status: 'valid', volume: 1 };
  if (depth > 0) {
    const r = squeeze(defaultRequest({ compression: depth / PAD_TOP, base: 'slide', press: { type: 'broad', width: 140 } }), toFixture(solid), { validation: 'full' });
    if (r.status !== 'ok') throw Object.assign(new Error(`cushion: ${r.failure?.message}`), { code: 'numerical-failure' });
    for (let i = 0; i < out.d.length; i++) out.d[i] = r.mesh.positions[i] - solid.positions[i];
    out.volume = signedVolume(r.mesh.positions, solid.indices) / signedVolume(solid.positions, solid.indices);
  }
  cache.set(key, out); return out;
}
let base = null;
/** Uses the baked table when it was made from this exact pad; otherwise runs the soft core. `live` forces the core. */
export const warmPads = (live = false) => { if (base) return; base = padSolid(); if (!live && BAKED.key === padKey()) { STEPS.forEach((s, i) => cache.set(s.toFixed(3), { d: Float64Array.from(BAKED.steps[i].d, (x) => x / 1e4), volume: BAKED.steps[i].volume })); } STEPS.forEach(solveStep); };
export const padKey = () => hashString(Array.from(base.positions, (x) => x.toFixed(6)).join() + STEPS.join()).toString(16);
export const bakeTable = () => { base = null; cache.clear(); warmPads(true); return { key: padKey(), steps: STEPS.map((s) => { const q = solveStep(s); return { volume: q.volume, d: Array.from(q.d, (x) => Math.round(x * 1e4)) }; }) }; };
export const padVolumeRatio = (depth) => { warmPads(); const k = Math.min(STEPS.length - 2, Math.floor(depth / 1.75)); const w = depth / 1.75 - k; return STEPS.length && solveStep(STEPS[k]).volume * (1 - w) + solveStep(STEPS[k + 1]).volume * w; };

/** Displacement (along n, along y, up) of skin address (height z above the unloaded sole, angle th) at a squash depth. */
export function padShift(z, th, depth, scale = 1) {
  if (depth <= 0) return [0, 0, 0];
  warmPads();
  const k = Math.min(STEPS.length - 2, Math.floor(depth / 1.75)), w = depth / 1.75 - k, A = solveStep(STEPS[k]).d, B = solveStep(STEPS[k + 1]).d;
  const r = Math.min(z, PAD_TOP) / PAD_TOP * NZ, r0 = Math.min(NZ - 1, Math.floor(r)), wr = r - r0, a = ((th + Math.PI) / (2 * Math.PI)) * NA, a0 = Math.floor(a), wa = a - a0, o = [0, 0, 0];
  for (const [i, wi] of [[r0, 1 - wr], [r0 + 1, wr]]) for (const [j, wj] of [[a0 % NA, 1 - wa], [(a0 + 1) % NA, wa]]) { const v = 3 * base.rows[i][j]; for (let d = 0; d < 3; d++) o[d] += wi * wj * (A[v + d] * (1 - w) + B[v + d] * w); }
  const fade = 1 - smooth(PAD_TOP, PAD_TOP + 26, z); // sideways flow dies out up the ankle; the drop is carried by the frames
  return [o[0] * fade * scale, o[1] * fade * scale, z < PAD_TOP ? o[2] : -depth];
}
