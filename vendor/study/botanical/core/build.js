import { makeWarp } from './warp.js';
import { RestMap, evaluateRest } from './restmap.js';
import { CURL_START, evaluateBase } from './surface.js';
import { MATERIALS, REGIONS, buildTopology, finishTopology } from './topology.js';
import { activeLayers, evaluateLayer, layerCurves, layerWavelength, layerWeight, makePoints, stackLayers } from './layers.js';
import { MIN_SAMPLES, blameLayers, checkMaskLoss, reliefOf, checkFold, checkForm, checkSampling, longestEdges } from './checks.js';
import { findSelfIntersections, makeOrder } from './intersect.js';
import { achievedAngle } from './veins.js';
import { JUNCTION_POWER } from './curves.js';
import { makeMask } from './mask.js';
import { resolveRequest, validateRequest } from './schema.js';

const now = () => (globalThis.performance ? performance.now() : Date.now());

/** Private per-result cache (fields, vein distances). Results stay plain data. */
const caches = new WeakMap();

const emptyResult = (status, diagnostics, timings) => ({
  status, ok: false, mesh: null, rejected: null, diagnostics, metrics: {}, networks: {}, landmarks: [],
  rebinds: null, timings,
});

/**
 * Builds a sculpted leaf.
 * @param {object} request bss/request@1
 * @param {object} fixture bss/fixture@1
 * @param {{previous?:object, freeze?:boolean}} [options] `freeze` keeps the connectivity of
 *   `previous`; without it, connectivity is rebuilt and `rebinds` lists what changed.
 */
