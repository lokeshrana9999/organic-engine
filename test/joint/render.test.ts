// The picture tool: right place, right order in depth, same bytes, and creases that show.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { renderPixels, renderPng } from '../../tools/render.ts';
import { box, subject } from '../check/shapes.ts';
import { foot } from './known.ts';

const pixel = (r: { width: number; rgb: Uint8Array }, x: number, y: number): number[] => [...r.rgb.subarray(3 * (y * r.width + x), 3 * (y * r.width + x) + 3)];

test('the picture is a PNG of the asked size, the same bytes every time', () => {
  const { mesh } = foot(1, 0.5), view = { size: [120, 80] as const }, png = renderPng(mesh, view);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [120, 80]);
  const length = png.readUInt32BE(33);
  assert.equal(png.toString('latin1', 37, 41), 'IDAT');
  assert.equal(inflateSync(png.subarray(41, 41 + length)).length, 80 * (3 * 120 + 1));
  assert.ok(png.equals(renderPng(foot(1, 0.5).mesh, view)));
});

test('the nearer thing hides the further one, and up is up', () => {
  // Seen from the front, -y: a small box in front of a wide one, and a third above them.
  const { mesh } = subject([box('back', [-5, 5, -5], [5, 6, 5]), box('front', [-1, 0, -1], [1, 1, 1]), box('above', [-1, 0, 7], [1, 1, 9])]);
  const r = renderPixels(mesh, { from: [0, -1, 0], target: [0, 0, 0], height: 24, size: [96, 96] });
  const back = pixel(r, 48 + 14, 48), front = pixel(r, 48, 48), above = pixel(r, 48, 16), below = pixel(r, 48, 80);
  assert.notDeepEqual(front, back);
  assert.notDeepEqual(above, below);
  assert.deepEqual(below, pixel(r, 1, 1), 'there is nothing below');
});

test('grazing light shows a crease that a smooth rounding does not have', () => {
  /** Largest step in brightness between neighbouring pixels down the middle of the stem. */
  const step = (kink: number): number => {
    const { mesh } = foot(2, 0.1, kink), r = renderPixels(mesh, { light: 'grazing', grazingFrom: 90, tint: 'plain', sharp: 5, from: [0, -1, 0.3], target: [0, -2, 0], height: 5, size: [200, 200] });
    let most = 0;
    for (let y = 60; y < 110; y++) most = Math.max(most, Math.abs(pixel(r, 100, y)[0] - pixel(r, 100, y + 1)[0]));
    return most;
  };
  const smooth = step(0), creased = step(12);
  assert.ok(creased > 2 * smooth, `smooth ${smooth}, creased ${creased}`);
});
