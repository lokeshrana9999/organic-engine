// Request and fixture defaults, documented ranges, and validation.
// Out-of-range values are reported, never clamped.
import { BRANCH_DEFAULTS } from './branch.js';

export const VERSION = 1;
export const UNITS = { length: 'mm', angle: 'deg', curvature: '1/mm' };

export const DEFAULT_FIXTURE = {
  version: VERSION, name: 'default-leaf',
  blade: { profile: 'leaf', length: 160, maxWidth: 24, rootWidth: 7, tipWidth: 1, widestAt: 0.42, thickness: 0.6, pinned: 6 },
  branch: { ...BRANCH_DEFAULTS },
};

export const DEFAULT_REQUEST = {
  version: VERSION,
  mode: 'follow',                       // 'follow' | 'free'
  base: { position: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lockDirection: true },
  controls: { rootBend: 0, middleBend: 0, tipBend: 0, roll: 0, curlLeft: 0, curlRight: 0, cup: 14, looseTip: 30 },
  route: { face: 'back', wrap: 120, minExit: 0, approachWindow: 14 },
  // margins 'lift': the branch pushes a margin clear; 'rigid': a margin that hits is a conflict
  // strain 'relax': cup and curl open out where a bend would overstretch them; 'hold': keep them and report
  response: { margins: 'lift', maxLift: 150, strain: 'relax' },
  limits: { maxStretch: 0.12, minBendRadius: 4, penetration: 0.02, contactGap: 0.05 },
  sampling: { stations: 320, across: 12, refine: 1 },
  basePose: null,
};

const r = (min, max, unit, label) => ({ min, max, unit, label });
export const RANGES = {
  'request.controls.rootBend': r(-180, 180, 'deg', 'Root bend'),
  'request.controls.middleBend': r(-270, 270, 'deg', 'Middle bend'),
  'request.controls.tipBend': r(-270, 270, 'deg', 'Tip bend'),
  'request.controls.roll': r(-180, 180, 'deg', 'Roll about spine'),
  'request.controls.curlLeft': r(-150, 150, 'deg', 'Left edge curl'),
  'request.controls.curlRight': r(-150, 150, 'deg', 'Right edge curl'),
  'request.controls.cup': r(-90, 90, 'deg', 'Cupping'),
  'request.controls.looseTip': r(0, 90, 'mm', 'Loose tip length'),
  'request.base.yaw': r(-180, 180, 'deg', 'Base yaw'),
  'request.base.pitch': r(-90, 90, 'deg', 'Base pitch'),
  'request.base.roll': r(-180, 180, 'deg', 'Base roll'),
  'request.route.wrap': r(0, 270, 'deg', 'Wrap angle'),
  'request.route.minExit': r(0, 100, 'mm', 'Straight exit before tip'),
  'request.route.approachWindow': r(4, 60, 'mm', 'Approach bend window'),
  'request.response.maxLift': r(0, 180, 'deg', 'Largest margin lift'),
  'request.limits.maxStretch': r(0, 1, 'ratio', 'Stretch limit'),
  'request.limits.minBendRadius': r(0.5, 100, 'mm', 'Tightest bend radius'),
  'request.limits.penetration': r(0, 1, 'mm', 'Penetration tolerance'),
  'request.limits.contactGap': r(0, 1, 'mm', 'Contact gap tolerance'),
  'fixture.branch.radius': r(8, 30, 'mm', 'Branch radius'),
  'fixture.branch.yaw': r(-90, 90, 'deg', 'Branch yaw'),
  'fixture.branch.tilt': r(-90, 90, 'deg', 'Branch tilt'),
  'fixture.branch.roll': r(-180, 180, 'deg', 'Branch roll'),
  'fixture.branch.length': r(20, 400, 'mm', 'Branch length'),
  'fixture.branch.oval': r(0.5, 1, 'ratio', 'Oval ratio'),
  'fixture.branch.ovalAngle': r(-180, 180, 'deg', 'Oval angle'),
  'fixture.branch.taper': r(-0.12, 0.12, 'mm/mm', 'Taper'),
  'fixture.branch.bend': r(-0.015, 0.015, '1/mm', 'Centerline bend'),
  'fixture.blade.length': r(40, 400, 'mm', 'Blade length'),
  'fixture.blade.maxWidth': r(1, 60, 'mm', 'Maximum width'),
  'fixture.blade.rootWidth': r(0.5, 60, 'mm', 'Root width'),
  'fixture.blade.tipWidth': r(0.3, 60, 'mm', 'Tip width'),
  'fixture.blade.widestAt': r(0.1, 0.9, 'ratio', 'Widest point'),
  'fixture.blade.thickness': r(0.05, 3, 'mm', 'Thickness'),
  'fixture.blade.pinned': r(1, 30, 'mm', 'Pinned root strip'),
};
const CHOICES = {
  'request.mode': ['follow', 'free'], 'request.route.face': ['back', 'front'],
  'request.response.margins': ['lift', 'rigid'], 'request.response.strain': ['relax', 'hold'], 'fixture.blade.profile': ['leaf', 'strip'],
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);
// Deep merge that never mutates its inputs. basePose is replaced whole.
export function merge(base, patch) {
  if (patch === undefined) return base;
  if (!isObj(base) || !isObj(patch)) return structuredClone(patch);
  const out = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(patch)])) {
    out[k] = k === 'basePose' && k in patch ? structuredClone(patch[k]) : merge(base[k], patch[k]);
    if (isObj(out[k]) && out[k] === base[k]) out[k] = structuredClone(out[k]);
  }
  return out;
}
export const normalize = (request = {}, fixture = {}) => ({ request: merge(DEFAULT_REQUEST, request), fixture: merge(DEFAULT_FIXTURE, fixture) });

