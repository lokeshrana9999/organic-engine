// Named cases: the brief's decision tests, examples, refinement, snapshots, input contract, frames.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as C from '../core/index.js';
import * as M from './measure.mjs';
import { recorder } from './recorder.mjs';
import { prng } from './prng.mjs';
import { clone, exportOf, baseDesign, VOCABULARY } from './scalars.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const readJson = (path) => JSON.parse(readFileSync(`${root}/${path}`, 'utf8'));
const example = (name) => readJson(`examples/${name}.json`);
const measured = (d) => { const result = C.build(d.request, d.fixture), snap = result.mesh && exportOf(result, d.fixture); return { result, snap, mesh: snap?.mesh, rings: snap && M.ringsOf(snap.mesh) }; };
const SPECIFIED = [0, 0.35, 0.6, 0.85, 1];
const codes = (r) => r.issues.map((i) => i.code);
const maxMove = (a, b) => a.reduce((m, p, i) => Math.max(m, M.norm(M.sub(p, b[i]))), 0);
/** Smallest circumradius over three neighbouring ring centroids. */
const bendRadius = (P) => { let r = Infinity; for (let i = 1; i + 1 < P.length; i++) { const a = M.sub(P[i], P[i - 1]), b = M.sub(P[i + 1], P[i]), c = M.sub(P[i + 1], P[i - 1]), k = 2 * M.norm(M.cross(a, b)) / (M.norm(a) * M.norm(b) * M.norm(c)); if (k > 0) r = Math.min(r, 1 / k); } return r; };

// ---------------------------------------------------------------- a. brief table

export function straightCoupon() {
  const r = recorder('straight coupon'), d = example('01-straight-coupon'), { result, mesh, rings } = measured(d), withheld = [0.17, 0.29, 0.47, 0.73, 0.93];
  r.data.withheld = withheld.map((s) => {
    const cut = M.sectionAtStation(mesh, rings, s);
    r.check(`s=${s} lies between mesh rings`, rings.every((q) => Math.abs(q.s - s) > 1e-3) && Math.abs(cut.s - s) < 1e-12);
    r.near(`s=${s} perimeter 4`, cut.perimeter, 4, 0.01, { relative: true, unit: 'du' });
    r.near(`s=${s} area 4/pi`, cut.area, 4 / Math.PI, 0.01, { relative: true, unit: 'du^2' });
    r.check(`s=${s} cut is one closed loop`, cut.loopCount === 1 && cut.openChains === 0);
    return { s, x: cut.centroid[0], perimeter: cut.perimeter, area: cut.area };
  });
  const chord = M.norm(M.sub(rings.at(-1).centroid, rings[0].centroid)), arc = M.polylineLength(M.centreline(rings));
  r.near('straight: measured arc equals chord', arc, chord, 1e-9);
  r.near('straight: core length equals chord', result.achieved.length.smooth, chord, 1e-9);
  const bend = measured(example('02-beam-bypass')), bc = M.norm(M.sub(bend.rings.at(-1).centroid, bend.rings[0].centroid)), ba = M.polylineLength(M.centreline(bend.rings));
  r.check('bypass: measured arc exceeds chord', ba > bc, { observed: ba, expected: `> ${bc}` });
  r.near('bypass: polyline arc close to the locked length 10.6', ba, 10.6, 1e-3, { relative: true });
  Object.assign(r.data, { straight: { chord, arc }, bypass: { chord: bc, arc: ba, excess: ba / bc - 1 } });
  return r;
}

export function beamBypass({ quick }) {
  const r = recorder('beam bypass'), d = example('02-beam-bypass'), reference = measured(d), ends = (m) => [m.rings[0].points, m.rings.at(-1).points];
  const targets = quick ? [10.4, 10.6, 11.5] : [10.2, 10.3, 10.4, 10.5, 10.6, 10.8, 11, 11.5, 12, 13];
  let moved = 0;
  r.data.variants = targets.map((target) => {
    const v = clone(d); v.request.route.lengthLock.target = target;
    const m = measured(v), { result } = m;
    if (!m.mesh) { r.check(`length ${target} builds`, false, { observed: codes(result) }); return { target, status: result.status, codes: codes(result) }; }
    const [a0, a1] = ends(reference), [b0, b1] = ends(m), shift = [maxMove(a0, b0), maxMove(a1, b1)], arc = M.polylineLength(M.centreline(m.rings));
    moved = Math.max(moved, ...shift);
    r.check(`length ${target}: both flange loops keep every vertex`, Math.max(...shift) <= 1e-12, { observed: shift, expected: 0, unit: 'du' });
    r.near(`length ${target}: centreline length`, arc, target, 1e-3, { relative: true });
    const P = SPECIFIED.map((s) => M.ringNear(m.rings, s).perimeter), all = m.rings.map((q) => q.perimeter);
    r.check(`length ${target}: specified and intermediate perimeters within 1%`, [...P, ...all].every((p) => Math.abs(p / 4 - 1) <= 0.01), { observed: [Math.min(...all), Math.max(...all)], expected: 4 });
    const mine = M.meshBoxDistance(m.mesh, v.fixture.obstacle).value, core = result.checks.obstacle, need = v.request.requirements.clearance;
    r.near(`length ${target}: core clearance matches triangle distance`, core.tessellated, mine, 1.001e-3, { unit: 'du' });
    const goal = result.goals.find((g) => g.name === 'clearance').verdict;
    r.check(`length ${target}: clearance verdict matches triangles`, (goal === 'pass') === (mine >= need) || Math.abs(mine - need) < 1e-3, { observed: mine, expected: `${goal} at ${need}` });
    return { target, status: result.status, clearance: mine, coreClearance: core.value, goal, arc, perimeters: P };
  });
  r.data.flangeVertexMovement = moved;
  const [i0, o0] = ends(reference), F = d.fixture.flanges, off = [maxMove(i0, F.inlet.loop), maxMove(o0, F.outlet.loop)];
  r.check('exported end rings lie on the fixture loops, sample for sample', Math.max(...off) < 1e-5, { observed: off, expected: '< 1e-5', unit: 'du' });
  const box = d.fixture.obstacle, clear = M.meshBoxDistance(reference.mesh, box).value;
  r.check('delivered bypass clears the beam by the required 0.1', clear >= 0.1, { observed: clear, unit: 'du' });
  const bad = clone(d); bad.request.route.lengthLock.enabled = false; bad.request.route.handles = C.defaultRequest().route.handles;
  r.check('control: the straight duct is inside the beam', M.meshBoxDistance(measured(bad).mesh, box).value < 0);
  return r;
}

