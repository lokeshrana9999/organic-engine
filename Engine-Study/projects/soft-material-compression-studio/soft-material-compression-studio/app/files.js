// Export and import: measurements, section outlines, snapshots and replayable comparisons.
import {
  exportComparison, exportFixture, exportSnapshot, loadComparison, loadFixture, loadSnapshot, measurementRow, toCSV,
} from '../core/index.js';
import { SIDES } from './engine.js';

/** 21 poses: press down in tenths of the stroke, then lift in tenths. */
const CYCLE = Array.from({ length: 21 }, (_, i) => Number((i / 10).toFixed(1)));

export async function measurementsCSV(engine, onProgress) {
  const poses = await engine.sweep(CYCLE, onProgress);
  return toCSV(poses.flatMap((pose) => SIDES.map((name) => ({ sample: name, ...measurementRow(pose[name].result) }))));
}

export async function comparisonJSON(engine, onProgress) {
  const poses = await engine.sweep(CYCLE, onProgress);
  const { A, B } = engine.requests();
  return JSON.stringify(exportComparison({
    motion: A.request,
    samples: [A.fixture, B.fixture],
    poses: poses.flatMap(({ phase, ...pose }) => SIDES.map((name) => {
      const { request, result } = pose[name];
      return {
        sample: name, fixtureId: result.fixtureId, phase, request,
        status: result.status, verification: result.verification, failure: result.failure, measurement: measurementRow(result),
      };
    })),
  }));
}

/** Options of one sample as stored in a design, read back from a core request. */
export function sampleFromRequest(request, shape) {
  const { model, base, spread, stops, volume, recovery, minThickness } = request;
  return { ...shape, model, base, spread, stops, volume, recovery, minThickness };
}

export const motionFromRequest = ({ compression, phase, press }) => ({ compression, phase, press });

export function readComparison(text, engine) {
  const { motion, samples, poses } = loadComparison(text);
  const design = { motion: motionFromRequest(motion), samples: {} };
  SIDES.forEach((name, i) => {
    const fixture = samples[i] ?? samples[0];
    const own = poses.find((p) => (p.sample ? p.sample === name : p.fixtureId === fixture.id));
    design.samples[name] = sampleFromRequest(own?.request ?? motion, engine.shapeOf(fixture));
  });
  return { design, poses };
}

/** Rebuild every stored pose and report how far the stored measurements are from the new ones. */
export async function replayComparison({ design, poses }, engine, onProgress) {
  let largest = 0;
  let changed = 0;
  for (const [i, pose] of poses.entries()) {
    const name = pose.sample ?? SIDES.find((side) => engine.fixtureFor(design.samples[side]).id === pose.fixtureId);
    const { result } = await engine.verify(pose.request, engine.fixtureFor(design.samples[name]));
    const now = measurementRow(result);
    if (result.status !== pose.status) changed++;
    for (const [key, before] of Object.entries(pose.measurement)) {
      if (typeof before === 'number' && typeof now[key] === 'number') largest = Math.max(largest, Math.abs(now[key] - before) / Math.max(1, Math.abs(before)));
    }
    onProgress((i + 1) / poses.length);
  }
  return { count: poses.length, changed, largest };
}

export function snapshotJSON(slot) {
  const { result, fixture } = slot.pose;
  return JSON.stringify(exportSnapshot({ request: result.request, fixture, result }));
}

export function readSnapshot(text, engine) {
  const { request, fixture, result } = loadSnapshot(text);
  return { motion: motionFromRequest(request), sample: sampleFromRequest(request, engine.shapeOf(fixture)), result };
}

export const readFixture = (text) => loadFixture(text);
export const fixtureJSON = (fixture) => JSON.stringify(exportFixture(fixture));

/** Section outlines on screen as a table, the readable twin of the section plot. */
export function sectionCSV(axis, offset, series) {
  const rows = series.flatMap(({ name, rest, current }) =>
    [['rest', rest], ['current', current]].flatMap(([state, loops]) =>
      loops.flatMap((loop, l) => Array.from({ length: loop.length / 3 }, (_, i) => ({
        sample: name, state, section_axis: axis, section_offset_mm: offset, loop: l, point: i,
        x_mm: loop[3 * i], y_mm: loop[3 * i + 1], z_mm: loop[3 * i + 2],
      })))));
  return toCSV(rows);
}
