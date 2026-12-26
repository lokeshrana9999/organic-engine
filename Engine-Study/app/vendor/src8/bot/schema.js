import { RestMap } from './restmap.js';
import { warpProblem } from './warp.js';

// Documented parameter ranges and strict request validation. Values are never clamped.

const r = (min, max, dflt, units, label) => ({ min, max, default: dflt, units, label });
export const PARAMETER_RANGES = {
  form: {
    length: r(40, 200, 100, 'mm', 'Blade length'),
    widthLeft: r(8, 60, 23, 'mm', 'Left half width'),
    widthRight: r(8, 60, 23, 'mm', 'Right half width'),
    fullnessLeft: r(-1, 1, 0, '', 'Left fullness'),
    fullnessRight: r(-1, 1, 0, '', 'Right fullness'),
    cupping: r(-60, 60, 17, 'deg', 'Cupping (section angle at the widest margin)'),
    tipCurl: r(-200, 200, 12, 'deg', 'Tip curl (positive towards the upper face)'),
    waviness: r(0, 5, 0.7, 'mm', 'Edge waviness'),
    wavinessCount: r(0, 8, 3, 'waves', 'Edge waves along the blade'),
    arch: r(-90, 90, 30, 'deg', 'Midrib arch'),
    bend: r(-45, 45, 9, 'deg', 'Sideways bend'),
  },
  patch: {
    length: r(2, 200, 40, 'mm', 'Patch length'),
    widthLeft: r(1, 60, 10, 'mm', 'Left half width'),
    widthRight: r(1, 60, 10, 'mm', 'Right half width'),
    bendAngle: r(-300, 300, 0, 'deg', 'Cylindrical bend over the length'),
    bendDirection: r(-90, 90, 0, 'deg', 'Direction of bending from +X'),
  },
  layer: {
    direction: r(-90, 90, 0, 'deg', 'Direction'), extent: r(0, 1, 0.88, '', 'Extent'), seed: r(0, 2147483647, 1, '', 'Seed'),
    feather: r(0, 0.5, 0.05, '', 'Mask feather'), marginFade: r(0, 0.5, 0.08, '', 'Margin fade'),
  },
  veins: {
    strength: r(0, 1.5, 0.45, 'mm', 'Relief height'), count: r(0, 18, 7, 'per half', 'Side veins'), angle: r(15, 75, 40, 'deg', 'Branch angle'),
    width: r(0.4, 5, 1.6, 'mm', 'Base width'), taper: r(0, 0.9, 0.55, '', 'Taper'), spacingVariation: r(0, 1, 0, '', 'Spacing variation'),
    curvature: r(0, 1, 0.75, '', 'Curvature towards the tip'), midribWidth: r(0.5, 4, 1.5, 'x width', 'Midrib width'), midribHeight: r(0, 3, 1.4, 'x relief', 'Midrib relief'),
    extent: r(0.1, 1, 0.88, '', 'Reach across the half'), direction: r(-30, 30, 0, 'deg', 'Turn added to the branch angle'),
  },
  undulation: { strength: r(0, 3, 0.6, 'mm', 'Amplitude'), wavelength: r(6, 80, 22, 'mm', 'Wavelength'), anisotropy: r(1, 8, 1.4, '', 'Stretch') },
  grain: { strength: r(0, 0.5, 0.04, 'mm', 'Amplitude'), wavelength: r(0.2, 6, 0.9, 'mm', 'Wavelength'), anisotropy: r(1, 8, 2.5, '', 'Stretch') },
  strokes: { strength: r(0, 2, 1, 'x', 'Strength'), radius: r(0.3, 15, 3, 'mm', 'Brush radius'), height: r(-3, 3, 0.8, 'mm', 'Stroke height') },
  sampling: { spacing: r(0.3, 8, 1.1, 'mm', 'Base edge'), maxVertices: r(500, 2000000, 120000, '', 'Vertex budget'), scale: r(0.1, 8, 1, 'x', 'Linear sampling'), samplesAcross: r(1, 40, 6.5, '', 'Samples across a vein') },
};

const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isList = Array.isArray;
const isObject = (v) => v !== null && typeof v === 'object' && !isList(v);

