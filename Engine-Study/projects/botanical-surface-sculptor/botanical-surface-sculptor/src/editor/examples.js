// One-click review examples. Each is built from public core functions, so nothing is loaded.
import { defaultFixture, defaultLayer, defaultRequest, flatPatchFixture, heartFixture } from '../core/index.js';

const veins = (id, patch = {}, params = {}) => { const l = defaultLayer('veins', id); return { ...l, ...patch, params: { ...l.params, ...params } }; };
const layer = (type, id, patch = {}, params = {}) => { const l = defaultLayer(type, id); return { ...l, ...patch, params: { ...l.params, ...params } }; };
const leaf = (form, layers) => { const r = defaultRequest(); r.form = { ...r.form, ...form }; r.layers = layers; return r; };
const NORMAL = { surface: 'geometry', look: 'natural', grazing: false, section: false, compare: false };

export const EXAMPLES = [
  {
    id: 'sparse', group: 'Three leaves', name: 'Sparse leaf', text: 'Three fine veins on each half.',
    make: () => ({ request: leaf({}, [veins('veins', { strength: 0.3 }, { count: 3, angle: 45, width: 1.4 })]), view: NORMAL, camera: 'perspective' }),
  },
  {
    id: 'strong', group: 'Three leaves', name: 'Strongly veined leaf', text: 'Eleven high veins on each half.',
    make: () => ({ request: leaf({ cupping: 18 }, [veins('veins', { strength: 0.95 }, { count: 11, angle: 52, width: 2.2 })]), view: NORMAL, camera: 'perspective' }),
  },
  {
    id: 'rippled', group: 'Three leaves', name: 'Irregular rippled leaf', text: 'Broad undulation, wavy margins and uneven spacing.',
    make: () => ({ request: leaf({ waviness: 1.6, wavinessCount: 5, widthRight: 26 }, [layer('undulation', 'undulation', { strength: 1.1, seed: 4 }, { wavelength: 24 }), veins('veins', { seed: 5 }, { spacingVariation: 0.7 })]), view: NORMAL, camera: 'perspective' }),
  },
  {
    id: 'junction', group: 'Close looks', name: 'Vein junction in grazing light', text: 'Grazing light and a cut across the point where side veins meet the midrib.',
    make: () => ({ request: leaf({}, [veins('veins', { strength: 0.8 }, { count: 5, angle: 40, width: 2.4 })]), view: { ...NORMAL, look: 'blue', grazing: true, landmarks: false, section: true, cut: { u: 0.5, v: 0, angle: 0, cutAway: false } }, camera: 'perspective', close: { u: 0.5, v: 0, radius: 13 }, junction: true }),
  },
  {
    id: 'patch', group: 'Close looks', name: 'One vein on a flat patch', text: 'The smallest test piece: a single tapered vein, seen in section.',
    make: () => ({
      fixture: flatPatchFixture(),
      request: { ...defaultRequest(flatPatchFixture()), layers: [{ ...defaultRequest(flatPatchFixture()).layers[0], params: { ...defaultRequest(flatPatchFixture()).layers[0].params, width: 3, network: { strength: 0.8, width: 3, paths: [{ id: 'veins:single', parent: null, side: 'M', points: [[0.06, 0], [0.94, 0]], width0: 3, width1: 1.8, height0: 0.8, height1: 0.45 }] } }, strength: 0.8 }] },
      view: { ...NORMAL, look: 'blue', section: true, cut: { u: 0.4, v: 0, angle: 0, cutAway: false } }, camera: 'perspective',
    }),
  },
  {
    id: 'toofine', group: 'Known failures', name: 'Detail too fine for the mesh', text: 'One area has grain finer than the mesh can carry. The striped area is not confirmed.',
    make: () => ({
      request: leaf({}, [veins('veins'), layer('grain', 'grain', { name: 'Grain as real geometry', carrier: 'geometry', strength: 0.06, mask: { sides: ['L'], uRange: [0.3, 0.68], vRange: [0.1, 0.9], feather: 0.05, marginFade: 0.08 } }, { wavelength: 0.35 })]),
      view: { ...NORMAL, look: 'blue', diagnostics: true, landmarks: false }, camera: 'perspective',
    }),
  },
  {
    id: 'fold', group: 'Known failures', name: 'Relief too high on a tight curl', text: 'Refused: the stroke is higher than the bend is wide.',
    make: () => {
      const form = { length: 70, tipCurl: 180 };
      const ridge = (strength) => layer('strokes', 'strokes', { name: 'Excessive ridge', strength, mask: { sides: ['L', 'R'], uRange: [0, 1], vRange: [0, 1], feather: 0.05, marginFade: 0 } }, { strokes: [{ id: 'S01', points: [[0.8, 0], [0.88, 0], [0.97, 0]], radius: 4, height: 3 }] });
      return { first: leaf(form, [veins('veins'), ridge(0.2)]), request: leaf(form, [veins('veins'), ridge(2)]), view: { ...NORMAL, look: 'blue', diagnostics: true, landmarks: false }, camera: 'perspective' };
    },
  },
  {
    id: 'heart', group: 'Another leaf', name: 'Move these layers to a heart-shaped leaf…', text: 'You match the landmarks first.', dialog: 'transfer',
    make: () => ({ fixture: heartFixture() }),
  },
];
export const originalLeaf = () => ({ request: defaultRequest(), fixture: defaultFixture() });
