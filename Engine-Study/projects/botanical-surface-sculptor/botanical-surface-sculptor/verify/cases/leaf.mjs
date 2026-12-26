// The full leaf: base form, branches, painting one half, review cases 2 and 3, muting, stack order, locks.
import { core, exported, base, req, network, layer, codes, brief, meshProblems, FLAT, NONE } from '../lib/driver.mjs';
import { measureCut, slice, longest, polylineLength, heightOver, peakAndWidth } from '../lib/section.mjs';
import { compare, landmarkDrift, locateLandmarks, makeLocator, atLocation, measuredHeights, topology, triNormal } from '../lib/mesh.mjs';
import { at, unit, sub, len, dot, angleBetween } from '../lib/vec.mjs';

const HALF = 0.541196;
const leaf = () => structuredClone(core.defaultFixture());
const veins = (over = {}) => layer('veins', 'veins', over);
const paths = (r, id = 'veins') => r.networks[id].paths;
const side = (p) => p.points.at(-1)[1];
const max = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** 3D turning along the midrib of the base, in degrees, and its length. */
function midrib(mesh) {
  const ids = [];
  for (let i = 0; i < mesh.addresses.length / 2; i++) if (mesh.addresses[2 * i + 1] === 0 && mesh.addresses[2 * i] >= 0) ids.push(i);
  ids.sort((a, b) => mesh.addresses[2 * a] - mesh.addresses[2 * b]);
  const p = ids.map((i) => at(mesh.basePositions, i));
  let turn = 0;
  for (let i = 2; i < p.length; i++) turn += angleBetween(sub(p[i - 1], p[i - 2]), sub(p[i], p[i - 1]));
  return { length: polylineLength(p), turn, points: p, ids };
}
const extent = (mesh, k, sel = () => true) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < mesh.basePositions.length / 3; i++) if (sel(i)) { lo = Math.min(lo, mesh.basePositions[3 * i + k]); hi = Math.max(hi, mesh.basePositions[3 * i + k]); } return [lo, hi]; };