export function build(request, fixture, { previous = null, freeze = false } = {}) {
  const t0 = now(), checked = validateRequest(request, fixture);
  if (!checked.ok) return emptyResult('infeasible', checked.diagnostics, { generate: now() - t0, validate: 0 });
  const { form, reference: ref, layers, sampling, checks, map } = resolveRequest(request, fixture);
  const reference = { map: new RestMap(ref.form, ref.outline, ref.stem, ref.kind), warp: makeWarp(ref.warp) };
  const before = previous ? caches.get(previous) ?? null : null;
  const previousMesh = previous ? previous.mesh ?? previous.rejected : null;

  // Curves of every layer, muted ones included, so that muting a vein or stroke keeps the mesh.
  const drawn = new Map(layers.map((l) => [l, layerCurves(l, reference, map)]));
  const { topology, reused } = chooseTopology({ map, reference, layers, drawn, sampling, fixture, before, previousMesh, freeze });
  const { addresses, indices } = topology, n = addresses.length / 2;

  // Rest coordinates and base surface, cached by the values they depend on.
  const refKey = JSON.stringify([topology.topologyId, ref]), knownReference = before?.refKey === refKey ? before.points.reference(reference) : null;
  const restKey = JSON.stringify([topology.topologyId, form.length, form.widthLeft, form.widthRight, form.fullnessLeft, form.fullnessRight, fixture.outline, fixture.stem]);
  const sameRest = before?.restKey === restKey, points = sameRest && before.refKey === refKey ? before.points : makePoints(evaluateRest(map, addresses), map, knownReference);
  const baseKey = restKey + JSON.stringify(form);
  const sameBase = before?.baseKey === baseKey, base = sameBase ? before.base : evaluateBase(fixture.kind, form, points);

  // Layers.
  const active = activeLayers(layers), solid = active.filter((l) => l.carrier === 'geometry'), fields = new Map();
  const evaluated = solid.map((layer) => {
    const { name, visible, solo, blend, carrier, ...shape } = layer, key = restKey + refKey + JSON.stringify(shape);
    const field = before?.fields.get(key) ?? evaluateLayer(layer, reference, map, points, drawn.get(layer));
    fields.set(key, field);
    return field;
  });
  const { height, gx, gy, contributions } = stackLayers(n, solid, evaluated);
  const { positions, normals } = displace(base, height, gx, gy);
  const longest = sameRest ? before.longest : longestEdges(points, topology.edges);
  const undersampled = new Uint8Array(n);
  const samples = checkSampling(points, topology.edges, longest, solid, evaluated, undersampled);

  const mesh = {
    units: 'mm', handedness: 'right', topologyId: topology.topologyId,
    positions, basePositions: base.positions, normals, baseNormals: base.normals,
    indices, materialIds: topology.materialIds, materials: MATERIALS.map((m) => ({ ...m })),
    addresses, regionIds: topology.regionIds, rest: interleave(points),
    height, layerHeights: contributions, undersampled,
    boundaryLoops: topology.boundaryLoops, regions: REGIONS.map((r) => ({ ...r })),
    anchorIds: topology.anchorIds, parentage: topology.parentage,
  };
  const networks = describeNetworks(layers, drawn);
  const landmarks = placeLandmarks(fixture, form, map, reference, solid, drawn);
  const generate = now() - t0;

  // Validation.
  const t1 = now(), formSampling = sameBase ? before.formSampling : checkForm(topology.edges, base.normals);
  for (const p of formSampling.vertices) undersampled[p] = 1;
  const diagnostics = [...checked.diagnostics, ...samples.diagnostics, ...formSampling.diagnostics];
  const bad = firstNonFinite(positions);
  let status = null, fold = null;
  if (bad >= 0) {
    status = 'numerical-failure';
    diagnostics.push({ code: 'NONFINITE', severity: 'error', message: `Vertex ${bad} has no finite position.`, layers: [], witness: { vertices: [bad] } });
  } else {
    fold = checkFold(indices, base, positions, height, solid, contributions, { points, flat: map.flatness() });
    diagnostics.push(...fold.diagnostics);
  }
  solid.forEach((l, k) => {
    const lost = checkMaskLoss(l, evaluated[k], reliefWanted(l, evaluated[k]), () => reliefAlongCurves(l, drawn.get(l), reference, map));
    if (lost) diagnostics.push(lost);
  });
  if (topology.budgetNotes.length) diagnostics.push(budgetNote(topology, sampling, n));
  for (const l of layers) for (const c of drawn.get(l).network?.clipped ?? []) {
    diagnostics.push({ code: 'MOTIF_CLIPPED', severity: 'info', message: `${c.motifId} was left out: ${c.reason}.`, layers: [l.id], witness: { motifs: [c.motifId] }, observed: c.amount, units: c.units });
  }
  const t2 = now();
  let order = before?.order?.topologyId === topology.topologyId ? before.order : null, crossings = null;
  if (!checks.selfIntersection) {
    diagnostics.push({ code: 'CHECK_SKIPPED', severity: 'warning', message: 'Self-intersection was not checked for this result.', layers: [], witness: {} });
  } else if (bad < 0) {
    order ??= { topologyId: topology.topologyId, list: makeOrder(indices, points) };
    crossings = findSelfIntersections(indices, positions, order.list);
    if (crossings.count) diagnostics.push(crossingNote(crossings, indices, solid, contributions));
  }
  const t3 = now(), metrics = measure({ form, fixture, map, mesh, points, layers, solid, evaluated, drawn, samples, fold, crossings });
  if (!status) status = diagnostics.some((d) => d.severity === 'error') ? 'infeasible' : diagnostics.some((d) => d.severity === 'warning') ? 'unverified' : 'valid';
  const ok = status === 'valid' || status === 'unverified';
  const result = {
    status, ok, mesh: ok ? mesh : null, rejected: ok ? null : mesh, diagnostics,
    metrics, networks, landmarks, rebinds: reused ? null : describeRebinds(previousMesh, previous?.networks, mesh, networks),
    timings: { generate, validate: now() - t1, checks: { fold: t2 - t1, selfIntersection: t3 - t2 } },
  };
  caches.set(result, { topology, topologyKey: topology.key, restKey, refKey, points, baseKey, base, fields, longest, order, formSampling });
  return result;
}

