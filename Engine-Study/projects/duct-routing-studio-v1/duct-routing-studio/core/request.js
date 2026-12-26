// Request schema: defaults, structure and domain. Out-of-domain input is refused, never clamped.
import { DuctIssue, STATUS } from './errors.js';
import { SECTORS } from './section.js';
import { STATION_SAMPLES, AROUND_SAMPLES } from './topology.js';

export const REQUEST_SCHEMA = 'duct-request/1';
export const STATIONS = Object.freeze([0, 0.35, 0.6, 0.85, 1]);

export const DOMAIN = Object.freeze({
  tangentLength: [0.05, 50], perimeter: [0.05, 100], aspect: [0.2, 12], roundness: [0.25, 1],
  offsetPerPerimeter: [-0.15, 0.15], twistDeg: [-360, 360], coverOffset: [0.02, 20], coverTiltDeg: [-60, 60],
  coverLateral: [-5, 5], shoulderScale: [0.3, 1.2], closureHeight: [0.02, 10], targetLength: [1e-3, 1e4],
});

export function defaultRequest() {
  const third = 10 / 3;
  return {
    schema: REQUEST_SCHEMA, units: 'du',
    route: {
      handles: [[third, 0, 0], [2 * third, 0, 0]], tangentLengths: [third / 3, third / 3],
      lengthLock: { enabled: false, target: 10, direction: [0, 0, -1] },
    },
    stations: STATIONS.map((s) => ({ s, perimeter: 4, aspect: 1, roundness: 1, offsets: [0, 0, 0, 0] })),
    hold: 'perimeter',
    twist: { stationsDeg: [0, 0, 0, 0, 0] },
    outlet: { mode: 'open', cover: { offset: 0.35, lateral: [0, 0], tiltDeg: [0, 0], shoulderScale: 0.85, closureHeight: 0.3 } },
    adapters: { inlet: { resample: null, order: null, station: null }, outlet: { resample: null, order: null, station: null, phase: null } },
    requirements: { clearance: 0.1, minArea: null },
    sampling: { stations: 80, around: 64 },
  };
}

const bad = (code, message, d) => new DuctIssue(STATUS.UNSUPPORTED, code, message, { stage: 'request', ...d });

function merge(base, over, path) {
  if (over === undefined) return base;
  if (Array.isArray(base)) {
    if (!Array.isArray(over) || over.length !== base.length) throw bad('REQUEST_MALFORMED', `${path} must be an array of ${base.length}.`, { requested: over });
    return base.map((b, i) => merge(b, over[i], `${path}[${i}]`));
  }
  if (base && typeof base === 'object') {
    if (!over || typeof over !== 'object' || Array.isArray(over)) throw bad('REQUEST_MALFORMED', `${path} must be an object.`, { requested: over });
    for (const k of Object.keys(over)) if (!Object.hasOwn(base, k)) throw bad('UNKNOWN_FIELD', `${path}.${k} is not part of ${REQUEST_SCHEMA}.`, { requested: k });
    return Object.fromEntries(Object.keys(base).map((k) => [k, merge(base[k], over[k], `${path}.${k}`)]));
  }
  if (typeof base === 'number' && !Number.isFinite(over)) throw bad('NOT_FINITE', `${path} must be a finite number.`, { requested: String(over) });
  if (typeof base === 'boolean' && typeof over !== 'boolean') throw bad('REQUEST_MALFORMED', `${path} must be true or false.`, { requested: over });
  return over;
}
const inside = (v, [lo, hi], name, lock, unit) => {
  if (!(v >= lo && v <= hi)) throw bad('PARAMETER_OUT_OF_DOMAIN', `${name} = ${v} is outside the supported range ${lo} to ${hi}.`, { locks: [lock ?? name], requested: v, achieved: [lo, hi], unit, suggest: `Use a value from ${lo} to ${hi}.` });
};
const oneOf = (v, list, name) => {
  if (!list.includes(v)) throw bad('UNSUPPORTED_OPTION', `${name} = ${JSON.stringify(v)} is not one of ${JSON.stringify(list)}.`, { locks: [name], requested: v });
};

