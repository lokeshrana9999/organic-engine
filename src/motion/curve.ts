// The curve that every vertex follows through the frames of a clip (Catmull-Rom for uneven times). At each frame it runs on with
// the slope of the parabola through three neighbours, at an end with that of the parabola through the last three frames.
import type { Controls } from '../check/index.ts';

/** The slopes of a row of values over uneven times, as shares of the frames beside each. */
export function slopes(times: readonly number[], values: readonly Float64Array[], loop: boolean): Float64Array[] {
  const last = times.length - 1, step = (i: number): number => times[i + 1] - times[i], chord = (i: number, v: number): number => (values[i + 1][v] - values[i][v]) / step(i);
  if (last < 2 && !loop) return times.map(() => values[0].map((_, v) => chord(0, v)));
  return times.map((_, i) => {
    const seam = i === 0 || i === last;
    if (seam && !loop) { const [a, b] = i ? [last - 1, last - 2] : [0, 1], h = step(a), g = step(b); return values[0].map((_, v) => { const d = chord(a, v); return d + ((d - chord(b, v)) * h) / (h + g); }); }
    const [a, b] = seam ? [last - 1, 0] : [i - 1, i], h = step(a), g = step(b);
    return values[0].map((_, v) => (g * chord(a, v) + h * chord(b, v)) / (h + g));
  });
}

/** For every step from frame to frame the two inner control points of each vertex. The outer two are its places in the frames. */
export function controlsOf(times: readonly number[], frames: readonly Float64Array[], loop: boolean): Controls[] {
  const m = slopes(times, frames, loop);
  return frames.slice(0, -1).map((p, i) => {
    const q = frames[i + 1], h = (times[i + 1] - times[i]) / 3;
    return { second: p.map((x, v) => x + h * m[i][v]), third: q.map((x, v) => x - h * m[i + 1][v]) };
  });
}

/** Where a cubic with these four control points is at a share of its time. */
export const along = (a: number, b: number, c: number, d: number, s: number): number => { const r = 1 - s; return r * r * r * a + 3 * r * r * s * b + 3 * r * s * s * c + s * s * s * d; };
