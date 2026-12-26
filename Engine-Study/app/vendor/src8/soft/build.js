// build(request, fixture): one pose from a request, or a classified failure.

import { signedVolume, boundingBox } from './measure.js';
import { validateRequest } from './request.js';
import { poseOf, pressGeometry } from './press.js';
import { solveFlow } from './flow.js';
import { createMap, layerProfile } from './deform.js';
import { prepare } from './rest.js';
import { displacementFields, trackAnchors, trackSections, contactPatches, sideBulges, columnAt } from './observe.js';
import { verifyPose } from './verify.js';

const BLEND = 0.6;        // rounding of the press contact edge, as a fraction of local travel
const MAX_SCALE = 6;      // largest flow scale tried; 1 refills the volume to first order
const VOLUME_TOLERANCE = 1e-8; // relative
const UNRESOLVED_TOUCH = 1e-4; // relative volume

const SIDES = [['left', 0, -1], ['right', 0, 1], ['front', 1, -1], ['back', 1, 1]];

function emptyResult(request, fixture) {
  return {
    schema: 'smcs.result/1', status: 'invalid-input', verification: 'failed', failure: null, checks: [],
    request, fixtureId: fixture?.id ?? null, pose: null, mesh: null, anchors: null, markedSections: null,
    fields: null, contact: null, bulge: null, requested: null, achieved: null, capacity: null, solver: null,
  };
}

export function build(request, fixture, { validation = 'full' } = {}) {
  const result = emptyResult(structuredClone(request), fixture);
  const fail = (status, failure) => Object.assign(result, { status, failure: { bound: null, requested: null, witnesses: [], ...failure } });

  const issues = validateRequest(request);
  if (issues.length) {
    return fail('invalid-input', { code: 'request', message: issues.map((i) => `${i.path}: ${i.message}`).join('; '), witnesses: issues });
  }
  const rest = prepare(fixture);
  if (!rest.ok) {
    result.checks = rest.report.checks;
    const [first] = rest.issues;
    return fail('invalid-input', {
      code: `mesh-${first.id}`,
      message: first.message ?? `Rest mesh is not usable: "${first.id}" found ${first.observed} ${first.unit}`,
      witnesses: first.witnesses,
    });
  }

  const pose = poseOf(request, rest.height);
  result.pose = pose;
  // The shape follows the shape phase. After an incomplete recovery the press itself is higher up.
  const shaper = pressGeometry(request, rest.height, pose.shapeTravelMm, pose.shapeTiltDeg);
  const press = pressGeometry(request, rest.height, pose.travelMm, pose.tiltDeg);
  const stopPlanes = {};
  for (const [side, axis, sign] of SIDES) {
    const stop = request.stops[side];
    stopPlanes[side] = stop.enabled ? (sign < 0 ? rest.box.min[axis] : rest.box.max[axis]) + sign * stop.gap : null;
  }
  const targetRatio = 1 - (1 - (request.volume.targetRatio ?? 1)) * pose.shapePhase;
  const targetVolume = targetRatio * rest.volume;
  result.requested = {
    compression: request.compression * pose.shapePhase, compressionFullLoad: request.compression,
    heightMm: rest.height - pose.shapeTravelMm, volumeMm3: targetVolume, volumeRatio: targetRatio,
    tiltDeg: request.press.tiltDeg, minThicknessMm: request.minThickness,
  };

  const gap = pressSupportGap(rest, shaper);
  if (gap.value < request.minThickness) {
    return fail('infeasible', {
      code: 'thickness-bound',
      message: `The press comes within ${gap.value.toFixed(2)} mm of the support over the sample; ${request.minThickness} mm must remain`,
      bound: { name: 'press-support-gap', value: gap.value, unit: 'mm', sense: 'max' },
      requested: { value: request.minThickness, unit: 'mm' }, witnesses: [gap.at],
    });
  }
  const enclosure = enclosureVolume(stopPlanes, shaper);
  result.capacity = { enclosureMm3: enclosure, openTop: enclosure === null, pressOnlyMm3: null };
  if (enclosure !== null && targetVolume > enclosure) {
    return fail('infeasible', {
      code: 'enclosure-bound',
      message: `Four stops, support and press enclose ${enclosure.toFixed(0)} mm³; the target volume is ${targetVolume.toFixed(0)} mm³`,
      bound: { name: 'enclosure-volume', value: enclosure, unit: 'mm³', sense: 'max' },
      requested: { value: targetVolume, unit: 'mm³' },
    });
  }

  const solved = request.model === 'calibration'
    ? solveUniform(rest, fixture, targetRatio, pose.shapeTravelMm)
    : solveLocalized(rest, fixture, request, shaper, pose.shapeTravelMm, targetVolume);
  result.capacity.pressOnlyMm3 = solved.pressOnly;
  result.solver = solved.solver;
  if (solved.failure) return fail(solved.failure.status, solved.failure.detail);

  const { current, mapPoints } = solved;
  const { indices, materialIds, regionIds, positions } = fixture.mesh;
  const volume = signedVolume(current, indices);
  const checks = verifyPose({
    rest: positions, current, indices, interior: rest.interior, topVertices: rest.topVertices, baseVertices: rest.baseVertices,
    heightAt: press.heightAt, stopPlanes, minThickness: request.minThickness, volume, targetVolume,
    pinned: request.base === 'pinned', mapPoints,
  }, validation === 'full');
  result.checks = checks;
  const failed = checks.filter((c) => c.status === 'fail');
  if (failed.length) {
    const [first] = failed;
    // Flat triangles cut a rounded press edge less the smaller they are.
    const hint = first.id === 'press-facets' ? '. A finer mesh may resolve it' : '';
    return fail('numerical-failure', {
      code: `check-${first.id}`,
      message: `A shape was found but failed "${first.id}": observed ${Number(first.observed).toPrecision(4)} ${first.unit}, limit ${first.limit}${hint}`,
      bound: null, requested: { value: first.limit, unit: first.unit }, witnesses: first.witnesses,
    });
  }

  result.status = 'ok';
  result.verification = checks.some((c) => c.status === 'skipped') ? 'unverified' : 'verified';
  result.mesh = { positions: current, indices, restPositions: positions, materialIds, regionIds, regions: fixture.regions, boundaryLoops: [] };
  result.anchors = trackAnchors(fixture, current);
  result.markedSections = trackSections(rest.sections, positions, current);
  result.fields = displacementFields(positions, current, indices);
  result.contact = contactPatches(current, indices, press.heightAt, stopPlanes);
  result.bulge = sideBulges(rest.facing, positions, current);
  result.achieved = achievedValues(request, rest, result, volume, targetVolume);
  return result;
}