export function flatSection() {
  const r = recorder('flat section'), d = example('03-flat-section'), flat = measured(d), round = clone(d); round.request.stations[2].aspect = 1;
  const base = measured(round), a = M.ringNear(flat.rings, 0.6), b = M.ringNear(base.rings, 0.6), up = (q) => M.sub(q.points[0], q.points[q.points.length / 2]);
  const ea = M.extents(a.points, a.normal, up(a)), eb = M.extents(b.points, b.normal, up(b));
  r.near('round reference: aspect 1', eb.aspect, 1, 0.01);
  r.near('aspect 2.4 reached at station 0.60', ea.aspect, 2.4, 0.03, { relative: true });
  r.near('perimeter still 4', a.perimeter, 4, 0.01, { relative: true });
  r.check('area fell by more than 10%', a.area < 0.9 * b.area, { observed: a.area, expected: `< 0.9 x ${b.area}` });
  // Stadium with perimeter 4 and aspect 2.4, the outline the request describes.
  const H = 4 / (2 * (2.4 - 1) + Math.PI), stadium = H * H * (2.4 - 1) + (Math.PI * H * H) / 4;
  r.near('area close to an exact stadium of that perimeter and aspect', a.area, stadium, 0.02, { relative: true });
  const f = M.frameContinuity(flat.rings), twisted = clone(d); twisted.request.twist.stationsDeg = [0, 0, 90, 0, 0];
  r.check('adjacent frames do not flip', f.maxSeamStepDeg < 15 && f.maxTurnDeg < 15, { observed: f });
  const handed = flat.rings.every((q, i) => i === 0 || M.dot(q.normal, flat.rings[i - 1].normal) > 0.9);
  r.check('ring orientation never reverses', handed);
  Object.assign(r.data, { requestedAspect: 2.4, achievedAspect: ea.aspect, roundArea: b.area, flatArea: a.area, areaRatio: a.area / b.area, stadium, perimeter: a.perimeter, frames: f, with90DegreeTwist: M.frameContinuity(measured(twisted).rings) });
  return r;
}

export function invalidRoute() {
  const r = recorder('invalid route'), short = example('04-invalid-length'), a = C.build(short.request, short.fixture), i = a.issues[0];
  r.check('length 8 with flanges 10 apart is infeasible', a.status === 'infeasible' && i.code === 'LENGTH_BELOW_CHORD', { observed: [a.status, codes(a)] });
  r.check('refused before solving', i?.stage === 'pre-solve' && a.mesh === null && a.evaluator === null, { observed: i?.stage });
  r.check('names the locks, the request and the limit', i.requested === 8 && Math.abs(i.achieved - 10) < 1e-12 && i.locks.includes('length'), { observed: [i.requested, i.achieved, i.locks] });
  const why = C.explainLocks(short.request, short.fixture);
  r.check('explainLocks blames the length lock', why.conflict && why.cause === 'length', { observed: why.cause });
  const loop = example('05-remote-self-crossing'), { result, mesh, rings } = measured(loop), x = M.selfIntersections(mesh), far = (t) => mesh.rest[2 * mesh.indices[3 * t]], radius = bendRadius(M.centreline(rings));
  r.check('remote self-crossing rejected', result.status === 'infeasible' && codes(result).includes('REMOTE_SECTION_COLLISION'), { observed: codes(result) });
  r.check('triangles really cross, far apart along the route', x.count > 0 && x.pairs.every(([s, t]) => Math.abs(far(s) - far(t)) > 0.3), { observed: x.count });
  r.check('while the wall never folds locally', M.axialAdvance(rings).min > 0.5, { observed: M.axialAdvance(rings).min });
  r.check('and the bend radius stays above 3 section radii', radius > 3 * (4 / (2 * Math.PI)), { observed: radius, unit: 'du' });
  Object.assign(r.data, { crossingTrianglePairs: x.count, stations: [far(x.worst.triangles[0]), far(x.worst.triangles[1])], coreWitness: result.issues[0]?.witness, smallestBendRadius: radius, axialAdvance: M.axialAdvance(rings).min });
  return r;
}

// ---------------------------------------------------------------- b. examples and presets

export function examples() {
  const r = recorder('examples and presets');
  r.data.rows = [];
  for (const dir of ['examples', 'presets']) for (const file of readdirSync(`${root}/${dir}`).filter((f) => f.endsWith('.json')).sort()) {
    const j = readJson(`${dir}/${file}`), name = `${dir}/${file}`;
    if (/^transfer/.test(file)) { r.skip(name, 'held back: only verify/transfer.mjs may load the transfer fixture'); continue; }
    if (j.options) {
      const cmp = C.compareOptions(j.base, j.fixture, j.options), rows = cmp.rows.map((o) => { const s = exportOf(o.result, j.fixture), rings = M.ringsOf(s.mesh); return { name: o.name, length: M.polylineLength(M.centreline(rings)), perimeters: SPECIFIED.map((q) => M.ringNear(rings, q).perimeter), clearance: M.meshBoxDistance(s.mesh, j.fixture.obstacle).value, minArea: Math.min(...rings.map((q) => q.area)), crossings: M.selfIntersections(s.mesh).count }; });
      r.check(`${name}: three options at one length`, rows.length === 3 && Math.max(...rows.map((o) => o.length)) / Math.min(...rows.map((o) => o.length)) - 1 < 1e-3, { observed: rows.map((o) => o.length) });
      r.check(`${name}: every specified perimeter within 1%`, rows.every((o) => o.perimeters.every((p) => Math.abs(p / 4 - 1) <= 0.01)));
      r.check(`${name}: no option crosses itself`, rows.every((o) => o.crossings === 0));
      r.data.options = rows; continue;
    }
    const { result, mesh, rings } = measured(j), e = j.expect ?? { status: 'ok' };
    r.check(`${name}: status ${e.status}`, result.status === e.status, { observed: [result.status, codes(result)] });
    if (e.code) r.check(`${name}: code ${e.code}`, codes(result).includes(e.code), { observed: codes(result) });
    for (const [goal, verdict] of Object.entries(e.goals ?? {})) { const g = result.goals.find((q) => q.name === goal); r.check(`${name}: goal ${goal} = ${verdict}`, g?.verdict === verdict, { observed: g?.verdict }); }
    if (!mesh) continue;
    const topology = M.auditTopology(mesh), quality = M.triangleQuality(mesh), x = M.selfIntersections(mesh), box = j.fixture.obstacle, clearance = box ? M.meshBoxDistance(mesh, box).value : null;
    r.check(`${name}: triangles are an oriented manifold with the declared loops`, topology.ok, { observed: topology.problems });
    r.check(`${name}: no vertex is a fan apex`, quality.maxValence <= 8, { observed: quality.maxValenceByRegion });
    r.check(`${name}: no degenerate triangle`, quality.degenerate === 0, { observed: quality.minArea });
    if (e.status === 'ok') r.check(`${name}: triangles do not cross`, x.count === 0, { observed: x.count });
    if (box && e.goals?.clearance) r.check(`${name}: triangle distance supports the clearance goal`, (clearance >= j.request.requirements.clearance) === (e.goals.clearance === 'pass'), { observed: clearance });
    const f = M.frameContinuity(rings);
    r.data.rows.push({ name, status: result.status, triangles: topology.faces, vertices: topology.vertices, components: topology.components, boundaryLoops: topology.boundaryLoops.length, euler: topology.euler, maxValence: quality.maxValence, minArea: quality.minArea, crossings: x.count, clearance, maxSeamStepDeg: f.maxSeamStepDeg });
  }
  return r;
}

