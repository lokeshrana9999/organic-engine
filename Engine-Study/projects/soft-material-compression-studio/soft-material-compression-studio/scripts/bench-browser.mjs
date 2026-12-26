// Draw and presentation times of the built page in headless Chromium with a software renderer.
//   node scripts/bench-browser.mjs     needs dist/ ("npm run build"); adds "browser" to reports/bench.json
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), page_ = `${root}dist/soft-material-compression-studio.html`, file = `${root}reports/bench.json`;
if (!existsSync(page_)) { console.error('dist/ is missing. Run "npm run build" first.'); process.exit(2); }
const EDITS = 300, DRAWS = 100;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(page_).href);
await page.waitForFunction(() => window.__studio);
await page.evaluate(() => window.__studio.idle());

const machine = await page.evaluate(() => {
  const gl = document.querySelector('canvas').getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
  return { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), canvas: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
});

const levels = [];
for (const level of [0, 1]) {
  await page.evaluate((n) => { window.__studio.change((d) => { d.samples.A.level = n; d.samples.B.level = n; }); return window.__studio.idle(); }, level);
  levels.push(await page.evaluate(async ({ level, edits, draws }) => {
    const studio = window.__studio, gl = document.querySelector('canvas').getContext('webgl2');
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const summary = (list) => { const s = [...list].sort((a, b) => a - b), at = (q) => s[Math.max(0, Math.ceil(q * s.length) - 1)]; return { n: s.length, p50: at(0.5), p95: at(0.95), worst: s.at(-1) }; };
    const pixel = new Uint8Array(4), submit = [], complete = [];
    for (let i = 0; i < draws; i++) {
      const t = performance.now();
      studio.render();
      submit.push(studio.timings().drawMs);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // Waits until the picture is really finished.
      complete.push(performance.now() - t);
      await frame();
    }
    const interval = [];
    for (let i = 0, last = await frame(); i < 60; i++) { const now = await frame(); interval.push(now - last); last = now; }
    const toDrawn = [], toNext = [], build = [];
    let stuck = 0;
    for (let i = 0; i < edits; i++) {
      await frame();
      const before = studio.framesDrawn(), t = performance.now();
      studio.change((d) => {
        d.motion.compression = 0.1 + 0.3 * Math.abs(((i * 0.031) % 2) - 1);
        d.motion.press.x = 15 * Math.sin(i / 11);
        d.motion.press.tiltDeg = 6 * Math.sin(i / 17);
      });
      let waited = 0;
      while (studio.framesDrawn() === before && waited < 300) { await frame(); waited++; }
      if (waited >= 300) { stuck++; continue; }
      toDrawn.push(performance.now() - t);
      await frame();
      toNext.push(performance.now() - t);
      const { A, B } = studio.timings();
      build.push(A.buildMs + B.buildMs);
    }
    await studio.idle();
    const { A, B } = studio.timings();
    return {
      level, triangles: ['A', 'B'].map((n) => studio.slot(n).fixture.mesh.indices.length / 3), status: ['A', 'B'].map((n) => studio.status(n)),
      drawSubmitMs: summary(submit), drawCompleteMs: summary(complete), idleFrameIntervalMs: summary(interval),
      buildBothSamplesMs: summary(build), editToDrawnMs: summary(toDrawn), editToNextFrameMs: summary(toNext), editsWithoutFrame: stuck, lastFullCheckMs: { A: A.verifyMs, B: B.verifyMs },
    };
  }, { level, edits: EDITS, draws: DRAWS }));
}
const version = browser.version();
await browser.close();

const section = {
  date: new Date().toISOString(), browser: `Chromium ${version}, headless`, ...machine, viewport: [1440, 900], loadAverageAtEnd: loadavg()[0], pageErrors: errors, levels,
  meaning: {
    drawSubmitMs: 'Time inside the draw call of the page; the renderer may still be working when it returns.',
    drawCompleteMs: 'Draw plus reading back one pixel, which waits for the finished picture.',
    editToDrawnMs: 'From a changed setup to the first animation frame after the new picture was drawn. Includes building both samples and updating the panels.',
    editToNextFrameMs: 'One animation frame later: by then the browser has taken the picture over for display.',
  },
  unavailable: ['Time until light leaves a screen: headless Chromium has no display.', 'Speed on a graphics card: this run draws in software (SwiftShader), so draw times are far above those of real hardware.'],
};
mkdirSync(`${root}reports`, { recursive: true });
const report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { schema: 'smcs.bench/1' };
writeFileSync(file, `${JSON.stringify({ ...report, browser: section }, null, 1)}\n`);
const ms = (s) => `${s.p50.toFixed(1)} / ${s.p95.toFixed(1)} / ${s.worst.toFixed(1)}`;
console.log(`${section.browser}, ${section.renderer}\nMilliseconds, p50 / p95 / worst`);
for (const l of levels) console.log(`level ${l.level} (${l.triangles.join(' + ')} triangles): draw submit ${ms(l.drawSubmitMs)}   draw complete ${ms(l.drawCompleteMs)}   idle frame ${ms(l.idleFrameIntervalMs)}\n  build of both samples ${ms(l.buildBothSamplesMs)}   edit to drawn ${ms(l.editToDrawnMs)}   edit to next frame ${ms(l.editToNextFrameMs)}   edits without a frame ${l.editsWithoutFrame}`);
if (errors.length) { console.log(`Page errors: ${errors.join('; ')}`); process.exitCode = 1; }
