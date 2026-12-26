// Draws a mesh to a PNG in plain Node: no GPU, no browser, and the same mesh and view give the same
// bytes. For looking at results while building; the viewer is something else.
//
// 'key' is one soft light from over the viewer's shoulder. 'grazing' lets the light skim the surface
// that faces the viewer, where a turn of a few degrees already changes the brightness: a crease shows
// as a hard line, a wobble as a stain.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { NO_CHART } from '../src/contract/types.ts';
import type { Mesh, Vec3 } from '../src/contract/types.ts';
import { add, combine, cross, dot, leastAligned, len, mul, sub, unit } from '../src/math/vec.ts';

export interface View {
  /** Where the camera looks, mm. Default: the middle of the mesh. */
  target?: Vec3;
  /** Direction from the target to the camera. Default: from the front, a little to the right and above. */
  from?: Vec3;
  /** Height of the visible field at the target, mm. Default: the whole mesh. */
  height?: number;
  up?: Vec3;
  /** Vertical opening angle, degrees. */
  fov?: number;
  light?: 'key' | 'grazing';
  /** Side the grazing light comes from in the picture, degrees: 0 right, 90 top. Default 135. */
  grazingFrom?: number;
  /** 'parts' gives each part its colour; 'blend' also marks blended surface; 'plain' is all one grey. Default: parts. */
  tint?: 'parts' | 'blend' | 'plain';
  /** Triangles that meet at more than this many degrees keep separate normals. Default 40. */
  sharp?: number;
  size?: readonly [number, number];
  /** Rays per pixel along each side, against jagged edges. */
  samples?: number;
}

const DEG = Math.PI / 180;
/** Linear colours. */
const PARTS: readonly Vec3[] = [[0.30, 0.42, 0.20], [0.50, 0.62, 0.24], [0.62, 0.45, 0.28], [0.35, 0.50, 0.55], [0.60, 0.35, 0.40]];
const BLEND: Vec3 = [0.85, 0.35, 0.10], PLAIN: Vec3 = [0.6, 0.6, 0.6], PAPER: Vec3 = [0.86, 0.87, 0.88];

const at = (a: ArrayLike<number>, i: number): Vec3 => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];

/** One normal per triangle corner: the mean of the triangles around the point that are not turned away by more than `sharp`. */
export function cornerNormals(mesh: Mesh, sharp: number): Float64Array {
  const n = mesh.indices.length, faces: Vec3[] = [], areas: number[] = [], around = new Map<number, number[]>();
  for (let t = 0; t < n / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => at(mesh.positions, mesh.indices[3 * t + k])), f = cross(sub(b, a), sub(c, a)), l = len(f);
    faces.push(l > 0 ? mul(f, 1 / l) : [0, 0, 0]);
    areas.push(l);
    for (let k = 0; k < 3; k++) {
      const p = mesh.pointId[mesh.indices[3 * t + k]], list = around.get(p);
      if (list) list.push(t);
      else around.set(p, [t]);
    }
  }
  const least = Math.cos(sharp * DEG), out = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const own = faces[Math.floor(i / 3)];
    let sum: Vec3 = [0, 0, 0];
    for (const t of around.get(mesh.pointId[mesh.indices[i]]) as number[]) if (dot(faces[t], own) >= least) sum = add(sum, mul(faces[t], areas[t]));
    out.set(len(sum) > 0 ? unit(sum) : own, 3 * i);
  }
  return out;
}

