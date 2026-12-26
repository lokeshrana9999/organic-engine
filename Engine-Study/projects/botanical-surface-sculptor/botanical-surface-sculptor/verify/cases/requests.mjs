// Out-of-range requests, sweeps, paired extremes, seeded mixed requests, snapshots, freezing, use without a DOM.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { core, exported, req, layer, codes, errors, brief, meshProblems, statusProblems, random } from '../lib/driver.mjs';
import { compare, hash, landmarkDrift, locateLandmarks, makeLocator, atLocation, flippedTriangles, invertedInPlane } from '../lib/mesh.mjs';
import { sub, len } from '../lib/vec.mjs';

const leaf = () => structuredClone(core.defaultFixture());

/** Every primary scalar: where it sits in a request and its declared range. Brief ranges are written out here; the rest are read from PARAMETER_RANGES. */
const BRIEF = { count: [0, 18], angle: [15, 75], strength: [0, 1.5], spacingVariation: [0, 1] };
const FORM = ['length', 'widthLeft', 'widthRight', 'fullnessLeft', 'fullnessRight', 'cupping', 'tipCurl', 'waviness', 'arch', 'bend'];
const VEIN = ['count', 'angle', 'strength', 'width', 'spacingVariation'];
export const SCALARS = [...FORM, ...VEIN];

function findRange(name) {
  const R = core.PARAMETER_RANGES, look = [R?.form?.[name], R?.veins?.[name], R?.params?.veins?.[name], R?.layer?.[name], R?.layers?.veins?.[name], R?.layers?.[name], R?.[name], R?.[`veins.${name}`], R?.[`form.${name}`]].find((x) => x !== undefined);
  if (!look) return null;
  const a = Array.isArray(look) ? look : [look.min, look.max];
  return a.every(Number.isFinite) ? a.slice(0, 2) : null;
}
const rangeOf = (name) => BRIEF[name] ?? (name.startsWith('fullness') ? [-1, 1] : findRange(name));

/** A leaf with veins, with the named scalars set. */
function withScalars(values, sampling) {
  const form = {}, l = layer('veins', 'veins');
  for (const [k, v] of Object.entries(values)) if (FORM.includes(k)) form[k] = v; else if (k === 'strength') l.strength = v; else l.params[k] = v;
  return req([l], form, sampling ? { sampling } : {});
}

/** The paired extremes use half the linear sampling to stay within minutes; blocked ones are built again at the fixture's own. */
const COARSE = (fx) => ({ ...fx.sampling, scale: 0.5 });

