// Names of locks as the core reports them, matched to controls and to plain words.
import { stationText } from './dom.js';

const PLAIN = {
  length: 'Length lock', handles: 'Handles', 'tangent lengths': 'Tangent lengths', twist: 'Twist', hold: 'Hold setting', aspect: 'Aspect of the interior stations',
  perimeter: 'Perimeter of the interior stations', 'station perimeter': 'Station perimeter', 'sector offsets': 'Sector offsets', 'minimum area': 'Minimum area', 'inlet loop': 'Inlet loop', 'outlet loop': 'Outlet loop',
  'inlet flange': 'Inlet flange', 'outlet flange': 'Outlet flange', obstacle: 'Beam', connectivity: 'Mesh connectivity', cover: 'Cover',
};
const INTERIOR = [1, 2, 3];
const STATION = [0, 0.35, 0.6, 0.85, 1];

export function plainLock(lock) {
  const m = /^station (\S+) (\w+)$/.exec(lock);
  if (m) return `${m[2][0].toUpperCase()}${m[2].slice(1)} at station ${stationText(Number(m[1]))}`;
  return PLAIN[lock] ?? lock[0].toUpperCase() + lock.slice(1);
}

/** Control key(s) a lock name points at, and the stations it concerns. */
export function lockTarget(lock) {
  const m = /^station (\S+) (\w+)$/.exec(lock);
  if (m) return { keys: [`section ${m[2]}`], stations: [STATION.indexOf(Number(m[1]))] };
  if (lock === 'aspect' || lock === 'perimeter' || lock === 'roundness') return { keys: [`section ${lock}`], stations: INTERIOR };
  if (lock === 'station perimeter') return { keys: ['section perimeter'], stations: INTERIOR };
  if (lock === 'sector offsets') return { keys: ['section offsets'], stations: INTERIOR };
  return { keys: [lock], stations: [] };
}

/** Which locks to mark for the current diagnosis: the cause, and for a flange conflict the station too. */
export function lockedBy(app) {
  const { state, value } = app.explanation, issue = app.session.attempt.issues[0];
  if (state === 'none') return [];
  const cause = value?.cause ?? issue?.locks[0];
  if (!cause) return [];
  const other = / loop$/.test(cause) ? (value?.locks ?? issue?.locks ?? []).find((l) => l !== cause && l !== 'outlet loop') : null;
  return other ? [cause, other] : [cause];
}

/** Changes a designer can choose for this conflict. Nothing here is applied without a click. */
export function remedies(app) {
  const { attempt } = app.session, { request } = app.doc, issue = attempt.issues[0], value = app.explanation.value, out = [];
  const adapter = (side, key, v, label) => out.push({ label, apply: (d) => { d.request.adapters[side][key] = v; } });
  if (issue) {
    const side = issue.locks.includes('inlet loop') ? 'inlet' : 'outlet';
    if (issue.code === 'FLANGE_PERIMETER_CONFLICT' || issue.code === 'FLANGE_SHAPE_CONFLICT') {
      adapter(side, 'station', 'recut-loop', 'Recut flange loop to match');
      adapter(side, 'station', 'from-loop', 'Use the loop as the section');
    }
    if (issue.code === 'OUTLET_PHASE_MISMATCH') {
      adapter('outlet', 'phase', 'twist', 'Turn the duct into the mark');
      adapter('outlet', 'phase', 'relabel', 'Move the seam start');
    }
    if (issue.code === 'LOOP_NEEDS_RESAMPLING') adapter(side, 'resample', 'arc-length', 'Resample the loop');
    if (issue.code === 'LOOP_ORDER_REVERSED') adapter(side, 'order', 'reverse', 'Reverse the loop order');
    if (issue.locks[0] === 'length' && request.route.lengthLock.enabled) out.push({ label: 'Release the length lock', apply: (d) => { d.request.route.lengthLock.enabled = false; } });
    return out;
  }
  if (value?.cause === 'hold') out.push({ label: 'Hold perimeter', apply: (d) => { d.request.hold = 'perimeter'; } });
  const trial = value?.trials.find((t) => t.resolves && t.needed);
  if (!trial) return out;
  const { lock, needed } = trial;
  if (needed.handleShift !== undefined) {
    out.push({ label: lock === 'length' ? 'Set that length' : 'Slide the handles', apply: (d) => {
      const { route } = d.request, l = Math.hypot(...route.lengthLock.direction);
      route.handles = route.handles.map((p) => p.map((v, k) => v + (route.lengthLock.direction[k] / l) * needed.handleShift));
      if (route.lengthLock.enabled) route.lengthLock.target = needed.length;
    } });
  }
  if (needed.aspect !== undefined) out.push({ label: 'Flatten to that aspect', apply: (d) => { for (const k of INTERIOR) d.request.stations[k].aspect = Math.max(d.request.stations[k].aspect, needed.aspect); } });
  if (needed.perimeterScale !== undefined) out.push({ label: 'Cut those perimeters', apply: (d) => { for (const k of INTERIOR) d.request.stations[k].perimeter *= needed.perimeterScale; } });
  return out;
}
