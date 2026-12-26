import { CoreError } from './status.js';
import { MAX_UNIFORM_LEVEL } from './uniform.js';

export const REQUEST_SCHEMA = 'clay-request/1';

export const DEFAULTS = {
  budget: { triangles: 40000 },
  display: { A: { mode: 'work', policy: 'enforce' }, B: { mode: 'proxy', triangles: 12000, policy: 'enforce' } },
  evalLevel: 5, supportLevel: 3, protectWidth: 0.06,
  requirements: { intervalsPerWavelength: 8, intervalsPerTurn: 6, silhouettePx: 1, geomTol: 1e-5, normalDeg: 2 },
  contact: { touchTol: 0.002, nearTol: 0.1 },
};
const KNOWN = ['schema', 'id', 'name', 'notes', 'units', 'strokes', 'budget', 'display', 'evalLevel', 'supportLevel', 'protectWidth', 'requirements', 'contact', 'camera'];
const STROKE_KNOWN = ['id', 'name', 'kind', 'stamp', 'points', 'radius', 'strength', 'falloff', 'spacing', 'cornerRadius'];

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Fills documented defaults and validates. Bad values throw invalid-input; nothing is coerced or clamped.
export function normalizeRequest(req, topo, fixture) {
  const warnings = [];
  const bad = (path, message, value) => { throw new CoreError('invalid-input', 'bad-request', `${path}: ${message}`, 'request', [{ path, value: value === undefined ? null : typeof value === 'number' && !Number.isFinite(value) ? String(value) : value }]); };
  const num = (v, path, { min = -Infinity, max = Infinity, open = false, int = false } = {}) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) bad(path, 'must be a finite number', v);
    if (int && !Number.isInteger(v)) bad(path, 'must be an integer', v);
    if (v < min || v > max || (open && v === min)) bad(path, `must be ${open ? '>' : '>='} ${min}${max < Infinity ? ` and <= ${max}` : ''}`, v);
    return v;
  };
  const sub = (name, def) => {
    const v = req[name];
    if (v === undefined) return { ...def };
    if (!isObj(v)) bad(name, 'must be an object', v);
    for (const k of Object.keys(v)) if (!(k in def)) warnings.push({ code: 'unknown-field', message: `${name}.${k} is not a known field and was ignored` });
    return { ...def, ...Object.fromEntries(Object.entries(v).filter(([k, x]) => k in def && x !== undefined)) };
  };
  if (!isObj(req)) throw new CoreError('invalid-input', 'bad-request', 'request must be an object', 'request');
  if (req.schema !== REQUEST_SCHEMA) bad('schema', `expected ${REQUEST_SCHEMA}`, req.schema);
  if (req.units !== undefined && req.units !== 'du') bad('units', 'must be "du"', req.units);
  for (const k of Object.keys(req)) if (!KNOWN.includes(k)) warnings.push({ code: 'unknown-field', message: `${k} is not a known field and was ignored` });

  const out = { schema: REQUEST_SCHEMA, id: req.id ?? 'request', units: 'du' };
  if (typeof out.id !== 'string') bad('id', 'must be a string', req.id);
  for (const k of ['name', 'notes']) if (req[k] !== undefined) { if (typeof req[k] !== 'string') bad(k, 'must be a string', req[k]); out[k] = req[k]; }

  const strokes = req.strokes ?? [];
  if (!Array.isArray(strokes)) bad('strokes', 'must be an array', strokes);
  const ids = new Set();
  out.strokes = strokes.map((s, i) => {
    const at = `strokes[${i}]`;
    if (!isObj(s)) bad(at, 'must be an object', s);
    for (const k of Object.keys(s)) if (!STROKE_KNOWN.includes(k)) warnings.push({ code: 'unknown-field', message: `${at}.${k} is not a known field and was ignored` });
    if (typeof s.id !== 'string' || !s.id) bad(`${at}.id`, 'must be a non-empty string', s.id);
    if (ids.has(s.id)) bad(`${at}.id`, 'is used twice', s.id);
    ids.add(s.id);
    if (!['groove', 'ridge', 'stamp'].includes(s.kind)) bad(`${at}.kind`, 'must be groove, ridge or stamp', s.kind);
    const o = { id: s.id, kind: s.kind };
    if (s.name !== undefined) o.name = String(s.name);
    if (s.kind === 'stamp') {
      o.stamp = s.stamp ?? 'dimple';
      if (!['dimple', 'ring'].includes(o.stamp)) bad(`${at}.stamp`, 'must be dimple or ring', s.stamp);
    } else if (s.stamp !== undefined && s.stamp !== null) bad(`${at}.stamp`, `does not apply to ${s.kind}`, s.stamp);
    if (!Array.isArray(s.points) || !s.points.length) bad(`${at}.points`, 'must list at least one anchor', s.points);
    o.points = s.points.map((p, j) => {
      const pa = `${at}.points[${j}]`;
      if (!isObj(p) || !Number.isInteger(p.face) || p.face < 0 || p.face >= topo.nF) bad(`${pa}.face`, `must be a coarse triangle index below ${topo.nF}`, p?.face);
      if (!Array.isArray(p.bary) || p.bary.length !== 3) bad(`${pa}.bary`, 'must be three weights', p.bary);
      p.bary.forEach((b, k) => num(b, `${pa}.bary[${k}]`, { min: -1e-9 }));
      const sum = p.bary[0] + p.bary[1] + p.bary[2];
      if (Math.abs(sum - 1) > 1e-6) bad(`${pa}.bary`, `must sum to 1, got ${sum}`, p.bary);
      return { face: p.face, bary: [...p.bary] };
    });
    o.radius = num(s.radius, `${at}.radius`, { min: 0, open: true });
    o.strength = num(s.strength, `${at}.strength`, { min: 0 });
    o.falloff = num(s.falloff ?? 0.7, `${at}.falloff`, { min: 0, max: 1, open: true });
    // groove/ridge: closest allowed path points; stamp: dab distance
    o.spacing = num(s.spacing ?? (s.kind === 'stamp' ? 2 * o.radius : o.radius), `${at}.spacing`, { min: 0, open: true });
    if (s.kind !== 'stamp') o.cornerRadius = num(s.cornerRadius ?? o.radius, `${at}.cornerRadius`, { min: 0, open: true });
    else if (s.cornerRadius !== undefined && s.cornerRadius !== null) o.cornerRadius = num(s.cornerRadius, `${at}.cornerRadius`, { min: 0, open: true });
    return o;
  });

  out.budget = sub('budget', DEFAULTS.budget);
  num(out.budget.triangles, 'budget.triangles', { min: 1, max: 4e6, int: true });
  const disp = req.display ?? {};
  if (!isObj(disp)) bad('display', 'must be an object', disp);
  for (const k of Object.keys(disp)) if (k !== 'A' && k !== 'B') warnings.push({ code: 'unknown-field', message: `display.${k} is not a known display and was ignored` });
  out.display = { A: normalizeDisplay(disp.A ?? DEFAULTS.display.A, 'display.A', bad, num), B: normalizeDisplay(disp.B ?? DEFAULTS.display.B, 'display.B', bad, num) };
  out.evalLevel = num(req.evalLevel ?? DEFAULTS.evalLevel, 'evalLevel', { min: 0, max: MAX_UNIFORM_LEVEL, int: true });
  out.supportLevel = num(req.supportLevel ?? DEFAULTS.supportLevel, 'supportLevel', { min: 0, max: 6, int: true });
  out.protectWidth = num(req.protectWidth ?? DEFAULTS.protectWidth, 'protectWidth', { min: 0, open: true });
  out.requirements = sub('requirements', DEFAULTS.requirements);
  for (const k of Object.keys(DEFAULTS.requirements)) num(out.requirements[k], `requirements.${k}`, { min: 0, open: true });
  out.contact = sub('contact', DEFAULTS.contact);
  num(out.contact.touchTol, 'contact.touchTol', { min: 0 });
  num(out.contact.nearTol, 'contact.nearTol', { min: out.contact.touchTol });
  out.camera = normalizeCamera(req.camera ?? fixture?.camera ?? fitCamera(topo), bad, num);
  return { request: out, warnings };
}

