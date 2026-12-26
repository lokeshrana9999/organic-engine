// Drives the studio in an installed Chrome through its real controls.
//
//   node scripts/browser-check.mjs [--edits 300] [--headed]
// Environment: CHROME_PATH picks the browser, CHROME_ARGS adds switches (space separated).
// Writes results/browser.json and results/screenshots/*.png. Exit code 1 on any failed check, 2 if it could not run.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { ROOT, startServer } from './serve.mjs';
import { findChrome } from './lib/chrome.mjs';
import { editAt } from './lib/edits.mjs';
import { inspect, loadSnapshot } from '../src/index.js';

const option = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const EDITS = Number(option('--edits', 300)), results = join(ROOT, 'results'), shots = join(results, 'screenshots'), examples = join(ROOT, 'examples');
if (!Number.isInteger(EDITS) || EDITS < 1) { console.error('--edits needs a positive whole number'); process.exit(2); }

const checks = [], problems = [], outside = [], driverNotes = [];
// Chrome itself reads the canvas back when it composites without a GPU, and says so. The studio never reads pixels.
const DRIVER_NOTE = /GL Driver Message \(OpenGL, Performance.*GPU stall due to ReadPixels/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let page, group = '';
function check(name, ok, seen) { checks.push({ group, name, ok: !!ok, ...(seen === undefined ? {} : { observed: seen }) }); console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok || seen === undefined ? '' : `: ${JSON.stringify(seen).slice(0, 300)}`}`); }
/** One group of checks. An exception fails the group, and the next one still runs. */
async function part(name, run) {
  group = name; console.log(name);
  try { await run(); } catch (error) { check(`${name} ran to its end`, false, `${error.message}`.split('\n').slice(0, 3).join(' ')); }
}

const state = () => page.evaluate(() => window.__studio.getState());
const idle = async () => { await page.evaluate(() => window.__studio.whenIdle()); return state(); };
const radio = (name, value) => page.locator(`label:has(input[name="${name}"][value="${value}"])`).first().click();
const text = (selector) => page.locator(selector).innerText();
async function typeInto(key, value) { const box = page.locator(`#in-${key}`); await box.fill(String(value)); await box.press('Enter'); return idle(); }
async function shot(name) { await idle(); await page.mouse.move(2, 2); await page.waitForTimeout(80); await page.screenshot({ path: join(shots, `${name}.png`) }); }
async function reset() { await page.locator('#tab-generator').click(); await page.locator('#reset').click(); return idle(); }
/** Drag a slider thumb with the mouse. `to` is a fraction of the track. */
async function drag(selector, to) {
  await page.locator(selector).scrollIntoViewIfNeeded();
  const box = await page.locator(selector).boundingBox();
  const now = await page.locator(selector).evaluate((i) => (i.value - i.min) / (i.max - i.min)), at = (f) => box.x + 8 + f * (box.width - 16), y = box.y + box.height / 2;
  await page.mouse.move(at(now), y); await page.mouse.down(); await page.mouse.move(at((now + to) / 2), y, { steps: 4 }); await page.mouse.move(at(to), y, { steps: 4 }); await page.mouse.up();
  return idle();
}
/** What is painted: number of distinct colours and a hash of the pixels of one element. */
async function pixels(selector) {
  const png = (await page.locator(selector).screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d'); g.drawImage(image, 0, 0);
    const p = new Uint32Array(g.getImageData(0, 0, image.width, image.height).data.buffer), colours = new Set(p); let h = 0x811c9dc5;
    for (const x of p) h = Math.imul(h ^ x, 0x01000193);
    return { colours: colours.size, hash: h >>> 0 };
  }, png);
}
const stats = (list) => {
  const s = list.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return 'unavailable';
  const at = (p) => Number(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(2));
  return { samples: s.length, p50: at(0.5), p95: at(0.95), worst: Number(s.at(-1).toFixed(2)), unit: 'ms' };
};

