// Design state (what a preset stores) with undo/redo. View settings live separately in the viewport.

export const PRESS_TYPES = {
  broad: { label: 'Broad plate', width: { min: 60, max: 140, initial: 100 }, softness: 4 },
  bar: { label: 'Rounded bar', width: { min: 6, max: 40, initial: 16 }, softness: 5 },
  pad: { label: 'Offset pad', width: { min: 10, max: 50, initial: 28 }, softness: 5, x: 18, y: 0 },
};

const openStops = () => ({
  left: { enabled: false, gap: 0 },
  right: { enabled: false, gap: 0 },
  front: { enabled: false, gap: 0 },
  back: { enabled: false, gap: 0 },
});

export const defaultSample = (patch = {}) => ({
  shape: 'rounded-block',
  level: 0,
  model: 'localized',
  base: 'pinned',
  spread: 0,
  stops: openStops(),
  volume: { mode: 'preserve', targetRatio: 1 },
  recovery: { mode: 'reversible', set: 0 },
  minThickness: 1,
  ...patch,
});

export const defaultDesign = () => ({
  motion: {
    compression: 0.3,
    phase: 1,
    press: { type: 'broad', x: 0, y: 0, tiltDeg: 0, width: 100, softness: 4 },
  },
  samples: {
    A: defaultSample(),
    B: defaultSample({ stops: { ...openStops(), left: { enabled: true, gap: 2 } } }),
  },
});

const copy = (value) => structuredClone(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Holds the design, notifies on change, and groups each drag into one undo step. */
export class DesignStore {
  #listeners = new Set();
  #past = [];
  #future = [];
  #gestureStart = null;

  constructor(design) {
    this.design = copy(design);
  }

  subscribe(listener) {
    this.#listeners.add(listener);
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }

  /** One undoable change. */
  commit(change) {
    this.drag(change);
    this.endDrag();
  }

  /** Part of a continuous change; call endDrag() when it finishes. */
  drag(change) {
    this.#gestureStart ??= copy(this.design);
    const next = copy(this.design);
    change(next);
    if (same(next, this.design)) return;
    this.design = next;
    this.#notify();
  }

  endDrag() {
    const start = this.#gestureStart;
    this.#gestureStart = null;
    if (!start || same(start, this.design)) return;
    this.#past.push(start);
    if (this.#past.length > 200) this.#past.shift();
    this.#future = [];
    this.#notify();
  }

  undo() {
    this.endDrag();
    this.#step(this.#past, this.#future);
  }

  redo() {
    this.endDrag();
    this.#step(this.#future, this.#past);
  }

  #step(from, to) {
    if (!from.length) return;
    to.push(this.design);
    this.design = from.pop();
    this.#notify();
  }

  #notify() {
    for (const listener of this.#listeners) listener(this.design);
  }
}

const PRESET_KEY = 'smcs.presets/1';

/** Presets saved in this browser. Storage can be unavailable (private mode, file://). */
export const savedPresets = {
  read() {
    try {
      return JSON.parse(localStorage.getItem(PRESET_KEY)) ?? [];
    } catch {
      return [];
    }
  },
  write(list) {
    try {
      localStorage.setItem(PRESET_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  },
};

/** Check that loaded JSON has the shape of a design, filling absent sample options with defaults. */
export function readDesign(value) {
  const press = value?.motion?.press;
  if (!press || !(press.type in PRESS_TYPES) || !value.samples?.A || !value.samples?.B) {
    throw new Error('This file does not contain a press motion and two samples.');
  }
  const base = defaultDesign();
  return {
    motion: { ...base.motion, ...value.motion, press: { ...base.motion.press, ...press } },
    samples: { A: defaultSample(value.samples.A), B: defaultSample(value.samples.B) },
  };
}
