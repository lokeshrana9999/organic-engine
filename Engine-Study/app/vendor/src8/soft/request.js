// Request defaults and validation. Out-of-range input is reported, never adjusted.

const DEFAULTS = {
  schema: 'smcs.request/1',
  model: 'localized',
  compression: 0.3,
  press: { type: 'broad', x: 0, y: 0, tiltDeg: 0, width: 100, softness: 4 },
  spread: 0,
  base: 'pinned',
  stops: {
    left: { enabled: false, gap: 0 },
    right: { enabled: false, gap: 0 },
    front: { enabled: false, gap: 0 },
    back: { enabled: false, gap: 0 },
  },
  volume: { mode: 'preserve', targetRatio: 1 },
  recovery: { mode: 'reversible', set: 0 },
  phase: 1,
  minThickness: 1,
};

/** Contact width when a request names a press type but no width. */
export const DEFAULT_WIDTH = { broad: 100, bar: 12, pad: 30 };
export const WIDTH_RANGE = { broad: [60, 140], bar: [6, 40], pad: [10, 50] };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function merge(base, over) {
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    out[key] = isObject(value) && isObject(out[key]) ? merge(out[key], value) : structuredClone(value);
  }
  return out;
}

/** Complete request from partial overrides. Unknown keys are kept so validation can report them. */
export function defaultRequest(overrides = {}) {
  const base = structuredClone(DEFAULTS);
  const type = overrides.press?.type;
  if (Object.hasOwn(DEFAULT_WIDTH, type ?? '')) base.press.width = DEFAULT_WIDTH[type];
  // The uniform calibration scales the base with the rest, so it only exists on a sliding base.
  if (overrides.model === 'calibration') base.base = 'slide';
  return merge(base, overrides);
}

export function validateRequest(request) {
  const issues = [];
  const fail = (path, message) => issues.push({ path, message });
  if (!isObject(request)) return [{ path: '', message: 'Request must be an object' }];

  const known = (object, shape, path) => {
    for (const key of Object.keys(object)) if (!Object.hasOwn(shape, key)) fail(`${path}${key}`, 'Unknown field');
  };
  const group = (key) => {
    if (!isObject(request[key])) { fail(key, 'Must be an object'); return false; }
    known(request[key], DEFAULTS[key], `${key}.`);
    return true;
  };
  const number = (value, path, lo, hi, unit = '') => {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'Must be a finite number');
    else if (value < lo || value > hi) fail(path, `Must be between ${lo} and ${hi}${unit && ` ${unit}`}, got ${value}`);
  };
  const oneOf = (value, path, options) => {
    if (!options.includes(value)) fail(path, `Must be one of ${options.join(', ')}`);
  };

  known(request, DEFAULTS, '');
  oneOf(request.schema, 'schema', ['smcs.request/1']);
  oneOf(request.model, 'model', ['localized', 'calibration']);
  oneOf(request.base, 'base', ['pinned', 'slide']);
  number(request.compression, 'compression', 0, 0.5);
  number(request.spread, 'spread', -1, 1);
  number(request.phase, 'phase', 0, 2);
  number(request.minThickness, 'minThickness', 0.1, 30, 'mm');

  if (group('press')) {
    const { type, x, y, tiltDeg, width, softness } = request.press;
    oneOf(type, 'press.type', Object.keys(WIDTH_RANGE));
    number(x, 'press.x', -40, 40, 'mm');
    number(y, 'press.y', -25, 25, 'mm');
    number(tiltDeg, 'press.tiltDeg', -15, 15, 'deg');
    number(softness, 'press.softness', 1, 12, 'mm');
    const range = Object.hasOwn(WIDTH_RANGE, type) ? WIDTH_RANGE[type] : [0, Infinity];
    number(width, 'press.width', ...range, 'mm');
  }
  if (group('stops')) {
    for (const side of Object.keys(DEFAULTS.stops)) {
      const stop = request.stops[side];
      if (!isObject(stop)) { fail(`stops.${side}`, 'Must be an object'); continue; }
      known(stop, DEFAULTS.stops.left, `stops.${side}.`);
      if (typeof stop.enabled !== 'boolean') fail(`stops.${side}.enabled`, 'Must be true or false');
      number(stop.gap, `stops.${side}.gap`, 0, 40, 'mm');
    }
  }
  if (group('volume')) {
    const { mode, targetRatio = 1 } = request.volume;
    oneOf(mode, 'volume.mode', ['preserve', 'compressible']);
    number(targetRatio, 'volume.targetRatio', 0.5, 1.2);
    if (mode === 'preserve' && targetRatio !== 1) fail('volume.targetRatio', 'Must be 1 in preserve mode');
  }
  if (group('recovery')) {
    const { mode, set } = request.recovery;
    oneOf(mode, 'recovery.mode', ['reversible', 'residual']);
    number(set, 'recovery.set', 0, 0.3);
    if (mode === 'reversible' && set !== 0) fail('recovery.set', 'Must be 0 in reversible mode');
  }
  if (request.model === 'calibration') {
    const why = 'is not available in the calibration model';
    if (request.press?.type !== 'broad') fail('press.type', `Only the broad plate exists here: ${request.press?.type} ${why}`);
    if (request.press?.tiltDeg !== 0) fail('press.tiltDeg', `Tilt ${why}`);
    if (request.spread !== 0) fail('spread', `Sideways preference ${why}`);
    if (request.base !== 'slide') fail('base', `A pinned base ${why}`);
    for (const side of Object.keys(DEFAULTS.stops)) {
      if (request.stops?.[side]?.enabled) fail(`stops.${side}.enabled`, `A side stop ${why}`);
    }
  }
  return issues;
}