/** RGB bytes, row by row from the top. */
export function renderPixels(mesh: Mesh, view: View = {}): { width: number; height: number; rgb: Uint8Array } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const i of mesh.indices) for (let d = 0; d < 3; d++) {
    lo[d] = Math.min(lo[d], mesh.positions[3 * i + d]);
    hi[d] = Math.max(hi[d], mesh.positions[3 * i + d]);
  }
  const middle: Vec3 = mesh.indices.length ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] : [0, 0, 0];
  const { target = middle, light = 'key', grazingFrom = 135, tint = 'parts', sharp = 40, samples = 2, fov = 25 } = view;
  const [width, height] = view.size ?? [900, 900], W = width * samples, H = height * samples;
  const field = view.height ?? 1.05 * Math.max(1e-6, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1);

  // Camera frame: x right, y up, z towards the viewer.
  const z = unit(view.from ?? [0.35, -1, 0.35]);
  let side = cross(view.up ?? [0, 0, 1], z);
  if (len(side) < 1e-6) side = cross(leastAligned(z), z);
  const x = unit(side), y = cross(z, x), away = field / 2 / Math.tan((fov * DEG) / 2), eye = add(target, mul(z, away)), scale = H / field;
  const key = unit(combine(-0.5, x, 0.65, y, 0.75, z));
  const skim = unit(combine(Math.cos(grazingFrom * DEG), x, Math.sin(grazingFrom * DEG), y, Math.tan(8 * DEG), z));

  const n = mesh.positions.length / 3, sx = new Float64Array(n), sy = new Float64Array(n), inv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = sub(at(mesh.positions, i), eye), depth = -dot(p, z);
    // 1 / depth runs evenly across the picture, so it can be blended between corners.
    inv[i] = depth > away * 1e-3 ? 1 / depth : NaN;
    sx[i] = W / 2 + dot(p, x) * away * inv[i] * scale;
    sy[i] = H / 2 - dot(p, y) * away * inv[i] * scale;
  }

  const normals = cornerNormals(mesh, sharp), nearest = new Float64Array(W * H), colour = new Float32Array(3 * W * H);
  for (let i = 0; i < W * H; i++) colour.set(PAPER, 3 * i);
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const [a, b, c] = [mesh.indices[3 * t], mesh.indices[3 * t + 1], mesh.indices[3 * t + 2]];
    // Behind the camera, or edge on.
    const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sy[b] - sy[a]) * (sx[c] - sx[a]);
    if (!(Math.abs(area) > 0)) continue;
    const blended = tint === 'blend' && [a, b, c].every((v) => mesh.vertexChart[v] === NO_CHART);
    const base = tint === 'plain' ? PLAIN : blended ? BLEND : PARTS[mesh.trianglePart[t] % PARTS.length];
    const x0 = Math.max(0, Math.ceil(Math.min(sx[a], sx[b], sx[c]) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(sx[a], sx[b], sx[c]) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(sy[a], sy[b], sy[c]) - 0.5)), y1 = Math.min(H - 1, Math.floor(Math.max(sy[a], sy[b], sy[c]) - 0.5));
    const [na, nb, nc] = [at(normals, 3 * t), at(normals, 3 * t + 1), at(normals, 3 * t + 2)];
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const X = px + 0.5, Y = py + 0.5;
      const u = ((sx[c] - sx[b]) * (Y - sy[b]) - (sy[c] - sy[b]) * (X - sx[b])) / area, v = ((sx[a] - sx[c]) * (Y - sy[c]) - (sy[a] - sy[c]) * (X - sx[c])) / area, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const near = u * inv[a] + v * inv[b] + w * inv[c], i = py * W + px;
      if (!(near > nearest[i])) continue;
      nearest[i] = near;
      const normal = unit(combine(u * inv[a], na, v * inv[b], nb, w * inv[c], nc));
      // The inside of an open mesh is drawn red rather than passed off as an outside.
      const inside = area > 0;
      const shade = light === 'key'
        ? 0.16 + 0.12 * (0.5 + 0.5 * dot(normal, y)) + 0.85 * Math.max(0, dot(normal, key))
        // Falls off all the way round. Where a light simply stops, a smooth stem gets a line that looks like a crease.
        : 0.01 + 1.3 * (0.5 + 0.5 * dot(normal, skim)) ** 2.5;
      for (let k = 0; k < 3; k++) colour[3 * i + k] = shade * (inside ? [0.8, 0.05, 0.05][k] : base[k]);
    }
  }

  const rgb = new Uint8Array(3 * width * height), share = 1 / (samples * samples);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let j = 0; j < samples; j++) for (let i = 0; i < samples; i++) sum += Math.min(1, colour[3 * ((py * samples + j) * W + px * samples + i) + k]);
    const c = sum * share;
    rgb[3 * (py * width + px) + k] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  }
  return { width, height, rgb };
}

export function encodePng({ width, height, rgb }: { width: number; height: number; rgb: Uint8Array }): Buffer {
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  // Every row starts with its filter: 0, none.
  const raw = Buffer.alloc(height * (3 * width + 1));
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(3 * width * y, 3 * width * (y + 1)), y * (3 * width + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const renderPng = (mesh: Mesh, view?: View): Buffer => encodePng(renderPixels(mesh, view));

export function savePng(path: string, mesh: Mesh, view?: View): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, renderPng(mesh, view));
}