function achievedValues(request, rest, { mesh, fields, checks, pose }, volume, targetVolume) {
  const box = boundingBox(mesh.positions);
  const column = columnAt(mesh.positions, mesh.indices, request.press.x, request.press.y);
  // The press centre can lie beside the material. There is then no height to report.
  const heightMm = column ? column.top : null;
  let maxDisplacementMm = 0;
  for (const m of fields.displacementMagnitude) if (m > maxDisplacementMm) maxDisplacementMm = m;
  return {
    compression: column ? 1 - column.top / rest.height : null,
    heightMm, maxHeightMm: box.max[2],
    volumeMm3: volume, volumeRatio: volume / rest.volume, volumeErrorPct: 100 * (volume / targetVolume - 1),
    minThicknessMm: checks.find((c) => c.id === 'min-thickness').observed,
    expansionX: (box.max[0] - box.min[0]) / (rest.box.max[0] - rest.box.min[0]),
    expansionY: (box.max[1] - box.min[1]) / (rest.box.max[1] - rest.box.min[1]),
    maxDisplacementMm, tiltDeg: pose.tiltDeg,
  };
}

/** Smallest distance from the press to the support over the part of the rest sample it presses on. */
function pressSupportGap(rest, press) {
  let value = Infinity, at = null;
  const { x0, y0, dx, dy, nx, ny, top } = rest.raster;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    if (top[i * ny + j] === -Infinity) continue;
    const x = x0 + i * dx, y = y0 + j * dy;
    const z = press.heightAt(x, y);
    if (z < top[i * ny + j] && z < value) { value = z; at = [x, y, z]; }
  }
  return { value, at };
}

/** Free volume (mm³) between four stops, the support and a press that covers them; null when open. */
function enclosureVolume(stops, press) {
  if (SIDES.some(([side]) => stops[side] === null)) return null;
  const { left, right, front, back } = stops;
  for (const [x, y] of [[left, front], [right, front], [right, back], [left, back]]) {
    if (press.outside(x, y) > press.softness) return null;
  }
  // The press surface is smooth and shallow here, so a fine midpoint sum is accurate far below 1 mm³.
  const n = 400, dx = (right - left) / n, dy = (back - front) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    sum += Math.max(0, press.heightAt(left + (i + 0.5) * dx, front + (j + 0.5) * dy));
  }
  return sum * dx * dy;
}

