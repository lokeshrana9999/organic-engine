import { readFileSync, writeFileSync } from 'node:fs';
const root = 'E:/projects/personal/engine/src/solvers/leaf/';
const edit = (file, pairs) => {
  let t = readFileSync(root + file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (t.split(a).length !== 2) throw new Error(`${file}: ${t.split(a).length - 1} x ${a.slice(0, 70)}`);
    t = t.replace(a, () => b);
  }
  writeFileSync(root + file, t);
};
const old = readFileSync(root + 'skin.ts', 'utf8').replace(/\r\n/g, '\n');
const from = old.indexOf("  // The lattice's own points come first"), to = old.lastIndexOf('  return out;\n}');
edit('skin.ts', [
  [old.slice(from, to), `  // The lattice's own points come first, in plain numbers, with what is already known about them. The
  // two faces lie close together, so what was found beside one of them serves the other as well.
  const { atLeast, perPoint, normals, elsewhere } = clear, { alongway, acrossway, normals: up, widths, half } = shape.lattice, F = faces;
  const ask = (v: number): void => {
    const spot: Spot = { p: [F[3 * v], F[3 * v + 1], F[3 * v + 2]], c: 0 };
    measure(spot);
    atLeast[v] = perPoint[v] = spot.c;
    elsewhere[v] = spot.other!;
    for (let d = 0; d < 3; d++) normals[3 * v + d] = spot.n![d];
  };
  const far = (a: number, b: number): number => Math.sqrt((F[3 * a] - F[3 * b]) ** 2 + (F[3 * a + 1] - F[3 * b + 1]) ** 2 + (F[3 * a + 2] - F[3 * b + 2]) ** 2);
  /** How far the way from a to b runs along the normal kept for w. */
  const rise = (w: number, a: number, b: number): number => (F[3 * b] - F[3 * a]) * normals[3 * w] + (F[3 * b + 1] - F[3 * a + 1]) * normals[3 * w + 1] + (F[3 * b + 2] - F[3 * a + 2]) * normals[3 * w + 2];
  /** How far the middle of an edge from a to b, both on the middle surface, bulges along that normal. */
  const swell = (w: number, t: Float64Array, a: number, b: number, by: number): number => ((t[3 * a] - t[3 * b]) * normals[3 * w] + (t[3 * a + 1] - t[3 * b + 1]) * normals[3 * w + 1] + (t[3 * a + 2] - t[3 * b + 2]) * normals[3 * w + 2]) * (by / 8);
  const change = (t: Float64Array, a: number, b: number): number => Math.sqrt((t[3 * a] - t[3 * b]) ** 2 + (t[3 * a + 1] - t[3 * b + 1]) ** 2 + (t[3 * a + 2] - t[3 * b + 2]) ** 2);
  const halfway = (a: number, e: number, f: number, slack: number): number => {
    const least = Math.min(e, f) - 0.1 * Math.max(Math.abs(e), Math.abs(f)) - slack;
    return least >= 0 ? Math.min(0, a / 2 + least) : Math.min(0, a / 2) + least;
  };
  const k = new Int32Array(4), m = new Int32Array(4);
  /**
   * The test of \`quarter\` on a cell between four lattice points, k. \`wide\` is the width of a column at
   * each of its two rows when u runs across the blade, and 0 on a side strip, where u runs through it.
   */
  const plain = (wide0: number, wide1: number): boolean => {
    for (let i = 0; i < 4; i++) m[i] = k[i] % sheet;
    const across = wide0 > 0, arcU = across ? Math.max(change(acrossway, m[0], m[1]) * wide0, change(acrossway, m[2], m[3]) * wide1) / 8 : 0;
    const arcV = Math.max(change(alongway, m[0], m[2]), change(alongway, m[1], m[3])) / 8;
    const reach = (Math.max(far(k[0], k[1]), far(k[2], k[3])) + Math.max(far(k[0], k[2]), far(k[1], k[3]))) / 2 + 1.5 * (arcU + arcV) + 0.05 * half;
    if (Math.min(atLeast[k[0]], atLeast[k[1]], atLeast[k[2]], atLeast[k[3]]) > reach) return true;
    // The faces lie half a thickness off the surface that the bulges are known for.
    const offU = across ? (half * Math.max(change(up, m[0], m[1]), change(up, m[2], m[3])) ** 2) / 8 : 0, offV = (half * Math.max(change(up, m[0], m[2]), change(up, m[1], m[3])) ** 2) / 8;
    for (let i = 0; i < 4; i++) {
      const v = k[i];
      if (atLeast[v] > reach) continue;
      const twin = v < sheet ? v + sheet : v - sheet;
      let w = v;
      if (Number.isNaN(normals[3 * v])) {
        if (Number.isNaN(normals[3 * twin])) { ask(v); if (atLeast[v] > reach) continue; } else w = twin;
      }
      const here = perPoint[w] + (w === v ? 0 : rise(w, w, v));
      if (!(perPoint[w] >= -limit && elsewhere[w] >= reach + (w === v ? 0 : 2 * half))) return false;
      let concave = 0;
      for (let j = 0; j < 4; j++) {
        const q = k[j], back = q < sheet ? q + sheet : q - sheet;
        if (Number.isNaN(perPoint[q]) && Number.isNaN(perPoint[back])) ask(q);
        const known = Number.isNaN(perPoint[q]) ? back : q;
        concave = Math.max(concave, perPoint[w] + rise(w, w, known) - perPoint[known]);
      }
      const u = across ? halfway(rise(w, v, k[i ^ 1]), swell(w, acrossway, m[1], m[0], wide0), swell(w, acrossway, m[3], m[2], wide1), offU) : Math.min(0, rise(w, v, k[i ^ 1]) / 2);
      const along = halfway(rise(w, v, k[i ^ 2]), swell(w, alongway, m[0], m[2], 1), swell(w, alongway, m[1], m[3], 1), offV);
      const twist = Math.abs(rise(w, v, k[i ^ 3]) - rise(w, v, k[i ^ 1]) - rise(w, v, k[i ^ 2])) / 4;
      if (!(here + u + along - twist - concave / 2 >= -limit)) return false;
    }
    return true;
  };
  const seen = new Map<string, Spot>(), corner = (chart: string, u: number, v: number, at: number): Spot => {
    const key = \`\${chart} \${at}\`;
    let s = seen.get(key);
    if (!s) {
      if (Number.isNaN(normals[3 * at])) ask(at);
      const e = shape.evaluate(chart, u, v);
      seen.set(key, (s = { p: e.point, c: perPoint[at], n: [normals[3 * at], normals[3 * at + 1], normals[3 * at + 2]], other: elsewhere[at], du: e.du, dv: e.dv }));
    }
    return s;
  };
  const cut = (chart: string, u0: number, u1: number, v0: number, v1: number): void =>
    settle(chart, u0, u1, v0, v1, [corner(chart, u0, v0, k[0]), corner(chart, u1, v0, k[1]), corner(chart, u0, v1, k[2]), corner(chart, u1, v1, k[3])], 0);

  const wide = leaf.blade.maxWidth / 2 + leaf.blade.thickness, ds = L / S;
  for (let i = 0; i < S; i++) {
    if (Math.min(spineRoom[i], spineRoom[i + 1]) > wide + 2 * ds) continue;
    const v0 = i / S, v1 = (i + 1) / S, a = i * row, b = a + row;
    for (let g = 0; g < 2; g++) for (let j = 0; j < A; j++) {
      const o = g * sheet + j;
      // Columns are counted from the right edge, and u from the left one.
      k[0] = o + a + 1; k[1] = o + a; k[2] = o + b + 1; k[3] = o + b;
      if (!plain(widths[i] / A, widths[i + 1] / A)) cut(g ? 'back' : 'front', 1 - (j + 1) / A, 1 - j / A, v0, v1);
    }
    for (let g = 0; g < 2; g++) {
      const j = g ? 0 : A;
      k[0] = a + j; k[1] = sheet + a + j; k[2] = b + j; k[3] = sheet + b + j;
      if (!plain(0, 0)) cut(g ? 'right' : 'left', 0, 1, v0, v1);
    }
  }
  for (const i of [0, S]) for (let j = 0; j < A; j++) {
    const o = i * row + j;
    k[0] = o + 1; k[1] = o; k[2] = sheet + o + 1; k[3] = sheet + o;
    if (Math.min(atLeast[k[0]], atLeast[k[1]], atLeast[k[2]], atLeast[k[3]]) <= widths[i] / A + 2 * half) cut(i ? 'tip' : 'root', 1 - (j + 1) / A, 1 - j / A, 0, 1);
  }
`],
]);
edit('measure.ts', [
  [`  atLeast: Float64Array;
`, `  atLeast: Float64Array;
  /** The support's normal at the closest point, NaN where it was not asked for, and the distance to its closest other stretch. */
  normals: Float64Array;
  elsewhere: Float64Array;
`],
  [`atLeast = new Float64Array(2 * sheet).fill(-Infinity);`, `atLeast = new Float64Array(2 * sheet).fill(-Infinity);
  const normals = new Float64Array(6 * sheet).fill(NaN), elsewhere = new Float64Array(2 * sheet).fill(NaN);`],
  [`      const d = on.clearance([faces[3 * v], faces[3 * v + 1], faces[3 * v + 2]]);
`, `      const p: Vec3 = [faces[3 * v], faces[3 * v + 1], faces[3 * v + 2]], d = on.clearance(p);
`],
  [`      atLeast[v] = d;
`, `      atLeast[v] = d;
      if (d < near) {
        // Asked for straight away, while the obstacle still knows the answer.
        const n = on.foot(p).normal;
        normals[3 * v] = n[0]; normals[3 * v + 1] = n[1]; normals[3 * v + 2] = n[2];
        elsewhere[v] = on.elsewhere?.(p, Infinity) ?? Infinity;
      }
`],
  [`on: Obstacle): Clearance {`, `on: Support): Clearance {`],
  [`return { perPoint, atLeast, min,`, `return { perPoint, atLeast, normals, elsewhere, min,`],
  [`import type { Leaf } from './spec.ts';`, `import type { Support } from './obstacle.ts';
import type { Leaf } from './spec.ts';`],
]);