export function normalizeRequest(input = {}) {
  const r = merge(defaultRequest(), input, 'request');
  if (r.schema !== REQUEST_SCHEMA) throw bad('REQUEST_VERSION', `Expected ${REQUEST_SCHEMA}, got ${r.schema}.`, { requested: r.schema });
  if (r.units !== 'du') throw bad('REQUEST_UNITS', 'Lengths are abstract design units ("du"). Convert before calling build().', { requested: r.units });
  r.route.tangentLengths.forEach((v, i) => inside(v, DOMAIN.tangentLength, `${i ? 'outlet' : 'inlet'} tangent length`, 'tangent lengths', 'du'));
  if (r.route.lengthLock.enabled) {
    inside(r.route.lengthLock.target, DOMAIN.targetLength, 'target length', 'length', 'du');
    if (!(Math.hypot(...r.route.lengthLock.direction) > 1e-9)) throw bad('SLACK_DIRECTION_ZERO', 'The length lock needs a non-zero slack direction.', { locks: ['length'] });
  }
  r.stations.forEach((st, k) => {
    if (st.s !== STATIONS[k]) throw bad('STATION_MOVED', `Station ${k} is fixed at ${STATIONS[k]}.`, { requested: st.s });
    inside(st.perimeter, DOMAIN.perimeter, `station ${st.s} perimeter`, `station ${st.s} perimeter`, 'du');
    inside(st.aspect, DOMAIN.aspect, `station ${st.s} aspect`, `station ${st.s} aspect`, 'ratio');
    inside(st.roundness, DOMAIN.roundness, `station ${st.s} roundness`, `station ${st.s} roundness`, 'ratio');
    st.offsets.forEach((o, j) => inside(o, DOMAIN.offsetPerPerimeter.map((v) => v * st.perimeter), `station ${st.s} ${SECTORS[j]} offset`, `station ${st.s} offsets`, 'du'));
  });
  oneOf(r.hold, ['perimeter', 'area'], 'hold');
  r.twist.stationsDeg.forEach((v, k) => inside(v, DOMAIN.twistDeg, `station ${STATIONS[k]} twist`, 'twist', 'deg'));
  if (r.twist.stationsDeg[0] !== 0) throw bad('INLET_TWIST_FIXED', 'The inlet mark defines zero twist, so station 0 twist must be 0.', { locks: ['inlet loop', 'twist'], requested: r.twist.stationsDeg[0], achieved: 0, unit: 'deg' });
  oneOf(r.outlet.mode, ['open', 'cover'], 'outlet.mode');
  const c = r.outlet.cover;
  if (r.outlet.mode === 'cover') {
    inside(c.offset, DOMAIN.coverOffset, 'cover offset', 'cover offset', 'du');
    c.tiltDeg.forEach((v) => inside(v, DOMAIN.coverTiltDeg, 'cover tilt', 'cover tilt', 'deg'));
    c.lateral.forEach((v) => inside(v, DOMAIN.coverLateral, 'cover lateral shift', 'cover lateral', 'du'));
    inside(c.shoulderScale, DOMAIN.shoulderScale, 'shoulder scale', 'shoulder scale', 'ratio');
    inside(c.closureHeight, DOMAIN.closureHeight, 'closure height', 'closure height', 'du');
  }
  for (const side of ['inlet', 'outlet']) {
    const a = r.adapters[side];
    oneOf(a.resample, [null, 'arc-length'], `adapters.${side}.resample`);
    oneOf(a.order, [null, 'reverse'], `adapters.${side}.order`);
    oneOf(a.station, [null, 'from-loop', 'recut-loop'], `adapters.${side}.station`);
  }
  oneOf(r.adapters.outlet.phase, [null, 'twist', 'relabel'], 'adapters.outlet.phase');
  if (r.requirements.minArea !== null && !Number.isFinite(r.requirements.minArea)) throw bad('NOT_FINITE', 'requirements.minArea must be null or a number.', {});
  oneOf(r.sampling.stations, STATION_SAMPLES, 'sampling.stations');
  oneOf(r.sampling.around, AROUND_SAMPLES, 'sampling.around');
  return r;
}

const known = (o, keys, path) => {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad('UNKNOWN_FIELD', `${path}.${k} is not part of the fixture schema.`, { requested: k });
};
export function checkFixture(f) {
  if (!f || typeof f !== 'object' || !f.flanges || typeof f.flanges !== 'object') throw bad('FLANGE_MALFORMED', 'The fixture needs flanges.inlet and flanges.outlet.', { locks: ['inlet flange', 'outlet flange'] });
  known(f, ['schema', 'name', 'description', 'flanges', 'obstacle'], 'fixture');
  known(f.flanges, ['inlet', 'outlet'], 'fixture.flanges');
  for (const side of ['inlet', 'outlet']) if (f.flanges[side] && typeof f.flanges[side] === 'object') known(f.flanges[side], ['origin', 'tangent', 'loop', 'mark'], `fixture.flanges.${side}`);
}

export function normalizeObstacle(o) {
  if (o === null || o === undefined) return null;
  known(o, ['name', 'center', 'size', 'yawDeg'], 'fixture.obstacle');
  const ok = [o.center, o.size].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) && o.size.every((v) => v > 0) && Number.isFinite(o.yawDeg ?? 0);
  if (!ok) throw bad('OBSTACLE_MALFORMED', 'The obstacle needs a finite center, a positive size and an optional yawDeg.', { locks: ['obstacle'] });
  return { name: o.name ?? 'obstacle', center: o.center.slice(), size: o.size.slice(), yawDeg: o.yawDeg ?? 0 };
}
