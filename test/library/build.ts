// Mesh builder for the checker's test library. Shares no code with src/: the library is the
// independent source of truth, so everything is built from the contract types alone.
//
// A part is a list of patches. A patch is an exact surface S(u,v) sampled on a grid. Patch borders
// that coincide are welded by pointId, so uv seams, caps and sheet edges close the way the contract says.

import { NO_CHART } from '../../src/contract/types.ts';
import type { CarrierKind, Chart, CheckSubject, ContactDeclaration, JoinDeclaration, Mesh, Vec3 } from '../../src/contract/types.ts';
import { add, cross, dot, len, mul, sub, unit } from '../support.ts';

export type Surface = (u: number, v: number) => Vec3;

export const rad = (deg: number): number => (deg * Math.PI) / 180;

export interface Patch {
  chart: string;
  periodic?: readonly [boolean, boolean];
  S: Surface;
  /** Outward normal. When absent it is taken from central differences of S. */
  N?: Surface;
  /** True when dS/du x dS/dv points into the part. */
  flip: boolean;
  nu: number;
  nv: number;
  /** Relief along the normal, and the curvature bending towards it. */
  relief?: (u: number, v: number) => number;
  bend?: (u: number, v: number) => number;
  /** Vertices that belong to a blend band and so have no address. */
  blank?: (u: number, v: number) => boolean;
}

export interface Part {
  name: string;
  kind: CarrierKind;
  closed: boolean;
  patches: Patch[];
}

export interface Assembly {
  contacts?: ContactDeclaration[];
  joins?: JoinDeclaration[];
  /** False leaves joined parts with their own vertices, so they only look joined. */
  fuse?: boolean;
}

const WELD = 1e-7; // far above rounding, far below any feature built here

export function patchNormal(p: Patch, u: number, v: number): Vec3 {
  if (p.N) return p.N(u, v);
  const h = 1e-5;
  const n = unit(cross(sub(p.S(u + h, v), p.S(u - h, v)), sub(p.S(u, v + h), p.S(u, v - h))));
  return p.flip ? mul(n, -1) : n;
}

/** The surface an address names, relief included. */
export function patchPoint(p: Patch, u: number, v: number): Vec3 {
  const h = p.relief ? p.relief(u, v) : 0;
  return h === 0 ? p.S(u, v) : add(p.S(u, v), mul(patchNormal(p, u, v), h));
}

/** Rest size through the middle of the chart, by adding up short chords. */
function restSize(S: Surface): [number, number] {
  let a = 0, b = 0;
  for (let i = 0; i < 64; i++) {
    a += len(sub(S((i + 1) / 64, 0.5), S(i / 64, 0.5)));
    b += len(sub(S(0.5, (i + 1) / 64), S(0.5, i / 64)));
  }
  return [a, b];
}

interface Vertex { p: Vec3; n: Vec3; part: number; chart: number; u: number; v: number; h: number; bend: number; point: number }