export const groups = {
  'leaf-base'(r) {
    const fx = leaf();
    for (const scale of [1, 2]) {
      const e = exported(req([], {}, { sampling: { ...fx.sampling, scale } }), fx), m = e.mesh, where = { fixture: fx.id, parameters: { layers: [], scale } }, id = `x${scale}`;
      r.equal({ id: `${id}-status`, name: 'the plain leaf is a valid result', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) });
      r.equal({ id: `${id}-mesh`, name: 'manifold, oriented, one component, Euler 1, one closed boundary, no degenerate, turned or crossing triangles', expected: [], observed: meshProblems(m), ...where });
      const t = topology(m.indices, m.positions.length / 3), loop = t.loops[0].vertices, own = m.boundaryLoops;
      const canon = (v) => { const a = [...v], k = a.indexOf(Math.min(...a)); return [...a.slice(k), ...a.slice(0, k)].join(); };
      r.equal({ id: `${id}-loop`, name: 'the exported boundary loop is the one counted from the triangles, same direction', expected: true, observed: own.length === 1 && canon(own[0].vertices) === canon(loop), ...where, witness: { counted: loop.length, exported: own.map((l) => l.vertices.length) } });
      r.within({ id: `${id}-length`, name: 'blade length along the midrib', expected: 100, observed: midrib(m).length, tol: 0.05, units: 'mm', ...where });
      const pts = m.materialIds, wrong = [];
      for (let f = 0; f < pts.length; f++) { const c = [0, 1, 2].map((k) => m.indices[3 * f + k]), u = c.reduce((s, i) => s + m.addresses[2 * i], 0), v = c.reduce((s, i) => s + m.addresses[2 * i + 1], 0); if (pts[f] !== (u < 0 ? 0 : v > 0 ? 1 : 2)) wrong.push(f); }
      r.equal({ id: `${id}-materials`, name: 'material IDs match the side read from the addresses', expected: 0, observed: wrong.length, units: 'triangles', ...where, witness: wrong.slice(0, 5) });
      const bad = []; for (let i = 0; i < m.parentage.length / 2; i++) { const a = m.parentage[2 * i], b = m.parentage[2 * i + 1]; if (a === NONE && b === NONE) continue; if (a >= i || b >= i || [0, 1].some((k) => Math.abs(m.addresses[2 * i + k] - (m.addresses[2 * a + k] + m.addresses[2 * b + k]) / 2) > 1e-12)) bad.push(i); }
      r.equal({ id: `${id}-parentage`, name: 'each refined vertex is the midpoint address of its two earlier parents', expected: 0, observed: bad.length, units: 'vertices', ...where, witness: bad.slice(0, 5) });
      r.equal({ id: `${id}-anchors`, name: 'anchor IDs are unique', expected: m.positions.length / 3, observed: new Set(m.anchorIds).size, units: 'IDs', ...where });
      let nWorst = 1; const own2 = new Float64Array(m.positions.length);
      for (let f = 0; f < pts.length; f++) { const n = triNormal(m.positions, m.indices, f); for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) own2[3 * m.indices[3 * f + k] + c] += n[c]; }
      for (let i = 0; i < own2.length / 3; i++) nWorst = Math.min(nWorst, dot(unit(at(own2, i)), at(m.normals, i)));
      r.add({ id: `${id}-normals`, name: 'exported normals agree with the triangles', kind: 'sampled observation', expected: 'cos > 0.97', observed: nWorst, tolerance: 0.03, pass: nWorst > 0.97, ...where });
    }
    const e = exported(req([], FLAT), fx), m = e.mesh, where = { fixture: fx.id, parameters: { form: FLAT } };
    const blade = (i) => m.addresses[2 * i] >= 0, x = extent(m, 0, (i) => blade(i) && m.addresses[2 * i + 1] === 0), y = extent(m, 1, blade), z = extent(m, 2);
    r.within({ id: 'flat-length', name: 'flattened leaf: length', expected: 100, observed: x[1] - x[0], tol: 1e-9, units: 'mm', ...where });
    r.relative({ id: 'flat-width', name: 'flattened leaf: width', expected: 46, observed: y[1] - y[0], tol: 0.002, units: 'mm', ...where });
    r.within({ id: 'flat-z', name: 'flattened leaf lies in one plane', expected: 0, observed: z[1] - z[0], tol: 1e-9, units: 'mm', ...where });
    let gap = 0; for (let i = 0; i < m.rest.length / 2; i++) gap = Math.max(gap, Math.hypot(m.basePositions[3 * i] - m.rest[2 * i], m.basePositions[3 * i + 1] - m.rest[2 * i + 1]));
    r.within({ id: 'flat-rest', name: 'rest coordinates are the flattened leaf', expected: 0, observed: gap, tol: 1e-9, units: 'mm', ...where });
    const sx = extent(m, 0, (i) => !blade(i) || m.addresses[2 * i] === 0), sy = extent(m, 1, (i) => m.addresses[2 * i] < 0);
    r.within({ id: 'stem-length', name: 'stem length', expected: fx.stem.length, observed: sx[1] - sx[0], tol: 1e-6, units: 'mm', ...where });
    r.add({ id: 'stem-narrow', name: 'the stem is narrow', kind: 'sampled observation', expected: '< 10% of the blade width', observed: sy[1] - sy[0], units: 'mm', pass: sy[1] - sy[0] < 4.6, ...where });
    const d = exported(req([]), fx), mid = midrib(d.mesh);
    r.add({ id: 'midrib-curved', name: 'the default midrib is curved', kind: 'sampled observation', expected: '> 1', observed: mid.turn, units: 'deg', pass: mid.turn > 1, fixture: fx.id });
    const c = longest(slice(d.mesh.basePositions, d.mesh.indices, { origin: mid.points[mid.points.length >> 1], normal: unit(sub(mid.points[(mid.points.length >> 1) + 1], mid.points[(mid.points.length >> 1) - 1])) })).points;
    const chord = unit(sub(c.at(-1), c[0])), sag = Math.max(...c.map((p) => { const q = sub(p, c[0]); return len(sub(q, chord.map((k) => k * dot(q, chord)))); }));
    r.add({ id: 'cupped', name: 'the default section is slightly cupped', kind: 'sampled observation', expected: '0.2 to 12', observed: sag, units: 'mm sag', pass: sag > 0.2 && sag < 12, fixture: fx.id });
    // Ten landmarks.
    const L = d.snap.landmarks;
    r.equal({ id: 'landmark-count', name: 'ten landmarks with ten IDs and colours', expected: [10, 10, 10], observed: [L.length, new Set(L.map((l) => l.id)).size, new Set(L.map((l) => JSON.stringify(l.color))).size], fixture: fx.id });
    const ad = L.map((l) => l.address), blades = ad.filter((a) => a.region === 'blade');
    r.equal({ id: 'landmark-marks', name: 'base, tip, midrib and both margins are marked', expected: [true, true, true, true, true], observed: [blades.some((a) => a.u === 0 && a.v === 0), blades.some((a) => a.u === 1), blades.some((a) => a.v === 0 && a.u > 0 && a.u < 1), blades.some((a) => a.v === 1), blades.some((a) => a.v === -1)], fixture: fx.id });
  },

  'leaf-sampling'(r) {
    // Baseline against double linear sampling on the full default leaf.
    const fx = leaf(), q = core.defaultRequest();
    const at2 = { ...fx.sampling, ...q.sampling, maxVertices: 1000000 };
    const a = exported({ ...q, sampling: { ...at2, scale: 1 } }, fx), b = exported({ ...q, sampling: { ...at2, scale: 2 } }, fx);
    const where = { fixture: fx.id, parameters: { request: 'defaultRequest()', scale: [1, 2], maxVertices: at2.maxVertices } };
    const tight = core.build({ ...q, sampling: { ...fx.sampling, scale: 2 } }, fx);
    r.add({ id: 'x2-budget', name: 'double sampling under the default vertex budget is met or openly not met', kind: 'exact', expected: 'valid, or unverified with VERTEX_BUDGET', observed: brief(tight), pass: tight.status === 'valid' || (tight.status === 'unverified' && codes(tight).includes('VERTEX_BUDGET')), fixture: fx.id, parameters: { scale: 2, maxVertices: fx.sampling.maxVertices } });
    for (const [n, e] of [['x1', a], ['x2', b]]) {
      r.add({ id: `${n}-status`, name: 'default leaf builds', kind: 'exact', expected: 'valid', observed: brief(e.result), pass: e.status === 'valid', ...where });
      if (e.mesh) r.equal({ id: `${n}-mesh`, name: 'default leaf mesh is sound', expected: [], observed: meshProblems(e.mesh), ...where });
    }
    if (!a.mesh || !b.mesh) return;
    r.add({ id: 'finer', name: 'double sampling has more vertices', kind: 'sampled observation', expected: '> 1.8', observed: b.mesh.positions.length / a.mesh.positions.length, units: 'ratio', pass: b.mesh.positions.length > 1.8 * a.mesh.positions.length, ...where });
    const find = makeLocator(a.mesh.addresses, a.mesh.indices), ha = a.mesh.height, d = [];
    for (let i = 0; i < b.mesh.height.length; i++) { const u = b.mesh.addresses[2 * i], v = b.mesh.addresses[2 * i + 1]; if (u < 0 || u > 0.97) continue; const l = find(u, v); if (l) d.push([Math.abs(l.vertices.reduce((s, k, j) => s + l.weights[j] * ha[k], 0) - b.mesh.height[i]), i]); }
    d.sort((x, y) => y[0] - x[0]);
    r.within({ id: 'height-change', name: 'largest height change at the same address', expected: 0, observed: d[0][0], tol: 0.1, units: 'mm', ...where, witness: { vertexInFine: d[0][1], address: [b.mesh.addresses[2 * d[0][1]], b.mesh.addresses[2 * d[0][1] + 1]] }, note: 'tolerance chosen by the verifier: 0.1 mm on a 0.45 mm relief' });
    for (const l of a.snap.landmarks) { const m = b.snap.landmarks.find((x) => x.id === l.id); r.within({ id: `landmark-${l.id}`, name: 'landmark position does not depend on sampling', expected: 0, observed: len(sub([...l.position], [...m.position])), tol: 1e-9, units: 'mm', ...where, witness: l.address }); }
  },

  'leaf-veins'(r) {
    const fx = leaf(), e = exported(req([veins()], FLAT), fx), where = { fixture: fx.id, parameters: { layer: 'default veins', form: FLAT } };
    const ps = paths(e.snap), L = ps.filter((p) => p.parent && side(p) > 0), R = ps.filter((p) => p.parent && side(p) < 0), l = veins();
    r.equal({ id: 'defaults', name: 'starting values', expected: { count: 7, angle: 40, strength: 0.45, width: 1.6 }, observed: { count: l.params.count, angle: l.params.angle, strength: l.strength, width: l.params.width }, ...where });
    r.equal({ id: 'count', name: 'seven side veins per half and one midrib', expected: [7, 7, 1], observed: [L.length, R.length, ps.filter((p) => !p.parent).length], ...where });
    r.equal({ id: 'ids', name: 'IDs are unique and parents exist', expected: true, observed: new Set(ps.map((p) => p.id)).size === ps.length && ps.every((p) => !p.parent || ps.some((q) => q.id === p.parent)), ...where });
    const far = ps.filter((p) => p.parent && !p.reachesMargin).map((p) => [p.id, Math.max(...p.points.map((q) => Math.abs(q[1])))]);
    r.add({ id: 'before-margin', name: 'branches end before the margin', kind: 'exact', expected: '|v| <= 0.88', observed: Math.max(...far.map((x) => x[1])), tolerance: 1e-9, pass: far.every((x) => x[1] <= 0.88 + 1e-9), ...where, witness: far.filter((x) => x[1] > 0.88 + 1e-9) });
    const mesh = e.mesh, find = makeLocator(mesh.addresses, mesh.indices), P = (q) => { const f = find(q[0], q[1], 1e-6); return f && atLocation(mesh.basePositions, f); };
    for (const p of [...L, ...R]) {
      const pts = p.points.map(P);
      if (pts.some((x) => !x)) { r.unresolved({ id: `cut-${p.id}`, name: 'a path point could not be found in the mesh', ...where, witness: p.points[pts.findIndex((x) => !x)] }); continue; }
      const a0 = angleBetween(sub(pts[1], pts[0]), [1, 0, 0]);
      r.within({ id: `angle-${p.id}`, name: 'branch leaves the midrib at the requested angle, measured on the flat leaf', expected: 40, observed: a0, tol: 3, units: 'deg', ...where, note: 'tolerance chosen by the verifier' });
      // One cut across the middle of the branch.
      const total = polylineLength(pts); let s = 0, k = 1; while (k < pts.length - 1 && s + len(sub(pts[k], pts[k - 1])) < total * 0.45) { s += len(sub(pts[k], pts[k - 1])); k++; }
      const t = (total * 0.45 - s) / len(sub(pts[k], pts[k - 1])), o = [0, 1, 2].map((c) => pts[k - 1][c] + t * (pts[k][c] - pts[k - 1][c])), dir = unit(sub(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(0, k - 2)]));
      const plane = { origin: o, normal: dir }, b = longest(slice(mesh.basePositions, mesh.indices, plane)).points, prof = heightOver(longest(slice(mesh.positions, mesh.indices, plane)).points, b, dir, [0, 0, 1]);
      let s0 = 0, best = Infinity, acc = 0; for (let i = 0; i < b.length; i++) { if (i) acc += len(sub(b[i], b[i - 1])); const dd = len(sub(b[i], o)); if (dd < best) { best = dd; s0 = acc; } }
      const m = peakAndWidth(prof, { from: s0 - 2, to: s0 + 2 });
      const W = p.width0 + (p.width1 - p.width0) * 0.45, H = p.height0 + (p.height1 - p.height0) * 0.45;
      r.relative({ id: `peak-${p.id}`, name: 'branch peak at 45% of its length against the stored path', expected: H, observed: m.peak, tol: 0.03, units: 'mm', ...where, witness: { point: o, samplesAcross: m.samples }, note: 'the brief sets 2% for the flat patch only; 3% here is the verifier\'s choice' });
      r.relative({ id: `width-${p.id}`, name: 'branch half-height width at 45% of its length', expected: HALF * W, observed: m.width, tol: 0.05, units: 'mm', ...where, witness: { point: o, samplesAcross: m.samples }, note: 'verifier\'s tolerance' });
    }
    const curved = exported(req([veins()]), fx);
    r.equal({ id: 'default-form', name: 'default veins on the default curved leaf are valid', expected: 'valid', observed: curved.status, fixture: fx.id, witness: codes(curved.result) });
    if (curved.mesh) r.equal({ id: 'default-mesh', name: 'and the mesh is sound', expected: [], observed: meshProblems(curved.mesh), fixture: fx.id });
    if (curved.mesh) { let stem = 0; for (let i = 0; i < curved.mesh.height.length; i++) if (curved.mesh.addresses[2 * i] < 0) stem = Math.max(stem, len(sub(at(curved.mesh.positions, i), at(curved.mesh.basePositions, i)))); r.equal({ id: 'stem-protected', name: 'the stem carries no displacement', expected: 0, observed: stem, units: 'mm', fixture: fx.id }); }
  },

  'leaf-junctions'(r) {
    // Every vein of the default network alone on the same frozen mesh, then the declared rule at each vertex.
    const fx = leaf(), whole = core.build(req([veins()]), fx), ps = paths(whole);
    const only = (keep) => network('veins', ps.map((p) => (keep === null || p.id === keep ? { ...p } : { ...p, height0: 0, height1: 0 })), { strength: 0.45 });
    const e = exported(req([only(null)]), fx), where = { fixture: fx.id, parameters: { network: 'default', paths: ps.length } };
    if (!e.mesh) { r.equal({ id: 'builds', name: 'explicit copy of the default network builds', expected: 'valid', observed: e.status, ...where, witness: codes(e.result) }); return; }
    const all = measuredHeights(e.mesh.positions, e.mesh.basePositions, e.mesh.indices), sum = new Float64Array(all.length), top = new Float64Array(all.length), n = new Uint8Array(all.length);
    for (const p of ps) { const x = exported(req([only(p.id)]), fx, { previous: e.result, freeze: true }), h = measuredHeights(x.mesh.positions, x.mesh.basePositions, x.mesh.indices); for (let i = 0; i < h.length; i++) { sum[i] += h[i] ** 6; top[i] = Math.max(top[i], h[i]); if (h[i] > 1e-6) n[i]++; } }
    let worst = 0, wi = 0, over = 1, oi = 0, exceed = 0;
    for (let i = 0; i < all.length; i++) { const d = Math.abs(sum[i] ** (1 / 6) - all[i]); if (d > worst) { worst = d; wi = i; } if (top[i] > 1e-3) { const q = all[i] / top[i]; if (q > over) { over = q; oi = i; } if (q > n[i] ** (1 / 6) + 1e-6) exceed++; } }
    const here = (i) => ({ vertex: i, address: [e.mesh.addresses[2 * i], e.mesh.addresses[2 * i + 1]], height: all[i], tallest: top[i], overlapping: n[i] });
    r.within({ id: 'rule', name: 'junction heights follow (sum h^6)^(1/6)', expected: 0, observed: worst, tol: 1e-6, units: 'mm', ...where, witness: here(wi) });
    r.add({ id: 'overshoot', name: 'largest junction overshoot over the tallest vein there', kind: 'sampled observation', expected: `<= n^(1/6) = ${(n[oi] ** (1 / 6)).toFixed(4)}`, observed: over, units: 'ratio', tolerance: 1e-6, pass: exceed === 0, ...where, witness: here(oi) });
  },

  'case2-paint'(r) {
    const fx = leaf(), stroke = layer('strokes', 'paint', { strength: 1, mask: { sides: ['L'], uRange: [0.25, 0.75], vRange: [0.1, 0.9] }, params: { strokes: [{ id: 'paint:one', points: [[0.35, 0.3], [0.5, 0.45], [0.65, 0.4]], radius: 4, height: 0.8 }, { id: 'paint:two', points: [[0.3, 0.6], [0.6, 0.65]], radius: 3, height: -0.5 }, { id: 'paint:out', points: [[0.5, 0.5], [0.85, 0.5]], radius: 3, height: 0.5 }] } });
    const layers = [veins(), stroke], start = exported(req(layers), fx);
    const wide = { widthRight: 2 * fx.form.widthRight }, steps = [['widen', wide], ['curl', { ...wide, tipCurl: 120 }]];
    const where = (p) => ({ fixture: fx.id, parameters: { paint: 'left half, u 0.25-0.75, |v| 0.1-0.9', ...p } });
    r.equal({ id: 'start', name: 'painted leaf is accepted', expected: true, observed: start.result.ok, ...where({}), witness: start.result.diagnostics.map((d) => [d.code, d.message]), note: `status ${start.status}` });
    if (!start.mesh) return;
    const outside = (m, i) => { const u = m.addresses[2 * i], v = m.addresses[2 * i + 1]; return u < 0.25 || u > 0.75 || v < 0.1 || v > 0.9; };
    const leak = (e) => { const h = e.mesh.layerHeights.paint, bad = []; let inside = 0; for (let i = 0; i < h.length; i++) if (outside(e.mesh, i)) { if (h[i] !== 0) bad.push(i); } else inside = Math.max(inside, Math.abs(h[i])); return { bad, inside }; };
    let prev = start.result;
    const marks = locateLandmarks(start.mesh, start.snap.landmarks);
    for (const [name, form] of steps) {
      const e = exported(req(layers, form), fx, { previous: prev, freeze: true }), w = where({ step: name, ...form });
      r.equal({ id: `${name}-status`, name: 'edit succeeds', expected: true, observed: e.result.ok, ...w, witness: e.result.diagnostics.map((d) => [d.code, d.message]) });
      if (!e.mesh) continue;
      prev = e.result;
      r.equal({ id: `${name}-frozen`, name: 'connectivity, addresses and anchor IDs do not change', expected: [true, true, true, true], observed: [e.mesh.topologyId === start.mesh.topologyId, compare(e.mesh.indices, start.mesh.indices).same, compare(e.mesh.addresses, start.mesh.addresses).same, JSON.stringify([...e.mesh.anchorIds]) === JSON.stringify([...start.mesh.anchorIds])], ...w });
      const drift = landmarkDrift(marks, e.mesh, e.snap.landmarks).sort((p, q) => q.drift - p.drift);
      r.within({ id: `${name}-landmark-address`, name: 'the landmarks, found on the triangles from their positions, have not moved over the leaf (farthest of ten)', expected: 0, observed: drift[0].drift, tol: 0.1, units: 'mm', ...w, witness: drift.slice(0, 3) });
      const find = makeLocator(e.mesh.addresses, e.mesh.indices), off = e.snap.landmarks.map((l) => { const a = l.address, f = find(a.u, a.v, 1e-6); return f ? [l.id, len(sub(atLocation(e.mesh.positions, f), [...l.position]))] : [l.id, NaN]; });
      const missing = off.filter((o) => Number.isNaN(o[1])).map((o) => o[0]);
      if (missing.length) r.unresolved({ id: `${name}-landmark-missing`, name: 'landmark address not inside any triangle', ...w, witness: missing });
      const worst = off.filter((o) => !Number.isNaN(o[1])).sort((a, b) => b[1] - a[1])[0];
      r.within({ id: `${name}-landmark-place`, name: 'each landmark sits on the triangle that holds its address', expected: 0, observed: worst[1], tol: 0.1, units: 'mm', ...w, witness: worst[0], note: 'flat triangles against the exact surface; verifier\'s tolerance' });
      const a = start.mesh.layerHeights.paint, b = e.mesh.layerHeights.paint;
      r.within({ id: `${name}-paint-kept`, name: 'painted relief keeps its heights at every address of the painted half', expected: 0, observed: compare(a, b).max, tol: 1e-9, units: 'mm', ...w, witness: compare(a, b).index });
      const k = leak(e);
      r.equal({ id: `${name}-mask`, name: 'zero paint outside the mask, the other half and the stem included', expected: 0, observed: k.bad.length, units: 'vertices', ...w, witness: k.bad.slice(0, 5) });
      const flat = exported(req(layers, { ...FLAT, ...form, tipCurl: 0 }), fx, { previous: prev, freeze: true });
      if (flat.mesh) { const y = extent(flat.mesh, 1, (i) => flat.mesh.addresses[2 * i] >= 0); r.relative({ id: `${name}-widths`, name: 'the right half is twice as wide, the left unchanged (flattened, sum checked)', expected: 23 + 46, observed: y[1] - y[0], tol: 0.002, units: 'mm', ...w, witness: y }); r.relative({ id: `${name}-left`, name: 'left half width', expected: 23, observed: y[1], tol: 0.002, units: 'mm', ...w }); }
      else r.unresolved({ id: `${name}-widths`, name: 'flattened leaf did not build, so widths were not measured', ...w, observed: brief(flat.result) });
      if (name === 'curl') {
        // Arch and sideways bend turn in other directions, so the curl angle is only readable from the triangles without them.
        const bare = exported(req([], { arch: 0, bend: 0, tipCurl: form.tipCurl }), fx);
        r.within({ id: 'curl-angle', name: 'turning of the midrib with curl alone, read from the triangles', expected: form.tipCurl, observed: midrib(bare.mesh).turn, tol: 1.5, units: 'deg', fixture: fx.id, parameters: { arch: 0, bend: 0, tipCurl: form.tipCurl }, note: 'a polyline loses half a turn step at each end' });
      }
    }
    // Displacement on exported positions: only the painted layer, so everything outside must equal the base bit for bit.
    const p = exported(req([stroke], { ...wide, tipCurl: 120 }), fx);
    if (p.mesh) {
      const bad = []; let inside = 0;
      for (let i = 0; i < p.mesh.height.length; i++) { const d = len(sub(at(p.mesh.positions, i), at(p.mesh.basePositions, i))); if (outside(p.mesh, i)) { if (d !== 0) bad.push(i); } else inside = Math.max(inside, d); }
      r.equal({ id: 'zero-outside', name: 'exported positions equal the base outside the mask and on the stem', expected: 0, observed: bad.length, units: 'vertices', ...where({ ...wide, tipCurl: 120 }), witness: bad.slice(0, 5).map((i) => [i, p.mesh.addresses[2 * i], p.mesh.addresses[2 * i + 1]]) });
      r.add({ id: 'painted-inside', name: 'and the paint is there inside it', kind: 'sampled observation', expected: '> 0.5', observed: inside, units: 'mm', pass: inside > 0.5, ...where({}) });
    }
    const undo = exported(req(layers), fx, { previous: prev, freeze: true });
    r.equal({ id: 'undo', name: 'undoing both edits gives the start back bit for bit', expected: true, observed: !!undo.mesh && compare(undo.mesh.positions, start.mesh.positions).same, ...where({}), witness: undo.mesh && compare(undo.mesh.positions, start.mesh.positions) });
  },

  'case2-seed'(r) {
    const fx = leaf(), make = (seed, carrier) => req([veins(), layer('grain', 'grain', { seed, carrier, strength: 0.05, params: { wavelength: 4 } })]);
    for (const carrier of ['geometry', 'shading']) {
      const a = exported(make(1, carrier), fx), b = exported(make(2, carrier), fx, { previous: a.result, freeze: true }), where = { fixture: fx.id, parameters: { layer: 'grain', carrier, seed: [1, 2] } };
      if (!a.mesh || !b.mesh) { r.equal({ id: `${carrier}-builds`, name: 'grain builds', expected: true, observed: false, ...where, witness: [brief(a.result), brief(b.result)] }); continue; }
      r.equal({ id: `${carrier}-paths`, name: 'a new grain seed leaves every vein path as it was', expected: true, observed: JSON.stringify(a.snap.networks) === JSON.stringify(b.snap.networks), ...where });
      r.equal({ id: `${carrier}-relief`, name: 'and the vein relief', expected: true, observed: compare(a.mesh.layerHeights.veins, b.mesh.layerHeights.veins).same, ...where });
      const same = compare(a.mesh.positions, b.mesh.positions);
      if (carrier === 'geometry') r.add({ id: 'geometry-changes', name: 'while the grain itself changes', kind: 'sampled observation', expected: '> 0', observed: same.max, units: 'mm', pass: same.max > 0, ...where });
      else r.equal({ id: 'shading-geometry', name: 'shading grain never touches the exported geometry', expected: true, observed: same.same, ...where });
    }
    const bake = (seed) => core.bakeShadingDetail(make(seed, 'shading'), fx, { nu: 64, nv: 32 }), x = bake(1), y = bake(2);
    r.add({ id: 'shading-detail', name: 'shading grain appears in the shading map and follows its seed', kind: 'sampled observation', expected: 'both maps non-zero and different', observed: [max(x.left), max(y.left), compare(Float64Array.from(x.left), Float64Array.from(y.left)).max], units: 'mm', pass: max(x.left) > 0 && max(y.left) > 0 && !compare(Float64Array.from(x.left), Float64Array.from(y.left)).same, fixture: fx.id });
  },

  'case3-compare'(r) {
    const fx = leaf(), rms = (e) => { const h = measuredHeights(e.mesh.positions, e.mesh.basePositions, e.mesh.indices); let s = 0, A = 0; for (let f = 0; f < e.mesh.indices.length / 3; f++) { const a = len(triNormal(e.mesh.basePositions, e.mesh.indices, f)) / 2, m = [0, 1, 2].reduce((q, k) => q + h[e.mesh.indices[3 * f + k]] ** 2, 0) / 3; s += a * m; A += a; } return { rms: Math.sqrt(s / A), max: max(h) }; };
    const kinds = {
      sparse: req([veins({ strength: 0.3, params: { count: 3 } })]),
      strong: req([veins({ strength: 1.1, params: { count: 11, width: 2.4 } })]),
      rippled: req([veins({ strength: 0.4, params: { spacingVariation: 0.8 } }), layer('undulation', 'ripple', { strength: 0.9, seed: 5, params: { wavelength: 14 } })], { waviness: 2 }),
    };
    const out = {};
    for (const [name, q] of Object.entries(kinds)) {
      const e = exported(q, fx), where = { fixture: fx.id, parameters: q };
      r.equal({ id: `${name}-status`, name: `${name} leaf is valid`, expected: 'valid', observed: e.status, ...where, witness: e.result.diagnostics.map((d) => [d.code, d.message]) });
      if (!e.mesh) continue;
      r.equal({ id: `${name}-mesh`, name: `${name} leaf mesh is sound`, expected: [], observed: meshProblems(e.mesh), ...where });
      out[name] = { ...rms(e), sides: paths(e.snap).filter((p) => p.parent).length };
    }
    r.add({ id: 'different', name: 'relief measured from the triangles: sparse is weakest, rippled has the broadest relief', kind: 'sampled observation', expected: 'rms sparse < strong, sparse < rippled', observed: out, units: 'mm', pass: !!out.sparse && out.sparse.rms < out.strong?.rms && out.sparse.rms < out.rippled?.rms, fixture: fx.id });
    r.equal({ id: 'branch-counts', name: 'side veins counted in the stored networks', expected: [6, 22, 14], observed: ['sparse', 'strong', 'rippled'].map((n) => out[n]?.sides), fixture: fx.id });
    // A junction of the strong leaf in section: along the midrib crest the profile must rise and fall without a spike.
    const e = exported(kinds.strong, fx); if (!e.mesh) return;
    const crest = []; for (let i = 0; i < e.mesh.height.length; i++) if (e.mesh.addresses[2 * i + 1] === 0 && e.mesh.addresses[2 * i] >= 0.1 && e.mesh.addresses[2 * i] <= 0.8) crest.push([e.mesh.addresses[2 * i], len(sub(at(e.mesh.positions, i), at(e.mesh.basePositions, i)))]);
    crest.sort((a, b) => a[0] - b[0]);
    const hi = Math.max(...crest.map((c) => c[1])), peak = crest.find((c) => c[1] === hi), p0 = paths(e.snap).find((p) => !p.parent).height0;
    r.add({ id: 'junction-section', name: 'highest point along the midrib crest against the declared bound for three meeting veins', kind: 'sampled observation', expected: `<= ${(p0 * 3 ** (1 / 6)).toFixed(4)}`, observed: hi, units: 'mm', pass: hi <= p0 * 3 ** (1 / 6) + 1e-6, fixture: fx.id, parameters: kinds.strong, witness: { u: peak[0], samples: crest.length } });
  },

  'branch-edit'(r) {
    const fx = leaf(), a = exported(req([veins()]), fx), ps = paths(a.snap), target = ps.find((p) => p.parent && side(p) > 0 && /3$/.test(p.id)) ?? ps.find((p) => p.parent);
    for (const [name, o] of Object.entries({ angle: { angle: 62 }, width: { width: 2.6 }, both: { angle: 25, width: 1.1 } })) {
      const l = veins(); l.params.overrides = { [target.id]: o };
      const b = exported(req([l]), fx, { previous: a.result, freeze: true }), qs = paths(b.snap), where = { fixture: fx.id, parameters: { override: { [target.id]: o } } };
      r.equal({ id: `${name}-ids`, name: 'editing one branch keeps every branch ID', expected: ps.map((p) => p.id), observed: qs.map((p) => p.id), ...where });
      const changed = qs.filter((q) => JSON.stringify(q) !== JSON.stringify(ps.find((p) => p.id === q.id))).map((q) => q.id);
      r.equal({ id: `${name}-only`, name: 'only the edited branch changes', expected: [target.id], observed: changed, ...where });
      if (!b.mesh) { r.equal({ id: `${name}-ok`, name: 'edit succeeds', expected: true, observed: b.result.ok, ...where, witness: codes(b.result) }); continue; }
      const h = a.mesh.layerHeights.veins, k = b.mesh.layerHeights.veins, right = []; for (let i = 0; i < h.length; i++) if (a.mesh.addresses[2 * i + 1] < -0.1 && h[i] !== k[i]) right.push(i);
      r.equal({ id: `${name}-other-half`, name: 'the other half keeps its relief exactly', expected: 0, observed: right.length, units: 'vertices', ...where, witness: right.slice(0, 5) });
      const c = exported(req([l]), fx);
      r.equal({ id: `${name}-rebind`, name: 'a rebuild with new connectivity lists the kept motif IDs', expected: true, observed: JSON.stringify(paths(c.snap)) === JSON.stringify(qs), ...where });
    }
  },

  'mute-stack'(r) {
    const fx = leaf(), three = () => [veins(), layer('undulation', 'broad', { strength: 0.6 }), layer('strokes', 'paint', { strength: 1, params: { strokes: [{ id: 'paint:a', points: [[0.4, -0.2], [0.6, -0.5]], radius: 5, height: 0.7 }] } })];
    const on = exported(req(three()), fx), where = (p) => ({ fixture: fx.id, parameters: p });
    r.equal({ id: 'all-on', name: 'three layers build', expected: 'valid', observed: on.status, ...where({}), witness: codes(on.result) });
    if (!on.mesh) return;
    const go = (ls) => exported(req(ls), fx, { previous: on.result, freeze: true });
    const muted = go(three().map((l) => ({ ...l, visible: false }))), empty = go([]);
    r.equal({ id: 'all-muted', name: 'all layers muted is the smooth baseline exactly', expected: [true, true], observed: [compare(muted.mesh.positions, on.mesh.basePositions).same, compare(muted.mesh.positions, empty.mesh.positions).same], ...where({ visible: false }) });
    r.equal({ id: 'all-muted-status', name: 'a plain surface is a valid result', expected: ['valid', 'valid'], observed: [muted.status, empty.status], ...where({}) });
    const fresh = exported(req(three().map((l) => ({ ...l, visible: false }))), fx);
    r.equal({ id: 'all-muted-cold', name: 'also from a fresh build', expected: true, observed: compare(fresh.mesh.positions, fresh.mesh.basePositions).same, ...where({}) });
    for (let k = 0; k < 3; k++) {
      const solo = go(three().map((l, i) => ({ ...l, solo: i === k }))), alone = go([three()[k]]);
      r.equal({ id: `solo-${three()[k].id}`, name: 'solo equals the layer on its own', expected: true, observed: compare(solo.mesh.positions, alone.mesh.positions).same, ...where({ solo: three()[k].id }) });
    }
    const rev = go(three().reverse());
    r.within({ id: 'order-add', name: 'order does not matter for added layers', expected: 0, observed: compare(rev.mesh.positions, on.mesh.positions).max, tol: 1e-12, units: 'mm', ...where({ blend: 'add' }) });
    const rep = () => { const l = three(); l[2].blend = 'replace'; return [l[0], l[1], l[2]]; }, last = go(rep()), first = go([rep()[2], rep()[0], rep()[1]]);
    r.add({ id: 'order-replace', name: 'order does matter for a replacing layer', kind: 'sampled observation', expected: '> 0.05', observed: compare(last.mesh.positions, first.mesh.positions).max, units: 'mm', pass: compare(last.mesh.positions, first.mesh.positions).max > 0.05, ...where({ blend: 'replace' }) });
    const src = three()[1], dup = core.duplicateLayer(src, 'broad-copy'), two = go([src, dup]), one = go([src]);
    const h1 = one.mesh.layerHeights.broad, h2 = two.mesh.layerHeights['broad-copy'];
    r.equal({ id: 'duplicate', name: 'a duplicate has its own ID and the same pattern', expected: ['broad-copy', 'broad', true], observed: [dup.id, src.id, !!h2 && compare(h1, h2).same], ...where({ layer: 'broad' }) });
    const seeded = go([{ ...src, seed: src.seed + 1 }]);
    r.add({ id: 'seed', name: 'a new seed changes only that layer\'s pattern', kind: 'sampled observation', expected: '> 0.05', observed: compare(seeded.mesh.positions, one.mesh.positions).max, units: 'mm', pass: compare(seeded.mesh.positions, one.mesh.positions).max > 0.05, ...where({ seed: 2 }) });
    // Direction, extent and margin fade are editable effects.
    const turned = go([{ ...src, direction: 60 }]);
    r.add({ id: 'direction', name: 'direction turns the pattern', kind: 'sampled observation', expected: '> 0.05', observed: compare(turned.mesh.positions, one.mesh.positions).max, units: 'mm', pass: compare(turned.mesh.positions, one.mesh.positions).max > 0.05, ...where({ direction: 60 }) });
    for (const l of [layer('undulation', 'e', { strength: 0.6, extent: 0.5 }), layer('grain', 'e', { strength: 0.1, extent: 0.5, carrier: 'geometry', params: { wavelength: 5 } })]) {
      const e = go([l]); let out = 0, far = 0; for (let i = 0; i < e.mesh.height.length; i++) if (Math.abs(e.mesh.addresses[2 * i + 1]) > 0.5) { const q = Math.abs(e.mesh.layerHeights.e[i]); if (q > out) { out = q; far = i; } }
      r.equal({ id: `extent-${l.type}`, name: 'nothing beyond the extent', expected: 0, observed: out, units: 'mm', ...where({ type: l.type, extent: 0.5 }), witness: far });
    }
    let edge = 0; const fade = go([layer('undulation', 'f', { strength: 0.6, extent: 1, mask: { marginFade: 0.1 } })]); for (let i = 0; i < fade.mesh.height.length; i++) if (Math.abs(fade.mesh.addresses[2 * i + 1]) === 1) edge = Math.max(edge, Math.abs(fade.mesh.height[i]));
    r.equal({ id: 'margin-fade', name: 'relief fades to zero at the margin', expected: 0, observed: edge, units: 'mm', ...where({ marginFade: 0.1 }) });
  },

  'lock-resize'(r) {
    const fx = leaf(), n = (lock, length) => { const e = exported(req([veins({ lock })], { length }), fx), ps = e.snap.networks?.veins?.paths ?? []; const L = ps.filter((p) => p.parent && side(p) > 0); return { status: e.status, codes: codes(e.result), per: L.length, gap: L.length > 1 ? ((L.at(-1).points[0][0] - L[0].points[0][0]) * length) / (L.length - 1) : null, ids: L.map((p) => p.id) }; };
    const c0 = n('count', 100), s0 = n('spacing', 100);
    r.equal({ id: 'same-at-reference', name: 'both locks agree at the reference size', expected: c0.per, observed: s0.per, units: 'side veins', fixture: fx.id, parameters: { length: 100 } });
    for (const length of [80, 150]) {
      const c = n('count', length), s = n('spacing', length), where = { fixture: fx.id, parameters: { length } };
      r.equal({ id: `count-${length}`, name: 'count lock keeps the number of side veins', expected: 7, observed: c.per, units: 'side veins', ...where, witness: c });
      r.relative({ id: `count-gap-${length}`, name: 'and stretches the spacing with the blade', expected: (c0.gap * length) / 100, observed: c.gap, tol: 0.01, units: 'mm', ...where });
      r.relative({ id: `spacing-${length}`, name: 'spacing lock keeps the spacing in mm', expected: s0.gap, observed: s.gap, tol: 0.05, units: 'mm', ...where, witness: s });
      r.add({ id: `spacing-count-${length}`, name: 'and changes the number', kind: 'exact', expected: length > 100 ? '> 7' : '< 7', observed: s.per, units: 'side veins', pass: length > 100 ? s.per > 7 : s.per < 7, ...where });
      r.equal({ id: `spacing-ids-${length}`, name: 'shared branches keep their IDs', expected: true, observed: s0.ids.slice(0, Math.min(s.per, 7)).every((id, i) => s.ids[i] === id), ...where, witness: s.ids });
    }
  },
};
