// Presses a full, closed shape between two flat sheets. It flattens where they touch it, swells at the sides and keeps its volume.
// How far it is pressed follows from where the sheets stand.
import type { SweepCarrier } from '../../carriers/sweep.ts';
import { MARKS } from '../../contract/types.ts';
import type { Carrier, Issue, Mesh, Vec3 } from '../../contract/types.ts';
import { cross, dot, len, mad, mul, sub, unit } from '../../math/vec.ts';
import { PressedCarrier } from './carrier.ts';
import { pressed, type Press } from './map.ts';

export { PressedCarrier };

/** Most of the height that may be pressed away. */
const LIMIT = 0.4;
/** Edges of the mesh that volumes are taken from, as a share of the size of the shape. */
const FINE = 0.01;
/** How far off flat a face may be, mm, and how far off parallel two of them, degrees. */
const FLAT = 1e-4, PARALLEL = 0.01;
/** Places looked at along each side of a face. */
const GRID = 48;

export interface Pressing { carrier: Carrier; notes: Issue[]; /** Whether anything was pressed away. */ touched: boolean }

/** What has to be known of a shape at rest, whatever presses it. */
interface Rest { mesh: Mesh; volume: number; middle: Vec3 }
const rests = new WeakMap<Carrier, Rest>();
function restOf(plain: SweepCarrier): Rest {
  const known = rests.get(plain);
  if (known) return known;
  const rough = plain.tessellate(plain.charts[0].restSize[0] / 24), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  rough.positions.forEach((x, i) => { low[i % 3] = Math.min(low[i % 3], x); high[i % 3] = Math.max(high[i % 3], x); });
  const mesh = plain.tessellate(FINE * Math.max(...high.map((h, i) => h - low[i]))), made = { mesh, ...bulkOf(mesh, mesh.positions) };
  rests.set(plain, made);
  return made;
}

/** Volume inside a closed mesh with its corners at these places, and the middle of that volume. */
function bulkOf({ indices }: Mesh, at: Float64Array): { volume: number; middle: Vec3 } {
  let volume = 0;
  const sum = [0, 0, 0], o = [at[0], at[1], at[2]];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Vec3 => { const v = 3 * indices[i + k]; return [at[v] - o[0], at[v + 1] - o[1], at[v + 2] - o[2]]; }), six = dot(a, cross(b, c));
    volume += six / 6;
    for (let d = 0; d < 3; d++) sum[d] += (six * (a[d] + b[d] + c[d])) / 24;
  }
  return { volume, middle: [o[0] + sum[0] / volume, o[1] + sum[1] / volume, o[2] + sum[2] / volume] };
}

/** How far the exact shape reaches one way, from a place. The best corners of a mesh are the start; steps get shorter from there. */
function reachOf(plain: SweepCarrier, { positions, uv }: Mesh, from: Vec3, way: Vec3): number {
  const { id } = plain.charts[0], height = (u: number, v: number): number => dot(sub(plain.evaluate(id, u - Math.floor(u), v).point, from), way);
  const seen = Array.from({ length: uv.length / 2 }, (_, i) => i).map((i) => [dot(sub([positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]], from), way), i] as const).sort((x, y) => y[0] - x[0]).slice(0, 6);
  return Math.max(...seen.map(([start, i]) => {
    let best = start, u = uv[2 * i], v = uv[2 * i + 1];
    for (let step = 0.02; step > 1e-10;) {
      let better = false;
      for (const [x, y] of [[u + step, v], [u - step, v], [u, Math.min(1, v + step)], [u, Math.max(0, v - step)]]) { const h = height(x, y); if (h > best) { [best, u, v] = [h, x, y]; better = true; } }
      if (!better) step /= 2;
    }
    return best;
  }));
}

/** The face of a sheet that looks at a place: a point of it, the way it faces, and its outline. */
interface Face { at: Vec3; normal: Vec3; part: string; rows: Vec3[][]; outline: Vec3[] }
function facing(sheet: Carrier, to: Vec3): Face | undefined {
  for (const { id } of sheet.charts.slice(0, 2)) {
    const { point, normal } = sheet.evaluate(id, 0.5, 0.5);
    if (!(dot(sub(to, point), normal) > 0)) continue;
    const place = (i: number, j: number): Vec3 => sheet.evaluate(id, i / GRID, j / GRID).point, line = Array.from({ length: GRID }, (_, i) => i);
    return {
      at: point, normal, part: sheet.part, rows: [...line, GRID].map((j) => [...line, GRID].map((i) => place(i, j))),
      outline: [...line.map((i) => place(i, 0)), ...line.map((j) => place(GRID, j)), ...line.map((i) => place(GRID - i, GRID)), ...line.map((j) => place(0, GRID - j))],
    };
  }
  return undefined;
}