/** Every sampling the API offers, open and covered: connectivity only, so one route is enough. */
export function samplings({ quick }) {
  const r = recorder('topology at every sampling'), d = example('06-inspection-cover');
  r.data.rows = [];
  for (const stations of quick ? [20, 80] : [20, 40, 80, 160, 320]) for (const around of quick ? [32, 64] : [32, 64, 128, 256]) for (const mode of ['open', 'cover']) {
    const v = clone(d); v.request.sampling = { stations, around }; v.request.outlet.mode = mode;
    const { result, mesh } = measured(v), t = M.auditTopology(mesh), q = M.triangleQuality(mesh), name = `${stations}x${around} ${mode}`;
    r.check(`${name}: manifold, ${mode === 'open' ? '2 loops, 1 component' : '3 loops, 2 components'}`, t.ok && t.boundaryLoops.length === (mode === 'open' ? 2 : 3) && t.components === (mode === 'open' ? 1 : 2), { observed: t.problems });
    // An annulus has Euler characteristic 0 and the cap 1.
    r.check(`${name}: Euler characteristic`, t.euler === (mode === 'open' ? 0 : 1), { observed: t.euler });
    r.check(`${name}: valence at most 8, no degenerate triangle`, q.maxValence <= 8 && q.degenerate === 0, { observed: [q.maxValenceByRegion, q.minArea] });
    r.data.rows.push({ name, status: result.status, triangles: t.faces, maxValence: q.maxValence, minArea: q.minArea });
  }
  return r;
}

// ---------------------------------------------------------------- c. refinement

const order = (a, b, c) => Math.log2(Math.abs((a - b) / (b - c)));
export function refinement({ quick }) {
  const r = recorder('refinement and offset cuts'), withheld = 0.4703;
  r.data.convergence = {};
  for (const name of ['01-straight-coupon', '02-beam-bypass', '03-flat-section', '06-inspection-cover']) {
    const d = example(name), results = [C.build(d.request, d.fixture)];
    for (let k = 0; k < (quick ? 1 : 2); k++) results.push(C.refine(results[k], d.fixture));
    const levels = results.map((result) => {
      const snap = exportOf(result, d.fixture), { mesh } = snap, rings = M.ringsOf(mesh), at = M.ringNear(rings, 0.6), cut = M.sectionAtStation(mesh, rings, withheld);
      const between = [0, 0.37, 0.5].flatMap((f) => rings.slice(0, -1).filter((_, i) => i % Math.ceil(rings.length / 20) === 0).map((q) => M.sectionBetween(mesh, rings, rings.indexOf(q), f || 0.81)));
      const worst = Math.max(...between.map((c) => Math.abs(c.perimeter / 4 - 1)));
      r.check(`${name} ${snap.mesh.stations}x${snap.mesh.around}: ${between.length} offset cuts, each one closed loop with perimeter within 1%`, worst <= 0.01 && between.every((c) => c.openChains === 0), { observed: worst });
      return { sampling: `${snap.mesh.stations}x${snap.mesh.around}`, perimeter: at.perimeter, area: at.area, length: M.polylineLength(M.centreline(rings)), clearance: M.meshBoxDistance(mesh, d.fixture.obstacle).value, coreClearance: result.checks.obstacle.value, coreSmooth: result.checks.obstacle.smooth, cutPerimeter: cut.perimeter, cutArea: cut.area, offsetCuts: between.length, worstOffsetCut: worst, snap, result };
    });
    const smooth = results[0].achieved, last = levels.at(-1), rows = { smooth: { perimeter: smooth.stations[2].smooth.perimeter, area: smooth.stations[2].smooth.area, length: smooth.length.smooth, clearance: results[0].checks.obstacle.smooth } };
    for (const key of ['perimeter', 'area', 'length', 'clearance', 'cutPerimeter', 'cutArea']) {
      const v = levels.map((l) => l[key]), p = v.length > 2 && Math.abs(v[1] - v[2]) > 1e-11 ? order(...v) : null;
      rows[key] = { values: v, observedOrder: p };
      if (p !== null && key !== 'clearance') r.check(`${name}: ${key} converges at about second order`, p > 1.6 && p < 2.6, { observed: p });
    }
    r.near(`${name}: finest triangles approach the smooth perimeter`, last.perimeter, rows.smooth.perimeter, quick ? 2e-3 : 3e-4, { relative: true });
    r.near(`${name}: finest triangles approach the smooth area`, last.area, rows.smooth.area, quick ? 4e-3 : 6e-4, { relative: true });
    // The core's smooth clearance comes from a local walk; a finer mesh checks it globally.
    if (rows.smooth.clearance > 0) r.check(`${name}: finest mesh finds no point closer than the smooth clearance`, last.clearance > rows.smooth.clearance - 1e-4 && last.clearance < rows.smooth.clearance + 5e-3, { observed: last.clearance, expected: rows.smooth.clearance });
    r.data.convergence[name] = rows;
    levels.slice(1).forEach((fine, k) => parentage(r, `${name} ${levels[k].sampling} -> ${fine.sampling}`, levels[k].snap.mesh, fine.snap.mesh));
    if (name === '02-beam-bypass') r.check('refine keeps the first result untouched', results[0].requested.sampling.stations === 80 && results[1].rebind?.kept === results[0].mesh.materialIds.length, { observed: results[1].rebind?.kept });
  }
  return r;
}

