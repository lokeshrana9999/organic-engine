// Films the review sequence by stepping the real editor: the whole closing, then a held close-up of the last 10%.
// Usage: node scripts/film-sequence.mjs [--sheet]   Needs Chrome and ffmpeg. Writes results/review-sequence.mp4 (or a contact sheet).
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const FPS = 30, WORKERS = 3, sheet = process.argv.includes('--sheet');
const ease = (t) => t * t * (3 - 2 * t);
const wide = Array.from({ length: 4 * FPS }, (_, i) => ({ shot: 'wide', opening: 1 - 0.9 * ease(i / (4 * FPS - 1)) }));
const close = Array.from({ length: 8 * FPS }, (_, i) => ({ shot: 'close', opening: 0.1 * (1 - ease(i / (8 * FPS - 1))) }));
let frames = [...wide, ...close].map((f, i) => ({ ...f, i }));
if (sheet) frames = frames.filter((f) => f.i % 40 === 0 || f.i === frames.length - 1).map((f, i) => ({ ...f, i }));

const out = fileURLToPath(new URL('../results/', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'film-'));
const { server, url } = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
  const page = await browser.newPage({ viewport: { width: 1624, height: 987 } });
  await page.goto(url);
  await page.waitForFunction(() => window.__editor?.state.shown, null, { timeout: 60000 });
  await page.evaluate(() => { __editor.setAutoDraw(false); __editor.setAutoChecks(false); });
  let shot = null;
  for (const f of frames.filter((x) => x.i % WORKERS === w)) {
    if (f.shot !== shot) {
      shot = f.shot;
      // Both cameras are set from a fixed opening, so every worker films from the same place.
      await page.evaluate(async (close) => {
        const v = __editor.view; v.setHold(false);
        await __editor.setOpening(close ? 0 : 0.7); __editor.app.setView('exterior');
        if (!close) { v.controls.target.z += 9; v.camera.position.z += 9; v.zoom(0.86); }
        if (close) { const by = [1.2 - v.controls.target.x, -v.controls.target.y, 33 - v.controls.target.z]; v.controls.target.set(1.2, 0, 33); v.camera.position.x += by[0]; v.camera.position.y += by[1]; v.camera.position.z += by[2]; v.orbit(0, -0.62); v.zoom(2.7); }
        v.setHold(true);
      }, shot === 'close');
    }
    const jpg = await page.evaluate(async (o) => { await __editor.setOpening(o); __editor.draw();
      // The canvas is transparent; the page paints the studio backdrop behind it.
      const gl = __editor.view.renderer.domElement, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = gl.width; c.height = gl.height;
      const b = g.createRadialGradient(c.width / 2, c.height * 0.4, 0, c.width / 2, c.height * 0.4, c.width * 0.62); b.addColorStop(0, '#d9d4cb'); b.addColorStop(1, '#bfb6ab');
      g.fillStyle = b; g.fillRect(0, 0, c.width, c.height); g.drawImage(gl, 0, 0);
      return c.toDataURL('image/jpeg', 0.95); }, f.opening);
    writeFileSync(join(dir, `${String(f.i).padStart(4, '0')}.jpg`), Buffer.from(jpg.slice(23), 'base64'));
  }
}));
await browser.close(); server.close();
const input = join(dir, '%04d.jpg');
if (sheet) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', input, '-vf', `scale=480:-2,tile=4x${Math.ceil(frames.length / 4)}`, '-frames:v', '1', join(tmpdir(), 'sheet.jpg')]);
else execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', input, '-vf', 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,tpad=stop_mode=clone:stop_duration=1.5,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-movflags', '+faststart', join(out, 'review-sequence.mp4')]);
rmSync(dir, { recursive: true });
console.log(`${frames.length} frames`);