/** Collects problems; every check reports what was seen and what was expected. */
class Report {
  constructor() { this.diagnostics = []; }
  bad(message, layers = []) { this.diagnostics.push({ code: 'BAD_SCHEMA', severity: 'error', message, layers, witness: {} }); }
  /** Something harmless that has no effect. */
  note(message, layers = []) { this.diagnostics.push({ code: 'NOT_USED', severity: 'info', message, layers, witness: {} }); }
  get refused() { return this.diagnostics.some((d) => d.severity === 'error'); }
  range(label, value, { min, max, units }, layers = []) {
    if (!isNumber(value)) { this.bad(`${label} must be a finite number, got ${JSON.stringify(value)}`, layers); return; }
    if (value < min || value > max) this.diagnostics.push({ code: 'OUT_OF_RANGE', severity: 'error', message: `${label} is ${value}${units ? ` ${units}` : ''}; allowed ${min} to ${max}`, layers, witness: {}, observed: value, expected: [min, max], units });
  }
}

const isAddressList = (points) => isList(points) && points.every((p) => isList(p) && p.length >= 2 && isNumber(p[0]) && isNumber(p[1]) && p[0] >= 0 && p[0] <= 1 && Math.abs(p[1]) <= 1);

function checkLayer(layer, index, out) {
  const id = layer?.id, name = `Layer ${id ?? index}`, at = id ? [id] : [];
  if (typeof id !== 'string' || !id) { out.bad(`${name} needs a string id`); return; }
  const ranges = ['veins', 'undulation', 'grain', 'strokes'].includes(layer.type) ? PARAMETER_RANGES[layer.type] : null;
  if (!ranges) { out.bad(`${name} has unknown type ${JSON.stringify(layer.type)}`, at); return; }
  const oneOf = (key, options) => { if (!options.includes(layer[key])) out.bad(`${name}: ${key} must be one of ${options.join(', ')}, got ${JSON.stringify(layer[key])}`, at); };
  oneOf('blend', ['add', 'max', 'replace']); oneOf('carrier', ['geometry', 'shading']); oneOf('lock', ['count', 'spacing']);
  oneOf('visible', [true, false]); oneOf('solo', [true, false]);
  out.range(`${name} seed`, layer.seed, PARAMETER_RANGES.layer.seed, at);
  if (isNumber(layer.seed) && !Number.isInteger(layer.seed)) out.bad(`${name}: seed must be an integer`, at);
  out.range(`${name} direction`, layer.direction, ranges.direction ?? PARAMETER_RANGES.layer.direction, at);
  out.range(`${name} extent`, layer.extent, ranges.extent ?? PARAMETER_RANGES.layer.extent, at);
  out.range(`${name} strength`, layer.strength, ranges.strength, at);
  const mask = layer.mask, pair = (v) => isList(v) && v.length === 2 && v.every(isNumber) && v[0] >= 0 && v[1] <= 1 && v[0] <= v[1];
  if (!mask || !isList(mask.sides) || !mask.sides.every((s) => s === 'L' || s === 'R')) out.bad(`${name}: mask.sides must list "L" and/or "R"`, at);
  else {
    if (!pair(mask.uRange) || !pair(mask.vRange)) out.bad(`${name}: mask ranges must be ordered pairs within 0 to 1`, at);
    out.range(`${name} mask feather`, mask.feather, PARAMETER_RANGES.layer.feather, at);
    out.range(`${name} margin fade`, mask.marginFade, PARAMETER_RANGES.layer.marginFade, at);
  }
  const p = layer.params;
  if (!isObject(p)) { out.bad(`${name} needs params`, at); return; }
  const extra = { veins: ['midrib', 'overrides', 'network'], strokes: ['strokes'] }[layer.type] ?? [];
  for (const key of Object.keys(p)) if (!(key in ranges) && !extra.includes(key)) out.note(`${name}: parameter "${key}" is not used`, at);
  if (layer.type === 'strokes') {
    if (!isList(p.strokes)) { out.bad(`${name}: params.strokes must be a list`, at); return; }
    const seen = new Set();
    for (const s of p.strokes) {
      if (typeof s?.id !== 'string' || seen.has(s.id)) out.bad(`${name}: every stroke needs its own string id`, at);
      seen.add(s?.id);
      if (!isAddressList(s?.points) || !s.points.length) { out.bad(`${name}: stroke ${s?.id} needs points [u, v] on the blade`, at); continue; }
      out.range(`${name} stroke ${s.id} radius`, s.radius, ranges.radius, at); out.range(`${name} stroke ${s.id} height`, s.height, ranges.height, at);
    }
    return;
  }
  for (const key of Object.keys(ranges)) if (!['strength', 'extent', 'direction'].includes(key)) out.range(`${name} ${key}`, p[key], ranges[key], at);
  if (layer.type !== 'veins') return;
  if (isNumber(p.count) && !Number.isInteger(p.count)) out.bad(`${name}: count must be a whole number`, at);
  if (typeof p.midrib !== 'boolean') out.bad(`${name}: midrib must be true or false`, at);
  if (!isObject(p.overrides)) { out.bad(`${name}: overrides must be an object`, at); return; }
  const turned = { min: 5, max: 110, units: 'deg' };
  if (p.count > 0 && !p.network) out.range(`${name} branch angle plus direction`, p.angle + layer.direction, turned, at);
  const per = { angle: ranges.angle, width: { ...ranges.width, max: 20 }, height: { min: 0, max: 4.5, units: 'mm' }, curvature: ranges.curvature, extent: ranges.extent, offset: { min: -1, max: 1, units: 'x spacing' } };
  if (p.network !== undefined && p.network !== null && !isObject(p.network)) { out.bad(`${name}: network must be an object with paths`, at); return; }
  for (const [motif, o] of Object.entries(p.overrides)) {
    if (!isObject(o)) { out.bad(`${name}: the override of ${motif} must be an object`, at); continue; }
    const [, side, number] = (motif.startsWith(`${id}:`) && /^(?:midrib|([LR])(\d{2,}))$/.exec(motif.slice(id.length + 1))) || [];
    if (p.network) { if (!isList(p.network.paths) || !p.network.paths.some((q) => q?.id === motif)) out.note(`${name}: the edit of ${motif} has no effect, there is no such path`, at); }
    else if (motif !== `${id}:midrib` && !(side && +number >= 1)) out.bad(`${name}: override of an unknown vein "${motif}"; expected ${id}:midrib, ${id}:L01, ${id}:R01 and so on`, at);
    else if (layer.lock === 'count' && +number > p.count) out.note(`${name}: the edit of ${motif} is kept but has no effect with ${p.count} side veins per half`, at);
    for (const [key, value] of Object.entries(o)) {
      if (per[key]) out.range(`${motif} ${key}`, value, per[key], at);
      else if (key !== 'hidden' && key !== 'reachesMargin') out.note(`${motif}: override "${key}" is not used`, at);
      else if (typeof value !== 'boolean') out.bad(`${motif}: ${key} must be true or false, got ${JSON.stringify(value)}`, at);
    }
  }
  if (p.network) {
    const seen = new Set(), paths = p.network.paths;
    for (const key of ['strength', 'width']) if (p.network[key] !== undefined && !(isNumber(p.network[key]) && p.network[key] >= 0)) out.bad(`${name}: network.${key} must be a number of mm`, at);
    if (!isList(paths)) { out.bad(`${name}: network.paths must be a list`, at); return; }
    for (const q of paths) {
      if (typeof q?.id !== 'string' || seen.has(q.id)) out.bad(`${name}: every path needs its own string id`, at);
      seen.add(q?.id);
      if (!isAddressList(q?.points) || q.points.length < 2) out.bad(`${name}: path ${q?.id} needs at least two points on the blade`, at);
      for (const key of ['width0', 'width1']) out.range(`${q?.id} ${key}`, q?.[key], { min: 0.05, max: 20, units: 'mm' }, at);
      for (const key of ['height0', 'height1']) out.range(`${q?.id} ${key}`, q?.[key], { min: 0, max: 4.5, units: 'mm' }, at);
    }
    for (const q of paths) {
      if (!isObject(q)) continue; // already refused above
      if (q.reachesMargin !== undefined && typeof q.reachesMargin !== 'boolean') out.bad(`${name}: path ${q.id}: reachesMargin must be true or false, got ${JSON.stringify(q.reachesMargin)}`, at);
      if (q.side !== undefined && !['L', 'R', 'M'].includes(q.side)) out.bad(`${name}: path ${q.id}: side must be L, R or M`, at);
      for (const key of ['rise', 'flare', 'flareLength']) if (q[key] !== undefined) out.range(`${q.id} ${key}`, q[key], { min: 0, max: 50, units: key === 'flare' ? '' : 'mm' }, at);
      if (q.fade !== undefined && !(isList(q.fade) && q.fade.length === 2 && q.fade.every((f) => isNumber(f) && f >= 0 && f <= 1))) out.bad(`${name}: path ${q.id}: fade must be two shares between 0 and 1`, at);
    }
    for (const q of paths) if (q?.parent && !seen.has(q.parent)) out.bad(`${name}: path ${q.id} names a missing parent ${q.parent}`, at);
  }
}

