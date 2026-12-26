// Shapes whose answer is known by construction, for testing the judge itself.
import { makeTube } from '../../src/carriers/index.ts';
import { NO_CHART } from '../../src/contract/types.ts';
import type { Carrier, Mesh, Vec3 } from '../../src/contract/types.ts';
import type { JoinMethod } from '../../src/join/types.ts';
import { random, unit } from '../support.ts';
import { subject } from '../check/shapes.ts';
import type { Joint } from './fixtures.ts';

const DEG = Math.PI / 180;

/** A thin stem standing on the round end of a thick one, on the same axis. Easy, and not one of D12's joints. */
export const COAXIAL: Joint = {
  name: 'coaxial',
  a: () => straight('thick', [0, 0, 0], [0, 0, 20], 4),
  b: () => straight('thin', [0, 0, 18], [0, 0, 40], 2),
  radius: 2, edges: [0.9, 0.45], at: [2, 0, 23.5],
};

function straight(part: string, from: Vec3, to: Vec3, radius: number): Carrier {
  const made = makeTube({ part, points: [from, to], radius, up: [1, 0, 0] });
  if (made.status !== 'ok') throw new Error(JSON.stringify(made.issues));
  return made.carrier;
}

/**
 * The right answer for that joint alone, written down from its geometry: a ring-shaped rounding that
 * touches the round end and the thin stem without a crease. It shows the judge can say yes, and with
 * one thing spoilt that each mark can say no.
 */
export function answer(fillet = 2, spoil: (mesh: Mesh) => void = () => {}): JoinMethod {
  return {
    name: `written-down answer, rounding ${fillet} mm`,
    join({ a, b, edge }) {
      const R = 4, r = 2, top = 20, foot = 18, thick = a.carrier!, thin = b.carrier!;
      // Middle of the rounding's circle, in distance from the axis and height.
      const cr = r + fillet, cz = top + Math.sqrt((R + fillet) ** 2 - cr ** 2);
      const polar = Math.atan2(cr, cz - top), long = 20 + Math.PI * R, slim = 22 + Math.PI * r; // lengths of both outlines, pole to pole
      const sides = 4 * Math.ceil((2 * Math.PI * R) / edge / 4);
      const steps = (from: number, to: number, size: number): number[] => {
        const n = Math.ceil((to - from) / size);
        return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
      };
      interface Row { part: number; v?: number; angle?: number }
      const rows: Row[] = [
        ...steps(0, long - R * polar, edge).map((s) => ({ part: 0, v: s / long })),
        // The rounding turns from the slope of the round end up to the wall of the thin stem.
        ...steps(polar, Math.PI / 2, Math.min(edge / fillet / 2, 0.12)).slice(1, -1).map((angle) => ({ part: 0, angle })),
        ...steps(Math.PI * r * 0.5 + cz - foot, slim, edge).map((s) => ({ part: 1, v: Math.min(1, s / slim) })),
      ];
      const seam = Math.sqrt(R * R - r * r) + top, height = (w: Row): number => cz - fillet * Math.cos(w.angle!);
      for (const w of rows) if (w.angle !== undefined && height(w) > seam) w.part = 1;

      const position: number[] = [], normal: number[] = [], uv: number[] = [], chart: number[] = [], bend: number[] = [], part: number[] = [], point: number[] = [], indices: number[] = [], owner: number[] = [];
      let points = 0;
      const put = (w: Row, u: number, weld?: number): number => {
        const carrier = w.part ? thin : thick, s = carrier.evaluate(carrier.charts[0].id, u, w.v ?? 0.5), out = unit([s.normal[0], s.normal[1], 0]);
        const rounded = w.angle !== undefined, c = Math.cos(w.angle ?? 0), n = Math.sin(w.angle ?? 0);
        const p: Vec3 = rounded ? [out[0] * (cr - fillet * n), out[1] * (cr - fillet * n), height(w)] : s.point;
        position.push(...(weld === undefined ? p : position.slice(3 * weld, 3 * weld + 3)));
        normal.push(...(rounded ? [out[0] * n, out[1] * n, c] : s.normal));
        uv.push(...(rounded ? [0, 0] : [u, w.v!]));
        chart.push(rounded ? NO_CHART : 0);
        bend.push(rounded ? 1 / fillet : 0);
        part.push(w.part);
        point.push(weld === undefined ? points++ : point[weld]);
        return point.length - 1;
      };
      const face = (w: Row, ...v: number[]): void => { indices.push(...v); owner.push(w.part); };
      const rings = rows.map((w, i) => {
        const ids: number[] = [], pole = i === 0 || i === rows.length - 1;
        for (let j = 0; j < sides + (pole ? 0 : 1); j++) ids.push(put(w, (j + (pole ? 0.5 : 0)) / sides, pole ? ids[0] : j === sides ? ids[0] : undefined));
        return ids;
      });
      for (let i = 1; i < rows.length; i++) for (let j = 0; j < sides; j++) {
        const low = rings[i - 1], high = rings[i];
        if (i > 1) face(rows[i], low[j], low[j + 1], high[i === rows.length - 1 ? j : j + 1]);
        if (i < rows.length - 1) face(rows[i], low[j], high[j + 1], high[j]);
      }
      const mesh: Mesh = {
        units: 'mm', parts: [...a.mesh.parts, ...b.mesh.parts], positions: Float64Array.from(position), indices: Uint32Array.from(indices),
        trianglePart: Uint16Array.from(owner), vertexPart: Uint16Array.from(part), vertexChart: Uint16Array.from(chart), uv: Float64Array.from(uv),
        pointId: Uint32Array.from(point), surfaceNormals: Float64Array.from(normal), relief: new Float64Array(part.length), bend: Float64Array.from(bend),
      };
      spoil(mesh);
      return { status: 'ok', mesh, issues: [] };
    },
  };
}