/** Reuses connectivity when frozen or when nothing that shapes it has changed; otherwise rebuilds it. */
function chooseTopology({ map, reference, layers, drawn, sampling, fixture, before, previousMesh, freeze }) {
  const kept = before?.topology ?? (previousMesh && { fromMesh: previousMesh });
  const recover = () => (kept.fromMesh ? finishTopology(fixture.kind, previousMesh.addresses, previousMesh.indices, previousMesh.materialIds, previousMesh.parentage) : kept);
  if (freeze && kept) {
    const topology = recover();
    const hasStem = topology.regionIds.includes(0);
    if (topology.kind === fixture.kind && hasStem === Boolean(fixture.stem)) return { topology, reused: true };
  }
  const spacing = sampling.spacing / sampling.scale, samples = sampling.samplesAcross * sampling.scale;
  const solid = layers.filter((l) => l.carrier === 'geometry'), shown = activeLayers(layers);
  // Curves without any height shape nothing, so they do not shape the mesh either.
  const curveFeatures = solid.map((l) => {
    const { curves } = drawn.get(l), raised = (_, i) => curves[i].height0 !== 0 || curves[i].height1 !== 0;
    if (!curves.some(raised)) return null;
    return { curves: curves.filter(raised), samples, joints: l.type === 'veins' ? layerCurves({ ...l, strength: 1 }, reference, map).curves.filter(raised) : null };
  }).filter(Boolean);
  const fields = solid.filter((l) => layerWavelength(l) > 0 && l.strength > 0 && shown.includes(l)).map((l) => ({ edge: layerWavelength(l) / Math.max(MIN_SAMPLES * 1.3, samples * 0.8) }));
  // Masks: patterns count everywhere, veins and strokes only near their curves.
  const masked = solid.filter((l) => l.strength > 0).map((l) => ({ ...l, seed: 0, name: '', visible: true, solo: false, params: null, pattern: layerWavelength(l) > 0 }));
  const weigh = (list) => (points, target) => {
    if (!list.length) return [];
    makePoints(points, map);
    return list.map((l) => {
      const { m } = layerWeight(l, map, points);
      if (!l.pattern) for (let i = 0; i < m.length; i++) if (!target.near[i]) m[i] = NaN;
      return m;
    });
  };
  // Weights that may change quickly, to be watched while the mesh is fitted to the veins: mask edges and
  // a margin fade narrower than a few plain edges (it is part of the weight of strokes and patterns only).
  const sharp = masked.filter((l) => !makeMask(l).trivial || (l.type !== 'veins' && l.mask.marginFade > 0 && l.mask.marginFade * Math.max(map.left.halfWidth, map.right.halfWidth) < 6 * spacing));
  const key = JSON.stringify([
    masked.map((l) => [l.type, l.extent, l.mask, l.pattern]),
    sampling, fixture.kind, fixture.stem, fixture.outline, fixture.landmarks.map((l) => l.address),
    [map.length, map.left.halfWidth, map.right.halfWidth, map.left.k, map.right.k], fields,
    curveFeatures.map((f) => f.curves.map((c) => [Array.from(c.x), Array.from(c.y), c.width0, c.width1])),
    curveFeatures.map((f) => f.joints?.map((c) => [c.height0, c.height1, c.rise, c.flare, c.flareLength, c.fade])),
  ]);
  if (before?.topologyKey === key) return { topology: before.topology, reused: true };
  // Landmarks and the widest rows become exact mesh rows.
  const pins = fixture.landmarks.map((l) => [l.address.u, l.address.v]).filter(([u]) => u >= 0);
  if (fixture.kind === 'blade') pins.push([map.left.peakU, 0], [map.right.peakU, 0]);
  const topology = buildTopology(map, { spacing, refine: sampling.refine, maxVertices: sampling.maxVertices, pins, curveFeatures, fields, weightsOf: weigh(masked), sharpOf: weigh(sharp) });
  topology.key = key;
  return { topology, reused: false };
}

/**
 * P = S + h N, with normals from the exact slopes:
 *   P_x = (1 - h kxx) S_x - h kxy S_y + h_x N,  P_y likewise.
 */