function normalizeDisplay(d, path, bad, num) {
  if (!isObj(d)) bad(path, 'must be an object', d);
  const policy = d.policy ?? 'enforce';
  if (policy !== 'enforce' && policy !== 'inspect') bad(`${path}.policy`, 'must be enforce or inspect', d.policy);
  if (d.mode === 'work') return { mode: 'work', policy };
  if (d.mode === 'proxy') return { mode: 'proxy', triangles: num(d.triangles, `${path}.triangles`, { min: 1, max: 4e6, int: true }), policy };
  if (d.mode === 'uniform') return { mode: 'uniform', level: num(d.level, `${path}.level`, { min: 0, max: MAX_UNIFORM_LEVEL, int: true }), policy };
  return bad(`${path}.mode`, 'must be work, proxy or uniform', d.mode);
}

function normalizeCamera(c, bad, num) {
  if (!isObj(c)) bad('camera', 'must be an object', c);
  const vec = (v, path) => { if (!Array.isArray(v) || v.length !== 3) bad(path, 'must be three numbers', v); v.forEach((x, i) => num(x, `${path}[${i}]`)); return [...v]; };
  const type = c.type ?? 'perspective';
  if (type !== 'perspective' && type !== 'orthographic') bad('camera.type', 'must be perspective or orthographic', c.type);
  const out = { type, position: vec(c.position, 'camera.position'), target: vec(c.target, 'camera.target'), up: vec(c.up ?? [0, 1, 0], 'camera.up') };
  if (type === 'perspective') out.fovY = num(c.fovY, 'camera.fovY', { min: 0, max: 179, open: true });
  else out.orthoHeight = num(c.orthoHeight, 'camera.orthoHeight', { min: 0, open: true });
  out.width = num(c.width ?? 1440, 'camera.width', { min: 1, max: 8192, int: true });
  out.height = num(c.height ?? 1000, 'camera.height', { min: 1, max: 8192, int: true });
  const d = out.target.map((x, i) => x - out.position[i]), u = out.up;
  const cr = Math.hypot(d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]);
  if (!(cr > 1e-9 * Math.hypot(...d) * Math.hypot(...u)) || !(Math.hypot(...d) > 0)) bad('camera', 'position, target and up are degenerate', c);
  return out;
}

// Three-quarter view that frames the control points of an arbitrary fixture.
export function fitCamera(topo) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < topo.pos.length; i++) { const c = i % 3; lo[c] = Math.min(lo[c], topo.pos[i]); hi[c] = Math.max(hi[c], topo.pos[i]); }
  const t = [0, 1, 2].map((c) => (lo[c] + hi[c]) / 2), r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 || 1;
  const d = [0.33, 0.28, 0.9], l = Math.hypot(...d), dist = (1.08 * r) / Math.sin((14 * Math.PI) / 180);
  const q = (x) => Math.round(x * 1e6) / 1e6;
  return { type: 'perspective', position: d.map((x, c) => q(t[c] + (x / l) * dist)), target: t.map(q), up: [0, 1, 0], fovY: 28, width: 1440, height: 1000 };
}
