// Presets that ship with the editor. Each is a complete design: one press motion, two samples.
import { defaultDesign, defaultSample } from './state.js';

const stop = (gap) => ({ enabled: true, gap });
const open = { enabled: false, gap: 0 };
const stops = (own) => ({ left: open, right: open, front: open, back: open, ...own });

const design = (motion, A, B, press) => {
  const base = defaultDesign();
  return {
    motion: { ...base.motion, ...motion, press: { ...base.motion.press, ...press } },
    samples: { A: defaultSample(A), B: defaultSample(B) },
  };
};

const pad = { type: 'pad', width: 28, softness: 5 };
const bar = { type: 'bar', width: 16, softness: 5 };
const uniform = { shape: 'rectangular-block', model: 'calibration', base: 'slide' };

export const builtInPresets = [
  { id: 'side-stop', name: 'Plate, open and left stop', design: defaultDesign() },
  { id: 'calibration', name: 'Uniform check, 25%', design: design({ compression: 0.25 }, uniform, { ...uniform, level: 1 }) },
  { id: 'centre-pad', name: 'Centre pad, pinned and sliding base', design: design({}, {}, { base: 'slide' }, pad) },
  { id: 'off-centre', name: 'Off-centre pad, spread X or Y', design: design({}, { spread: -0.8 }, { spread: 0.8 }, { ...pad, x: 18, y: 6 }) },
  { id: 'block-pear', name: 'Rounded bar, block and pear', design: design({}, {}, { shape: 'pear' }, bar) },
  { id: 'partial', name: 'Full and partial recovery', design: design({ phase: 2 }, {}, { recovery: { mode: 'residual', set: 0.2 } }) },
  { id: 'closed', name: 'Closed sides, too much volume', design: design(
    {},
    { stops: stops({ left: stop(12), right: stop(12) }) },
    { stops: stops({ left: stop(1), right: stop(1), front: stop(1), back: stop(1) }) },
  ) },
];
