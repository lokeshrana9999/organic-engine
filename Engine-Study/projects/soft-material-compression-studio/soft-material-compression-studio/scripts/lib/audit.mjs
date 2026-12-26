// Judges one exported pose against the request, from triangles only. The press surface, stop planes,
// volume target and enclosure are derived here from the request and the rest mesh (docs/CONTRACT.md).
import {
  bounds, tetraVolume, integrateSections, topology, triangleQuality, shadowGrid, buriedFaces, foldedEdges,
  crossings, outlineGrowth,
} from './geometry.mjs';

export const LIMITS = {
  volumePct: 1, contactMm: 1e-6, facetMm: 0.25, heightMm: 0.05, pinnedMm: 1e-6, residualMm: 0.1, degenerateMm2: 1e-9,
};
export const SIDES = { left: [0, -1], right: [0, 1], front: [1, -1], back: [1, 1] };
const RAD = Math.PI / 180;

/** Load fraction, press height and angle at a phase. `shape` is the load the sample should still show. */
export function poseFor(request, height) {
  const load = request.phase <= 1 ? request.phase : 2 - request.phase;
  const kept = request.phase > 1 && request.recovery.mode === 'residual' ? Math.max(load, request.recovery.set) : load;
  const at = (fraction) => ({
    fraction, travel: request.compression * height * fraction,
    tiltDeg: request.press.tiltDeg * Math.min(1, request.compression / 0.05) * fraction,
  });
  return { press: at(load), shape: at(kept) };
}

/** Lower surface of the press: tilted plane in the contact outline, d²/(2·softness) above it at distance d outside. */
export function pressHeight(request, height, { travel, tiltDeg }) {
  const { type, x, y, width, softness } = request.press;
  const slope = Math.tan(tiltDeg * RAD), centre = height - travel;
  const outside = (px, py) => {
    if (request.model === 'calibration') return 0;
    if (type === 'pad') return Math.max(0, Math.hypot(px - x, py - y) - width / 2);
    // Plate and bar are 120 mm deep along Y and overhang every sample.
    return Math.hypot(Math.max(0, Math.abs(px - x) - width / 2), Math.max(0, Math.abs(py - y) - 60));
  };
  const at = (px, py) => centre - slope * (px - x) + outside(px, py) ** 2 / (2 * softness);
  return Object.assign(at, { outside });
}

export function stopPlanes(request, box) {
  const planes = {};
  for (const [side, [axis, sign]] of Object.entries(SIDES)) {
    const stop = request.stops[side];
    if (stop.enabled) planes[side] = (sign < 0 ? box.min[axis] : box.max[axis]) + sign * stop.gap;
  }
  return planes;
}

/** Rest data that every audit of one fixture shares. */
export function restOf(fixture) {
  const positions = fixture.mesh.positions, indices = fixture.mesh.indices;
  const box = bounds(positions);
  const base = [];
  for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] - box.min[2] < 1e-9) base.push(i / 3);
  return { positions, indices, box, height: box.max[2], volume: tetraVolume(positions, indices), base, materialIds: fixture.mesh.materialIds, anchors: fixture.anchors };
}

export function targetVolume(request, rest) {
  const { shape } = poseFor(request, rest.height);
  return (1 - (1 - (request.volume.targetRatio ?? 1)) * shape.fraction) * rest.volume;
}

/** Room between four stops, the support and the press, by Gauss points on a fine grid. Null when a side is open. */
export function enclosure(request, rest) {
  const planes = stopPlanes(request, rest.box);
  if (Object.keys(planes).length < 4) return null;
  const { shape } = poseFor(request, rest.height);
  const top = pressHeight(request, rest.height, shape);
  const n = 300, dx = (planes.right - planes.left) / n, dy = (planes.back - planes.front) / n, g = 0.5 / Math.sqrt(3);
  let sum = 0, covered = true;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const a of [-g, g]) for (const b of [-g, g]) {
    const x = planes.left + (i + 0.5 + a) * dx, y = planes.front + (j + 0.5 + b) * dy;
    if (top.outside(x, y) > 0) covered = false;
    sum += Math.max(0, top(x, y)) / 4;
  }
  return { mm3: sum * dx * dy, covered };
}