function checkFixture(fixture, out) {
  if (fixture?.schema !== 'bss/fixture@1') { out.bad(`Fixture schema must be "bss/fixture@1", got ${JSON.stringify(fixture?.schema)}`); return; }
  if (fixture.kind !== 'blade' && fixture.kind !== 'patch') { out.bad(`Fixture kind must be "blade" or "patch", got ${JSON.stringify(fixture.kind)}`); return; }
  if (typeof fixture.id !== 'string' || !fixture.id) out.bad('Fixture needs a string id');
  if (!isObject(fixture.form)) out.bad('Fixture needs a form');
  if (!isList(fixture.landmarks)) out.bad('Fixture needs a landmarks list');
  else {
    const seen = new Set();
    fixture.landmarks.forEach((l, i) => {
      const label = `Landmark ${isObject(l) && typeof l.id === 'string' ? l.id : i + 1}`, a = l?.address, low = fixture.kind === 'blade' ? -1 : 0;
      if (typeof l?.id !== 'string' || !l.id) out.bad(`${label} needs a string id`); else if (seen.has(l.id)) out.bad(`Two landmarks share the id "${l.id}"`);
      seen.add(l?.id);
      if (!isObject(a) || !isNumber(a.u) || !isNumber(a.v)) out.bad(`${label} needs an address with numbers u and v`);
      else if (a.u < low || a.u > 1 || Math.abs(a.v) > 1) out.bad(`${label} lies off the leaf: u ${a.u} (allowed ${low} to 1), v ${a.v} (allowed -1 to 1)`);
    });
  }
  checkOutline(fixture.outline, fixture.kind, 'Fixture', out);
  checkStem(fixture.stem, fixture.kind, 'A blade fixture', out);
}