/** Uniform calibration: the height is cut everywhere and both horizontal axes grow by one factor. */
function solveUniform(rest, fixture, targetRatio, travel) {
  const down = 1 - travel / rest.height;
  const factor = Math.sqrt(targetRatio / down);
  const mapPoints = (points) => points.map((v, i) => v * (i % 3 === 2 ? down : factor));
  return { current: mapPoints(fixture.mesh.positions), mapPoints, pressOnly: rest.volume * down, solver: { flowScale: factor, iterations: 0 } };
}

function solveLocalized(rest, fixture, request, press, travel, targetVolume) {
  const { positions, indices } = fixture.mesh;
  const blend = BLEND * travel;
  const setup = { press, blend, profile: layerProfile(request.base, 0, press.z0), stops: request.stops, box: rest.box };
  const volumeOf = (points) => signedVolume(points, indices);
  let iterations = 0;
  const pressed = createMap(positions, rest.column, { ...setup, flow: null }).at(0, new Float64Array(positions.length));
  const pressOnly = volumeOf(pressed);
  const missing = 1 - pressOnly / targetVolume;
  // Below the volume the press leaves, the flow runs inward; this is reported as a negative scale.
  const direction = missing > 0 ? 1 : -1;
  const done = (current, scale, flow) => ({
    current, pressOnly, solver: { flowScale: scale === 0 ? 0 : direction * scale, iterations },
    mapPoints: (points) => createMap(points, rest.columnsOf(points), { ...setup, flow }).at(scale, new Float64Array(points.length)),
  });
  const stopWith = (status, detail) => ({ pressOnly, solver: { flowScale: null, iterations }, failure: { status, detail } });
  const wanted = { value: targetVolume, unit: 'mm³' };
  if (Math.abs(missing) <= VOLUME_TOLERANCE) return done(pressed, 0, null);

  const flow = solveFlow(rest, {
    press, blend, request, reach: setup.profile.max,
    deficit: targetVolume - pressOnly, swell: Math.max(0, Math.log(targetVolume / rest.volume)),
  });
  // A touch smaller than the flow grid can resolve drives no flow. Its volume error stays as it is.
  if (!flow && missing < UNRESOLVED_TOUCH) return done(pressed, 0, null);

  if (flow) setup.profile = layerProfile(request.base, flow.sideTravel, press.z0);
  const map = createMap(positions, rest.column, { ...setup, flow });
  const current = new Float64Array(positions.length);
  // Relative volume error at a flow scale, signed so that it grows with the scale either way.
  const error = (scale) => {
    iterations++;
    return direction * (volumeOf(map.at(scale, current)) / targetVolume - 1);
  };
  let low = 0, errorLow = -Math.abs(missing), high = 1, errorHigh = flow ? error(high) : errorLow;
  while (flow && errorHigh < 0 && high < MAX_SCALE) {
    low = high; errorLow = errorHigh;
    high = Math.min(MAX_SCALE, high * 1.5);
    errorHigh = error(high);
  }
  if (errorHigh < 0) {
    const best = (1 + direction * Math.max(errorLow, errorHigh)) * targetVolume;
    const [most, name, sense] = direction > 0 ? ['at most', 'best-volume-reached', 'max'] : ['no less than', 'smallest-volume-reached', 'min'];
    return stopWith('numerical-failure', {
      code: 'volume-not-reached',
      message: `The flow model reached ${most} ${best.toFixed(0)} mm³ for the target of ${targetVolume.toFixed(0)} mm³; this is a limit of the model, not a proof`,
      bound: { name, value: best, unit: 'mm³', sense }, requested: wanted,
    });
  }

  // Regula falsi with the Illinois rule: keeps the bracket and converges superlinearly.
  let kept = 0;
  for (let i = 0; i < 60; i++) {
    const scale = (low * errorHigh - high * errorLow) / (errorHigh - errorLow);
    const value = error(scale);
    if (Math.abs(value) <= VOLUME_TOLERANCE) return done(current, scale, flow);
    if (value < 0) {
      low = scale; errorLow = value;
      if (kept === -1) errorHigh /= 2;
      kept = -1;
    } else {
      high = scale; errorHigh = value;
      if (kept === 1) errorLow /= 2;
      kept = 1;
    }
  }
  return stopWith('numerical-failure', { code: 'volume-search', message: 'The volume search did not converge', requested: wanted });
}
