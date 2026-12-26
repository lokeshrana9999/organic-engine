// Recipe: everything an artist sets. Rest morphology, active deployment and pose are kept apart, and a
// recipe never contains solved values. Out-of-range input is refused, never clamped.
import { hashString } from '../../vendor/src8/bot/hash.js';

export const VERSION = 'tide-cradle-recipe/2.0';
export const LEAF_IDS = ['S-L', 'S-R', 'S-H', 'I-1', 'I-2', 'I-3', 'I-4', 'I-5', 'R-1'];
export const LEAF_NAMES = { 'S-L': 'Left shelter', 'S-R': 'Right shelter', 'S-H': 'Hood', 'I-1': 'Lance', 'I-2': 'Pleated fan', 'I-3': 'Scalloped cup', 'I-4': 'Scoop', 'I-5': 'Rolled leaf', 'R-1': 'Returning ribbon' };
export const ZONES = ['skin', 'well-upper-left', 'well-upper-right', 'well-bend', 'well-veins', 'well-end', 'leaves'];
export const STATIONS = [0, 0.2, 0.45, 0.7, 0.9, 1];

export const LIMITS = {
  spread: [0, 45], flex: [0, 65], swing: [-35, 35], lift: [0, 50], load: [0, 1],
  opening: [0, 1], bias: [-1, 1], hoodDelay: [0, 0.3], fullness: [0.85, 1.25], bankDepth: [-3, 3],
  leafScale: [0.7, 1.3], restScale: [0.6, 1.5], thickness: [1.2, 3.2], edge: [-60, 60], roll: [-40, 40], tipCurl: [-120, 240], wrap: [0, 300], priority: [0, 4], override: [-1, 1],
  wellLength: [75, 135], entry: [30, 46], twist: [-60, 60], aspect: [1, 2.4], spanH: [10, 34], offset: [-5, 5], handle: [-14, 14], terminal: [0.6, 1.3],
  strength: [0, 0.45], direction: [-90, 90], wavelength: [3, 24], width: [1, 6], variation: [0, 1], blend: [0.02, 0.25], smoothing: [0, 1], pack: [0, 6], brush: [1.5, 16], falloff: [0.15, 1],
};

const leaf = (o = {}) => ({ length: 1, width: 1, thickness: 0, edge: 0, roll: 0, tipCurl: 0, priority: null, override: 0, rest: { length: 1, width: 1 }, ...o });
const zone = (mode, strength, o = {}) => ({ mode, strength, direction: 0, wavelength: 9, width: 2.6, variation: 0.5, blend: 0.1, seed: 17, mask: 1, smoothing: 0, ...o });

export const smoothSurface = () => ({ label: 'Smooth', zones: Object.fromEntries(ZONES.map((z) => [z, zone('smooth', 0)])), strokes: [], protect: [] });
export const seed17 = () => ({
  label: 'Seed 17', strokes: [], protect: [], zones: {
    skin: zone('veins', 0.45, { width: 4.6 }),
    'well-upper-left': zone('flutes', 0.42, { wavelength: 9, direction: 14 }),
    'well-upper-right': zone('dimples', 0.4, { wavelength: 7, width: 4.4 }),
    'well-bend': zone('smooth', 0),
    'well-veins': zone('veins', 0.4, { width: 2.8 }),
    'well-end': zone('smooth', 0),
    leaves: zone('veins', 0.2, { width: 1.6 }),
  },
});
export const seed42 = () => ({
  label: 'Seed 42', strokes: [], protect: [], zones: {
    skin: zone('veins', 0.45, { width: 4.6, seed: 42 }),
    'well-upper-left': zone('veins', 0.42, { width: 2.8, seed: 42 }),
    'well-upper-right': zone('grooves', 0.4, { wavelength: 10, direction: -18, seed: 42 }),
    'well-bend': zone('dimples', 0.42, { wavelength: 14, width: 5.8, seed: 42 }),
    'well-veins': zone('veins', 0.4, { width: 2.6, seed: 42 }),
    'well-end': zone('smooth', 0, { seed: 42 }),
    leaves: zone('veins', 0.2, { width: 1.6, seed: 42 }),
  },
});