const get = (root, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), root);

export function validate(request, fixture) {
  const root = { request, fixture }, issues = [];
  const bad = (path, value, message) => issues.push({ code: 'out-of-range', path, value, message });
  for (const [path, q] of Object.entries(RANGES)) {
    const v = get(root, path);
    if (!Number.isFinite(v)) bad(path, v, `${q.label} must be a finite number.`);
    else if (v < q.min || v > q.max) bad(path, v, `${q.label} ${v} ${q.unit} is outside ${q.min} to ${q.max} ${q.unit}.`);
  }
  for (const [path, list] of Object.entries(CHOICES)) if (!list.includes(get(root, path))) bad(path, get(root, path), `${path} must be one of ${list.join(', ')}.`);
  for (const path of ['request.base.position', 'fixture.branch.center']) {
    const v = get(root, path);
    if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) bad(path, v, `${path} must be three finite numbers.`);
  }
  const s = request.sampling;
  if (![1, 2].includes(s.refine)) bad('request.sampling.refine', s.refine, 'refine must be 1 or 2.');
  if (!Number.isInteger(s.stations) || s.stations < 20 || s.stations > 1000) bad('request.sampling.stations', s.stations, 'stations must be an integer from 20 to 1000.');
  if (!Number.isInteger(s.across) || s.across % 2 || s.across < 2 || s.across > 12) bad('request.sampling.across', s.across, 'across must be an even integer from 2 to 12.');
  if (!issues.length) {
    const b = fixture.branch, a = b.radius + Math.abs(b.taper) * b.length / 2;
    if (Math.abs(b.bend) * a > 0.8) bad('fixture.branch.bend', b.bend, 'Branch bends tighter than its own radius allows.');
    if ((b.radius - Math.abs(b.taper) * b.length / 2) * b.oval < 2) bad('fixture.branch.taper', b.taper, 'Branch tapers below a 2 mm radius within its length.');
    if (fixture.blade.pinned + request.controls.looseTip > fixture.blade.length) bad('request.controls.looseTip', request.controls.looseTip, 'Loose tip and pinned root are longer than the blade.');
  }
  return issues;
}