export function assemble(parts: Part[], a: Assembly = {}): CheckSubject {
  const V: Vertex[] = [], tris: number[] = [], triPart: number[] = [];
  const same = (p: Vec3, q: Vec3) => Math.abs(p[0] - q[0]) < WELD && Math.abs(p[1] - q[1]) < WELD && Math.abs(p[2] - q[2]) < WELD;
  const joins = a.joins ?? [];
  const borders: number[][] = [];

  parts.forEach((part, pi) => {
    const border: number[] = [];
    borders.push(border);
    // Parts already built that this one is joined to.
    const partners = a.fuse === false ? [] : joins
      .flatMap((j) => (j.a === part.name ? [j.b] : j.b === part.name ? [j.a] : []))
      .map((n) => parts.findIndex((q) => q.name === n)).filter((i) => i >= 0 && i < pi);
    part.patches.forEach((patch, ci) => {
      const { nu, nv } = patch, grid = new Int32Array((nu + 1) * (nv + 1));
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, edge = i === 0 || j === 0 || i === nu || j === nv;
        let p = patchPoint(patch, u, v), id = -1;
        if (edge) {
          // Joined parts share the vertex itself; at a uv seam take the twin with the nearer u.
          for (const q of partners) for (const k of borders[q]) {
            if (same(V[k].p, p) && (id < 0 || Math.abs(V[k].u - u) < Math.abs(V[id].u - u))) id = k;
          }
        }
        if (id < 0) {
          let point = V.length;
          if (edge) {
            const twin = border.find((k) => same(V[k].p, p));
            if (twin !== undefined) { point = V[twin].point; p = V[twin].p; }
          }
          id = V.length;
          V.push({ p, n: patchNormal(patch, u, v), part: pi, chart: patch.blank?.(u, v) ? NO_CHART : ci, u, v, h: patch.relief?.(u, v) ?? 0, bend: patch.bend?.(u, v) ?? 0, point });
          if (edge) border.push(id);
        }
        grid[j * (nu + 1) + i] = id;
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const q = j * (nu + 1) + i, A = grid[q], B = grid[q + 1], C = grid[q + nu + 2], D = grid[q + nu + 1];
        for (const [x, y, z] of [[A, B, C], [A, C, D]]) {
          const px = V[x].point, py = V[y].point, pz = V[z].point;
          if (px === py || py === pz || pz === px) continue; // a grid row collapsed to a pole
          if (patch.flip) tris.push(x, z, y); else tris.push(x, y, z);
          triPart.push(pi);
        }
      }
    });
  });

  const mesh = compact({
    units: 'mm',
    parts: parts.map((p) => ({
      name: p.name, kind: p.kind, closed: p.closed,
      charts: p.patches.map((c): Chart => ({ id: c.chart, periodic: c.periodic ?? [false, false], restSize: restSize(c.S) })),
    })),
    positions: Float64Array.from(V.flatMap((v) => [...v.p])),
    indices: Uint32Array.from(tris),
    trianglePart: Uint16Array.from(triPart),
    vertexPart: Uint16Array.from(V, (v) => v.part),
    vertexChart: Uint16Array.from(V, (v) => v.chart),
    uv: Float64Array.from(V.flatMap((v) => [v.u, v.v])),
    pointId: Uint32Array.from(V, (v) => v.point),
    surfaceNormals: Float64Array.from(V.flatMap((v) => [...v.n])),
    relief: Float64Array.from(V, (v) => v.h),
    bend: Float64Array.from(V, (v) => v.bend),
  });
  const lookup = new Map(parts.map((p) => [p.name, new Map(p.patches.map((c) => [c.chart, c]))]));
  return {
    mesh, contacts: a.contacts ?? [], joins,
    resolve: (part, chart, u, v) => {
      const c = lookup.get(part)?.get(chart);
      return c ? patchPoint(c, u, v) : undefined;
    },
  };
}

/** Drops vertices no triangle uses (left behind at poles) and renumbers the rest. */
export function compact(m: Mesh): Mesh {
  const n = m.pointId.length, to = new Int32Array(n).fill(-1), keep: number[] = [];
  const used = new Uint8Array(n);
  for (const i of m.indices) used[i] = 1;
  for (let i = 0; i < n; i++) if (used[i]) { to[i] = keep.length; keep.push(i); }
  const ids = new Map<number, number>();
  keep.forEach((k, i) => { if (!ids.has(m.pointId[k])) ids.set(m.pointId[k], i); });
  const triples = (a: Float64Array) => Float64Array.from(keep.flatMap((k) => [a[3 * k], a[3 * k + 1], a[3 * k + 2]]));
  return {
    ...m,
    positions: triples(m.positions), surfaceNormals: triples(m.surfaceNormals),
    indices: m.indices.map((i) => to[i]),
    vertexPart: Uint16Array.from(keep, (k) => m.vertexPart[k]),
    vertexChart: Uint16Array.from(keep, (k) => m.vertexChart[k]),
    uv: Float64Array.from(keep.flatMap((k) => [m.uv[2 * k], m.uv[2 * k + 1]])),
    pointId: Uint32Array.from(keep, (k) => ids.get(m.pointId[k])!),
    relief: Float64Array.from(keep, (k) => m.relief[k]),
    bend: Float64Array.from(keep, (k) => m.bend[k]),
  };
}

/** A subject whose mesh arrays may be changed without touching the original. */
export function edit(s: CheckSubject, change: (m: Mesh) => Partial<Mesh> | void): CheckSubject {
  const m = s.mesh;
  const copy: Mesh = {
    ...m, positions: m.positions.slice(), indices: m.indices.slice(), trianglePart: m.trianglePart.slice(),
    vertexPart: m.vertexPart.slice(), vertexChart: m.vertexChart.slice(), uv: m.uv.slice(), pointId: m.pointId.slice(),
    surfaceNormals: m.surfaceNormals.slice(), relief: m.relief.slice(), bend: m.bend.slice(),
  };
  return { ...s, mesh: { ...copy, ...(change(copy) ?? {}) } };
}