function sweep(name) {
  return (r) => {
    const fx = leaf(), R = rangeOf(name), where = { fixture: fx.id, parameters: { scalar: name, range: R, steps: 101, sampling: 'fixture', connectivity: 'frozen from the first step' } };
    if (!R) { r.unresolved({ id: 'range', name: 'no declared range found for this scalar', ...where }); return; }
    const whole = name === 'count', value = (i) => { const v = R[0] + ((R[1] - R[0]) * i) / 100; return whole ? Math.round(v) : v; };
    const start = core.build(withScalars({}), fx), marks = locateLandmarks(start.mesh, start.landmarks), triangles = hash(start.mesh.indices);
    let prev = start;
    const step = (v) => { const x = core.build(withScalars({ [name]: v }), fx, { previous: prev, freeze: true }); if (x.mesh) prev = x; return x; };
    const fwd = [], bad = [], moved = [], topo = [], notok = [], jumps = [], unverified = {};
    let last = null, most = { drift: 0, off: 0 };
    for (let i = 0; i <= 100; i++) {
      const x = step(value(i)), m = x.mesh ?? x.rejected;
      const s = statusProblems(x); if (s.length) bad.push([value(i), s]);
      if (!x.ok) notok.push([value(i), x.status, codes(x)]);
      if (x.status === 'unverified') for (const c of codes(x)) unverified[c] = (unverified[c] || 0) + 1;
      if (x.mesh) for (const d of landmarkDrift(marks, x.mesh, x.landmarks)) { most = { drift: Math.max(most.drift, d.drift), off: Math.max(most.off, d.off) }; if (!(d.drift <= 0.1 && d.off <= 0.1)) moved.push([value(i), d.id, d.drift, d.off]); }
      if (x.mesh && (x.mesh.topologyId !== start.mesh.topologyId || hash(x.mesh.indices) !== triangles)) topo.push(value(i));
      fwd.push({ status: x.status, hash: m ? hash(m.positions) : null });
      if (m) { if (last && !(whole && value(i) !== value(i - 1))) jumps.push({ i, max: compare(m.positions, last).max }); last = m.positions; } else last = null;
    }
    // Full mesh check, crossing triangles included, at both ends and the middle of the range.
    const unsound = [];
    for (const i of [0, 50, 100]) { const x = core.build(withScalars({ [name]: value(i) }), fx, { previous: start, freeze: true }); if (x.mesh) { const p = meshProblems(x.mesh); if (p.length) unsound.push([value(i), p]); } }
    r.equal({ id: 'sound', name: 'accepted meshes at the ends and the middle are sound, no crossing triangles', expected: [], observed: unsound, ...where });
    const differ = [];
    for (let i = 100; i >= 0; i--) { const x = step(value(i)), m = x.mesh ?? x.rejected; if (x.status !== fwd[i].status || (m ? hash(m.positions) : null) !== fwd[i].hash) differ.push(value(i)); }
    r.equal({ id: 'forward-back', name: '101 values forward then back give the same statuses and bit-identical positions', expected: 0, observed: differ.length, units: 'values', ...where, witness: differ.slice(0, 5) });
    r.equal({ id: 'status', name: 'status, ok, mesh and diagnostics are consistent at every value', expected: 0, observed: bad.length, units: 'values', ...where, witness: bad.slice(0, 3) });
    r.add({ id: 'blocked', name: 'values inside the declared range that are blocked, each with an error that names its cause', kind: 'sampled observation', expected: 'none, or each explained', observed: { blocked: notok.length, from: notok[0]?.[0] ?? null, to: notok.at(-1)?.[0] ?? null, codes: [...new Set(notok.flatMap((n) => n[2]))], unverified }, units: 'values', pass: notok.every((n) => n[2].some((c) => ['FOLDED', 'SELF_INTERSECTION'].includes(c))), ...where, witness: notok.slice(0, 3) });
    r.add({ id: 'landmarks', name: 'every landmark, found on the triangles from its position, stays at its place on the leaf at every value', kind: 'sampled observation', expected: 'moved and off the surface by <= 0.1', observed: most, units: 'mm', tolerance: 0.1, pass: moved.length === 0 && start.landmarks.length === 10, ...where, witness: moved.slice(0, 5) });
    r.equal({ id: 'connectivity', name: 'connectivity stays frozen', expected: 0, observed: topo.length, units: 'values', ...where, witness: topo.slice(0, 5) });
    if (whole) { r.skip({ id: 'continuity', name: 'continuity between steps: the scalar is a whole number, so its steps are jumps by design', ...where }); return; }
    // Continuity: split the interval with the largest movement into eight. A continuous path splits its movement up, a jump does not.
    if (!jumps.length) { r.unresolved({ id: 'continuity', name: 'no two neighbouring values gave meshes', ...where }); return; }
    jumps.sort((a, b) => b.max - a.max);
    const j = jumps[0], lo = value(j.i - 1), hi = value(j.i), at = (v) => { const x = step(v); return (x.mesh ?? x.rejected)?.positions; };
    let p = at(lo), biggest = 0, where2 = null; for (let k = 1; k <= 8; k++) { const q = at(lo + ((hi - lo) * k) / 8); if (p && q) { const d = compare(p, q).max; if (d > biggest) { biggest = d; where2 = lo + ((hi - lo) * k) / 8; } } p = q; }
    r.add({ id: 'continuity', name: 'no jump: in the busiest interval, eighth steps move the surface by less than half of the full step', kind: 'sampled observation', expected: '< 0.5', observed: j.max ? biggest / j.max : 0, units: 'ratio', pass: !j.max || biggest < 0.5 * j.max, ...where, witness: { interval: [lo, hi], fullStep: j.max, largestEighth: biggest, near: where2 }, note: 'an observation at sampled values, not a proof of continuity' });
  };
}