export const PRESET_SURFACES = { smooth: smoothSurface, 'seed-17': seed17, 'seed-42': seed42 };
export const STANCES = {
  narrow: { spreadL: 3, spreadR: 3, load: 0.5 },
  rest: { spreadL: 15, spreadR: 15, load: 0.5 },
  wide: { spreadL: 38, spreadR: 38, load: 0.5 },
  'right-lift': { spreadL: 18, spreadR: 30, swingR: 24, flexR: 35, liftR: 30, load: 1 },
  'left-lift': { spreadL: 30, spreadR: 18, swingL: 24, flexL: 35, liftL: 30, load: 0 },
  stride: { spreadL: 15, spreadR: 15, swingL: 20, swingR: -20, load: 0.5 },
  'stride-reverse': { spreadL: 15, spreadR: 15, swingL: -20, swingR: 20, load: 0.5 },
  'load-left': { spreadL: 15, spreadR: 15, load: 0.75 },
  'load-right': { spreadL: 15, spreadR: 15, load: 0.25 },
};
export const DEPLOYMENTS = { sheltered: 0, release: 0.15, ranks: 0.4, crest: 0.65, wrapped: 1 };

export const defaultPose = () => ({ spreadL: 15, spreadR: 15, swingL: 0, swingR: 0, flexL: 0, flexR: 0, liftL: 0, liftR: 0, load: 0.5, pinL: false, pinR: false, support: 'virtual' });
export function defaultRecipe() {
  return {
    schema: VERSION, name: 'Returning Tide', units: 'mm', mirror: false,
    pose: defaultPose(),
    active: { opening: 1, bias: 0, hoodDelay: 0 },
    rest: { fullness: 1, bankDepth: 0, packExtra: 0 },
    leaves: Object.fromEntries(LEAF_IDS.map((id) => [id, leaf(id === 'R-1' ? { wrap: 215 } : {})])),
    well: {
      length: 105, handle1: [0, 0], handle2: [0, 0], entry: 42, twist: 0, lockPerimeter: true, lockEntrance: false, terminal: 1,
      stations: [
        { w: 42, h: 24, offsets: [0, 0, 0, 0] }, { w: 38, h: 23, offsets: [0, 1.6, 0, 0] }, { w: 27, h: 19, offsets: [0, 0, 0, 0.8] },
        { w: 34, h: 24, offsets: [0, 0, 0, 1.8] }, { w: 39, h: 29, offsets: [0, 0, 0, 0] },
      ],
    },
    surface: seed17(),
    locks: { deployment: false, pose: false },
    fixtures: { pinRibbon: false, hiddenLid: false, hairline: 0, penetration: 0, rigidFlower: false, wallIntrusion: 0 },
    fidelity: 1,
  };
}

export class RecipeError extends Error { constructor(path, message) { super(`${path}: ${message}`); this.path = path; this.code = 'invalid-input'; } }