/** Vertex parents, weights and parent triangles, checked in rest space with no use of the core's patches. */
function parentage(r, name, coarse, fine) {
  const { parents, weights, parentTriangle } = fine.refinement, nC = coarse.materialIds.length, at = (m, i) => [m.rest[2 * i], m.rest[2 * i + 1]], find = new Map();
  coarse.materialIds.forEach((id, i) => find.set(id, i));
  let badSum = 0, badParent = 0, single = 0, offParent = 0, lostId = 0, restMiss = 0, seen = 0;
  // Rings end at rest station 3 (the last dome ring); the crown grid lies above it.
  // Unwrap the material coordinate next to a reference so the seam does not split a cell.
  const near = (m, ref) => m - Math.round(m - ref);
  fine.materialIds.forEach((id, i) => {
    let sum = 0, used = 0, first = -1, rest = [0, 0], mixed = false;
    const [fs, fm] = at(fine, i);
    for (let k = 0; k < 4; k++) {
      const p = parents[4 * i + k], w = weights[4 * i + k];
      if (p < 0) { if (w !== 0) badParent++; continue; }
      if (p >= nC || !(w > 0)) { badParent++; continue; }
      const [s, m] = at(coarse, p); if ((fs > 3) !== (s > 3)) mixed = true;
      sum += w; used++; if (first < 0) first = p; rest = [rest[0] + w * s, rest[1] + w * (fs > 3 ? m : near(m, fm))];
    }
    if (Math.abs(sum - 1) > 1e-15) badSum++;
    if (!mixed && Math.hypot(rest[0] - fs, rest[1] - fm) > 1e-12) restMiss++;
    if (used === 1) { single++; if (M.norm(M.sub(M.vertexAt(fine.positions, i), M.vertexAt(coarse.positions, first))) > 1e-12) offParent++; if (coarse.materialIds[first] !== id) lostId++; }
    if (find.has(id)) seen++;
  });
  r.check(`${name}: weights sum to 1 and parents are valid`, !badSum && !badParent, { observed: [badSum, badParent] });
  r.check(`${name}: weighted parents reproduce the rest coordinates`, restMiss === 0, { observed: restMiss });
  r.check(`${name}: every coarse vertex survives in place with its material ID`, single === nC && offParent === 0 && lostId === 0 && seen === nC, { observed: { single, coarse: nC, offParent, lostId, seen } });
  let outside = 0, tested = 0, spatial = 0, wrongRegion = 0;
  const perParent = new Uint32Array(coarse.indices.length / 3);
  for (let t = 0; t < parentTriangle.length; t++) {
    const p = parentTriangle[t]; perParent[p]++;
    if (fine.triangleRegions[t] !== coarse.triangleRegions[p]) { wrongRegion++; continue; }
    const I = [0, 1, 2].map((k) => fine.indices[3 * t + k]), J = [0, 1, 2].map((k) => coarse.indices[3 * p + k]);
    let child = I.map((i) => at(fine, i)), tri = J.map((i) => at(coarse, i)), tol = 1e-12;
    if (fine.triangleRegions[t] === 4 && [...child, ...tri].some((v) => v[0] <= 3)) {
      // The crown grid borrows its border from the dome, whose rest coordinates are polar: use space here.
      const X = J.map((i) => M.vertexAt(coarse.positions, i)), n = M.cross(M.sub(X[1], X[0]), M.sub(X[2], X[0])), u = M.unit(M.sub(X[1], X[0])), v = M.cross(M.unit(n), u), flat = (x) => [M.dot(M.sub(x, X[0]), u), M.dot(M.sub(x, X[0]), v)];
      const c = M.scale(I.map((i) => M.vertexAt(fine.positions, i)).reduce(M.add), 1 / 3);
      child = [flat(c)]; tri = X.map(flat); tol = 0.02; spatial++;
    } else { tested++; if (fine.triangleRegions[t] !== 4) { const ref = tri[0][1]; tri = tri.map(([s, m]) => [s, near(m, ref)]); child = child.map(([s, m]) => [s, near(m, (tri[0][1] + tri[1][1] + tri[2][1]) / 3)]); } }
    const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), whole = area(...tri);
    if (child.some((x) => [0, 1, 2].some((k) => area(tri[k], tri[(k + 1) % 3], x) / whole < -tol))) outside++;
  }
  r.check(`${name}: each child triangle lies in its parent triangle (${tested} in rest space, ${spatial} in space)`, outside === 0 && wrongRegion === 0, { observed: { outside, wrongRegion } });
  r.check(`${name}: every parent triangle has exactly 4 children`, perParent.every((v) => v === 4));
}

// ---------------------------------------------------------------- f. snapshots

export function snapshots() {
  const r = recorder('snapshot loader');
  for (const name of ['02-beam-bypass', '06-inspection-cover', '05-remote-self-crossing']) {
    const d = example(name), result = C.build(d.request, d.fixture), text = JSON.stringify(C.toSnapshot(result, d.fixture, { note: 'round trip' })), s = C.loadSnapshot(text), eq = (a, b) => a.constructor === b.constructor && a.length === b.length && a.every((v, i) => Object.is(v, b[i]) || (v === 0 && b[i] === 0));
    r.check(`${name}: arrays survive the text round trip exactly`, ['positions', 'indices', 'triangleRegions', 'materialIds', 'rest'].every((k) => eq(result.mesh[k], s.mesh[k])));
    r.check(`${name}: types are Float64Array and Uint32Array`, s.mesh.positions instanceof Float64Array && s.mesh.indices instanceof Uint32Array);
    r.check(`${name}: status, issues and boundary loops survive`, s.status === result.status && JSON.stringify(s.issues) === JSON.stringify(result.issues) && s.mesh.boundaryLoops.every((b, i) => eq(b.vertices, result.mesh.topology.boundaryLoops[i].vertices)));
    r.check(`${name}: rebuild() returns the same positions bit for bit`, eq(s.rebuild().mesh.positions, result.mesh.positions));
    r.data[name] = { bytes: text.length };
  }
  const d = example('06-inspection-cover'), result = C.build(d.request, d.fixture), text = JSON.stringify(C.toSnapshot(result, d.fixture)), fine = JSON.stringify(C.toSnapshot(C.refine(result, d.fixture), d.fixture));
  const negatives = {
    'wrong schema version': (s) => { s.schema = 'duct-snapshot/2'; }, 'wrong units': (s) => { s.units = 'mm'; }, 'left-handed': (s) => { s.handedness = 'left'; },
    'index past the last vertex': (s) => { s.mesh.indices.data[7] = s.mesh.positions.data.length / 3; }, 'negative index': (s) => { s.mesh.indices.data[7] = -1; }, 'fractional index': (s) => { s.mesh.indices.data[7] = 1.5; },
    'NaN written as null': (s) => { s.mesh.positions.data[4] = null; }, 'coordinate as text': (s) => { s.mesh.positions.data[4] = '1.0'; }, 'positions declared Float32Array': (s) => { s.mesh.positions.type = 'Float32Array'; },
    'indices declared Int32Array': (s) => { s.mesh.indices.type = 'Int32Array'; }, 'duplicate material ID': (s) => { s.mesh.materialIds.data[3] = s.mesh.materialIds.data[2]; }, 'missing rest coordinate': (s) => { s.mesh.rest.data.splice(0, 2); },
    'missing boundary loop': (s) => { s.mesh.boundaryLoops.pop(); }, 'region list too short': (s) => { s.mesh.triangleRegions.data.pop(); }, 'truncated positions': (s) => { s.mesh.positions.data.pop(); }, 'no mesh': (s) => { delete s.mesh; },
    'boundary loop points past the last vertex': (s) => { s.mesh.boundaryLoops[0].vertices.data[5] = 9e6; }, 'boundary loop that is not a boundary': (s) => { s.mesh.boundaryLoops[0].vertices.data = s.mesh.boundaryLoops[0].vertices.data.map((v) => v + 640); },
  };
  const reject = (name, source, edit) => { const s = JSON.parse(source); edit(s); let threw = null; try { C.loadSnapshot(JSON.stringify(s)); } catch (e) { threw = e.message; } r.check(`rejected: ${name}`, threw !== null, { observed: threw ?? 'accepted' }); };
  for (const [name, edit] of Object.entries(negatives)) reject(name, text, edit);
  reject('refinement parent past the last coarse vertex', fine, (s) => { s.mesh.refinement.parents.data[0] = 9e6; });
  reject('refinement weights too short', fine, (s) => { s.mesh.refinement.weights.data.splice(0, 4); });
  let live = null; try { const s = C.toSnapshot(result, d.fixture); s.mesh.positions.data[0] = NaN; C.loadSnapshot(s); } catch (e) { live = e.message; }
  r.check('rejected: a real NaN passed as an object', live !== null, { observed: live });
  return r;
}

// ---------------------------------------------------------------- g. input contract