function displace(base, height, gx, gy) {
  const { positions: S, normals: N, sx, sy, kxx, kxy, kyy } = base, n = height.length;
  const positions = Float64Array.from(S), normals = Float64Array.from(N);
  for (let i = 0; i < n; i++) {
    const h = height[i], a = gx[i], b = gy[i];
    if (h === 0 && a === 0 && b === 0) continue;
    const j = 3 * i, nx = N[j], ny = N[j + 1], nz = N[j + 2];
    positions[j] += h * nx; positions[j + 1] += h * ny; positions[j + 2] += h * nz;
    const p = 1 - h * kxx[i], q = -h * kxy[i], r = 1 - h * kyy[i];
    const ax = p * sx[j] + q * sy[j] + a * nx, ay = p * sx[j + 1] + q * sy[j + 1] + a * ny, az = p * sx[j + 2] + q * sy[j + 2] + a * nz;
    const bx = q * sx[j] + r * sy[j] + b * nx, by = q * sx[j + 1] + r * sy[j + 1] + b * ny, bz = q * sx[j + 2] + r * sy[j + 2] + b * nz;
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    normals[j] = cx / len; normals[j + 1] = cy / len; normals[j + 2] = cz / len;
  }
  return { positions, normals };
}

function interleave({ n, x, y }) {
  const out = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) { out[2 * i] = x[i]; out[2 * i + 1] = y[i]; }
  return out;
}

function firstNonFinite(a) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] - a[i];
  if (sum === 0) return -1;
  return Math.floor(a.findIndex((v) => !Number.isFinite(v)) / 3);
}

/** Evaluates the exact surface at arbitrary addresses, without the mesh. */
export function evaluateAt(addresses, { kind, form, map, reference, layers, drawn }) {
  const points = makePoints(evaluateRest(map, Float64Array.from(addresses)), map), base = evaluateBase(kind, form, points);
  const stack = stackLayers(points.n, layers, layers.map((l) => evaluateLayer(l, reference, map, points, drawn?.get(l))));
  return { ...displace(base, stack.height, stack.gx, stack.gy), basePositions: base.positions, baseNormals: base.normals, height: stack.height, layerHeights: stack.contributions };
}

/** What a request says a mesh with these addresses must hold, worked out without building one. */
export function evaluateRequest(request, fixture, addresses) {
  const { form, reference: ref, layers, map } = resolveRequest(request, fixture), kind = fixture.kind;
  const reference = { map: new RestMap(ref.form, ref.outline, ref.stem, ref.kind), warp: makeWarp(ref.warp) };
  const drawn = new Map(layers.map((l) => [l, layerCurves(l, reference, map)])), solid = activeLayers(layers).filter((l) => l.carrier === 'geometry');
  return {
    surface: evaluateAt(addresses, { kind, form, map, reference, layers: solid, drawn }),
    landmarks: placeLandmarks(fixture, form, map, reference, solid, drawn), networks: describeNetworks(layers, drawn),
  };
}

/** Relief a layer asks for: the tallest path as drawn, or the amplitude of a pattern. */
const reliefWanted = (layer, { curves }) => (curves.length ? Math.max(...curves.map((c) => Math.max(Math.abs(c.height0), Math.abs(c.height1)))) : layer.strength);

/** Largest relief along the curves themselves, with the layer's mask and without it. */
function reliefAlongCurves(layer, drawn, reference, map) {
  const addresses = drawn.curves.flatMap((c) => Array.from(c.x, (x, i) => map.locate(x, c.y[i])).filter(Boolean).flat());
  if (!addresses.length) return { masked: 0, open: 0 };
  const points = makePoints(evaluateRest(map, Float64Array.from(addresses)), map);
  const all = { ...layer, extent: layer.type === 'veins' ? layer.extent : 1, mask: { sides: ['L', 'R'], uRange: [0, 1], vRange: [0, 1], feather: 0, marginFade: 0 } };
  return { masked: reliefOf(evaluateLayer(layer, reference, map, points, drawn)), open: reliefOf(evaluateLayer(all, reference, map, points, drawn)) };
}

function placeLandmarks(fixture, form, map, reference, layers, drawn) {
  const at = evaluateAt(fixture.landmarks.flatMap((l) => [l.address.u, l.address.v]), { kind: fixture.kind, form, map, reference, layers, drawn });
  return fixture.landmarks.map((l, i) => ({
    id: l.id, name: l.name, color: l.color, address: { ...l.address },
    position: Array.from(at.positions.subarray(3 * i, 3 * i + 3)), normal: Array.from(at.normals.subarray(3 * i, 3 * i + 3)),
  }));
}