export function press(plain: SweepCarrier, plate: Carrier, base: Carrier): Pressing | Issue[] {
  const name = plain.part, rest = restOf(plain), [top, bottom] = [facing(plate, rest.middle), facing(base, rest.middle)];
  const fault = (code: string, message: string, hint: string, more: Partial<Issue> = {}): Issue[] => [{ code, message, hint, parts: [name], ...more }];
  if (!top || !bottom) return fault('press-not-flat', `'${name}' has its middle inside '${(top ? base : plate).part}', so neither of its faces presses.`, 'Move that sheet to one side of the solid.', { parts: [name, (top ? base : plate).part] });
  const axis = bottom.normal, apart = dot(sub(top.at, bottom.at), axis), tilt = (Math.atan2(len(cross(top.normal, axis)), -dot(top.normal, axis)) * 180) / Math.PI;
  if (tilt > PARALLEL || !(apart > 0)) return fault('press-not-flat', `The faces of '${plate.part}' and '${base.part}' that look at '${name}' are ${tilt.toFixed(2)} degrees off facing each other, and may be ${PARALLEL}.`, 'Give both sheets the same direction, one on each side of the solid.', { parts: [name, plate.part, base.part], observed: tilt, limit: PARALLEL, unit: 'deg' });

  const half = apart / 2, middle = mad(rest.middle, axis, dot(sub(bottom.at, rest.middle), axis) + half), reach = [reachOf(plain, rest.mesh, middle, mul(axis, -1)), reachOf(plain, rest.mesh, middle, axis)] as const;
  const over = reach.map((r) => Math.max(0, r - half)), height = reach[0] + reach[1], share = (over[0] + over[1]) / height;
  if (share > LIMIT + 1e-4) {
    const least = apart + (over[0] + over[1]) - LIMIT * height;
    return fault('pressed-too-far', `'${name}' would lose ${(100 * share).toFixed(1)}% of its height between '${plate.part}' and '${base.part}', and ${100 * LIMIT}% is the most. Their faces are ${apart.toFixed(3)} mm apart and may come as close as ${least.toFixed(3)} mm.`, 'Move them further apart, or make the solid flatter.', { parts: [name, plate.part, base.part], observed: apart, limit: least, unit: 'mm' });
  }

  // One face alone doesn't press: the solid only gives way to it. That is built, since a plate on its way down gets there first, and said.
  const gaps = reach.map((r) => half - r), missed = share > 0 ? gaps.findIndex((g) => g > MARKS.restingDepth) : -1, [far, near] = missed ? [plate, base] : [base, plate];
  const alone: Issue[] = missed < 0 ? [] : [{
    code: 'pressed-from-one-side', parts: [name, far.part, near.part], observed: gaps[missed], limit: MARKS.restingDepth, unit: 'mm',
    message: `'${name}' is flattened by ${over[1 - missed].toFixed(3)} mm where it meets '${near.part}', and '${far.part}' is ${gaps[missed].toFixed(3)} mm away from it, so nothing holds it on that side.`,
    hint: `Bring '${far.part}' closer by more than ${gaps[missed].toFixed(3)} mm to press it, or move '${name}' away from '${near.part}' by ${over[1 - missed].toFixed(3)} mm so that it only rests there.`,
  }];

  // The volume grows with the square of what is added sideways, so three trials say all of it.
  const { mesh } = rest, moved = (swell: number): Float64Array => {
    const by: Press = { middle, axis, half, reach, swell }, out = mesh.positions.slice();
    for (let i = 0; i < out.length; i += 3) out.set(pressed(by, [out[i], out[i + 1], out[i + 2]]).point, i);
    return out;
  };
  let swell = 0;
  if (share > 0) {
    const [none, some, all] = [0, 0.5, 1].map((k) => bulkOf(mesh, moved(k)).volume - rest.volume), two = 2 * (all - 2 * some + none), one = all - none - two;
    swell = (2 * -none) / (one + Math.sqrt(Math.max(0, one * one - 4 * two * none)));
  }
  const made = share > 0 ? new PressedCarrier(plain, (p) => pressed({ middle, axis, half, reach, swell }, p), swell) : plain, shape = share > 0 ? moved(swell) : mesh.positions;

  for (const [face, sheet, i] of [[bottom, base, 0], [top, plate, 1]] as const) if (over[i] > 0) {
    const wrong = under(face, sheet, name, shape, middle, axis);
    if (wrong) return [wrong];
  }
  const flat = [0, 1].map((i) => (over[i] > 0 ? flatOf(mesh, shape, middle, mul(axis, i ? 1 : -1), half) : 0));
  return { carrier: made, touched: share > 0, notes: [...alone, {
    code: 'pressed', parts: [name, plate.part, base.part], observed: share, unit: 'ratio',
    message: share > 0 ? `'${name}' is pressed by ${(100 * share).toFixed(1)}% of its height of ${height.toFixed(2)} mm and is ${(1 + swell).toFixed(3)} times as wide in the middle. It lies flat against '${plate.part}' over ${flat[1].toFixed(1)} mm2 and against '${base.part}' over ${flat[0].toFixed(1)} mm2.` : `'${name}' isn't pressed: '${plate.part}' and '${base.part}' are ${apart.toFixed(2)} mm apart and it is ${height.toFixed(2)} mm high.`,
  }] };
}