export function inputContract() {
  const r = recorder('input contract'), D = () => baseDesign();
  r.data.rows = [];
  const attempt = (name, edit, status, code, options) => {
    const d = D(); let result, error = null;
    try { const over = edit(d); result = C.build(over?.request === undefined ? d.request : over.request, over && 'fixture' in over ? over.fixture : d.fixture, options); } catch (e) { error = e.message; }
    const seen = error ? `exception: ${error}` : [result.status, ...codes(result)];
    r.check(`${name} -> ${status}${code ? ` ${code}` : ''}`, !error && result.status === status && (!code || codes(result).includes(code)) && (status === 'ok' || result.issues.every((i) => i.message && i.stage)), { observed: seen });
    r.data.rows.push({ name, observed: seen });
    return result;
  };
  const loop = (d, side = 'inlet') => d.fixture.flanges[side].loop, U = 'unsupported';
  attempt('reversed loop', (d) => { loop(d).reverse(); }, U, 'LOOP_ORDER_REVERSED');
  attempt('reversed loop with adapter', (d) => { const L = loop(d); d.fixture.flanges.inlet.loop = [L[0], ...L.slice(1).reverse()]; d.request.adapters.inlet.order = 'reverse'; }, 'ok');
  attempt('non-planar loop', (d) => { loop(d)[9][0] += 0.05; }, U, 'LOOP_NOT_PLANAR');
  attempt('32 samples', (d) => { d.fixture.flanges.inlet.loop = loop(d).filter((_, i) => i % 2 === 0); }, U, 'LOOP_NEEDS_RESAMPLING');
  attempt('5 samples', (d) => { d.fixture.flanges.inlet.loop = loop(d).slice(0, 5); }, U, 'LOOP_MALFORMED');
  attempt('duplicate sample', (d) => { loop(d)[5] = loop(d)[4].slice(); }, U, 'LOOP_DUPLICATE_SAMPLE');
  attempt('figure-eight loop', (d) => { const L = loop(d); d.fixture.flanges.inlet.loop = [...L.slice(0, 20), ...L.slice(20, 30).reverse(), ...L.slice(30)]; }, U, 'LOOP_SELF_CROSSING');
  attempt('mark out of range', (d) => { d.fixture.flanges.outlet.mark = 64; }, U, 'MARK_OUT_OF_RANGE');
  attempt('zero tangent', (d) => { d.fixture.flanges.inlet.tangent = [0, 0, 0]; }, U, 'FLANGE_TANGENT_ZERO');
  attempt('NaN in a loop', (d) => { loop(d)[3][1] = NaN; }, U, 'LOOP_MALFORMED');
  attempt('coincident flanges', (d) => { d.fixture.flanges.outlet = clone(d.fixture.flanges.inlet); }, U, 'FLANGES_COINCIDE');
  attempt('no fixture', () => ({ fixture: undefined }), U, 'FLANGE_MALFORMED');
  attempt('outlet mark turned 20 degrees without adapter', (d) => { d.request.adapters.outlet.phase = null; d.fixture.flanges.outlet = C.flangeFrom({ origin: [10, 0, 0], tangent: [1, 0, 0], profile: C.circle(4), rollDeg: 20 }); }, U, 'OUTLET_PHASE_MISMATCH');
  attempt('unknown field', (d) => { d.request.route.wobble = 1; }, U, 'UNKNOWN_FIELD');
  attempt('unknown field named like an Object method', (d) => { d.request.constructor = 1; }, U, 'UNKNOWN_FIELD');
  attempt('misspelt obstacle field (yaw instead of yawDeg)', (d) => { d.fixture.obstacle.yaw = 30; }, U);
  attempt('wrong request schema', (d) => { d.request.schema = 'duct-request/9'; }, U, 'REQUEST_VERSION');
  attempt('millimetres', (d) => { d.request.units = 'mm'; }, U, 'REQUEST_UNITS');
  attempt('request is null', () => ({ request: null }), U, 'REQUEST_MALFORMED');
  attempt('aspect 40', (d) => { d.request.stations[2].aspect = 40; }, U, 'PARAMETER_OUT_OF_DOMAIN');
  attempt('perimeter -1', (d) => { d.request.stations[2].perimeter = -1; }, U, 'PARAMETER_OUT_OF_DOMAIN');
  attempt('NaN handle', (d) => { d.request.route.handles[0][0] = NaN; }, U, 'NOT_FINITE');
  attempt('infinite tangent length', (d) => { d.request.route.tangentLengths[0] = Infinity; }, U, 'NOT_FINITE');
  attempt('text where a number belongs', (d) => { d.request.stations[1].aspect = '2'; }, U, 'NOT_FINITE');
  attempt('three handles', (d) => { d.request.route.handles.push([8, 0, 0]); }, U, 'REQUEST_MALFORMED');
  attempt('station moved to 0.5', (d) => { d.request.stations[2].s = 0.5; }, U, 'STATION_MOVED');
  attempt('inlet twist 10', (d) => { d.request.twist.stationsDeg[0] = 10; }, U, 'INLET_TWIST_FIXED');
  attempt('sampling 100', (d) => { d.request.sampling.stations = 100; }, U, 'UNSUPPORTED_OPTION');
  attempt('unknown hold', (d) => { d.request.hold = 'volume'; }, U, 'UNSUPPORTED_OPTION');
  attempt('zero slack direction', (d) => { d.request.route.lengthLock = { enabled: true, target: 11, direction: [0, 0, 0] }; }, U, 'SLACK_DIRECTION_ZERO');
  attempt('obstacle with zero size', (d) => { d.fixture.obstacle.size[1] = 0; }, U, 'OBSTACLE_MALFORMED');
  attempt('handles on the same point', (d) => { d.request.route.handles[1] = d.request.route.handles[0].slice(); }, 'infeasible', 'HANDLE_COINCIDENT');
  attempt('cover shoulder below the rim', (d) => { d.request.outlet = { mode: 'cover', cover: { offset: 0.1, tiltDeg: [40, 0] } }; }, 'infeasible', 'COVER_SHOULDER_BELOW_RIM');
  attempt('inlet station disagrees with its loop', (d) => { d.request.stations[0].perimeter = 4.5; }, 'infeasible', 'FLANGE_PERIMETER_CONFLICT');
  attempt('inlet aspect disagrees with its loop', (d) => { d.request.stations[0].aspect = 2; }, 'infeasible', 'FLANGE_SHAPE_CONFLICT');
  attempt('minimum area above the circle limit', (d) => { d.request.requirements.minArea = 2; }, 'infeasible', 'AREA_ABOVE_PERIMETER_LIMIT');
  const previous = C.build(D().request, D().fixture), finer = (d) => { d.request.sampling = { stations: 160, around: 64 }; };
  attempt('new sampling without rebind', finer, U, 'REBIND_REQUIRED', { previous });
  attempt('cover switched on without rebind', (d) => { d.request.outlet.mode = 'cover'; }, U, 'REBIND_REQUIRED', { previous });
  const again = attempt('new sampling with rebind', finer, 'ok', null, { previous, rebind: true }), map = again.rebind;
  r.check('rebind maps every old vertex to the same material ID and place', map.kept === previous.mesh.materialIds.length && map.previousIndex.every((o, i) => o < 0 || (previous.mesh.materialIds[o] === again.mesh.materialIds[i] && M.norm(M.sub(M.vertexAt(previous.mesh.positions, o), M.vertexAt(again.mesh.positions, i))) < 1e-9)));

  // Evaluator outside its domain: it must refuse, not answer for a different station.
  const e = previous.evaluator, probe = (s) => { try { return { answered: e.path(s).position }; } catch (x) { return { error: x.message }; } };
  for (const s of [1.5, -0.5, NaN]) { const p = probe(s); r.check(`evaluator.path(${s}) is refused with a diagnosis`, p.error !== undefined && !/undefined/.test(p.error), { observed: p }); }
  // The callable evaluator and the exported mesh describe the same wall.
  let gap = 0;
  for (let i = 0; i <= 80; i += 7) for (let j = 0; j < 64; j += 5) gap = Math.max(gap, M.norm(M.sub(e.point(i / 80, j / 64), M.vertexAt(previous.mesh.positions, i * 64 + j))));
  r.near('evaluator.point agrees with mesh vertices', gap, 0, 1e-9);
  const entrance = e.entrance(64), L = D().fixture.flanges.inlet.loop;
  r.near('evaluator.entrance starts at the mark and follows the inlet loop', maxMove(entrance, L), 0, 1e-5);

  // Sessions: undo restores exactly, failure keeps the last valid result.
  const s = C.createSession(D().request, D().fixture), before = s.valid.mesh.positions.slice(), same = (a, b) => a.every((v, i) => Object.is(v, b[i]));
  s.edit((q) => { q.request.route.handles[0][2] = -1.6; }); const changed = !same(before, s.valid.mesh.positions); s.undo();
  r.check('session: an edit changes the mesh and undo restores it bit for bit', changed && same(before, s.valid.mesh.positions));
  s.edit((q) => { q.request.route.lengthLock = { enabled: true, target: 8, direction: [0, 0, -1] }; });
  r.check('session: a failed edit keeps the last valid result', s.attempt.status === 'infeasible' && same(before, s.valid.mesh.positions));
  const live = { stale: s.stale, canUndo: s.canUndo, lockEnabled: s.request.route.lengthLock.enabled };
  if (!r.check('session: stale, canUndo and request follow the document', live.stale && live.canUndo && live.lockEnabled, { observed: live, expected: { stale: true, canUndo: true, lockEnabled: true } })) {
    r.finding('defect', 'SESSION_GETTERS_FROZEN', 'createSession copies its getters with Object.assign, which reads each one once at creation. stale, canUndo, canRedo, request and fixture never change afterwards.', { observed: live, reproduce: 'node verify/verify.mjs --only inputContract' });
  }
  s.reset(); r.check('session: reset restores the start', s.attempt === s.valid && same(before, s.valid.mesh.positions));
  return r;
}