/** Throws RecipeError on the first value outside the declared domain. */
export function validateRecipe(r) {
  const num = (path, v, [lo, hi]) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new RecipeError(path, 'is not a finite number'); if (v < lo - 1e-9 || v > hi + 1e-9) throw new RecipeError(path, `${v} is outside ${lo}..${hi}`); };
  if (!r || r.schema !== VERSION) throw new RecipeError('schema', `expected ${VERSION}`);
  const p = r.pose, L = LIMITS;
  for (const s of ['L', 'R']) { num(`pose.spread${s}`, p[`spread${s}`], L.spread); num(`pose.swing${s}`, p[`swing${s}`], L.swing); num(`pose.flex${s}`, p[`flex${s}`], L.flex); num(`pose.lift${s}`, p[`lift${s}`], L.lift); }
  num('pose.load', p.load, L.load);
  num('active.opening', r.active.opening, L.opening); num('active.bias', r.active.bias, L.bias); num('active.hoodDelay', r.active.hoodDelay, L.hoodDelay);
  num('rest.fullness', r.rest.fullness, L.fullness); num('rest.bankDepth', r.rest.bankDepth, L.bankDepth); num('rest.packExtra', r.rest.packExtra, L.pack);
  for (const id of LEAF_IDS) { const q = r.leaves?.[id]; if (!q) throw new RecipeError(`leaves.${id}`, 'is missing'); num(`leaves.${id}.length`, q.length, L.leafScale); num(`leaves.${id}.width`, q.width, L.leafScale); if (q.rest) for (const k of ['length', 'width']) num(`leaves.${id}.rest.${k}`, q.rest[k], L.restScale); if (q.thickness !== 0) num(`leaves.${id}.thickness`, q.thickness, L.thickness); num(`leaves.${id}.edge`, q.edge, L.edge); num(`leaves.${id}.roll`, q.roll, L.roll); num(`leaves.${id}.tipCurl`, q.tipCurl, L.tipCurl); num(`leaves.${id}.override`, q.override, L.override); if (q.priority !== null) num(`leaves.${id}.priority`, q.priority, L.priority); }
  num('leaves.R-1.wrap', r.leaves['R-1'].wrap, L.wrap);
  const w = r.well; num('well.length', w.length, L.wellLength); num('well.entry', w.entry, L.entry); num('well.twist', w.twist, L.twist); num('well.terminal', w.terminal, L.terminal);
  for (const h of ['handle1', 'handle2']) w[h].forEach((v, i) => num(`well.${h}[${i}]`, v, L.handle));
  if (w.stations.length !== 5) throw new RecipeError('well.stations', 'needs five full stations');
  w.stations.forEach((s, i) => { num(`well.stations[${i}].h`, s.h, L.spanH); num(`well.stations[${i}] aspect`, s.w / s.h, L.aspect); s.offsets.forEach((o, k) => num(`well.stations[${i}].offsets[${k}]`, o, L.offset)); });
  for (const z of ZONES) { const q = r.surface.zones[z]; if (!q) throw new RecipeError(`surface.zones.${z}`, 'is missing'); num(`surface.${z}.strength`, q.strength, L.strength); num(`surface.${z}.wavelength`, q.wavelength, L.wavelength); num(`surface.${z}.width`, q.width, L.width); num(`surface.${z}.direction`, q.direction, L.direction); num(`surface.${z}.variation`, q.variation, L.variation); num(`surface.${z}.blend`, q.blend, L.blend); }
  if (!Array.isArray(r.surface.strokes)) throw new RecipeError('surface.strokes', 'must be a list');
  r.surface.strokes.forEach((s, i) => { const p = `surface.strokes[${i}]`; if (!['raise', 'recess', 'smooth'].includes(s.mode)) throw new RecipeError(`${p}.mode`, 'must be raise, recess or smooth'); num(`${p}.radius`, s.radius, L.brush); num(`${p}.falloff`, s.falloff ?? 0.8, L.falloff); num(`${p}.height`, Math.abs(s.height), L.strength); if (!s.points?.length || !s.points.every((q) => q.length === 2 && q.every(Number.isFinite))) throw new RecipeError(`${p}.points`, 'needs at least one finite address'); });
  if (![1, 2, 3].includes(r.fidelity)) throw new RecipeError('fidelity', 'must be 1, 2 or 3');
  return r;
}

const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).join()}]` : x && typeof x === 'object' ? `{${Object.keys(x).sort().map((k) => `${k}:${canon(x[k])}`).join()}}` : JSON.stringify(x));
export const hashOf = (x) => hashString(canon(x)).toString(16).padStart(8, '0');
export const recipeHash = (r) => hashOf(r) + hashOf([r.pose, r.active]);
export const clone = (x) => structuredClone(x);