/** Area that lies as close to a plane as resting parts may, mm2. */
function flatOf({ indices }: Mesh, at: Float64Array, middle: Vec3, way: Vec3, half: number): number {
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Vec3 => { const v = 3 * indices[i + k]; return [at[v], at[v + 1], at[v + 2]]; });
    if ([a, b, c].every((p) => half - dot(sub(p, middle), way) <= MARKS.restingDepth)) area += len(cross(sub(b, a), sub(c, a))) / 2;
  }
  return area;
}

/** Whether a face is flat over all of the pressed shape and reaches past it on every side. */
function under(face: Face, sheet: Carrier, name: string, shape: Float64Array, middle: Vec3, axis: Vec3): Issue | undefined {
  const { rows, outline, normal, at } = face, x = unit(sub(rows[GRID / 2][GRID], rows[GRID / 2][0])), y = cross(normal, x), flat = (p: Vec3): [number, number] => { const d = sub(p, at); return [dot(d, x), dot(d, y)]; };
  let far = 0;
  const places: [number, number][] = [], wide = [0, 0], centre = flat(mad(middle, axis, 0));
  for (let i = 0; i < shape.length; i += 3) { const p = flat([shape[i], shape[i + 1], shape[i + 2]]); places.push(p); far = Math.max(far, Math.hypot(p[0] - centre[0], p[1] - centre[1])); wide[0] = Math.max(wide[0], Math.abs(p[0])); wide[1] = Math.max(wide[1], Math.abs(p[1])); }
  // First whether it is big enough: past its outline it is not flat either.
  const edge = outline.map(flat), inside = ([a, b]: [number, number]): boolean => { let is = false; edge.forEach(([c, d], i) => { const [e, f] = edge[(i + 1) % edge.length]; if ((d > b) !== (f > b) && a < c + ((b - d) * (e - c)) / (f - d)) is = !is; }); return is; };
  const [least, most] = [0, 1].map((k) => [Math.min(...edge.map((p) => p[k])), Math.max(...edge.map((p) => p[k]))]);
  if (!places.every(inside)) {
    const thick = 2 * Math.max(...sheet.charts.slice(0, 2).map(({ id }) => Math.abs(dot(sub(sheet.evaluate(id, 0.5, 0.5).point, at), normal)))), need = wide.map((w) => 2 * w + thick);
    return {
      code: 'plate-too-small', message: `'${name}' reaches past the edge of '${face.part}' when it is pressed. Around its middle that sheet has to be flat for at least ${need[0].toFixed(1)} mm across and ${need[1].toFixed(1)} mm along, and it is ${(least[1] - least[0]).toFixed(1)} by ${(most[1] - most[0]).toFixed(1)} mm there.`,
      parts: [name, face.part], at: middle, observed: Math.min(least[1] - least[0], most[1] - most[0]), limit: Math.max(...need), unit: 'mm', hint: 'Make it that wide and long, or move it so that its middle lies over the solid.',
    };
  }
  let off = 0, where = at;
  for (const p of rows.flat()) { const q = flat(p), d = Math.abs(dot(sub(p, at), normal)); if (Math.hypot(q[0] - centre[0], q[1] - centre[1]) <= far && d > off) { off = d; where = p; } }
  if (off > FLAT) return { code: 'press-not-flat', message: `'${face.part}' is ${off.toFixed(3)} mm off flat where it presses '${name}'.`, parts: [name, face.part], at: where, observed: off, limit: FLAT, unit: 'mm', hint: 'A sheet that presses has no bend, curl or cup there.' };
  return undefined;
}