function describeNetworks(layers, drawn) {
  const out = {};
  for (const layer of layers) {
    const { network, curves } = drawn.get(layer);
    if (!network) continue;
    out[layer.id] = { paths: network.paths.map((p, i) => ({ ...p, length: curves[i].length, achievedAngle: p.requestedAngle === undefined ? undefined : achievedAngle(curves[i]) })) };
    for (const p of out[layer.id].paths) if (p.achievedAngle === undefined) delete p.achievedAngle;
  }
  return out;
}

function describeRebinds(oldMesh, oldNetworks, mesh, networks) {
  const compare = (a, b) => {
    const A = new Set(a), B = new Set(b);
    return { added: [...B].filter((q) => !A.has(q)), removed: [...A].filter((q) => !B.has(q)), kept: [...B].filter((q) => A.has(q)) };
  };
  const ids = (nets) => Object.values(nets ?? {}).flatMap((q) => q.paths.map((p) => p.id));
  const vertices = compare(oldMesh?.anchorIds ?? [], mesh.anchorIds);
  return {
    from: oldMesh?.topologyId ?? null, to: mesh.topologyId,
    vertices: { added: vertices.added.length, removed: vertices.removed.length, kept: vertices.kept.length },
    motifs: compare(ids(oldNetworks), ids(networks)),
  };
}

function budgetNote(topology, sampling, n) {
  return {
    code: 'VERTEX_BUDGET', severity: 'warning', layers: [], witness: {}, observed: n, expected: sampling.maxVertices, units: 'vertices',
    message: `Refinement for ${topology.budgetNotes.map((q) => (q === 'curves' ? 'veins and strokes' : 'fine patterns')).join(' and ')} stopped at ${n} vertices: the next step would pass the budget of ${sampling.maxVertices}.`,
  };
}

function crossingNote({ pairs, count }, tri, layers, contributions) {
  const triangles = [...new Set(pairs.flat())].slice(0, 128), vertices = [...new Set(triangles.flatMap((t) => [tri[3 * t], tri[3 * t + 1], tri[3 * t + 2]]))];
  return {
    code: 'SELF_INTERSECTION', severity: 'error', layers: blameLayers(layers, contributions, vertices), witness: { triangles, vertices, pairs: pairs.slice(0, 64) },
    message: `The surface passes through itself at ${count} triangle pairs. Reduce tip curl, cupping or width, or the relief there.`, observed: count, expected: 0, units: 'crossing pairs',
  };
}