function checkStem(stem, kind, label, out) {
  if (kind === 'blade' && !(isNumber(stem?.length) && isNumber(stem?.halfWidth) && stem.length > 0 && stem.halfWidth > 0)) out.bad(`${label} needs a stem with positive length and halfWidth`);
}

function checkReference(ref, fixture, out) {
  if (!isObject(ref)) { out.bad('Reference must be an object with a form and an outline'); return; }
  const kind = ref.kind ?? fixture.kind;
  if (kind !== 'blade' && kind !== 'patch') { out.bad(`Reference kind must be "blade" or "patch", got ${JSON.stringify(kind)}`); return; }
  if (!isObject(ref.form)) out.bad('Reference needs a form'); else checkForm(ref.form, kind, 'Reference form', out);
  checkOutline(ref.outline, kind, 'Reference', out);
  if (ref.stem !== undefined && ref.stem !== null || !fixture.stem) checkStem(ref.stem, kind, 'The reference', out);
  if (ref.warp !== undefined && ref.warp !== null) { const why = warpProblem(ref.warp); if (why) out.bad(`Reference warp: ${why}`); }
}

function checkLayers(layers, out) {
  const ids = new Set();
  Array.from(layers).forEach((layer, i) => {
    checkLayer(layer, i, out);
    if (layer?.id !== undefined && ids.has(layer.id)) out.bad(`Two layers share the id "${layer.id}"`);
    ids.add(layer?.id);
  });
}

/** Diagnostics of everything a transfer reads: the recipe and both leaves. */
export function checkTransfer(recipe, source, target) {
  const out = new Report();
  checkFixture(source, out); checkFixture(target, out);
  for (const f of [source, target]) if (!out.refused) checkForm(f.form, f.kind, `Form of ${f.id}`, out);
  if (recipe?.schema !== 'bss/recipe@1') out.bad(`Expected a bss/recipe@1 with a reference, got ${JSON.stringify(recipe?.schema)}`);
  else if (!isList(recipe.layers)) out.bad('Recipe needs a layers list (it may be empty)');
  if (out.refused) return out.diagnostics;
  checkReference(recipe.reference, source, out); checkLayers(recipe.layers, out);
  return out.refused ? out.diagnostics : [];
}