/**
 * A stem of radius 2 that widens into a flat foot, like a branch into a trunk: a body of revolution
 * whose outline is a wall, a rounding of `fillet` mm and a floor. The outline turns 90 degrees less
 * `kink`; the kink is left as a crease where the rounding meets the wall. `jitter` shakes the grid
 * (as a share of a cell, seeded) without leaving the surface; the kink stays a mesh line.
 */
export function foot(fillet: number, edge: number, kink = 0, jitter = 0, seed = 1): { mesh: Mesh; ring: Vec3[] } {
  const wall = 6, floor = 4, turn = (90 - kink) * DEG, arc = fillet * turn, total = wall + arc + floor, r0 = 2;
  /** Distance along the outline, 0 at the top of the wall, to radius and height. */
  const outline = (s: number): [number, number] => {
    if (s <= wall) return [r0, wall - s];
    // Past the kink the outline has already turned by it.
    const a = kink * DEG + Math.min(s - wall, arc) / (fillet || 1), c = kink * DEG;
    const r = r0 + fillet * (Math.cos(c) - Math.cos(a)), z = -fillet * (Math.sin(a) - Math.sin(c));
    const over = Math.max(0, s - wall - arc);
    return [r + over, z];
  };
  const rand = random(seed), sides = Math.ceil((2 * Math.PI * (r0 + fillet)) / edge);
  const up = Math.ceil(wall / edge), rows = up + Math.ceil((arc + floor) / edge);
  const s = (j: number, shake: number): number => (j === up ? wall : j < up ? (wall * (j + shake)) / up : wall + ((arc + floor) * (j - up + shake)) / (rows - up));
  const points: Vec3[] = [], triangles: [number, number, number][] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i < sides; i++) {
    const free = j > 0 && j < rows, [r, z] = outline(free ? s(j, jitter * (rand() - 0.5)) : j ? total : 0), a = (2 * Math.PI * (i + jitter * (rand() - 0.5))) / sides;
    points.push([r * Math.cos(a), r * Math.sin(a), z]);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) {
    const a = j * sides + i, b = j * sides + ((i + 1) % sides);
    if (jitter && rand() < 0.5) triangles.push([a, a + sides, b], [b, a + sides, b + sides]);
    else triangles.push([a, a + sides, b + sides], [a, b + sides, b]);
  }
  const { mesh } = subject([{ name: 'foot', points, triangles, closed: false }]);
  return { mesh, ring: Array.from({ length: sides }, (_, i) => points[up * sides + i]) };
}