async function main() {
  const { chromium } = await import('playwright-core').catch(() => { throw new Error('playwright-core is missing. Run `npm install` in the project folder first.'); });
  const executablePath = findChrome();
  mkdirSync(shots, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), 'gasket-check-')), { server, url } = await startServer({ port: 5291 }), origin = new URL(url).origin;
  let browser;
  try {
    // The software renderer switch only allows the fallback, a real GPU is still preferred.
    browser = await chromium.launch({ executablePath, headless: !process.argv.includes('--headed'), args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-background-networking', '--no-first-run', ...(process.env.CHROME_ARGS ?? '').split(' ').filter(Boolean)] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('console', (m) => { if (DRIVER_NOTE.test(m.text())) driverNotes.push(m.text()); else if (m.type() === 'error' || m.type() === 'warning') problems.push({ group, type: `console ${m.type()}`, text: m.text(), at: m.location()?.url }); });
    page.on('pageerror', (e) => problems.push({ group, type: 'page error', text: e.message }));
    page.on('requestfailed', (r) => problems.push({ group, type: 'request failed', text: `${r.url()} ${r.failure()?.errorText}` }));
    page.on('response', (r) => { if (r.status() >= 400) problems.push({ group, type: `status ${r.status()}`, text: r.url() }); });
    let requests = 0;
    context.on('request', (r) => { requests++; const u = r.url(); if (!/^(blob|data):/.test(u) && new URL(u).origin !== origin) outside.push(u); });

    let first, gl;
    await part('start', async () => {
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__studio);
      first = await idle();
      gl = await page.evaluate(() => { const c = document.querySelector('#scene canvas'), g = c?.getContext('webgl2') ?? c?.getContext('webgl'); if (!g) return null; const d = g.getExtension('WEBGL_debug_renderer_info'); return { version: g.getParameter(g.VERSION), renderer: g.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : g.RENDERER) }; });
      check('the studio starts with a built and inspected mesh', first.triangles > 0 && first.inspection === 'done', first);
      check('the default pose reads closed', first.verdict === 'closed' && (await text('#verdict-word')) === 'Contact closed', first.verdict);
      const seen = await pixels('#scene');
      check('the 3D view is not blank', seen.colours > 200, seen);
      check('the seam map is not blank', (await pixels('#map')).colours > 5);
      check('WebGL is available', !!gl, gl);
      await shot('01-closed-flat');
    });

    await part('controls change the mesh', async () => {
      const a = await drag('#in-approach-slider', 0.3);
      check('dragging Approach changes the mesh on screen', a.meshHash !== first.meshHash && a.request.approach < 0.5, a.request);
      check('the open pose reads open', a.verdict === 'open', a.verdict);
      await page.locator('#undo').click();
      const back = await idle();
      check('one Undo takes back the whole drag, bit for bit', back.meshHash === first.meshHash && back.verdict === 'closed', back.request);
      await page.locator('#redo').click();
      check('Redo brings it back', (await idle()).meshHash === a.meshHash);
      check('Reset restores the first mesh', (await reset()).meshHash === first.meshHash);
      const hashes = new Set([first.meshHash]);
      for (const [key, steps] of [['skewDeg', 6], ['taper', 8], ['crown', 8], ['offset', 8]]) {
        await page.locator(`#in-${key}-slider`).focus();
        for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
        const s = await idle();
        check(`${key}: arrow keys on the slider change request and mesh`, s.request[key] > 0 && !hashes.has(s.meshHash), s.request);
        hashes.add(s.meshHash);
        check(`${key}: Reset restores the first mesh`, (await reset()).meshHash === first.meshHash);
      }
      const typed = await typeInto('approach', '0,49995');
      check('a typed value with decimal comma is taken as it is', typed.request.approach === 0.49995 && typed.verdict === 'open', typed);
      await page.locator('[data-view="start"]').click();
      await shot('02-hairline-gap');
      await page.keyboard.press('Control+z'); // focus is on a button, so the page shortcut applies
      check('Ctrl+Z undoes as well', (await idle()).meshHash === first.meshHash);
      await page.locator('[data-view="angled"]').click();
    });

    await part('fixture, sampling and cell counts', async () => {
      await reset();
      await radio('fixture', 'curved20');
      const c = await idle();
      check('the curved fixture is another mesh and closed', c.fixtureKind === 'curved20' && c.meshHash !== first.meshHash && c.verdict === 'closed', c.verdict);
      await radio('sampling', '2');
      const d = await idle();
      check('double sampling gives four times the triangles and the same verdict', d.triangles === 4 * c.triangles && d.verdict === 'closed', [d.triangles, d.verdict]);
      await radio('sampling', '1');
      const u = await typeInto('segmentsB', 36);
      check('unequal cell counts still read closed', u.triangles < c.triangles && u.verdict === 'closed', [u.triangles, u.verdict]);
      await shot('03-curved-unequal');
      check('Reset restores flat fixture and first mesh', (await reset()).meshHash === first.meshHash);
    });

    await part('refused requests keep the last mesh', async () => {
      for (const [key, value, word] of [['approach', '1.4', 'Infeasible'], ['offset', '0.09', 'Infeasible'], ['taper', 'abc', 'Numerical failure']]) {
        const s = await typeInto(key, value);
        check(`${key} = ${value} is named "${word}"`, !s.attempt.ok && s.banner?.startsWith(word) && (await text('#build-status')).includes(word), [s.attempt, s.banner]);
        check(`${key} = ${value}: mesh, request and verdict stay`, s.meshHash === first.meshHash && s.request[key] === first.request[key] && s.verdict === 'closed', s.request);
        check(`${key} = ${value} stays visible in its field`, (await page.locator(`#in-${key}`).inputValue()) === value && (await page.locator(`#in-${key}`).getAttribute('aria-invalid')) === 'true');
        if (key === 'offset') await shot('04-infeasible');
        await page.locator(`#in-${key}`).press('Escape');
      }
      const ok = await typeInto('approach', '0.8');
      check('a valid value afterwards clears the message', ok.attempt.ok && ok.banner === null, ok.banner);
      await reset();
    });

    await part('presets', async () => {
      const saved = await typeInto('taper', '0.012');
      check('the tapered pose reads open', saved.verdict === 'open', saved.verdict);
      await page.locator('#preset-name').fill('Browser check'); await page.locator('#preset-form button[type="submit"]').click();
      check('the preset is listed', (await page.locator('#preset-list option').allInnerTexts()).includes('Browser check'));
      await reset();
      await page.locator('#preset-list').selectOption('Browser check'); await page.locator('#preset-load').click();
      check('loading it restores the mesh', (await idle()).meshHash === saved.meshHash);
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#preset-export').click()]), path = join(scratch, 'preset.json');
      await file.saveAs(path);
      check('the exported preset is versioned JSON', JSON.parse(readFileSync(path, 'utf8')).schema === 'gasket-closure-preset');
      await page.reload(); await page.waitForFunction(() => !!window.__studio); await idle();
      await page.locator('#preset-list').selectOption('Browser check'); await page.locator('#preset-load').click();
      check('it survives a page reload', (await idle()).meshHash === saved.meshHash);
      await page.locator('#preset-delete').click();
      check('it can be deleted', !(await page.locator('#preset-list option').allInnerTexts()).includes('Browser check'));
      await reset();
      await page.locator('#preset-file').setInputFiles(path);
      await page.waitForFunction((h) => window.__studio.getState().meshHash === h, saved.meshHash);
      check('the exported file can be imported again', (await idle()).meshHash === saved.meshHash);
      await page.locator('#preset-file').setInputFiles(join(examples, 'presets', 'curved-offset-closed.json'));
      await page.waitForFunction(() => window.__studio.getState().fixtureKind === 'curved20');
      check('a supplied example preset loads and reads closed', (await idle()).verdict === 'closed');
      await reset();
    });

    await part('camera and view', async () => {
      const camera0 = (await state()).camera, scene = await page.locator('#scene').boundingBox(), cx = scene.x + scene.width / 2, cy = scene.y + scene.height / 2;
      await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 90, cy + 40, { steps: 6 }); await page.mouse.up();
      const orbit = (await idle()).camera;
      check('dragging in the view orbits the camera', !same(orbit.position, camera0.position));
      await page.mouse.wheel(0, -300);
      const zoomed = (await idle()).camera, far = (c) => Math.hypot(...c.position.map((x, k) => x - c.target[k]));
      check('the wheel zooms', far(zoomed) < far(orbit), [far(orbit), far(zoomed)]);
      await drag('#in-approach-slider', 0.4); await typeInto('crown', '0.004'); await radio('fixture', 'curved20'); await idle(); await page.locator('#undo').click();
      check('edits, a fixture change and undo leave the camera alone', same((await idle()).camera, zoomed));
      await reset();
      check('Reset leaves the camera alone', same((await state()).camera, zoomed));
      await radio('projection', 'orthographic');
      check('orthographic projection can be chosen', (await idle()).camera.projection === 'orthographic');
      for (const [view, axis, sign] of [['top', 1, 1], ['front', 2, 1], ['side', 0, -1]]) {
        await page.locator(`[data-view="${view}"]`).click();
        const c = (await idle()).camera, d = c.position.map((x, k) => x - c.target[k]), n = Math.hypot(...d);
        check(`${view} is an orthographic view along one axis`, c.projection === 'orthographic' && (sign * d[axis]) / n > 0.999999, d);
      }
      await page.locator('[data-view="top"]').click(); await idle();
      const clean = await pixels('#scene'); await radio('paint', 'wire'); await idle(); const wire = await pixels('#scene');
      check('wire view draws something else than clean view', clean.hash !== wire.hash && (await state()).view.mode === 'wire');
      await page.locator('[data-view="angled"]').click();
      await shot('05-wire');
      await radio('paint', 'clean'); await page.locator('[data-view="front"]').click(); await idle();
      const whole = await pixels('#scene'); await page.locator('#section-on').check(); await idle(); const cut = await pixels('#scene');
      check('the section cuts the drawn mesh', whole.hash !== cut.hash);
      const before = (await state()).view.section.value; await drag('#section-value', 0.25);
      const moved = (await state()).view.section.value, hash = (await state()).meshHash;
      check('the section plane moves with its slider', Math.abs(moved - before) > 0.05 && (await pixels('#scene')).hash !== cut.hash, [before, moved]);
      check('cutting never changes the mesh', hash === first.meshHash);
      await page.locator('#section-on').uncheck(); await page.locator('[data-view="angled"]').click();
      check('the view is as before without the section', !(await idle()).view.section.on);
    });

    await part('fault library', async () => {
      await page.locator('#tab-library').click();
      const open = async (title) => { await page.locator('#fixture-list button', { has: page.locator('b', { hasText: new RegExp(`^${title}$`) }) }).click(); return idle(); };
      for (const [title, word] of [['True closed strip', 'contact closed'], ['Thin leak at one end', 'open'], ['Foreign patch bridges a notch', 'fault']]) {
        const s = await open(title), panel = (await text('#verdict-panel')).toLowerCase();
        check(`"${title}" shows its expected and observed verdict`, panel.includes(`expected ${word}`) && panel.includes('matches'), [s.verdict, panel.slice(0, 160)]);
        if (word === 'open') await shot('06-end-leak');
        if (word === 'fault') { await radio('paint', 'material'); await shot('07-false-bridge'); await radio('paint', 'clean'); }
      }
      await open('Crowned front pushed too far');
      const witness = page.locator('#event-list button[data-event]').first(); await witness.click();
      const s = await idle();
      check('an event selects its triangle witnesses', s.selection?.triangles.length === 2 && (await text('#witness')).includes('Triangle 1'), s.selection);
      await page.locator('#section-on').check(); await page.locator('#section-axis').selectOption('t'); await page.locator('[data-view="front"]').click();
      await shot('08-crossing-section');
      await page.locator('#section-on').uncheck(); await page.locator('[data-view="angled"]').click();
      const map = await page.locator('#map').boundingBox();
      await page.mouse.click(map.x + map.width / 2, map.y + map.height * 0.45);
      const m = await idle();
      check('a click on the seam map pins the cursor and selects a triangle', m.view.focus.pinned && m.selection?.triangles.length >= 1, m.view.focus);
      const zoom = m.view.lensZoom; await drag('#lens-zoom', 0.6);
      check('the magnifier zoom follows its slider', (await state()).view.lensZoom !== zoom);
      await page.locator('#check-all').click();
      await page.waitForFunction(() => /match the expected|differ from the expected/.test(document.querySelector('#library-note').textContent), null, { timeout: 240000 });
      const all = (await idle()).outcomes, wrong = Object.entries(all).filter(([, v]) => v.mismatches), manifest = JSON.parse(readFileSync(join(examples, 'fixture-manifest.json'), 'utf8')).entries;
      check(`"Check all" finds every expected outcome (${manifest.length} fixtures)`, Object.keys(all).length === manifest.length && !wrong.length, wrong);
    });

    await part('interval check', async () => {
      await page.locator('#fixture-list button', { has: page.locator('b', { hasText: /^Clear at both ends, collision between$/ }) }).click(); await idle();
      await page.locator('#interval-run').click();
      const s = await idle();
      check('a collision between two clear poses is found', s.interval?.verdict === 'fault' && s.interval.segments.map((x) => x.state).join() === 'clear,crossing,clear', s.interval);
      const hash = s.meshHash; await page.locator('.interval-out .bar').nth(1).click();
      const p = await idle();
      check('a segment can be previewed', p.preview && p.meshHash !== hash && p.verdict === 'fault', [p.preview, p.verdict]);
      await shot('09-interval');
      await page.locator('.interval-out button', { hasText: 'Leave preview' }).click();
      check('leaving the preview restores the mesh', (await idle()).meshHash === hash);
    });

    await part('mesh files', async () => {
      await page.locator('#tab-file').click();
      const load = async (path) => { const n = (await state()).frames; await page.locator('#file-input').setInputFiles(path); await page.waitForFunction((k) => window.__studio.getState().frames > k, n); return idle(); };
      const defect = await load(join(examples, 'transfer', 'corner-defect.json'));
      check('an outside mesh loads and reads open', defect.source === 'file' && defect.verdict === 'open' && defect.path === 'leak', [defect.source, defect.verdict]);
      await page.locator('#fit').click(); await shot('10-transfer-corner-defect');
      const node = inspect(loadSnapshot(readFileSync(join(examples, 'transfer', 'corner-defect.json'), 'utf8')));
      check('browser and Node agree on it', node.verdict === defect.verdict && node.coverage.fraction === defect.coverage, [node.coverage.fraction, defect.coverage]);
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#export-snapshot').click()]), path = join(scratch, 'export.json');
      await file.saveAs(path);
      const text0 = readFileSync(path, 'utf8'), again = loadSnapshot(text0), source = loadSnapshot(readFileSync(join(examples, 'transfer', 'corner-defect.json'), 'utf8'));
      check('the exported snapshot holds the same positions bit for bit', again.arrays.positions.data.every((x, i) => Object.is(x, source.arrays.positions.data[i])) && again.arrays.positions.data.length === source.arrays.positions.data.length);
      const [reportFile] = await Promise.all([page.waitForEvent('download'), page.locator('#export-report').click()]), reportPath = join(scratch, 'report.json');
      await reportFile.saveAs(reportPath);
      check('the exported report carries the verdict on screen', JSON.parse(readFileSync(reportPath, 'utf8')).verdict === defect.verdict);
      await page.locator('#tab-generator').click(); await idle(); await page.locator('#tab-file').click();
      check('the export loads again as the same mesh', (await load(path)).meshHash === defect.meshHash);
      const broken = join(scratch, 'broken.json'), wrong = JSON.parse(text0); wrong.arrays.indices.data[0] = 1e6; writeFileSync(broken, JSON.stringify(wrong));
      await page.locator('#file-input').setInputFiles(broken); await page.waitForFunction(() => /refused/i.test(document.querySelector('#banner').textContent));
      const kept = await idle();
      check('a broken file is refused with a reason and the last mesh stays', kept.meshHash === defect.meshHash && /index/i.test(kept.banner), kept.banner);
      await page.locator('#tab-generator').click();
      check('the generator still holds its own mesh', (await idle()).meshHash === first.meshHash);
    });

    await part('reading mode, tour and small window', async () => {
      await radio('mode', 'measured');
      check('with measured coordinates exact contact is only unresolved', (await idle()).verdict === 'unresolved');
      await radio('mode', 'exact');
      check('back to exact it reads closed', (await idle()).verdict === 'closed');
      await page.locator('#tour-open').click();
      const seen = [];
      for (let i = 0; i < 12; i++) {
        await page.waitForFunction((n) => document.querySelector('#tour strong')?.textContent.startsWith(`${n} of`), i + 1);
        if ((await text('#tour strong')).includes('elsewhere')) await page.waitForFunction(() => window.__studio.getState().source === 'file'); // this step reads a file first
        const s = await idle(); seen.push(s.verdict); const next = page.locator('#tour .primary'), last = (await next.innerText()) === 'Finish'; await next.click(); if (last) break; }
      check('the review sequence runs to its end with the expected verdicts', same(seen, ['closed', 'open', 'open', 'fault', 'fault', 'open']) && !(await page.locator('#tour').isVisible()), seen);
      await page.setViewportSize({ width: 1280, height: 720 });
      await reset(); await page.locator('[data-view="angled"]').click(); await radio('paint', 'clean');
      const fits = async () => { const f = await page.evaluate(() => ({ width: document.scrollingElement.scrollWidth, height: document.scrollingElement.scrollHeight, window: [innerWidth, innerHeight] })); return [f.width <= f.window[0] && f.height <= f.window[1], f]; };
      check('1280 x 720 needs no page scrolling', ...(await fits()));
      const box = await page.locator('#scene').boundingBox();
      check('the 3D view keeps a useful size there', box.width > 400 && box.height > 200, box);
      await shot('11-window-1280x720');
      await page.setViewportSize({ width: 1440, height: 900 }); await idle();
      check('1440 x 900 needs no page scrolling', ...(await fits()));
    });

    let timing = null;
    await part(`${EDITS} warm edits`, async () => {
      await reset();
      const before = loadavg()[0];
      const raw = await page.evaluate(async (edits) => {
        const frame = () => new Promise((r) => { requestAnimationFrame(() => r(performance.now())); }), out = [], idleGaps = [];
        let last = await frame();
        for (let i = 0; i < 60; i++) { const t = await frame(); idleGaps.push(t - last); last = t; }
        for (const { key, value, warmUp } of edits) {
          const slider = document.getElementById(`in-${key}-slider`);
          await frame(); // start each edit at the same place in a frame
          const t0 = performance.now();
          slider.value = String(value); // the control rounds to its own step
          slider.dispatchEvent(new Event('input', { bubbles: true }));
          slider.dispatchEvent(new Event('change', { bubbles: true }));
          const handler = performance.now() - t0;
          await frame();                    // the studio drew in this frame, before this callback
          const shown = (await frame()) - t0; // the next frame starts: the drawn one was handed over
          const drawn = window.__studio.getState().timings, attempt = window.__studio.getState().attempt.ok;
          await window.__studio.whenIdle();
          const done = window.__studio.getState().timings;
          if (!warmUp) out.push({ ok: attempt, handler, build: drawn.buildMs, draw: drawn.drawMs, shown, inspect: done.inspectMs, answer: performance.now() - t0 });
        }
        return { out, idleGaps };
      }, Array.from({ length: EDITS + 15 }, (_, i) => ({ ...editAt(i), warmUp: i < 15 })));
      const good = raw.out.filter((x) => x.ok), pick = (k) => stats(good.map((x) => x[k]));
      const software = /swiftshader|llvmpipe|software|basic render/i.test(gl?.renderer ?? '');
      timing = {
        edits: EDITS, refused: raw.out.length - good.length, inspections: good.filter((x) => x.inspect !== null).length, loadAverageBefore: platform() === 'win32' ? 'unavailable' : before,
        rendering: gl ? (software ? 'software rendering, no GPU: draw and presentation times do not stand for a desktop graphics card' : 'hardware rendering') : 'unavailable',
        generation: pick('build'), validation: pick('inspect'), drawSubmission: pick('draw'), presentation: pick('shown'), editHandler: pick('handler'), editToVerdict: pick('answer'), idleFrameInterval: stats(raw.idleGaps),
        notes: { generation: 'build() inside the slider event', validation: 'inspect() in the worker', drawSubmission: 'CPU time of the WebGL draw call sequence, not GPU time', presentation: 'slider event until the animation frame after the drawn one starts; includes generation and up to two frame intervals', editHandler: 'whole slider event: generation, buffers, panels', editToVerdict: 'slider event until the new verdict is on screen' },
      };
      check(`all ${EDITS} edits were built and inspected`, good.length === EDITS && timing.inspections === EDITS, [good.length, timing.inspections]);
      check('Reset restores the first mesh after all edits', (await reset()).meshHash === first.meshHash);
    });

    group = 'whole run';
    console.log(group);
    check('no console errors, warnings, page errors or failed requests', problems.length === 0, problems.slice(0, 5));
    check('no request left this machine', outside.length === 0, outside.slice(0, 5));

    const failed = checks.filter((c) => !c.ok);
    writeFileSync(join(results, 'browser.json'), JSON.stringify({
      schema: 'gasket-closure-browser-check', version: '1.0.0', date: new Date().toISOString(), passed: failed.length === 0,
      browser: { version: browser.version(), headless: !process.argv.includes('--headed'), webgl: gl }, hardware: { cpu: cpus()[0]?.model?.trim() || 'unavailable', cores: cpus().length, memoryGB: Number((totalmem() / 2 ** 30).toFixed(1)), os: `${platform()} ${release()}`, node: process.version }, viewport: [1440, 900],
      mesh: { vertices: first?.vertices, triangles: first?.triangles }, checks: { total: checks.length, failed: failed.length }, requests, timing: timing ?? 'unavailable', problems, ignoredDriverNotes: { count: driverNotes.length, reason: 'performance note of the software renderer about reading the canvas back for compositing', first: driverNotes[0] ?? null }, outside, list: checks,
    }, null, 1) + '\n');
    if (timing) {
      console.log(`\n${timing.rendering}. ${gl?.renderer}`);
      for (const k of ['generation', 'validation', 'drawSubmission', 'presentation', 'editToVerdict']) { const s = timing[k]; console.log(`  ${k.padEnd(16)} ${s === 'unavailable' ? s : `p50 ${s.p50}  p95 ${s.p95}  worst ${s.worst} ms, n = ${s.samples}`}`); }
    }
    console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed. Written: ${join(results, 'browser.json')}`);
    return failed.length ? 1 : 0;
  } finally {
    await browser?.close();
    server.close(); server.closeAllConnections();
    rmSync(scratch, { recursive: true, force: true });
  }
}

const started = performance.now();
try { process.exitCode = await main(); } catch (error) { console.error(`The browser check could not run: ${error.message}`); process.exitCode = 2; }
console.log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
