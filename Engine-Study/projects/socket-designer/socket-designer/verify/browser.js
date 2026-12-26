// Drives the delivered editor in a real browser and checks what is on screen.
//   node verify/browser.js            starts the server on a free port, tests, writes verify/out/browser.json
//   CHROME_PATH=/path/to/chrome node verify/browser.js
//   node verify/browser.js --url http://127.0.0.1:5173/app/   tests a server that is already running
// Exits 1 when any check fails.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { start } from '../server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'verify', 'out'), SHOTS = path.join(OUT, 'shots');
const urlArg = process.argv.indexOf('--url');

const executablePath = [
  process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => p && existsSync(p));
if (!executablePath) {
  console.error('No Chrome or Chromium found. Set CHROME_PATH to its executable.');
  process.exit(1);
}

await rm(SHOTS, { recursive: true, force: true });
await mkdir(SHOTS, { recursive: true });

const local = urlArg < 0 ? await start(0) : null;
const url = local?.url ?? process.argv[urlArg + 1], origin = url.startsWith('file:') ? url : new URL(url).origin;
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });

// Headless Chrome with software GL logs this for any WebGL page, because it reads each frame back to show it.
// The control page below proves that; the message is counted, never dropped silently.
const READBACK = /GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels/;
async function controlPage() {
  const page = await context.newPage();
  let count = 0;
  page.on('console', (m) => { if (READBACK.test(m.text())) count++; });
  await page.setContent('<canvas id="c"></canvas><script>const g=c.getContext("webgl2");let i=0;(function f(){g.clearColor(i%2,0,0,1);g.clear(16384);if(++i<20)requestAnimationFrame(f)})()</script>');
  await page.waitForTimeout(600);
  await page.close();
  return count;
}
const controlReadbacks = await controlPage();

const page = await context.newPage();
const problems = [], foreign = [], requests = [];
let readbacks = 0;
page.on('console', (m) => {
  if (!['error', 'warning'].includes(m.type())) return;
  if (READBACK.test(m.text()) && controlReadbacks > 0) { readbacks++; return; }
  problems.push(`${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`));
page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));
page.on('request', (r) => { requests.push(r.url()); if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) foreign.push(r.url()); });

const results = [];
async function check(name, work) {
  const t0 = performance.now();
  try {
    const detail = await work();
    results.push({ name, ok: true, detail: detail ?? null, ms: Math.round(performance.now() - t0) });
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message, ms: Math.round(performance.now() - t0) });
    console.log(`FAIL  ${name}\n      ${error.message.split('\n').slice(0, 4).join('\n      ')}`);
  }
}
const assert = (condition, text) => { if (!condition) throw new Error(text); };

const state = () => page.evaluate(() => window.__sd.getState());
const positions = () => page.evaluate(() => window.__sd.getPositions());
const call = (fn, arg) => page.evaluate(fn, arg);
const set = (patch) => call((p) => window.__sd.setRequest(p), patch);
const fixture = async (name) => { await call((n) => window.__sd.setFixture(n).then(() => null), name); return state(); };
const settle = () => call(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));
const shot = async (name) => { await settle(); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const moved = (a, b) => (a.length !== b.length ? Infinity : a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0));
/** The pixels WebGL drew, without panels or labels, to prove that the picture itself changed. */
const picture = async () => { await settle(); return call(() => window.__sd.picture()); };

async function dragSlider(key, share) {
  const slider = page.locator(`input[type=range][data-key="${key}"]`);
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const { value, min, max } = await slider.evaluate((el) => ({ value: +el.value, min: +el.min, max: +el.max }));
  const thumb = 16, x = (v) => box.x + thumb / 2 + ((v - min) / (max - min)) * (box.width - thumb), y = box.y + box.height / 2;
  const to = value + share * (max - min);
  await page.mouse.move(x(value), y);
  await page.mouse.down();
  await page.mouse.move(x((value + to) / 2), y, { steps: 3 });
  await settle();
  const during = await state();
  await page.mouse.move(x(to), y, { steps: 3 });
  await page.mouse.up();
  await settle();
  return { during, after: await state() };
}

const DRAWMS = { samples: 0 };
let drawMs = DRAWMS, presentedMs = DRAWMS, renderer = null;