/** The same subject at another size and place. */
export function place(s: CheckSubject, scale: number, t: Vec3): CheckSubject {
  const r = s.resolve;
  const out = edit(s, (m) => {
    for (let i = 0; i < m.positions.length; i++) m.positions[i] = m.positions[i] * scale + t[i % 3];
    for (let i = 0; i < m.relief.length; i++) { m.relief[i] *= scale; m.bend[i] /= scale; }
    return { parts: m.parts.map((p) => ({ ...p, charts: p.charts.map((c) => ({ ...c, restSize: [c.restSize[0] * scale, c.restSize[1] * scale] as const })) })) };
  });
  return {
    ...out, joins: s.joins.map((j) => ({ ...j, radius: j.radius * scale })),
    resolve: r && ((part, chart, u, v) => { const p = r(part, chart, u, v); return p && add(mul(p, scale), t); }),
  };
}

// ---------------------------------------------------------------- shapes

const AXES: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** `inside` turns the box into the wall of a cavity. */
export function boxPatches(c: Vec3, size: Vec3, n = 4, prefix = '', inside = false): Patch[] {
  const out: Patch[] = [];
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const i = (k + 1) % 3, j = (k + 2) % 3;
    const S: Surface = (u, v) => add(c, add(mul(AXES[k], (s * size[k]) / 2), add(mul(AXES[i], (u - 0.5) * size[i]), mul(AXES[j], (v - 0.5) * size[j]))));
    const normal = mul(AXES[k], inside ? -s : s);
    out.push({ chart: `${prefix}${'xyz'[k]}${s < 0 ? '-' : '+'}`, S, N: () => normal, flip: s < 0 !== inside, nu: n, nv: n });
  }
  return out;
}

export const box = (name: string, c: Vec3, size: Vec3, n = 4): Part => ({ name, kind: 'bulk', closed: true, patches: boxPatches(c, size, n) });

/** Poles on the z axis. */
export function spherePatch(c: Vec3, r: number, nu = 24, nv = 12, chart = 'skin'): Patch {
  const N: Surface = (u, v) => [Math.sin(Math.PI * v) * Math.cos(2 * Math.PI * u), Math.sin(Math.PI * v) * Math.sin(2 * Math.PI * u), -Math.cos(Math.PI * v)];
  return { chart, periodic: [true, false], S: (u, v) => add(c, mul(N(u, v), r)), N, flip: false, nu, nv };
}

export const sphere = (name: string, c: Vec3, r: number, nu = 24, nv = 12): Part => ({ name, kind: 'bulk', closed: true, patches: [spherePatch(c, r, nu, nv)] });

/** Turns a part by `angle` about a unit axis through the origin, then moves it. */
export function moved(part: Part, axis: Vec3, angle: number, t: Vec3): Part {
  const c = Math.cos(angle), s = Math.sin(angle);
  const R = (p: Vec3): Vec3 => add(add(mul(p, c), mul(cross(axis, p), s)), mul(axis, dot(axis, p) * (1 - c)));
  return { ...part, patches: part.patches.map((q) => ({ ...q, S: (u, v) => add(R(q.S(u, v)), t), N: (u, v) => R(patchNormal(q, u, v)) })) };
}

/** n x b = t, all unit. */
export interface Frame { p: Vec3; n: Vec3; b: Vec3; t: Vec3 }
export type Path = (v: number) => Frame;

/** A frame that keeps n level. The path must not run straight up. */
export function levelFrame(p: Vec3, t: Vec3): Frame {
  const n = unit([-t[1], t[0], 0]);
  return { p, t, n, b: cross(t, n) };
}

export function curvePath(c: (v: number) => Vec3): Path {
  const h = 1e-5;
  return (v) => levelFrame(c(v), unit(sub(c(v + h), c(v - h))));
}

export interface PlanePoint { x: number; y: number; dx: number; dy: number }

/** Straight, then a turn to the left, then straight. Starts at the origin heading +x; s is length. */
export function bendCurve(l1: number, radius: number, angle: number): (s: number) => PlanePoint {
  const arc = radius * angle;
  return (s) => {
    if (s <= l1) return { x: s, y: 0, dx: 1, dy: 0 };
    const a = Math.min(s - l1, arc) / radius, over = Math.max(0, s - l1 - arc);
    const dx = Math.cos(a), dy = Math.sin(a);
    return { x: l1 + radius * dy + dx * over, y: radius * (1 - dx) + dy * over, dx, dy };
  };
}

export interface TubeOptions { nu?: number; nv?: number; capA?: boolean; capB?: boolean; capRows?: number; closed?: boolean; blank?: Patch['blank'] }

