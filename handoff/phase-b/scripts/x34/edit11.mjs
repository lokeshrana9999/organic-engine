import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 [`  let sharpest: number | undefined;
  for (const p of [edge.p, edge.q]) {
    const side = (zone: Zone, start: number, sign: number): Vec3[] => {
      const seed = normalOf(m, start), belongs = zone(start);
      return gather(m, p, start, blur, along, scale(outward, sign), (t) => !m.degenerate[t] && belongs(t) && dot(normalOf(m, t), seed) > SAME_FACE).map((i) => m.P[i]);
    };`, `  let sharpest: number | undefined, smoothEnd = false;
  for (const p of [edge.p, edge.q]) {
    const side = (zone: Zone, start: number, sign: number): Side => {
      const seed = normalOf(m, start), belongs = zone(start);
      return gather(m, p, start, blur, along, scale(outward, sign), (t) => !m.degenerate[t] && belongs(t) && dot(normalOf(m, t), seed) > SAME_FACE);
    };
    /** The fit, which may only convict where the surface it covers turns little against the crease it claims. */
    const patch = (zone: Zone): Crease => {
      const a = side(zone, edge.from, -1), b = side(zone, edge.to, 1);
      const fit = kinkAt(m.P[p], a.points.map((i) => m.P[i]), b.points.map((i) => m.P[i]), up, along, outward);
      if (fit.angle - fit.error <= mark || Math.max(sweep(m, a.triangles, along, blur), sweep(m, b.triangles, along, blur)) <= REACH * fit.angle) return fit;
      return { angle: fit.angle, error: fit.angle - mark };
    };`],
 [`() => kinkAt(m.P[p], side(zone, edge.from, -1), side(zone, edge.to, 1), up, along, outward)),`, `() => patch(zone)),`],
 [`    if (here.loose) here = { angle: here.angle, error: Math.max(here.error, here.angle - mark) };
`, `    if (here.loose) here = { angle: here.angle, error: Math.max(here.error, here.angle - mark) };
    if (here.angle + here.error <= mark) smoothEnd = true;
`],
 [`  if (worst.angle + worst.error <= mark || !wide) return worst;
  const seen = beside(m, edge, along, outward, blur);
  if (worst.angle - worst.error <= mark) return seen && seen.angle + seen.error <= mark ? seen : worst;
  const usual = plain - usualTurn(m, edge, along, blur) <= STANDS_OUT * mark || (seen && (seen.angle <= mark || seen.coarse));
  return usual ? { angle: worst.angle, error: worst.angle - mark } : worst;
}
`, `  if (worst.angle + worst.error <= mark) return worst;
  const open = (angle: number): Crease => ({ angle, error: Math.max(0, angle - mark) });
  if (!wide) {
    // Narrow triangles tip any way at the least shift of a corner. The wide ones they lie between bound the crease.
    if (worst.angle - worst.error <= mark) return worst;
    const between = acrossNarrow(m, edge, along, blur);
    if (between === undefined || worst.angle <= between) return smoothEnd ? open(worst.angle) : worst;
    return between > mark && !smoothEnd ? { angle: between, error: Math.max(0, between - mark - (between > 2 * mark && between > turned / 2 ? 1e-9 : 0)) } : open(Math.max(between, mark));
  }
  const seen = beside(m, edge, along, outward, blur);
  if (worst.angle - worst.error <= mark) return seen && seen.angle + seen.error <= mark ? seen : worst;
  // A crease does not stop half way along an edge: where one end reads smooth the other reading is in doubt.
  const usual = smoothEnd || plain - usualTurn(m, edge, along, blur) <= STANDS_OUT * mark || (seen && (seen.angle <= mark || seen.coarse));
  return usual ? open(worst.angle) : worst;
}

/** The patch on one side may turn so many times the crease it finds, about the direction of the edge. */
const REACH = 2.2;

/** How far the surface turns over these triangles about the direction \`along\`, in degrees. Narrow ones do not count. */
function sweep(m: Prepared, triangles: readonly number[], along: Vec3, blur: number): number {
  const normals = triangles.filter((t) => slimness(m, t) > blur).map((t) => { const n = normalOf(m, t); return sub(n, scale(along, dot(n, along))); });
  return widest(normals) * (180 / Math.PI);
}

/** Least height of a triangle. */
function slimness(m: Prepared, t: number): number {
  const [a, b, c] = [0, 1, 2].map((k) => m.P[m.tp[3 * t + k]]);
  return (2 * m.area[t]) / Math.max(distance(a, b), distance(b, c), distance(c, a));
}

/** Largest turn about the edge between the nearest triangles on both sides that are wider than \`blur\`. */
function acrossNarrow(m: Prepared, edge: Edge, along: Vec3, blur: number): number | undefined {
  const side = (start: number, other: number): Vec3[] => {
    const list = [start], seen = new Set([start, other]), found: Vec3[] = [];
    for (const t of list) {
      if (slimness(m, t) > blur) { const n = normalOf(m, t); found.push(sub(n, scale(along, dot(n, along)))); continue; }
      if (list.length > MOST_RINGS) break;
      for (let k = 0; k < 3; k++) {
        const u = m.neighbour[3 * t + k];
        if (u >= 0 && !seen.has(u) && !m.degenerate[u]) { seen.add(u); list.push(u); }
      }
    }
    return found;
  };
  const a = side(edge.from, edge.to), b = side(edge.to, edge.from);
  return a.length && b.length ? Math.max(...a.flatMap((x) => b.map((y) => angleOf(x, y)))) * (180 / Math.PI) : undefined;
}
`],
 [`function gather(m: Prepared, p: number, start: number, blur: number, along: Vec3, outward: Vec3, ok: (t: number) => boolean): number[] {`, `interface Side { points: number[]; triangles: number[] }

function gather(m: Prepared, p: number, start: number, blur: number, along: Vec3, outward: Vec3, ok: (t: number) => boolean): Side {`],
 [`    if ([...added].some(beyond)) good++;
  }
  return useful();`, `    if ([...added].some(beyond)) good++;
  }
  return { points: useful(), triangles: [...seen] };`],
])();