function checkOutline(outline, kind, label, out) {
  if (kind === 'patch' && !outline) return;
  for (const side of ['left', 'right']) for (const key of ['width', 'sweep']) {
    const t = outline?.[side]?.[key];
    if (!isList(t) || t.length < 2 || !t.every((k) => isList(k) && isNumber(k[0]) && isNumber(k[1])) || t.some((k, i) => i && !(k[0] > t[i - 1][0])) || t[0][0] !== 0 || t[t.length - 1][0] !== 1) {
      out.bad(`${label} outline.${side}.${key} must be [u, value] knots with u rising from 0 to 1`); continue;
    }
    if (kind !== 'blade') continue;
    if (t[0][1] !== 0 || t[t.length - 1][1] !== 0) out.bad(`${label} outline.${side}.${key} must be 0 at the base and at the tip`);
    if (key === 'width' && t.some((k, i) => k[1] < 0 || k[1] > 1 || (i > 0 && i < t.length - 1 && k[1] === 0))) out.bad(`${label} outline.${side}.width must stay within (0, 1] between base and tip`);
  }
}

function checkForm(form, kind, label, out) {
  const ranges = kind === 'patch' ? PARAMETER_RANGES.patch : PARAMETER_RANGES.form;
  for (const key of Object.keys(form)) if (!(key in ranges)) out.bad(`${label}: unknown form parameter "${key}"`);
  for (const key of Object.keys(ranges)) if (form[key] !== undefined || key !== 'bendDirection') out.range(`${label} ${ranges[key].label.toLowerCase()} (${key})`, form[key], ranges[key]);
}

/** @returns {{ok:boolean, diagnostics:object[]}} */
export function validateRequest(request, fixture) {
  const out = new Report();
  checkFixture(fixture, out);
  if (request?.schema !== 'bss/request@1') out.bad(`Request schema must be "bss/request@1", got ${JSON.stringify(request?.schema)}`);
  if (request && !isList(request.layers)) out.bad('Request needs a layers list (it may be empty)');
  if (out.refused) return { ok: false, diagnostics: out.diagnostics };
  checkForm({ ...fixture.form, ...request.form }, fixture.kind, 'Form', out);
  if (request.reference !== undefined && request.reference !== null) {
    checkReference(request.reference, fixture, out);
    const { target } = request.reference;
    if (target !== undefined && target !== fixture.id) out.diagnostics.push(otherLeaf(target, fixture.id));
  }
  const sampling = { ...fixture.sampling, ...request.sampling };
  for (const [key, value] of Object.entries(sampling)) {
    if (key === 'refine') { if (typeof value !== 'boolean') out.bad('sampling.refine must be true or false'); }
    else if (PARAMETER_RANGES.sampling[key]) out.range(`Sampling ${key}`, value, PARAMETER_RANGES.sampling[key]);
    else out.note(`Sampling option "${key}" is not used`);
  }
  checkLayers(request.layers, out);
  return { ok: !out.refused, diagnostics: out.diagnostics };
}

/** Layers live in the addresses of one leaf; on another leaf they mean something else. */
export const otherLeaf = (from, to) => ({
  code: 'CORRESPONDENCE_REQUIRED', severity: 'error', layers: [], witness: { fixtures: [from ?? null, to] },
  message: `These layers were made on ${from ? `the leaf "${from}"` : 'a leaf that the file does not name'} and cannot be placed on "${to}" as they are. State which landmarks match and transfer them.`,
});

/** Fills defaults: complete form, sampling, checks and a self-contained reference. */
export function resolveRequest(request, fixture) {
  const form = { ...fixture.form, ...request.form };
  const ref = request.reference;
  const reference = {
    kind: ref?.kind ?? fixture.kind, form: ref ? ref.form : fixture.form,
    outline: ref ? ref.outline : fixture.outline, stem: ref ? ref.stem ?? fixture.stem : fixture.stem, warp: ref?.warp ?? null,
  };
  return {
    form, reference, layers: request.layers, checks: { selfIntersection: true, ...request.checks },
    sampling: { spacing: 1.1, refine: true, maxVertices: 120000, scale: 1, samplesAcross: 6.5, ...fixture.sampling, ...request.sampling },
    map: new RestMap(form, fixture.outline, fixture.stem, fixture.kind),
  };
}