/** Smallest height of the press over the part of the rest sample it reaches, from vertical rays. */
export function pressGap(request, rest, step = 1) {
  const { shape } = poseFor(request, rest.height);
  const top = pressHeight(request, rest.height, shape), grid = shadowGrid(rest.positions, rest.indices, 2);
  let gap = Infinity, at = null;
  for (let x = rest.box.min[0] + step / 2; x < rest.box.max[0]; x += step) for (let y = rest.box.min[1] + step / 2; y < rest.box.max[1]; y += step) {
    const hits = grid.crossings(x, y);
    if (!hits.length) continue;
    const h = top(x, y);
    if (h < hits.at(-1).at && h < gap) { gap = h; at = [x, y]; }
  }
  return { gap, at };
}

/** Shortest solid chord straight up from the support, over the patch that rests on it. */
export function thinnestChord(positions, grid, box, step) {
  let least = Infinity, at = null, rays = 0, layered = 0;
  const solid = new Map();
  const probe = (x, y, cell) => {
    const hits = grid.crossings(x, y);
    if (!hits.length) return;
    rays++;
    if (hits.length > 2) layered++;
    if (cell) solid.set(cell, [Math.min(...hits.flatMap((h, i) => (i % 2 ? [h.at - hits[i - 1].at] : []))), x, y]);
    if (hits[0].at > 0.05) return;
    const chord = hits[1].at - hits[0].at;
    if (chord < least) { least = chord; at = [x, y]; }
  };
  for (let i = 0, x = box.min[0] + step / 2; x < box.max[0]; x += step, i++) {
    for (let j = 0, y = box.min[1] + step / 2; y < box.max[1]; y += step, j++) probe(x, y, `${i},${j}`);
  }
  // Also away from the base patch, but at least 5 mm inside the outline, where chords do not taper off.
  const reach = Math.ceil(5 / step);
  let inside = Infinity, insideAt = null;
  for (const [cell, [chord, x, y]] of solid) {
    if (chord >= inside) continue;
    const [i, j] = cell.split(',').map(Number);
    if ([[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]].every(([a, b]) => solid.has(`${i + Math.round(a * reach)},${j + Math.round(b * reach)}`))) {
      inside = chord; insideAt = [x, y];
    }
  }
  // The surface is flat between vertices, so the minimum sits at a vertex: aim rays at all of them too.
  for (let i = 0; i < positions.length; i += 3) if (positions[i + 2] < least + 1e-9) probe(positions[i] + 1e-7, positions[i + 1] + 2e-7);
  return { mm: least, at, rays, layered, inside, insideAt };
}

/** Marked points recomputed from the fixture's triangle and barycentric weights. */
export function anchorsOn(anchors, positions, indices) {
  return anchors.map(({ triangle, bary }) => [0, 1, 2].map((k) => bary.reduce((s, w, j) => s + w * positions[3 * indices[3 * triangle + j] + k], 0)));
}

export function largestMove(a, b) {
  let top = 0, at = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
    if (d > top) { top = d; at = i / 3; }
  }
  return { mm: top, vertex: at };
}

/** Cheap numbers that every pose of a sweep reports. */
export function outputs(mesh, request, rest, stations = 9) {
  const grid = shadowGrid(mesh.positions, mesh.indices, 2);
  const hits = grid.crossings(request.press.x + 1e-7, request.press.y + 2e-7);
  const growth = outlineGrowth(rest.positions, mesh.positions, rest.indices, stations);
  return {
    volume: tetraVolume(mesh.positions, mesh.indices),
    heightAtPress: hits.length ? hits.at(-1).at : null,
    left: growth.left.max, right: growth.right.max, front: growth.front.max, back: growth.back.max,
    largestMove: largestMove(rest.positions, mesh.positions).mm,
  };
}

