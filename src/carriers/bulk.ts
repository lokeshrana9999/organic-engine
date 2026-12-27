// Bulk body: ovals lofted along a spine and closed smoothly at both ends. One section gives an
// ellipsoid (a flower base, a pad); several along a bent spine give a torso.
//
// Going from end to end by an angle g, the station is (1 - cos g) / 2 and every section is scaled
// by sin g. With one section that is exactly an ellipsoid, and with any smooth sections the body
// is as smooth at its two ends as anywhere else.
import type { Vec3 } from '../contract/types.ts';
import { Route } from '../math/curve.ts';
import { between, smooth, type Fn } from '../math/interpolate.ts';
import { reject, unit } from '../math/vec.ts';
import { readEffects, type Effect } from './effects.ts';
import { Reader, type Hold, type Made } from './input.ts';
import { SweepCarrier, type Outline, type Section } from './sweep.ts';
import { LINE_WAYS, turnedBy } from './turned.ts';

export interface BulkSection {
  /** Position along the spine, between 0 and 1, ends excluded. */
  at: number;
  /** Full size in mm across the frame's side direction, and across the direction square to it. */
  width: number;
  height: number;
}

export interface BulkSpec {
  part: string;
  /** Spine from one end of the body to the other, mm. The body starts and ends exactly there. */
  spine: readonly Vec3[];
  sections: readonly BulkSection[];
  /** Blunter (above 1) or more pointed (below 1) ends than the nearest section alone would give. */
  fullness?: { start?: number; end?: number };
  /** Direction of the sections' width at the start. Default: a world axis well away from the spine. */
  up?: Vec3;
  /** What the front faces at the start: the way a bend above 0 goes. A sway above 0 goes to tangent x front. Default: `up`. */
  facing?: Vec3;
  /** Turn the spine further without changing its length, and with it the sections. */
  effects?: readonly Effect[];
  /** Where it is cut off square, as shares of the spine: an end that has one is open there, for a wall to be made of the surface. */
  open?: { start?: number; end?: number };
  /** What stays put, measured from the start. Default: nothing. */
  hold?: Hold;
}

const AXES = ['width', 'height'] as const;