export const groups = {
  'out-of-range'(r) {
    const fx = leaf();
    const over = (R, d) => [R[0] - d, R[1] + d];
    for (const name of SCALARS) {
      const R = rangeOf(name); if (!R) { r.unresolved({ id: name, name: 'no declared range found for this scalar', fixture: fx.id }); continue; }
      const d = findRange(name);
      if (BRIEF[name]) r.equal({ id: `${name}-declared`, name: 'declared range is the one in the brief', expected: BRIEF[name], observed: d, fixture: fx.id });
      for (const v of over(R, name === 'count' ? 1 : (R[1] - R[0]) * 1e-6)) {
        const x = core.build(withScalars({ [name]: v }), fx), g = x.diagnostics.find((q) => q.code === 'OUT_OF_RANGE');
        r.equal({ id: `${name}-${v < R[0] ? 'below' : 'above'}`, name: 'just outside the range is refused, not clamped', expected: ['infeasible', null, v], observed: [x.status, x.mesh && 'mesh', g?.observed ?? null], fixture: fx.id, parameters: { [name]: v, range: R }, witness: g?.message ?? codes(x) });
      }
      for (const v of R) { const x = core.build(withScalars({ [name]: v }), fx); r.add({ id: `${name}-edge-${v}`, name: 'the end of the range itself is accepted', kind: 'exact', expected: 'no OUT_OF_RANGE', observed: brief(x), pass: !codes(x).includes('OUT_OF_RANGE'), fixture: fx.id, parameters: { [name]: v } }); }
    }
    for (const [id, q] of Object.entries({ nan: withScalars({ tipCurl: NaN }), infinity: withScalars({ length: Infinity }), text: withScalars({ angle: '40' }), fraction: withScalars({ count: 6.5 }), schema: { ...withScalars({}), schema: 'bss/request@99' }, 'layer-type': req([{ ...layer('veins', 'x'), type: 'spines' }]), 'extent': req([layer('veins', 'x', { extent: 1.2 })]) })) {
      let x, threw = null; try { x = core.build(q, fx); } catch (e) { threw = String(e); }
      r.add({ id: `bad-${id}`, name: 'a malformed request is refused with a diagnostic', kind: 'exact', expected: 'not ok, no mesh, an error', observed: threw ?? brief(x), pass: !threw && !x.ok && !x.mesh && errors(x).length > 0, fixture: fx.id, parameters: { case: id } });
    }
  },

  'achieved'(r) {
    // Requested and achieved values, the achieved ones checked against the exported triangles where they can be measured.
    const fx = leaf(), form = { length: 120, widthLeft: 18, widthRight: 31, cupping: 0, tipCurl: 0, waviness: 0, arch: 0, bend: 0 }, e = exported(req([], form), fx), where = { fixture: fx.id, parameters: form };
    if (!e.mesh) { r.equal({ id: 'builds', name: 'asymmetric flat leaf builds', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) }); return; }
    const m = e.mesh; let y0 = 0, y1 = 0, x1 = 0; for (let i = 0; i < m.positions.length / 3; i++) if (m.addresses[2 * i] >= 0) { y0 = Math.min(y0, m.positions[3 * i + 1]); y1 = Math.max(y1, m.positions[3 * i + 1]); x1 = Math.max(x1, m.positions[3 * i]); }
    for (const [k, v] of [['length', x1], ['widthLeft', y1], ['widthRight', -y0]]) {
      r.relative({ id: `measured-${k}`, name: `${k} read from the triangles`, expected: form[k], observed: v, tol: 0.002, units: 'mm', ...where });
      const q = e.snap.metrics[k];
      r.add({ id: `metric-${k}`, name: `the reported achieved ${k} is the measured one, with units`, kind: 'sampled observation', expected: v, observed: q ?? null, tolerance: '0.2% relative', units: 'mm', pass: !!q && q.requested === form[k] && Math.abs(q.achieved / v - 1) < 0.002 && q.units === 'mm', ...where });
    }
  },

  ...Object.fromEntries(SCALARS.map((n) => [`sweep-${n}`, sweep(n)])),

  'verdict'(r, { part = 0, parts = 1 } = {}) {
    // "Infeasible" is a statement about the request. The same request must get the same verdict on a fresh mesh, a coarser one and a frozen one.
    const fx = leaf(), start = core.build(withScalars({}), fx);
    SCALARS.forEach((name, i) => {
      if (i % parts !== part) return;
      const R = rangeOf(name), where = { fixture: fx.id, parameters: { scalar: name, range: R, at: [0, 0.1, 0.25, 0.75, 0.9, 1] } }; if (!R) { r.unresolved({ id: name, name: 'no declared range', ...where }); return; }
      const split = [];
      for (const t of where.parameters.at) {
        const v = R[0] + (R[1] - R[0]) * t, x = name === 'count' ? Math.round(v) : v, q = withScalars({ [name]: x });
        const all = { fresh: core.build(q, fx), coarse: core.build(withScalars({ [name]: x }, COARSE(fx)), fx), frozen: core.build(q, fx, { previous: start, freeze: true }) };
        if (new Set(Object.values(all).map((y) => y.ok)).size > 1) { const b = Object.values(all).find((y) => !y.ok), m = b.rejected; split.push({ [name]: x, ...Object.fromEntries(Object.entries(all).map(([k, y]) => [k, y.status])), says: errors(b)[0]?.message, layoutTrianglesInverted: m ? invertedInPlane(m.rest, m.indices).slice(0, 4) : null, address: m && errors(b)[0]?.witness?.vertices?.slice(0, 3).map((k) => [m.addresses[2 * k], m.addresses[2 * k + 1]]) }); }
      }
      r.equal({ id: name, name: `"${name}": accepted or blocked does not depend on the mesh used`, expected: [], observed: split.map((s) => s[name]), units: 'values that differ', ...where, witness: split.slice(0, 3) });
    });
  },

  'pairs'(r, { part = 0, parts = 1 } = {}) {
    const fx = leaf(), list = SCALARS.filter((n) => rangeOf(n)), sampling = COARSE(fx);
    let built = 0; const bad = [], blocked = [], unsound = [], silent = [], split = []; let k = 0;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) for (const a of [0, 1]) for (const b of [0, 1]) {
      if (k++ % parts !== part) continue;
      const v = { [list[i]]: rangeOf(list[i])[a], [list[j]]: rangeOf(list[j])[b] }, x = core.build(withScalars(v, sampling), fx); built++;
      const s = statusProblems(x); if (s.length) bad.push([v, s]);
      if (!x.ok) { blocked.push([v, codes(x)]); const m = x.rejected; const y = core.build(withScalars(v), fx); if (y.ok) split.push([v, { half: x.status, full: y.status, says: errors(x)[0].message, layoutTrianglesInverted: m ? invertedInPlane(m.rest, m.indices).slice(0, 4) : null }]); else if (m && codes(x).includes('FOLDED') && !flippedTriangles(m.positions, m.basePositions, m.indices).bad.length) silent.push(v); } else { const p = meshProblems(x.mesh, { cross: false }); if (p.length) unsound.push([v, p]); }
    }
    const where = { fixture: fx.id, parameters: { scalars: list, corners: 'min/max of each pair', sampling, part, parts, combinations: built } };
    r.equal({ id: `status-${part}`, name: 'status rules hold at every paired extreme', expected: 0, observed: bad.length, units: `of ${built}`, ...where, witness: bad.slice(0, 3) });
    r.equal({ id: `sound-${part}`, name: 'every accepted pair gives a sound mesh (topology, area, orientation)', expected: 0, observed: unsound.length, units: `of ${built}`, ...where, witness: unsound.slice(0, 3) });
    r.add({ id: `blocked-${part}`, name: 'blocked pairs all state a fold or a self-intersection', kind: 'sampled observation', expected: 'each explained', observed: { blocked: blocked.length, codes: [...new Set(blocked.flatMap((b) => b[1]))] }, units: `of ${built}`, pass: blocked.every((b) => b[1].some((c) => ['FOLDED', 'SELF_INTERSECTION'].includes(c))), ...where, witness: blocked.slice(0, 12) });
    r.equal({ id: `verdict-${part}`, name: 'a pair blocked at half sampling is blocked at the fixture sampling too', expected: 0, observed: split.length, units: `of ${built}`, ...where, witness: split.slice(0, 6) });
    if (silent.length) r.unresolved({ id: `focal-${part}`, name: 'blocked as FOLDED where no exported triangle is turned: only the focal-distance rule can explain it', observed: silent.length, ...where, witness: silent.slice(0, 6) });
  },

  'random'(r, { part = 0, parts = 1 } = {}) {
    const fx = leaf(), seed = 20240611, N = 64, tally = {}; let n = 0; const bad = [], unsound = [], missed = [], snap = [];
    for (let k = 0; k < N; k++) {
      if (k % parts !== part) continue;
      const rnd = random(seed + k), pick = (R) => R[0] + (R[1] - R[0]) * rnd(), mid = (R, f = 0.7) => { const c = (R[0] + R[1]) / 2, h = ((R[1] - R[0]) / 2) * f; return c - h + 2 * h * rnd(); };
      const form = {}; for (const s of FORM) if (rnd() < 0.6 && rangeOf(s)) form[s] = mid(rangeOf(s));
      const layers = [];
      if (rnd() < 0.85) layers.push(layer('veins', 'veins', { strength: pick([0, 1.5]), seed: 1 + Math.floor(rnd() * 99), params: { count: Math.floor(pick([0, 18.99])), angle: pick([15, 75]), spacingVariation: rnd() } }));
      if (rnd() < 0.6) layers.push(layer('undulation', 'broad', { strength: pick([0, 1.2]), direction: pick([-90, 90]), seed: 1 + Math.floor(rnd() * 99), blend: ['add', 'max', 'replace'][Math.floor(rnd() * 3)], params: { wavelength: pick([10, 40]) } }));
      if (rnd() < 0.4) layers.push(layer('grain', 'grain', { strength: pick([0, 0.08]), carrier: rnd() < 0.5 ? 'geometry' : 'shading', seed: 1 + Math.floor(rnd() * 99) }));
      if (rnd() < 0.6) layers.push(layer('strokes', 'paint', { strength: 1, mask: { sides: rnd() < 0.5 ? ['L'] : ['L', 'R'] }, params: { strokes: [0, 1].map((i) => ({ id: `paint:${i}`, points: [[pick([0.1, 0.9]), pick([-0.9, 0.9])], [pick([0.1, 0.9]), pick([-0.9, 0.9])]], radius: pick([1.5, 6]), height: pick([-1, 1]) })) } }));
      for (let i = layers.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [layers[i], layers[j]] = [layers[j], layers[i]]; }
      const q = req(layers, form), x = exported(q, fx); n++;
      tally[x.status] = (tally[x.status] || 0) + 1;
      const s = statusProblems(x.result); if (s.length) bad.push([seed + k, s]);
      if (x.mesh) { const p = meshProblems(x.mesh); if (p.length) unsound.push([seed + k, p]); if (!compare(x.mesh.positions, x.result.mesh.positions).same) snap.push(seed + k); }
      else if (!codes(x.result).some((c) => ['FOLDED', 'SELF_INTERSECTION'].includes(c))) missed.push([seed + k, codes(x.result), errors(x.result)[0]?.message]);
    }
    const where = { fixture: fx.id, parameters: { firstSeed: seed, requests: n, part, parts } };
    r.equal({ id: `status-${part}`, name: 'status rules hold for seeded mixed requests', expected: 0, observed: bad.length, units: `of ${n}`, ...where, witness: bad.slice(0, 3) });
    r.equal({ id: `sound-${part}`, name: 'every accepted mixed request gives a sound mesh, no crossing triangles', expected: 0, observed: unsound.length, units: `of ${n}`, ...where, witness: unsound.slice(0, 4) });
    r.equal({ id: `explained-${part}`, name: 'every blocked one is blocked by a fold or a crossing', expected: 0, observed: missed.length, units: `of ${n}`, ...where, witness: missed.slice(0, 4) });
    r.equal({ id: `export-${part}`, name: 'JSON carries positions exactly', expected: 0, observed: snap.length, units: `of ${n}`, ...where, witness: snap });
    r.add({ id: `tally-${part}`, name: 'outcomes', kind: 'sampled observation', expected: 'some accepted', observed: tally, pass: (tally.valid || 0) + (tally.unverified || 0) > 0, ...where });
  },

  'snapshot'(r) {
    const fx = leaf(), e = exported(core.defaultRequest(), fx), s = JSON.parse(e.json), where = { fixture: fx.id, parameters: { request: 'defaultRequest()' } };
    r.equal({ id: 'schema', name: 'versioned, with units and handedness', expected: ['bss/snapshot@1', 'mm', 'right'], observed: [s.schema, s.units ?? s.mesh?.units, s.handedness ?? s.mesh?.handedness], ...where });
    const m = e.mesh, src = e.result.mesh, arrays = Object.keys(src).filter((k) => ArrayBuffer.isView(src[k]));
    const need = ['positions', 'basePositions', 'indices', 'materialIds', 'addresses', 'rest', 'parentage'];
    r.equal({ id: 'types', name: 'Float64 positions and Uint32 triangles are declared', expected: ['Float64Array', 'Uint32Array', 'Uint32Array'], observed: [m.positions?.constructor.name, m.indices?.constructor.name, m.materialIds?.constructor.name], ...where });
    r.equal({ id: 'complete', name: 'required arrays are present', expected: [], observed: need.filter((k) => !m[k]), ...where });
    r.equal({ id: 'exact', name: 'every typed array survives the JSON text bit for bit', expected: [], observed: arrays.filter((k) => !m[k] || !compare(m[k], src[k]).same), ...where, witness: arrays });
    const back = core.loadSnapshot(JSON.parse(e.json)), bm = back.mesh ?? back;
    r.equal({ id: 'loader', name: 'the loader restores the same typed arrays', expected: [], observed: arrays.filter((k) => !bm[k] || bm[k].constructor !== src[k].constructor || !compare(bm[k], src[k]).same), ...where });
    r.equal({ id: 'again', name: 'the stored request and fixture rebuild the same mesh', expected: true, observed: compare(core.build(s.request, s.fixture).mesh.positions, src.positions).same, ...where });
    const find = makeLocator(m.addresses, m.indices); let worst = 0, w = null;
    for (const l of e.snap.landmarks) { const f = find(l.address.u, l.address.v, 1e-6); if (!f) { r.unresolved({ id: `landmark-${l.id}`, name: 'landmark address not inside any exported triangle', ...where, witness: l.address }); continue; } const d = len(sub(atLocation(m.positions, f), [...l.position])); if (d >= worst) { worst = d; w = l.id; } const back2 = core.locate(src, f.triangle, f.weights); if (Math.hypot(back2.u - l.address.u, back2.v - l.address.v) > 1e-9) r.add({ id: `locate-${l.id}`, name: 'locate() returns the address found here', kind: 'exact', expected: l.address, observed: back2, pass: false, ...where }); }
    r.within({ id: 'landmarks', name: 'landmark positions agree with the exported triangles', expected: 0, observed: worst, tol: 0.1, units: 'mm', ...where, witness: w });
    const broken = { 'wrong-version': (q) => { q.schema = 'bss/snapshot@2'; }, 'bad-index': (q) => { q.mesh.indices.data[0] = 1e9; }, 'short-array': (q) => { q.mesh.positions.data.pop(); }, 'null-number': (q) => { q.mesh.positions.data[4] = null; } };
    for (const [id, f] of Object.entries(broken)) { const q = JSON.parse(e.json); f(q); let out; try { const y = core.loadSnapshot(q); out = y?.ok === false || y?.status === 'infeasible' || y?.status === 'numerical-failure' ? 'refused' : 'accepted'; } catch { out = 'refused'; } r.equal({ id: `refuses-${id}`, name: 'the loader refuses a damaged snapshot', expected: 'refused', observed: out, ...where }); }
    const recipe = core.toRecipe(core.defaultRequest(), fx), text = JSON.stringify(recipe);
    r.equal({ id: 'recipe', name: 'the recipe holds layers and reference but no mesh', expected: ['bss/recipe@1', true, true, false], observed: [recipe.schema, Array.isArray(recipe.layers), !!recipe.reference, /positions|indices/.test(text)], ...where });
    const again = core.build(core.applyRecipe(req([]), JSON.parse(text)), fx);
    r.equal({ id: 'recipe-apply', name: 'applying the recipe to a plain leaf gives the same surface', expected: true, observed: !!again.mesh && compare(again.mesh.positions, src.positions).same, ...where });
    const obj = core.toOBJ(src), v = obj.split('\n').filter((l) => l.startsWith('v ')).map((l) => l.split(/\s+/).slice(1, 4).map(Number)), f = obj.split('\n').filter((l) => l.startsWith('f ')).length;
    let d = 0; for (let i = 0; i < v.length; i++) for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(v[i][k] - src.positions[3 * i + k]));
    r.equal({ id: 'obj-counts', name: 'OBJ holds every vertex and triangle', expected: [src.positions.length / 3, src.indices.length / 3], observed: [v.length, f], ...where });
    r.within({ id: 'obj-positions', name: 'OBJ carries the displaced geometry', expected: 0, observed: d, tol: 1e-5, units: 'mm', ...where });
    const bad = core.build(withScalars({ angle: 80 }), fx); let t; try { t = JSON.parse(JSON.stringify(core.toSnapshot(bad, withScalars({ angle: 80 }), fx))).status; } catch (x) { t = String(x); }
    r.equal({ id: 'negative', name: 'a blocked result can be saved with its status', expected: 'infeasible', observed: t, ...where });
  },

  'freeze'(r) {
    const fx = leaf(), a = core.build(withScalars({}), fx), b = core.build(withScalars({ tipCurl: 90, widthRight: 30 }), fx, { previous: a, freeze: true }), where = { fixture: fx.id, parameters: { edit: { tipCurl: 90, widthRight: 30 } } };
    r.equal({ id: 'frozen', name: 'a frozen edit keeps connectivity and IDs', expected: [true, true, true], observed: [b.mesh?.topologyId === a.mesh.topologyId, !!b.mesh && compare(b.mesh.indices, a.mesh.indices).same, !!b.mesh && JSON.stringify([...b.mesh.anchorIds]) === JSON.stringify([...a.mesh.anchorIds])], ...where });
    r.add({ id: 'moved', name: 'while the surface moves', kind: 'sampled observation', expected: '> 5', observed: b.mesh ? compare(a.mesh.positions, b.mesh.positions).max : null, units: 'mm', pass: !!b.mesh && compare(a.mesh.positions, b.mesh.positions).max > 5, ...where });
    const c = core.build(withScalars({ count: 9 }), fx, { previous: a }), A = new Map([...a.mesh.anchorIds].map((id, i) => [String(id), i])), ids = [...c.mesh.anchorIds].map(String), kept = ids.filter((x) => A.has(x)).length, w2 = { fixture: fx.id, parameters: { edit: { count: 9 }, freeze: false } };
    const vtx = c.rebinds?.vertices ?? c.rebinds;
    const num = (x) => (Array.isArray(x) ? x.length : x);
    r.add({ id: 'rebinds', name: 'new connectivity reports added, removed and kept vertices, recounted here from the IDs', kind: 'exact', expected: { added: ids.length - kept, removed: A.size - kept, kept }, observed: vtx ? { added: num(vtx.added), removed: num(vtx.removed), kept: num(vtx.kept) } : c.rebinds ?? null, pass: !!vtx && num(vtx.added) === ids.length - kept && num(vtx.removed) === A.size - kept && num(vtx.kept) === kept, ...w2 });
    const bad = []; let far = 0; ids.forEach((x, i) => { const j = A.get(x); if (j === undefined) return; const d = Math.hypot(c.mesh.addresses[2 * i] - a.mesh.addresses[2 * j], c.mesh.addresses[2 * i + 1] - a.mesh.addresses[2 * j + 1]); if (d) bad.push(x); far = Math.max(far, d); });
    r.equal({ id: 'kept-address', name: 'a kept vertex ID means the same address', expected: 0, observed: bad.length, units: 'IDs', ...w2, witness: { ids: bad.slice(0, 5), largestDifference: far } });
    r.equal({ id: 'motif-ids', name: 'motif IDs shared by both networks are reported as kept', expected: true, observed: (() => { const p = new Set(a.networks.veins.paths.map((x) => x.id)), s = c.networks.veins.paths.map((x) => x.id).filter((x) => p.has(x)); const t = JSON.stringify(c.rebinds?.motifs ?? null); return s.length > 0 && s.every((x) => t.includes(`"${x}"`)); })(), ...w2, witness: c.rebinds?.motifs ?? null });
    const x = core.build(withScalars({}), fx), y = core.build(withScalars({}), fx);
    r.equal({ id: 'repeat', name: 'the same request twice gives the same bits', expected: [true, true], observed: [compare(x.mesh.positions, y.mesh.positions).same, x.mesh.topologyId === y.mesh.topologyId], fixture: fx.id });
    const own = spawnSync(process.execPath, ['--input-type=module', '-e', `import { core, req, layer } from ${JSON.stringify(new URL('../lib/driver.mjs', import.meta.url).href)}; import { hash } from ${JSON.stringify(new URL('../lib/mesh.mjs', import.meta.url).href)}; console.log(hash(core.build(req([layer('veins', 'veins')]), core.defaultFixture()).mesh.positions));`], { encoding: 'utf8' });
    r.equal({ id: 'other-process', name: 'a new process gives the same bits, so equal results here are not an echo of something remembered', expected: hash(x.mesh.positions), observed: own.stdout.trim() || own.stderr.slice(0, 300), fixture: fx.id });
    const q = withScalars({ tipCurl: 60 }), before = JSON.stringify([q, fx]); core.build(q, fx);
    r.equal({ id: 'pure', name: 'build does not change its inputs', expected: true, observed: JSON.stringify([q, fx]) === before, fixture: fx.id });
  },

  'no-dom'(r) {
    const root = fileURLToPath(new URL('../../', import.meta.url)), code = `
      for (const k of ['window','document','navigator','self','HTMLElement','requestAnimationFrame','localStorage']) Object.defineProperty(globalThis, k, { configurable: true, get() { throw new Error('touched ' + k); } });
      const c = await import(${JSON.stringify(new URL('../../src/core/index.js', import.meta.url).href)});
      const r = c.build(c.defaultRequest(), c.defaultFixture()); JSON.stringify(c.toSnapshot(r, c.defaultRequest(), c.defaultFixture())); console.log(r.status);`;
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8' });
    r.equal({ id: 'runs', name: 'the core imports, builds and exports with every DOM global set to throw', expected: 'valid', observed: p.status === 0 ? p.stdout.trim() : p.stderr.trim().split('\n').slice(0, 6).join(' | '), parameters: { request: 'defaultRequest()' } });
    const dir = `${root}src/core`, foreign = [];
    if (existsSync(dir)) for (const f of readdirSync(dir, { recursive: true })) if (/\.m?js$/.test(f)) for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) if (!m[1].startsWith('./') && !(m[1].startsWith('../') && !/editor|vendor|node_modules/.test(m[1]))) foreign.push([f, m[1]]);
    r.equal({ id: 'imports', name: 'core files import only each other', expected: [], observed: foreign });
  },
};