/**
 * Every independent check on one accepted pose. `mesh` holds arrays read back from the export.
 * Returns {checks, measured, failed}; a check is {id, ok, observed, limit, unit, witnesses}.
 */
export function audit(mesh, request, rest, { sections = 48, step = 1.5, stations = 21 } = {}) {
  const { positions, indices } = mesh;
  const checks = [], measured = {};
  const check = (id, ok, observed, limit, unit, witnesses = []) => checks.push({ id, ok: Boolean(ok), observed, limit, unit, witnesses: witnesses.slice(0, 8) });
  const { press, shape } = poseFor(request, rest.height);
  const top = pressHeight(request, rest.height, press);

  let finite = true;
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) { finite = false; break; }
  check('finite', finite, finite ? 0 : 1, 0, '');
  if (!finite) return { checks, measured, failed: ['finite'] };

  let relinked = positions.length === rest.positions.length && indices.length === rest.indices.length ? 0 : Infinity;
  for (let i = 0; i < rest.indices.length && relinked < Infinity; i++) if (indices[i] !== rest.indices[i]) relinked++;
  check('connectivity-frozen', relinked === 0, relinked, 0, 'indices');
  if (mesh.materialIds) {
    let renamed = 0;
    for (let i = 0; i < rest.materialIds.length; i++) if (mesh.materialIds[i] !== rest.materialIds[i]) renamed++;
    check('material-ids', renamed === 0, renamed, 0, 'ids');
  }

  const topo = topology(positions, indices);
  check('closed-and-oriented', topo.ok, Object.values(topo.issues).reduce((a, b) => a + b, 0), 0, 'issues', topo.witnesses);
  measured.euler = topo.euler;
  const quality = triangleQuality(positions, indices, LIMITS.degenerateMm2);
  check('degenerate', quality.degenerate.length === 0, quality.degenerate.length, 0, 'triangles', quality.degenerate);
  measured.smallestAltitudeMm = quality.smallestAltitude;

  const crossed = crossings(positions, indices);
  check('self-crossing', crossed.count === 0, crossed.count, 0, 'pairs', crossed.pairs);
  measured.crossingDepthMm = crossed.deepest;
  const grids = [0, 1, 2].map((axis) => shadowGrid(positions, indices, axis));
  const buried = buriedFaces(positions, indices, 1e-5, grids);
  check('inside-out-faces', buried.length === 0, buried.length, 0, 'triangles', buried.map((f) => f.triangle));
  const folds = foldedEdges(positions, indices, 170);
  measured.sharpestFoldDeg = folds.sharpestDeg;
  measured.foldedEdges = folds.folds.length;

  const volume = tetraVolume(positions, indices), target = targetVolume(request, rest);
  Object.assign(measured, { volumeMm3: volume, targetMm3: target, volumeDriftPct: 100 * (volume / target - 1) });
  check('volume', Math.abs(measured.volumeDriftPct) < LIMITS.volumePct, Math.abs(measured.volumeDriftPct), LIMITS.volumePct, '% of target');
  const cut = integrateSections(positions, indices, 'x', sections);
  measured.sectionVolumeMm3 = cut.volume;
  measured.sectionDisagreementPct = 100 * (cut.volume / volume - 1);
  check('sections-agree', cut.open === 0 && Math.abs(measured.sectionDisagreementPct) < 1, Math.abs(measured.sectionDisagreementPct), 1, '% between tetrahedra and sections');

  const past = (depth, limit) => {
    let deepest = -Infinity;
    const list = [];
    for (let i = 0; i < positions.length; i += 3) {
      const d = depth(positions[i], positions[i + 1], positions[i + 2]);
      if (d > deepest) deepest = d;
      if (d > limit) list.push(i / 3);
    }
    return { deepest, list };
  };
  const box = bounds(positions);
  measured.box = box;
  const support = past((x, y, z) => -z, LIMITS.contactMm);
  check('support', support.list.length === 0, support.deepest, LIMITS.contactMm, 'mm past', support.list);
  for (const [side, plane] of Object.entries(stopPlanes(request, rest.box))) {
    const [axis, sign] = SIDES[side];
    const over = past((...q) => sign * (q[axis] - plane), LIMITS.contactMm);
    check(`stop-${side}`, over.list.length === 0, over.deepest, LIMITS.contactMm, 'mm past', over.list);
  }
  const pressed = past((x, y, z) => z - top(x, y), LIMITS.contactMm);
  check('press-vertices', pressed.list.length === 0, pressed.deepest, LIMITS.contactMm, 'mm past', pressed.list);
  // Between its vertices a flat triangle can cut the rounded press edge; look at 28 points of each, corners, edge middles and centre included.
  let sag = 0;
  const sagging = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [3 * indices[t], 3 * indices[t + 1], 3 * indices[t + 2]];
    if (Math.max(positions[a + 2], positions[b + 2], positions[c + 2]) < box.max[2] - 60) continue;
    let deepest = -Infinity;
    for (let i = 0; i <= 6; i++) for (let j = 0; i + j <= 6; j++) {
      const u = i / 6, v = j / 6, w = 1 - u - v;
      const over = u * positions[a + 2] + v * positions[b + 2] + w * positions[c + 2]
        - top(u * positions[a] + v * positions[b] + w * positions[c], u * positions[a + 1] + v * positions[b + 1] + w * positions[c + 1]);
      if (over > deepest) deepest = over;
    }
    if (deepest > sag) sag = deepest;
    if (deepest > LIMITS.facetMm) sagging.push(t / 3);
  }
  check('press-facets', sagging.length === 0, sag, LIMITS.facetMm, 'mm past, inside flat facets', sagging);

  const chord = thinnestChord(positions, grids[2], box, step);
  Object.assign(measured, { thinnestMm: chord.mm, thinnestAt: chord.at, thinnestInsideMm: chord.inside, thinnestInsideAt: chord.insideAt, rays: chord.rays, layeredRays: chord.layered });
  check('thickness', chord.mm >= request.minThickness - LIMITS.contactMm, chord.mm, request.minThickness, 'mm at least', chord.mm < request.minThickness ? [{ point: chord.at }] : []);

  if (request.base === 'pinned') {
    let moved = 0;
    const list = [];
    for (const v of rest.base) {
      const d = Math.hypot(positions[3 * v] - rest.positions[3 * v], positions[3 * v + 1] - rest.positions[3 * v + 1], positions[3 * v + 2] - rest.positions[3 * v + 2]);
      if (d > moved) moved = d;
      if (d > LIMITS.pinnedMm) list.push(v);
    }
    check('pinned-base', list.length === 0, moved, LIMITS.pinnedMm, 'mm moved', list);
  }

  // Height under the press centre. The rest top may lie lower than the press there; then nothing is pressed.
  const { x, y } = request.press;
  const hits = grids[2].crossings(x + 1e-7, y + 2e-7), restHits = shadowGrid(rest.positions, rest.indices, 2).crossings(x + 1e-7, y + 2e-7);
  measured.heightAtPressMm = hits.length ? hits.at(-1).at : null;
  measured.requestedHeightMm = pressHeight(request, rest.height, shape)(x, y);
  measured.restHeightAtPressMm = restHits.length ? restHits.at(-1).at : null;
  measured.pressCentreOverBase = restHits.length > 0 && restHits[0].at < 0.05;

  const growth = outlineGrowth(rest.positions, positions, rest.indices, stations);
  measured.bulge = Object.fromEntries(Object.entries(growth).map(([side, g]) => [side, g.max]));
  const move = largestMove(rest.positions, positions);
  Object.assign(measured, { largestMoveMm: move.mm, largestMoveVertex: move.vertex });
  return { checks, measured, failed: checks.filter((c) => !c.ok).map((c) => c.id) };
}