export function makeBulk(spec: BulkSpec): Made {
  const read = new Reader(spec?.part);
  if (!read.fields(spec, ['part', 'spine', 'sections', 'fullness', 'up', 'facing', 'effects', 'open', 'hold'])) return read.failed();
  const points = read.points('spine', spec.spine);
  const sections = Array.isArray(spec.sections) ? (spec.sections as readonly BulkSection[]) : [];
  if (!sections.length) read.refuse('no-sections', 'sections needs at least one { at, width, height }.', { observed: 0, limit: 1, unit: 'count' });
  const rows = sections.map((q, i) => {
    if (!read.fields(q, ['at', 'width', 'height'], `sections[${i}]`)) return { at: NaN, width: NaN, height: NaN };
    return {
      at: read.number(`sections[${i}].at`, q.at),
      width: read.number(`sections[${i}].width`, q.width, { above: 0, unit: 'mm' }),
      height: read.number(`sections[${i}].height`, q.height, { above: 0, unit: 'mm' }),
    };
  });
  read.fields(spec.fullness ?? {}, ['start', 'end'], 'fullness');
  const blunt = { min: 0.1, max: 3, unit: 'ratio' } as const;
  const first = read.number('fullness.start', spec.fullness?.start ?? 1, blunt);
  const final = read.number('fullness.end', spec.fullness?.end ?? 1, blunt);
  const up = spec.up === undefined ? undefined : read.direction('up', spec.up);
  const hold = spec.hold === undefined ? undefined : read.hold(spec.hold, { length: 0, fade: 1 });
  const facing = spec.facing === undefined ? undefined : read.direction('facing', spec.facing), effects = readEffects(read, spec.effects, LINE_WAYS, {}).filter((e) => e.amount !== 0);
  if (!read.issues.length) read.positions('sections', rows.map((q) => q.at), 'inside');
  if (read.issues.length) return read.failed();
  if (up || facing) {
    const { tangent } = new Route(points).at(0);
    if (up) read.notParallel('the start of the spine', tangent, 'up', up);
    if (facing) read.notParallel('the start of the spine', tangent, 'facing', facing);
    if (read.issues.length) return read.failed();
  }

  const base = new Route(points, up), L = base.length;
  if (!(base.slowest > 0.02)) {
    read.refuse('centreline-cusp', `The spine of '${read.part}' almost stops and turns back on itself, so it has no usable direction there.`,
      { observed: base.slowest, limit: 0.02, unit: 'ratio', hint: 'Space the points more evenly, or move the one that doubles back.' });
    return read.failed('infeasible');
  }

  // Half-axes before the closing scale: dividing by it makes the finished body pass through the
  // sizes that were asked for. The spline is curvature-continuous, so it may overshoot; check it.
  const places = between([0, ...rows.map((q) => q.at), 1], 64);
  const axis = (name: 'width' | 'height'): Fn => {
    const at = rows.map((q) => q.at), y = rows.map((q) => q[name] / 2 / (2 * Math.sqrt(q.at * (1 - q.at))));
    const fn = smooth([0, ...at, 1], [y[0] * first, ...y, y[y.length - 1] * final]);
    const least = Math.min(...y) * Math.min(1, first, final) * 0.25;
    for (const t of places) {
      const got = fn(t)[0];
      if (!(got >= least)) {
        read.refuse('section-pinch', `The ${name} of '${read.part}' swings to almost nothing at ${t.toFixed(2)}, between the sections that were given.`,
          { at: base.at(L * t).point, observed: got, limit: least, unit: 'mm', hint: 'Add a section there, or make neighbouring sections less different.' });
        break;
      }
    }
    return (s) => {
      const [q, q1, q2] = fn(s / L);
      return [q, q1 / L, q2 / (L * L)];
    };
  };
  const [a, b] = AXES.map(axis);
  if (read.issues.length) return read.failed('infeasible');

  const thick = (q: { width: number; height: number }): number => Math.min(q.width, q.height) / 2;
  const turned = turnedBy(read, base, effects, [thick(rows[0]), thick(rows[rows.length - 1])], () => { const { side, tangent } = base.at(0); return unit(reject(facing ?? up ?? side, tangent)); });
  if (!turned) return read.failed();
  const { route, spin, shares } = turned;

  const section = (s: number): Section => ({ a: a(s), b: b(s), roll: spin ? spin(Math.min(s, L)) : [0, 0, 0] });
  const [g0, g1] = [spec.open?.start ?? 0, spec.open?.end ?? 1].map((t) => Math.acos(1 - 2 * t)), k = g1 - g0;
  const outline = (v: number): Outline => {
    const g = g0 + k * v, c = Math.cos(g), n = v === 1 && g1 === Math.PI ? 0 : Math.sin(g), h = L / 2;
    return { s: [h * (1 - c), h * n * k, h * c * k * k], f: [n, c * k, -n * k * k], ratio: h * k };
  };
  const carrier = new SweepCarrier({
    part: read.part, kind: 'bulk', route, section, outline, breaks: [0, 1], hold, tables: turned.stations.length > 0 || !!spec.open, places: [...rows.map((q) => q.at), ...turned.stations].map((t) => t * L), ...(shares ? { shares } : {}),
    stations: [...route.stations, ...places.map((t) => t * L), ...(turned.stations.length ? between(turned.stations, 16).map((t) => t * L) : [])].map((s) => (Math.acos(1 - 2 * Math.min(1, s / L)) - g0) / k).filter((v) => v >= 0 && v <= 1),
  });
  const faults = carrier.faults();
  return faults.length ? { status: 'infeasible', issues: faults } : { status: 'ok', carrier, issues: [] };
}