/** Adapters on a mild ellipse. This is deliberately not the transfer fixture. */
export function adapters() {
  const r = recorder('adapters'), ellipse = (n, uneven, a = 0.55, b = 0.75) => (m) => { const t = 2 * Math.PI * (m + uneven * Math.sin(2 * Math.PI * m) / (2 * Math.PI)); return [a * Math.cos(t), b * Math.sin(t)]; };
  const d = baseDesign(); d.fixture.flanges.inlet = C.flangeFrom({ origin: [0, 0, 0], tangent: [1, 0, 0], profile: ellipse(40, 0.4), samples: 40 });
  const loop = d.fixture.flanges.inlet.loop, P = M.polygonMeasure(loop).perimeter, run = (inlet) => { const v = clone(d); Object.assign(v.request.adapters.inlet, inlet); return { v, ...measured(v) }; };
  r.check('no adapter: diagnosed', codes(run({}).result)[0] === 'LOOP_NEEDS_RESAMPLING');
  r.check('resample only: station conflict is diagnosed', codes(run({ resample: 'arc-length' }).result)[0] === 'FLANGE_PERIMETER_CONFLICT');
  const from = run({ resample: 'arc-length', station: 'from-loop' });
  r.check('resample + from-loop builds', from.result.status === 'ok', { observed: codes(from.result) });
  if (from.mesh) {
    const ring = from.rings[0].points, off = Math.max(...loop.map((x) => Math.min(...ring.map((a, i) => { const b = ring[(i + 1) % ring.length], e = M.sub(b, a), t = Math.min(1, Math.max(0, M.dot(M.sub(x, a), e) / M.dot(e, e))); return M.norm(M.sub(x, M.lerp(a, b, t))); }))));
    r.check('every loop sample lies on the exported inlet ring', off < 5e-3, { observed: off, unit: 'du' });
    r.near('inlet ring perimeter equals the loop', from.rings[0].perimeter, P, 5e-3, { relative: true });
    const goal = from.result.goals.find((g) => g.name === 'perimeter');
    r.data.fromLoop = { loopPerimeter: P, stationRequest: 4, goal: goal.verdict, goalRequested: goal.requested, goalAchieved: goal.achieved, adaptersApplied: from.result.adaptersApplied };
    if (goal.verdict === 'fail') r.finding('question', 'PERIMETER_GOAL_IGNORES_FROM_LOOP', 'With adapters.inlet.station = "from-loop" the station 0 perimeter comes from the loop, yet the perimeter goal is judged against the overridden request value and fails.', { observed: goal, reproduce: 'node verify/verify.mjs --only adapters' });
  }
  const recut = run({ resample: 'arc-length', station: 'recut-loop' });
  r.check('resample + recut-loop builds with perimeter 4 at the inlet', recut.result.status === 'ok' && Math.abs(recut.rings[0].perimeter / 4 - 1) < 0.01, { observed: [recut.result.status, codes(recut.result), recut.rings?.[0].perimeter] });
  return r;
}

// ---------------------------------------------------------------- h. frame transport

/** N' = -(kappa . N) T integrated with RK4 along arc length from the evaluator's own path. */
function integrateFrames(e, steps) {
  const L = e.length, h = L / steps, P = Array.from({ length: 2 * steps + 1 }, (_, i) => e.path(i / (2 * steps))), rate = (p, n) => M.scale(p.tangent, -M.dot(p.curvature, n)), out = [P[0].transported];
  let n = P[0].transported;
  for (let i = 0; i < steps; i++) {
    const a = P[2 * i], m = P[2 * i + 1], b = P[2 * i + 2], k1 = rate(a, n), k2 = rate(m, M.add(n, M.scale(k1, h / 2))), k3 = rate(m, M.add(n, M.scale(k2, h / 2))), k4 = rate(b, M.add(n, M.scale(k3, h)));
    n = M.add(n, M.scale(M.add(M.add(k1, k4), M.scale(M.add(k2, k3), 2)), h / 6)); out.push(n);
  }
  return out;
}
const degrees = (a, b) => (Math.atan2(M.norm(M.cross(a, b)), M.dot(a, b)) * 180) / Math.PI;