/** Requested values next to values read back from the generated mesh and paths. */
function measure({ form, fixture, map, mesh, points, layers, solid, evaluated, drawn, samples, fold, crossings }) {
  const metrics = {}, put = (name, requested, achieved, units, note) => { metrics[name] = { requested, achieved, units, ...(note ? { note } : {}) }; };
  const { x, y, n } = points, { addresses, basePositions: S, baseNormals: N } = mesh;
  const rib = [], stem = [];
  let yMax = -Infinity, yMin = Infinity, zMax = 0;
  for (let i = 0; i < n; i++) {
    const u = addresses[2 * i];
    if (addresses[2 * i + 1] === 0) { if (u >= 0) rib.push(i); if (u <= 0) stem.push(i); }
    if (y[i] > yMax) yMax = y[i];
    if (y[i] < yMin) yMin = y[i];
    zMax = Math.max(zMax, Math.abs(mesh.height[i]));
  }
  const along = (list) => {
    list.sort((a, b) => addresses[2 * a] - addresses[2 * b]);
    let s = 0;
    for (let i = 1; i < list.length; i++) s += Math.hypot(S[3 * list[i]] - S[3 * list[i - 1]], S[3 * list[i] + 1] - S[3 * list[i - 1] + 1], S[3 * list[i] + 2] - S[3 * list[i - 1] + 2]);
    return s;
  };
  put('length', form.length, along(rib), 'mm', 'chain of base vertices along the midrib');
  put('widthLeft', form.widthLeft, yMax, 'mm', 'widest vertex, rest plane');
  put('widthRight', form.widthRight, -yMin, 'mm', 'widest vertex, rest plane');
  // Turning in degrees of the base normals along a chain of midrib vertices, positive towards +N.
  const turning = (list) => {
    let turn = 0;
    for (let i = 1; i < list.length; i++) {
      const a = 3 * list[i - 1], b = 3 * list[i], dot = N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2];
      const spread = (N[b] - N[a]) * (S[b] - S[a]) + (N[b + 1] - N[a + 1]) * (S[b + 1] - S[a + 1]) + (N[b + 2] - N[a + 2]) * (S[b + 2] - S[a + 2]);
      turn -= Math.sign(spread) * Math.acos(Math.min(1, dot)) * (180 / Math.PI);
    }
    return turn;
  };
  if (fixture.kind === 'blade') {
    put('stemLength', fixture.stem.length, along(stem), 'mm');
    // Tip curl is the turning of the midrib normals over the curl zone, without the arch share.
    const zone = rib.filter((i) => addresses[2 * i] >= CURL_START - 1e-9);
    const share = zone.length ? addresses[2 * zone[zone.length - 1]] - addresses[2 * zone[0]] : 0;
    put('tipCurl', form.tipCurl, turning(zone) + form.arch * share, 'deg', 'turning of base normals along the midrib; includes a small share of the sideways bend');
  } else put('bendAngle', form.bendAngle * Math.cos(((form.bendDirection ?? 0) * Math.PI) / 180), turning(rib), 'deg', 'turning along the length');
  put('maxRelief', null, zMax, 'mm', 'largest |height| of the whole stack');
  solid.forEach((layer, k) => {
    const e = evaluated[k], top = reliefOf(e), wanted = reliefWanted(layer, e);
    put(`${layer.id}.relief`, wanted, top, 'mm', e.curves.length ? 'requested is the tallest path; achieved is read from the mesh after mask, stem fade, taper and junctions' : 'requested is the amplitude; achieved is the largest |height| on the mesh after mask and fades');
    if (!e.curves.length) return;
    let ratio = 1, vertex = -1, members = 1, most = 1;
    for (let i = 0; i < n; i++) {
      if (e.members[i] < 2 || e.tallest[i] < 0.02 * top) continue;
      if (e.members[i] > most) most = e.members[i];
      const q = Math.abs(e.h[i]) / e.tallest[i];
      if (q > ratio) { ratio = q; vertex = i; members = e.members[i]; }
    }
    put(`${layer.id}.junctionOvershoot`, most ** (1 / JUNCTION_POWER), ratio, 'x tallest vein', `requested is the declared bound for ${most} overlapping paths; largest at vertex ${vertex} with ${members}`);
  });
  for (const layer of layers) {
    const { network, curves } = drawn.get(layer);
    if (!network || layer.params.network) continue;
    const sides = network.paths.map((p, i) => [p, curves[i]]).filter(([p]) => p.side !== 'M');
    const perSide = (s) => sides.filter(([p]) => p.side === s).length;
    put(`${layer.id}.count`, layer.params.count, Math.max(perSide('L'), perSide('R')), 'per half', layer.lock === 'spacing' ? 'spacing is locked, so the count follows the length' : undefined);
    if (sides.length) {
      const angles = sides.map(([, c]) => achievedAngle(c));
      put(`${layer.id}.angle`, layer.params.angle + layer.direction, angles.reduce((a, b) => a + b, 0) / angles.length, 'deg', `mean over side veins in the current form; ${Math.min(...angles).toFixed(1)} to ${Math.max(...angles).toFixed(1)}`);
      const left = sides.filter(([p]) => p.side === 'L').map(([, c]) => c.x[0]), gaps = left.slice(1).map((q, i) => q - left[i]);
      if (gaps.length) put(`${layer.id}.spacing`, network.spacing, gaps.reduce((a, b) => a + b, 0) / gaps.length, 'mm', 'mean distance between left side veins along the midrib');
    }
  }
  for (const s of samples.summary) put(`${s.layer}.sampling`, MIN_SAMPLES, s.samples, 'edges across', `smallest detail ${s.feature.toFixed(3)} mm; requested is the minimum`);
  if (fold) put('offsetReach', 1, fold.reach, 'displacement / bend radius', 'requested is the limit');
  put('selfIntersections', 0, crossings ? crossings.count : null, 'pairs', crossings ? undefined : 'not checked');
  put('vertices', null, n, ''); put('triangles', null, mesh.indices.length / 3, '');
  return metrics;
}