try {
  await page.goto(url);
  await page.waitForFunction(() => window.__sd?.ready, null, { timeout: 30000 });
  renderer = (await state()).renderer;

  await check('loads the round fixture with an accepted mesh', async () => {
    const s = await state();
    assert(s.status === 'ok' && s.hasMesh, `status ${s.status}: ${JSON.stringify(s.reasons)}`);
    await shot('01-round-default');
    return { status: s.status, label: s.label };
  });

  const spec = await call(() => window.__sd.spec().map((p) => ({ ...p })));
  await check('every parameter has a slider and a number field', async () => {
    const need = ['width', 'length', 'sideBias', 'tiltDeg', 'adapterRadius', 'blendLength', 'response', 'heldStation', 'flex.amplitude', 'flex.rockDeg'];
    for (const key of new Set([...need, ...spec.map((p) => p.key)])) {
      assert(await page.locator(`input[type=range][data-key="${key}"]`).count() === 1, `no slider for ${key}`);
      assert(await page.locator(`input[type=text][data-key="${key}"]`).count() === 1, `no number field for ${key}`);
    }
    return spec.map((p) => p.key);
  });

  // Response and blend length only matter once something is displaced, so sliders start from an edited shape.
  const base = { sideBias: 3, 'flex.amplitude': 1 };
  for (const p of spec.filter((q) => !q.key.startsWith('wall.'))) {
    await check(`slider ${p.key} changes the displayed mesh, reset restores it exactly`, async () => {
      await page.click('#reset');
      const rest = await positions();
      const s0 = await set(base);
      assert(s0.status === 'ok', `base edit is ${s0.status}`);
      const before = await positions(), pictureBefore = await picture();
      let run = null, share = 0;
      for (share of [0.08, -0.08, 0.04, -0.04]) {
        run = await dragSlider(p.key, share);
        if (!run.after.failed) break;
        await set(base);
        await call((patch) => window.__sd.setRequest(patch), { [p.key]: p.default, ...base });
      }
      assert(!run.after.failed, `no nearby value was accepted: ${run.after.reasons.map((r) => r.code)}`);
      assert(run.during.preview && ['unverified', 'infeasible'].includes(run.during.status), `while dragging the status was ${run.during.status}`);
      const delta = moved(before, await positions());
      if (p.key === 'heldStation') {
        // Declares which ring is held; it only moves vertices if the limit is reached. The overlay must follow it.
        assert(run.after.request.heldStation !== s0.request.heldStation, 'the request did not change');
        await call(() => window.__sd.setOverlay('anchors', true));
        const one = await picture();
        await call((v) => window.__sd.setRequest({ heldStation: v }), s0.request.heldStation);
        const two = await picture();
        await call(() => window.__sd.setOverlay('anchors', false)); // before asserting, so a failure leaves nothing on
        assert(one !== two, 'the held ring did not move on screen');
      } else {
        assert(delta > 1e-3, `largest vertex change was only ${delta}`);
        assert(pictureBefore !== await picture(), 'the picture did not change');
      }
      await page.click('#reset');
      assert(equal(rest, await positions()), 'reset did not restore the exact positions');
      return { largestMoveMm: delta, status: run.after.status };
    });
  }

  await check('undo and redo restore exact positions', async () => {
    await page.click('#reset');
    const a = await positions();
    await set({ sideBias: 2 });
    const b = await positions();
    await set({ tiltDeg: 4 });
    const c = await positions();
    assert(moved(a, b) > 0 && moved(b, c) > 0, 'edits did not move anything');
    await page.click('#undo'); assert(equal(b, await positions()), 'first undo');
    await page.click('#undo'); assert(equal(a, await positions()), 'second undo');
    await page.click('#redo'); assert(equal(b, await positions()), 'first redo');
    await page.locator('body').press('Control+Shift+Z'); assert(equal(c, await positions()), 'redo by keyboard');
    await page.click('#reset'); assert(equal(a, await positions()), 'reset');
  });

  await check('typed values outside the slider range reach the core unclamped', async () => {
    const p = spec.find((q) => q.key === 'length'), field = page.locator('input[type=text][data-key="length"]'), typed = -(Math.abs(p.max) + 7);
    const before = await positions();
    await field.fill(String(typed));
    await field.press('Enter');
    await settle();
    const s = await state();
    assert(s.request.length === typed, `request.length is ${s.request.length}`);
    assert(s.failed, `status ${s.status}`);
    assert(await field.inputValue() === String(typed), `the field shows ${await field.inputValue()}`);
    assert(equal(before, await positions()), 'the mesh changed');
    return { typed, status: s.status, codes: s.reasons.map((r) => r.code) };
  });

  await check('a failing request keeps the last valid mesh and says so', async () => {
    await page.click('#reset');
    await set({ tiltDeg: 3 });
    const before = await positions();
    const s = await set({ length: 1 });
    assert(s.failed && s.hasMesh, `status ${s.status}`);
    assert(equal(before, await positions()), 'the displayed mesh changed');
    const banner = await page.locator('#banner').innerText();
    assert(/last valid mesh/i.test(banner) && /Infeasible/.test(banner), `banner: ${banner}`);
    const report = await page.locator('#tabpanel').innerText();
    assert(/Expected/.test(report) && /Observed/.test(report), 'the report has no expected and observed values');
    await shot('02-infeasible-keeps-last-valid');
    await page.click('#to-valid');
    assert(!(await state()).failed, 'could not return to the last valid values');
    assert(equal(before, await positions()), 'returning changed the mesh');
    return { status: s.status, reason: s.reasons[0] };
  });

  await check('edits, failures and rebinds do not move a held camera', async () => {
    await page.click('#reset');
    const before = JSON.stringify((await state()).camera);
    await set({ length: spec.find((p) => p.key === 'length').default * 1.15 });
    await set({ length: 1 });
    await page.click('#reset');
    await call(() => window.__sd.rebind({ sampling: 2 }));
    await call(() => window.__sd.rebind({ sampling: 1 }));
    await settle();
    assert(JSON.stringify((await state()).camera) === before, 'the camera moved');
  });

  await check('bind settings need an explicit Rebind', async () => {
    await page.click('#reset');
    const before = await state(), count = (await positions()).length;
    await page.selectOption('#b-sampling', '2');
    assert((await positions()).length === count, 'the mesh changed before Rebind');
    await page.click('#rebind');
    const after = await state();
    assert(after.status === 'ok', `status ${after.status}: ${after.reasons.map((r) => r.code)}`);
    assert(after.bindRevision > before.bindRevision, `revision ${before.bindRevision} to ${after.bindRevision}`);
    assert((await positions()).length > count, 'refined sampling did not add vertices');
    await shot('03-refined');
    await call(() => window.__sd.rebind({ sampling: 1 }));
    return { from: before.bindRevision, to: after.bindRevision };
  });

  await check('orbit, zoom and pan move the camera; view buttons set it', async () => {
    const box = await page.locator('#viewport canvas').boundingBox(), cx = box.x + box.width * 0.3, cy = box.y + box.height * 0.8;
    const eye = async () => (await state()).camera;
    const a = await eye();
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 80, cy - 40, { steps: 4 }); await page.mouse.up();
    const b = await eye(); assert(moved(a.position, b.position) > 1 && moved(a.target, b.target) < 1e-9, 'orbit');
    await page.mouse.wheel(0, -300); await settle();
    const c = await eye(); assert(moved(b.position, c.position) > 1, 'zoom');
    await page.mouse.down({ button: 'right' }); await page.mouse.move(cx, cy, { steps: 4 }); await page.mouse.up({ button: 'right' });
    const d = await eye(); assert(moved(c.target, d.target) > 0.5, 'pan');
    for (const view of ['top', 'front', 'right', 'iso']) {
      await page.click(`[data-view=${view}]`);
      const s = await eye();
      assert(s.view === view, `view is ${s.view}`);
      if (view !== 'iso') { assert(s.projection === 'orthographic', `${view} is ${s.projection}`); await shot(`04-ortho-${view}`); }
    }
    await page.locator('#projection label', { hasText: 'Persp' }).click();
    assert((await eye()).projection === 'perspective', 'perspective switch');
  });

  await check('clean and wire views differ', async () => {
    const clean = await picture();
    await page.locator('#display label', { hasText: 'Wire' }).click();
    assert(clean !== await picture(), 'same picture');
    await shot('05-wire');
    await page.locator('#display label', { hasText: 'Clean' }).click();
    assert(clean === await picture(), 'clean view did not come back');
  });

  await check('every overlay draws something and can be switched off', async () => {
    await fixture('oblique');
    await call(() => window.__sd.frame('iso'));
    const plain = await picture(), keys = Object.keys((await state()).overlays), missing = [];
    for (const key of keys) {
      await page.locator(`input[data-overlay="${key}"]`).check();
      if (plain === await picture()) missing.push(key);
      await page.locator(`input[data-overlay="${key}"]`).uncheck();
    }
    assert(!missing.length, `nothing drawn for ${missing.join(', ')}`);
    assert(plain === await picture(), 'overlays left marks behind');
    for (const key of ['flow', 'transition', 'extraordinary', 'seams']) await call((k) => window.__sd.setOverlay(k, true), key);
    await call(() => { window.__sd.setTab('map'); window.__sd.frame('under', 'adapter'); });
    await shot('06-oblique-edge-flow');
    for (const key of keys) await call((k) => window.__sd.setOverlay(k, true), key);
    await call(() => { window.__sd.setTab('checks'); window.__sd.frame('iso'); });
    await shot('07-oblique-all-overlays');
    await page.locator('#diag-master').uncheck();
    assert(!(await state()).drawnOverlays.some((k) => keys.includes(k)), 'the master switch left overlays on');
    await page.locator('#diag-master').check();
    for (const key of keys) await call((k) => window.__sd.setOverlay(k, false), key);
    return keys;
  });

  await check('locate buttons mark the triangle and the edge', async () => {
    await call(() => window.__sd.setTab('checks'));
    const buttons = page.locator('#tabpanel button', { hasText: 'Locate' }), n = await buttons.count();
    assert(n >= 2, `${n} locate buttons`);
    const plain = await picture();
    await buttons.nth(1).click();
    assert(plain !== await picture(), 'nothing was marked');
    return n;
  });

  await check('section plane moves by slider, by typed points and by dragging a handle', async () => {
    await fixture('round');
    await call(() => { window.__sd.frame('cutaway'); window.__sd.setTab('section'); });
    const uncut = await picture();
    await page.click('#section-toggle');
    await settle();
    const s0 = await state();
    assert(s0.section.visible && s0.section.contours > 0, 'no contour');
    assert(uncut !== await picture(), 'the view did not change');
    await shot('08-section');
    const path0 = await page.locator('#section-plot path.cut').getAttribute('d');
    const offset = page.locator('#tabpanel .pose input[type=text]').first();
    await offset.fill('6'); await offset.press('Enter'); await settle();
    assert(await page.locator('#section-plot path.cut').getAttribute('d') !== path0, 'offset did not change the 2D contour');
    const cell = page.locator('#tabpanel .points input').first();
    await cell.fill(String(Number(await cell.inputValue()) + 5)); await cell.press('Enter'); await settle();
    const s1 = await state();
    assert(moved(s0.section.points.flat(), s1.section.points.flat()) > 1, 'typed point ignored');
    // Drag handle A in the view.
    const label = await page.locator('.view-labels span', { hasText: /^A$/ }).boundingBox(), hx = label.x - 10, hy = label.y + label.height + 2;
    const camera = JSON.stringify(s1.camera.position);
    let grabbed = false;
    for (const [dx, dy] of [[0, 0], [0, 4], [3, 2], [-3, 2], [0, 8], [0, -4]]) {
      await page.mouse.move(hx + dx, hy + dy);
      if (await page.locator('#viewport canvas').evaluate((c) => c.style.cursor) === 'grab') { grabbed = true; break; }
    }
    assert(grabbed, 'handle A could not be found under its label');
    await page.mouse.down(); await page.mouse.move(hx + 40, hy + 50, { steps: 5 }); await page.mouse.up(); await settle();
    const s2 = await state();
    assert(moved(s1.section.points[0], s2.section.points[0]) > 1, 'dragging did not move handle A');
    assert(moved(s1.section.points[1], s2.section.points[1]) === 0, 'dragging A moved B');
    assert(JSON.stringify(s2.camera.position) === camera, 'dragging a handle also orbited the camera');
    const cuts = {};
    for (const clip of ['none', 'front', 'back']) { await call((c) => window.__sd.setSection({ clip: c }), clip); cuts[clip] = await picture(); }
    assert(new Set(Object.values(cuts)).size === 3, 'hiding either side does not change the view');
    await call(() => window.__sd.setSection({ visible: false, clip: 'none', preset: 'long' }));
  });

  await check('solid wall is built and reported apart from the lining', async () => {
    await page.locator('.segmented label', { hasText: 'Solid wall' }).click();
    await settle();
    await call(() => window.__sd.setTab('result'));
    const s = await state();
    assert(s.status === 'ok', `status ${s.status}: ${JSON.stringify(s.reasons)}`);
    const text = await page.locator('#tabpanel').innerText();
    assert(/Lining surface/.test(text) && /Solid wall/.test(text) && /Volume/.test(text), 'missing report blocks');
    const thin = await positions();
    const wall = spec.find((p) => p.key === 'wall.thickness');
    if (wall) { const run = await dragSlider('wall.thickness', 0.1); assert(!run.after.failed, `thickness: ${run.after.status}`); assert(moved(thin, await positions()) > 1e-3, 'thickness changed nothing'); }
    await call(() => { window.__sd.frame('cutaway'); window.__sd.setSection({ preset: 'long', clip: 'front' }); window.__sd.setTab('section'); });
    await shot('09-solid-section');
    await call(() => window.__sd.setSection({ visible: false, clip: 'none' }));
    await page.click('#reset');
  });

  await check('presets survive save, change, reload of the page and file round trip', async () => {
    await call(() => window.__sd.setTab('result'));
    await set({ sideBias: 4, tiltDeg: -3, 'flex.amplitude': 1.5 });
    const saved = await positions(), request = (await state()).request;
    await page.click('#preset-menu summary');
    await page.click('#preset-save');
    await page.fill('#dialog-name', 'browser test');
    await page.click('#dialog button[type=submit]');
    await page.click('#preset-menu summary');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#preset-download')]);
    const text = readFileSync(await file.path(), 'utf8');
    await page.reload();
    await page.waitForFunction(() => window.__sd?.ready);
    assert(!equal(saved, await positions()), 'the page should start from the default');
    await page.click('#preset-menu summary');
    await page.locator('#presets button', { hasText: 'browser test' }).first().click();
    await settle();
    assert(equal(saved, await positions()), 'the reloaded preset differs');
    await page.click('#reset');
    await page.click('#preset-menu summary');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#preset-upload')]);
    await chooser.setFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await settle();
    assert(equal(saved, await positions()), 'the preset file differs');
    assert(JSON.stringify((await state()).request) === JSON.stringify(request), 'the request differs');
  });

  const shipped = readdirSync(path.join(ROOT, 'presets')).filter((f) => f.endsWith('.json'));
  await check('shipped presets load and are accepted', async () => {
    assert(shipped.length >= 2, `${shipped.length} presets`);
    const seen = {};
    for (const file of shipped) {
      const preset = JSON.parse(readFileSync(path.join(ROOT, 'presets', file), 'utf8'));
      await page.click('#preset-menu summary');
      await page.locator('#presets button', { hasText: preset.name }).first().click();
      await page.waitForFunction((f) => window.__sd.getState().fixture === f, preset.fixture);
      await settle();
      const s = await state();
      assert(s.status === 'ok', `${file}: ${s.status} ${JSON.stringify(s.reasons)}`);
      seen[file] = s.status;
      await call(() => window.__sd.frame('iso'));
      await shot(`10-preset-${file.replace('.json', '')}`);
    }
    return seen;
  });

  await check('snapshot export and load give the same mesh, read-only', async () => {
    await fixture('oblique');
    await set({ sideBias: 2 });
    const before = await positions();
    await page.locator('.menu summary', { hasText: 'File' }).click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#export-snapshot')]);
    const text = readFileSync(await file.path(), 'utf8'), json = JSON.parse(text);
    assert(json.schema === 'socket-designer/snapshot@1', `schema ${json.schema}`);
    await page.click('#reset');
    await page.locator('.menu summary', { hasText: 'File' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open-snapshot')]);
    await chooser.setFiles({ name: 'mesh.snapshot.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.waitForFunction(() => window.__sd.getState().mode === 'snapshot');
    assert(equal(before, await positions()), 'the snapshot mesh differs');
    assert(await page.locator('input[data-key="length"][type=range]').isDisabled(), 'controls are still editable');
    await shot('11-snapshot');
    await page.click('#return');
    assert((await state()).mode === 'edit' && !equal(before, await positions()), 'did not return to the edited shape');
    return { bytes: text.length };
  });

  await check('all fixtures load; importing the transfer tube matches the picker', async () => {
    const out = {};
    for (const name of ['round', 'oblique', 'transfer']) {
      await page.selectOption('#fixture', name);
      await page.waitForFunction((n) => window.__sd.getState().fixture === n, name);
      const s = await state();
      assert(s.status === 'ok', `${name}: ${s.status} ${JSON.stringify(s.reasons)}`);
      out[name] = s.status;
      await call(() => { window.__sd.setTab('result'); window.__sd.frame('iso'); });
      await shot(`12-fixture-${name}`);
    }
    const picked = await positions();
    await fixture('round');
    await page.locator('.menu summary', { hasText: 'File' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#import-part')]);
    await chooser.setFiles(path.join(ROOT, 'fixtures', 'transfer.tube.json'));
    await page.waitForFunction(() => window.__sd.getState().fixture === 'custom');
    assert(equal(picked, await positions()), 'the imported tube gives a different mesh');
    return out;
  });

  const negative = readdirSync(path.join(ROOT, 'fixtures', 'negative')).filter((f) => f.endsWith('.json'));
  await check('faulty inputs show the expected status, and offered repairs work', async () => {
    assert(negative.length > 0, 'fixtures/negative is empty');
    const out = {}, wrong = [];
    for (const file of negative) {
      const data = JSON.parse(readFileSync(path.join(ROOT, 'fixtures', 'negative', file), 'utf8')), name = file.replace('.json', '');
      const s = await fixture(`negative/${name}`), code = s.reasons.map((r) => r.code);
      out[name] = { status: s.status, codes: code };
      if (data.expect?.status && s.status !== data.expect.status) wrong.push(`${name}: ${s.status}, expected ${data.expect.status}`);
      if (data.expect?.code && !code.includes(data.expect.code)) wrong.push(`${name}: codes ${code}, expected ${data.expect.code}`);
      if (data.repair) {
        const button = page.locator('#banner [data-action=repair]');
        if (await button.count() !== 1) { wrong.push(`${name}: ${await button.count()} repair buttons`); continue; }
        await button.click();
        const fixed = await state();
        out[name].repaired = fixed.status;
        if (fixed.status !== 'ok') wrong.push(`${name}: after repair ${fixed.status} ${fixed.reasons.map((r) => r.code)}`);
      }
    }
    assert(!wrong.length, wrong.join('; '));
    return out;
  });

  await check('hidden lid: looks fine outside, shown by cut and probe', async () => {
    const name = negative.map((f) => f.replace('.json', '')).find((n) => n === 'hidden-lid') ?? negative.map((f) => f.replace('.json', '')).find((n) => /lid/.test(n));
    assert(name, 'no hidden-lid case');
    await fixture(`negative/${name}`);
    await call(() => window.__sd.setTab('result'));
    for (const [i, step] of ['Outside', 'Cut', 'Probe'].entries()) {
      await page.locator('.case label', { hasText: step }).click();
      await shot(`13-hidden-lid-${i + 1}-${step.toLowerCase()}`);
    }
    const text = await page.locator('.view-labels').innerText();
    assert(/Route blocked/.test(text), `labels: ${text}`);
  });

  await check('guided review runs from start to finish', async () => {
    await page.click('#guide-start');
    const titles = [];
    for (let i = 0; i < 12; i++) {
      await settle();
      titles.push(await page.locator('#guide h2').innerText());
      await page.waitForTimeout(150);
      await shot(`14-guide-${i + 1}`);
      const last = (await page.locator('#guide-next').innerText()) === 'Finish';
      await page.click('#guide-next');
      if (last) break;
    }
    assert(await page.locator('#guide').isHidden(), 'the guide did not close');
    assert(!(await page.locator('#dialog').evaluate((d) => d.open)), 'a step reported an error');
    assert(titles.length >= 5, `${titles.length} steps`);
    return titles;
  });

  await check('layout holds at 1024x700 and in dark mode', async () => {
    await fixture('round');
    await call(() => { window.__sd.setSection({ visible: false, clip: 'none' }); window.__sd.setTab('result'); });
    await page.setViewportSize({ width: 1024, height: 700 });
    await call(() => window.__sd.frame('iso'));
    await shot('15-small');
    const over = await call(() => ({ x: document.documentElement.scrollWidth - innerWidth, y: document.documentElement.scrollHeight - innerHeight, w: document.querySelector('#viewport').clientWidth }));
    assert(over.x <= 0 && over.y <= 0, `page overflows by ${over.x}, ${over.y}`);
    const cut = await call(() => { const t = document.querySelector('.values'), box = t.closest('.tabpanel').getBoundingClientRect(); return t.getBoundingClientRect().right - box.right; });
    assert(cut <= 0, `the value table is cut off by ${cut} px`);
    assert(over.w >= 400, `viewport is only ${over.w} px wide`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await call(() => window.__sd.frame('iso'));
    await shot('16-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  });

  await check('drawing happens on demand only', async () => {
    await settle();
    await page.waitForTimeout(300);
    const a = (await state()).frames;
    await page.waitForTimeout(600);
    const b = (await state()).frames;
    assert(a === b, `${b - a} frames drawn while idle`);
  });

  await check('timings are measured for repeated edits', async () => {
    await fixture('round');
    const samples = await call(async () => {
      const out = [], start = window.__sd.getValue('length');
      for (let i = 0; i < 305; i++) { const t = await window.__sd.timedEdit({ length: start * (1 + 0.1 * Math.sin(i + 1)) }); if (i >= 5) out.push(t); }
      return out;
    });
    const stats = (key) => {
      const v = samples.map((s) => s[key]).filter((x) => typeof x === 'number').sort((a, b) => a - b), q = (p) => v[Math.min(v.length - 1, Math.ceil(p * v.length) - 1)];
      return v.length ? { p50: q(0.5), p95: q(0.95), worst: v.at(-1), samples: v.length, renderer } : { p50: null, p95: null, worst: null, samples: 0, renderer, note: 'unavailable' };
    };
    drawMs = stats('drawMs');
    presentedMs = stats('presentedMs');
    assert(drawMs.samples && presentedMs.samples, 'no timings were recorded');
    return { drawMs, presentedMs };
  });

  await check('no console errors or warnings', async () => { assert(!problems.length, problems.slice(0, 10).join(' | ')); return { softwareReadbackMessages: readbacks, sameMessageOnBlankControlPage: controlReadbacks }; });
  await check('no request left the local server', async () => { assert(!foreign.length, foreign.join(', ')); return { requests: requests.length }; });
} catch (error) {
  results.push({ name: 'test run', ok: false, error: error.stack });
  console.error(error);
} finally {
  const failed = results.filter((r) => !r.ok);
  await writeFile(path.join(OUT, 'browser.json'), JSON.stringify({
    schema: 'socket-designer/browser-report@1', date: new Date().toISOString(), ok: !failed.length, passed: results.length - failed.length, failed: failed.length,
    browser: `${browser.browserType().name()} ${browser.version()}`, renderer, hardware: { cpu: os.cpus()[0]?.model, cores: os.cpus().length, platform: `${os.platform()} ${os.release()}` },
    drawMs: { ...drawMs, meaning: 'WebGL submit until the GPU fence signals' }, presentedMs: { ...presentedMs, meaning: 'edit start until the first animation frame after the draw finished' },
    console: { problems, softwareReadbackMessages: readbacks, sameMessageOnBlankControlPage: controlReadbacks }, foreignRequests: foreign, results,
  }, null, 2) + '\n');
  await browser.close();
  local?.server.close();
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed. Report: verify/out/browser.json`);
  process.exitCode = failed.length ? 1 : 0;
}