export function frames() {
  const r = recorder('frame transport'), step = C.transportStep, z = [0, 0, 1], x = [1, 0, 0];
  const a = step([0, 0, 0], x, z, [1, 0, 0], x);
  r.check('straight step keeps the normal and says "straight"', a.kind === 'straight' && degrees(a.normal, z) < 1e-9, { observed: a });
  const back = step([0, 0, 0], x, z, [0, 0, 1], [-1, 0, 0]);
  r.check('reversed tangent returns kind "reversed" and no normal', back.kind === 'reversed' && back.normal === null, { observed: back });
  const almost = step([0, 0, 0], x, z, [0, 0.01, 1], M.unit([-1, 0.01, 0]));
  r.check('nearly reversed tangent gives a unit normal at right angles, or a refusal', almost.normal === null || (Math.abs(M.norm(almost.normal) - 1) < 1e-12 && Math.abs(M.dot(almost.normal, M.unit([-1, 0.01, 0]))) < 1e-12), { observed: almost });
  const still = step([0, 0, 0], x, z, [0, 0, 0], x);
  r.check('zero step keeps the normal', degrees(still.normal, z) < 1e-9, { observed: still.kind });
  // Quarter arc in the xz plane: the in-plane normal must follow the bend exactly.
  const q = step([0, 0, 0], x, z, [1, 0, 1], z);
  r.check('planar quarter turn carries the in-plane normal', degrees(q.normal, [-1, 0, 0]) < 1e-9, { observed: q.normal });

  const s = example('02-beam-bypass'), helix = baseDesign(); helix.request.route.handles = [[3, 1.4, -0.5], [7, -0.6, 1.2]];
  const twisted = clone(helix); twisted.request.twist.stationsDeg = [0, 30, 80, 20, 0];
  const sbend = baseDesign(); sbend.request.route.handles = [[3.3, 0, -1], [6.7, 0, 1]];
  for (const [name, d] of [['bypass', s], ['planar S-bend', sbend], ['spatial S-bend', helix], ['spatial S-bend with twist', twisted], ['awkward flanges', example('07-awkward-flanges')], ['U-turn', example('08-u-turn')]]) {
    const result = C.build(d.request, d.fixture), e = result.evaluator;
    if (!e) { r.check(`${name} builds`, false, { observed: codes(result) }); continue; }
    // First confirm the reported tangent and curvature from positions alone.
    let tan = 0, cur = 0;
    for (let i = 1; i < 40; i++) { const u = i / 40 + 0.0031, h = 1e-4, A = e.path(u - h), B = e.path(u + h), P = e.path(u); tan = Math.max(tan, degrees(M.sub(B.position, A.position), P.tangent)); cur = Math.max(cur, M.norm(M.sub(M.scale(M.sub(B.tangent, A.tangent), 1 / (2 * h * e.length)), P.curvature))); }
    r.check(`${name}: tangent and curvature match finite differences of position`, tan < 1e-3 && cur < 1e-3, { observed: { tangentDeg: tan, curvature: cur } });
    const steps = 3200, mine = integrateFrames(e, steps), coarse = integrateFrames(e, steps / 2);
    let off = 0, own = 0, applied = 0, orth = 0, still = 0, worstAt = 0;
    for (let i = 0; i <= 80; i++) {
      const p = e.path(i / 80), n = mine[(i * steps) / 80], v = degrees(n, p.transported), B = M.cross(p.tangent, n), t = p.twist;
      own = Math.max(own, degrees(n, coarse[(i * steps) / 160]));
      if (v > off) { off = v; worstAt = i / 80; }
      applied = Math.max(applied, degrees(p.normal, M.add(M.scale(n, Math.cos(t)), M.scale(B, Math.sin(t)))));
      orth = Math.max(orth, Math.abs(M.dot(p.normal, p.tangent)), Math.abs(M.norm(p.normal) - 1), M.norm(M.sub(M.cross(p.tangent, p.normal), p.binormal)));
      if (i) still = Math.max(still, degrees(e.path((i - 1) / 80).normal, p.normal));
    }
    r.check(`${name}: transported normal matches the integrated rotation-minimizing equation`, off < 0.01, { observed: off, unit: 'deg', at: worstAt, integratorError: own });
    r.check(`${name}: section normal is that frame turned by the reported twist`, applied < 0.01, { observed: applied, unit: 'deg' });
    r.check(`${name}: T x N = B, orthonormal`, orth < 1e-9, { observed: orth });
    // The outlet's seam must meet its mark.
    const f = d.fixture.flanges.outlet, end = e.point(1, 0), mark = f.loop[f.mark ?? 0];
    r.near(`${name}: seam arrives at the outlet mark`, M.norm(M.sub(end, mark)), 0, 6e-3);
    r.data[name] = { status: result.status, worstDeg: off, integratorDeg: own, inflections: result.achieved.transport.inflections, transport: result.achieved.transport, correctionDeg: result.achieved.twist.outletCorrectionDeg, largestNormalStepDeg: still };
  }
  r.check('both S-bends report an inflection', r.data['planar S-bend'].inflections.length >= 1 && r.data['bypass'].inflections.length >= 2, { observed: [r.data['planar S-bend'].inflections, r.data['bypass'].inflections] });
  return r;
}

// ---------------------------------------------------------------- targeted probes

const reproduce = (section) => `node verify/verify.mjs --only ${section}`;

/** Two legs of a wide loop, pulled apart sideways step by step at every sampling. Passing needs clean triangles. */
export function probeRemote({ quick }) {
  const r = recorder('probe: remote collisions'), loop = example('05-remote-self-crossing'), steps = quick ? 5 : 16, missed = [], slim = [];
  const miss = (d) => {
    const { result, mesh } = measured(d); if (!mesh) return null;
    const x = M.selfIntersections(mesh), verdict = result.checks.remote.verdict;
    if (!x.count && verdict === 'fail') r.finding('question', 'REMOTE_FAIL_NOT_SEEN', 'Remote collision reported although the triangles are clean.', { request: d.request.route });
    return x.count && verdict === 'pass' ? { status: result.status, codes: codes(result), length: result.achieved.length.smooth, crossingTrianglePairs: x.count, longest: x.longest, position: x.worst.position, triangles: x.worst.triangles } : false;
  };
  const tally = (list, m, extra) => { if (m) list.push({ ...extra, ...m }); return m !== null; };
  let tried = 0, triedSlim = 0;
  for (const [stations, around] of [[20, 32], [40, 32], [80, 64], [160, 64]]) for (let k = 0; k <= steps; k++) {
    const d = clone(loop), y = (3.5 * k) / steps;
    d.request.sampling = { stations, around }; d.request.route.handles[0][1] = y; d.request.route.handles[1][1] = -y; d.request.adapters.outlet.phase = 'twist';
    tried += tally(missed, miss(d), { stations, around, 'handles.y': [y, -y] });
  }
  r.data.wide = { tried, missed: missed.length };
  r.check('remote check never passes a duct whose triangles cross (perimeter 4, 20 to 160 stations)', missed.length === 0, { observed: `${missed.length} of ${tried} missed` });
  if (missed.length) r.finding('defect', 'REMOTE_COLLISION_MISSED', `checks.remote says "pass" although triangles cross in ${missed.length} of ${tried} loops, ${missed.filter((m) => m.status === 'ok').length} of them with status ok. Base: examples/05-remote-self-crossing.json with outlet phase "twist".`, { expected: 'fail or unverified', observed: missed, reproduce: reproduce('probeRemote') });
  for (const P of quick ? [0.6] : [0.4, 0.6, 1, 1.6, 2.4]) for (let k = 0; k < (quick ? 4 : 8); k++) {
    const d = clone(loop), f = (o) => C.flangeFrom({ origin: o, tangent: [1, 0, 0], profile: C.circle(P) });
    d.fixture.flanges = { inlet: f([0, 0, 0]), outlet: f([10, 0, 0]) }; d.request.stations.forEach((s) => { s.perimeter = P; }); d.request.route.handles[0][0] += 0.05 * k;
    triedSlim += tally(slim, miss(d), { perimeter: P, 'handles[0].x': d.request.route.handles[0][0] });
  }
  r.data.slim = { tried: triedSlim, missed: slim.length, perimeters: [...new Set(slim.map((m) => m.perimeter))] };
  r.check('the same at the default 80x64 with slim sections', slim.length === 0, { observed: `${slim.length} of ${triedSlim} missed` });
  if (slim.length) r.finding('defect', 'REMOTE_COLLISION_MISSED_SLIM', `At the default 80x64 a crossing duct is passed when its section is narrower than the station spacing (perimeters ${r.data.slim.perimeters.join(', ')}).`, { expected: 'fail or unverified', observed: slim, reproduce: reproduce('probeRemote') });
  return r;
}