export function tube(name: string, path: Path, r: number, o: TubeOptions = {}): Part {
  const nu = o.nu ?? 16, nv = o.nv ?? 40, rows = o.capRows ?? 2;
  const ring = (f: Frame, u: number): Vec3 => add(mul(f.n, Math.cos(2 * Math.PI * u)), mul(f.b, Math.sin(2 * Math.PI * u)));
  const S: Surface = (u, v) => { const f = path(v); return add(f.p, mul(ring(f, u), r)); };
  const patches: Patch[] = [{ chart: 'side', periodic: [true, false], S, N: (u, v) => ring(path(v), u), flip: false, nu, nv, blank: o.blank }];
  const cap = (chart: string, f: Frame, end: boolean): Patch => ({
    chart, periodic: [true, false], S: (u, w) => add(f.p, mul(ring(f, u), r * w)), N: () => mul(f.t, end ? 1 : -1), flip: end, nu, nv: rows,
  });
  if (o.capA !== false) patches.push(cap('start', path(0), false));
  if (o.capB !== false) patches.push(cap('end', path(1), true));
  return { name, kind: 'tube', closed: o.closed ?? true, patches };
}

export const line = (a: Vec3, b: Vec3): Path => {
  const t = unit(sub(b, a));
  return (v) => levelFrame(add(a, mul(sub(b, a), v)), t);
};

/** Turned shape about the z axis: radius r(z) for z from z0 to z1. */
export function lathe(name: string, r: (z: number) => number, z0: number, z1: number, o: TubeOptions = {}): Part {
  const nu = o.nu ?? 16, nv = o.nv ?? 20, rows = o.capRows ?? 2, a = (u: number) => 2 * Math.PI * u;
  const patches: Patch[] = [{
    chart: 'side', periodic: [true, false], flip: false, nu, nv, blank: o.blank,
    S: (u, v) => { const z = z0 + (z1 - z0) * v; return [r(z) * Math.cos(a(u)), r(z) * Math.sin(a(u)), z]; },
    // Differences reach only into this part, so a kink at the join never leaks into its own normal.
    N: (u, v) => {
      const z = z0 + (z1 - z0) * v, d = (z1 - z0) * 1e-5 * (v > 0.5 ? -1 : 1);
      const slope = (4 * r(z + d) - 3 * r(z) - r(z + 2 * d)) / (2 * d);
      return unit([Math.cos(a(u)), Math.sin(a(u)), -slope]);
    },
  }];
  const cap = (chart: string, z: number, end: boolean): Patch => ({
    chart, periodic: [true, false], S: (u, w) => [r(z) * w * Math.cos(a(u)), r(z) * w * Math.sin(a(u)), z], N: () => [0, 0, end ? 1 : -1], flip: end, nu, nv: rows,
  });
  if (o.capA !== false) patches.push(cap('start', z0, false));
  if (o.capB !== false) patches.push(cap('end', z1, true));
  return { name, kind: 'tube', closed: true, patches };
}

export type Middle = (u: number, v: number) => { p: Vec3; n: Vec3 };

/** A leaf: closed thin shell around a middle surface whose n points along dp/du x dp/dv. */
export function sheet(name: string, mid: Middle, thickness: number, nu: number, nv: number, top: Pick<Patch, 'relief' | 'bend'> = {}): Part {
  const at = (u: number, v: number, w: number): Vec3 => { const m = mid(u, v); return add(m.p, mul(m.n, w * thickness)); };
  return {
    name, kind: 'sheet', closed: true,
    patches: [
      { chart: 'top', S: (u, v) => at(u, v, 0.5), N: (u, v) => mid(u, v).n, flip: false, nu, nv, ...top },
      { chart: 'bottom', S: (u, v) => at(u, v, -0.5), N: (u, v) => mul(mid(u, v).n, -1), flip: true, nu, nv },
      { chart: 'edge-u0', S: (a, w) => at(0, a, w - 0.5), flip: true, nu: nv, nv: 1 },
      { chart: 'edge-u1', S: (a, w) => at(1, a, w - 0.5), flip: false, nu: nv, nv: 1 },
      { chart: 'edge-v0', S: (a, w) => at(a, 0, w - 0.5), flip: false, nu, nv: 1 },
      { chart: 'edge-v1', S: (a, w) => at(a, 1, w - 0.5), flip: true, nu, nv: 1 },
    ],
  };
}

/** Sweeps a curve in the xz plane along y. The curve's y is height z. */
export function profile(curve: (u: number) => PlanePoint, width: number): Middle {
  return (u, v) => { const c = curve(u); return { p: [c.x, (v - 0.5) * width, c.y], n: unit([-c.dy, 0, c.dx]) }; };
}

export const flat = (c: Vec3, w: number, d: number): Middle => (u, v) => ({ p: [c[0] + (u - 0.5) * w, c[1] + (v - 0.5) * d, c[2]], n: [0, 0, 1] });