/** Boxes inside the straight duct, some with a corner or centre exactly in a ring plane. */
export function probeObstacle() {
  const r = recorder('probe: obstacle inside the duct'), coupon = example('01-straight-coupon'), wrong = [];
  const boxes = [[[5, 0, 0], [0.2, 0.2, 0.2]], [[5, 0, 0], [0.5, 0.5, 0.5]], [[5, 0, 0], [0.25, 0.25, 0.25]], [[5.03, 0, 0], [0.5, 0.5, 0.5]], [[0, 0, 0], [1, 0.2, 0.2]], [[5, 0, 0], [40, 0.2, 0.2]], [[-8.03, 0, 0], [40, 0.2, 0.2]], [[-0.6, 0, 0], [1, 0.2, 0.2]], [[5, 0, 1.5], [0.5, 0.5, 0.5]]];
  for (const [center, size] of boxes) {
    const d = clone(coupon); d.fixture.obstacle = { name: 'probe', center, size, yawDeg: 0 };
    const { result, mesh } = measured(d), inside = M.boxInsideDuct(mesh, d.fixture.obstacle), c = result.checks.obstacle, goal = result.goals.find((g) => g.name === 'clearance').verdict;
    if (Boolean(inside) !== c.contained) wrong.push({ center, size, triangles: inside ?? 'outside', coreContained: c.contained, coreValue: c.value, goal });
  }
  r.data.tried = boxes.length;
  r.check('containment agrees with the winding number and end caps of the triangles', wrong.length === 0, { observed: `${wrong.length} of ${boxes.length} differ` });
  if (wrong.length) r.finding('defect', 'OBSTACLE_INSIDE_DUCT_PASSES', 'The core reports positive clearance for a box that occupies the duct interior. Base: examples/01-straight-coupon.json with the listed obstacle.', { expected: 'contained, negative clearance, goal fail', observed: wrong, reproduce: reproduce('probeObstacle') });
  return r;
}

/** Covers across their declared domain on one good duct, judged for crossing themselves. */
export function probeCover({ quick }) {
  const r = recorder('probe: cover self-crossing'), folded = [], outcomes = {}, q = prng(4242), total = quick ? 60 : 300;
  let ok = 0;
  for (let k = 0; k < total; k++) {
    // First half: lateral shift within half a radius. Second half: up to 1.5 du.
    const d = baseDesign(), far = k < total / 2 ? 0.3 : 1.5; d.request.sampling = { stations: 40, around: 32 };
    d.request.outlet = { mode: 'cover', cover: { offset: q.between(0.05, 2), lateral: [q.between(-far, far), q.between(-far, far)], tiltDeg: [q.between(-60, 60), q.between(-60, 60)], shoulderScale: q.between(0.3, 1.2), closureHeight: q.between(0.02, 1.5) } };
    const { result, mesh } = measured(d), key = [result.status, ...codes(result)].join(' '); outcomes[key] = (outcomes[key] ?? 0) + 1;
    if (result.status !== 'ok') continue; ok++;
    const x = M.selfIntersections(mesh);
    if (x.count) folded.push({ cover: d.request.outlet.cover, crossingTrianglePairs: x.count, longest: x.longest, regions: x.worst.triangles.map((t) => mesh.triangleRegions[t]), triangles: x.worst.triangles });
  }
  folded.sort((a, b) => Math.hypot(...a.cover.lateral, ...a.cover.tiltDeg.map((v) => v / 40)) - Math.hypot(...b.cover.lateral, ...b.cover.tiltDeg.map((v) => v / 40)));
  r.data = { outcomes, okJudged: ok, selfCrossing: folded.length };
  r.check('no cover with status ok crosses itself', folded.length === 0, { observed: `${folded.length} of ${ok}` });
  if (folded.length) r.finding('defect', 'COVER_SELF_CROSSING_PASSES', `The cover is tested against the duct but not against itself: ${folded.length} of ${ok} covers with status ok cross themselves (collar through collar or closure).`, { expected: 'infeasible or unverified', observed: folded.slice(0, 5), reproduce: reproduce('probeCover') });
  return r;
}

/** Opposite walls pushed through each other while the area is held: the section's signed area turns negative. */
export function probeAreaHold() {
  const r = recorder('probe: area hold with folded sections'), broken = [];
  for (const hold of ['perimeter', 'area']) for (const aspect of [1, 2, 3, 5, 12]) for (const o of [-0.15, -0.3, -0.6]) {
    const d = { request: clone(C.defaultRequest()), fixture: C.defaultFixture() }; d.request.hold = hold; Object.assign(d.request.stations[2], { aspect, offsets: [o, 0, o, 0] });
    const result = C.build(d.request, d.fixture), nan = result.mesh ? result.mesh.positions.filter((v) => !Number.isFinite(v)).length / 3 : 0;
    if (nan) broken.push({ hold, aspect, crownAndFloorOffset: o, status: result.status, codes: codes(result), nonFiniteVertices: nan });
  }
  r.check('a mesh that is handed out has finite coordinates only', broken.length === 0, { observed: `${broken.length} of 30 hold NaN` });
  if (broken.length) r.finding('defect', 'AREA_HOLD_NAN', 'With hold "area" a section whose interpolated outline has negative signed area is scaled by the square root of a negative number. The result carries NaN vertices instead of a diagnosis, and its snapshot cannot be loaded. Base: the default request with these values at station 0.60.', { expected: 'a diagnosed failure and mesh null', observed: broken, reproduce: reproduce('probeAreaHold') });
  return r;
}
