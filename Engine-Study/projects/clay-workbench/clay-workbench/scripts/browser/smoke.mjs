// Drives the served app and the single-file build in a real browser with real mouse and keyboard events.
// Usage: node scripts/browser/smoke.mjs [--only=served|single|blocked|drawing] [--no-frames]
// Set CHROMIUM=/path/to/chrome to choose a browser.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shots = join(root, 'results/screens');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
await mkdir(shots, { recursive: true });

function findBrowser() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).filter((n) => /^chromium_headless_shell-|^chromium-/.test(n)).sort().reverse()) {
    for (const p of ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-linux/headless_shell']) if (existsSync(join(base, d, p))) return join(base, d, p);
  }
  return undefined;
}

const results = [];
let group = '';
const check = (name, pass, detail) => { results.push({ group, name, pass: Boolean(pass), detail }); console.log(`${pass ? 'ok  ' : 'FAIL'} ${group}: ${name}${pass || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`); };
// Chromium logs this when it copies a software-rendered canvas for a screenshot. The app itself never reads pixels back.
const driverNoise = /GL Driver Message .*GPU stall due to ReadPixels/;

// SwiftShader draws on the CPU, so draw and presentation times here are an upper bound for machines with a GPU.
const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const server = spawn(process.execPath, [join(root, 'serve.mjs')], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT: String(4310 + ['served', 'single', 'blocked', 'drawing'].indexOf(only)) } });
const report = { schema: 'clay-browser/1', browser: browser.version(), cpu: cpus()[0].model, cores: cpus().length, renderer: null, timings: {}, checks: results };

async function openPage(url, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...options });
  const page = await context.newPage(), problems = [], ignored = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) (driverNoise.test(m.text()) ? ignored : problems).push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()}`));
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith('http://localhost')) problems.push(`external request: ${r.url()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__clay);
  await page.evaluate(() => window.__clay.ready);
  await page.evaluate(() => window.__clay.idle());
  return { context, page, problems, ignored };
}

const idle = (page) => page.evaluate(() => window.__clay.idle());
const snap = (page) => page.evaluate(() => ({ hash: window.__clay.hash, counts: window.__clay.counts, A: window.__clay.drawn('A'), B: window.__clay.drawn('B'), state: window.__clay.state }));
const shot = async (page, name) => { await idle(page); await page.screenshot({ path: join(shots, `${name}.png`) }); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const strokesText = (s) => JSON.stringify(s.state.strokes);

// Screen points on the first component that no existing stroke comes near.
const clearLine = (page) => page.evaluate(() => {
  const c = document.querySelector('.gl').getBoundingClientRect(), hits = [];
  for (const fy of [0.25, 0.3, 0.62, 0.68, 0.72]) {
    const row = [];
    for (let i = 0; i <= 12; i++) { const x = c.left + c.width * (0.18 + i * 0.03), y = c.top + c.height * (fy + 0.012 * Math.sin(i / 2)); const h = window.__clay.pick(x, y); if (h && h.component === 0) row.push([x, y]); }
    hits.push(row);
  }
  return hits.sort((a, b) => b.length - a.length)[0];
});

async function dragPath(page, points, during) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const p of points.slice(1)) { await page.mouse.move(...p, { steps: 3 }); await page.waitForTimeout(30); }
  await page.waitForTimeout(500);
  const middle = during ? await during() : null;
  await page.mouse.up();
  await idle(page);
  return middle;
}

// A patch over the middle of a path, away from the brush ring at its end.
const middleOf = (line) => { const [x, y] = line[Math.floor(line.length / 2) - 1]; return { x: x - 12, y: y - 12, width: 24, height: 24 }; };

async function core(page, tag) {
  const start = await snap(page);
  check('opens with a valid mesh', start.state.status === 'ok' && start.counts.A.triangles > 1000, { status: start.state.status, message: start.state.message, counts: start.counts });
  check('the drawn triangles match the reported count', start.A.triangles === start.counts.A.triangles, [start.A, start.counts.A]);
  await shot(page, `${tag}-01-open`);

  const line = await clearLine(page);
  await page.keyboard.press('g');
  const early = middleOf(line), plain = await page.screenshot({ clip: early });
  const during = await dragPath(page, line, async () => ({ ...(await snap(page)), dragging: await page.evaluate(() => window.__clay.dragging), pixels: await page.screenshot({ clip: early }) }));
  check('dragging shows the stroke before release', during.dragging && !during.pixels.equals(plain), during.state.message);
  check('mesh and hash stay frozen during the drag', same(during.A, start.A) && same(during.hash, start.hash));
  const painted = await snap(page);
  check('release commits one stroke', painted.state.strokes.length === start.state.strokes.length + 1 && painted.hash.A !== start.hash.A, { status: painted.state.status, message: painted.state.message });
  await shot(page, `${tag}-02-painted`);

  await page.keyboard.press('Control+z'); await idle(page);
  const undone = await snap(page);
  check('undo restores the earlier hash and drawn triangles', same(undone.hash, start.hash) && same(undone.A, start.A), [undone.hash, start.hash]);
  await page.keyboard.press('Control+Shift+z'); await idle(page);
  const redone = await snap(page);
  check('redo restores the painted hash', same(redone.hash, painted.hash) && same(redone.A, painted.A));

  // Live edit of the selected stroke through the slider.
  await page.locator('.pick').last().click();
  const strength = page.getByLabel('Strength', { exact: true }), box = await strength.boundingBox();
  const x = box.x + box.width * (await strength.evaluate((e) => e.value / 1000));
  await page.mouse.move(x, box.y + box.height / 2); await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(x + i * 2, box.y + box.height / 2); await page.waitForTimeout(80); }
  await page.waitForTimeout(500);
  const live = await snap(page);
  check('a slider edits the selected stroke live on frozen topology', live.A.positions !== redone.A.positions && live.A.topology === redone.A.topology && same(live.hash, redone.hash), live.state.message);
  await page.mouse.up(); await idle(page);
  const edited = await snap(page);
  check('releasing the slider commits the edit', edited.hash.A !== redone.hash.A && strokesText(edited) !== strokesText(redone), edited.state.message);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Reset to the opened state' }).click(); await idle(page);
  const reset = await snap(page);
  check('reset restores the opening hash', same(reset.hash, start.hash) && same(reset.A, start.A), [reset.hash, start.hash]);
  return start;
}

async function served(url) {
  group = 'served';
  const { context, page, problems, ignored } = await openPage(url);
  report.renderer = await page.evaluate(() => window.__clay.renderer());
  check('the core runs in a worker', (await snap(page)).state.engine === 'worker');
  const start = await core(page, 'served');

  // Other tools with the mouse.
  const line = await clearLine(page);
  await page.keyboard.press('r');
  await dragPath(page, line.slice(0, 7));
  let now = await snap(page);
  check('the ridge tool adds a ridge', now.state.strokes.at(-1)?.kind === 'ridge' && now.hash.A !== start.hash.A, now.state.message);
  await page.keyboard.press('Control+z'); await idle(page);
  await page.keyboard.press('s');
  await page.mouse.click(...line[5]); await idle(page);
  now = await snap(page);
  check('a click with the stamp tool adds a stamp', now.state.strokes.at(-1)?.kind === 'stamp', now.state.message);
  await page.keyboard.press('e');
  await page.mouse.click(...line[5]);
  check('clicking a stroke with Select selects it', (await snap(page)).state.selected === now.state.strokes.at(-1)?.id);
  await page.keyboard.press('Delete'); await idle(page);
  // The stamp may have raised a triangle count, which deleting it does not take back, so the strokes are compared here.
  const deleted = await snap(page);
  check('Delete removes the selected stroke', strokesText(deleted) === strokesText(start) && deleted.hash.A === start.hash.A, [deleted.hash, start.hash]);

  // Orbit with the right button while a brush is active must not paint.
  await page.keyboard.press('g');
  const cam0 = (await snap(page)).state.camera;
  await page.mouse.move(...line[3]); await page.mouse.down({ button: 'right' }); await page.mouse.move(line[3][0] + 60, line[3][1] + 20, { steps: 4 }); await page.mouse.up({ button: 'right' });
  now = await snap(page);
  check('right-drag orbits without painting', now.state.camera.yaw !== cam0.yaw && same(now.hash, deleted.hash));
  await page.mouse.wheel(0, -300); await idle(page);
  check('the wheel zooms', (await snap(page)).state.camera.distance < cam0.distance);
  await page.keyboard.press('0'); await idle(page);
  check('reset view restores the camera', same((await snap(page)).state.camera, cam0));

  // Wire toggle keeps framing and geometry.
  await page.keyboard.press('w'); await idle(page);
  now = await snap(page);
  check('wire keeps camera and mesh', now.state.wire && same(now.state.camera, cam0) && same(now.A, start.A));
  await shot(page, 'served-03-wire');
  await page.keyboard.press('x'); await idle(page);
  const bar = await page.locator('.wipe').boundingBox();
  await page.mouse.move(bar.x + 11, bar.y + bar.height / 2); await page.mouse.down(); await page.mouse.move(bar.x - 120, bar.y + bar.height / 2, { steps: 5 }); await page.mouse.up();
  now = await snap(page);
  check('the wipe divider moves and shows both displays', now.state.view === 'wipe' && now.state.wipe < 0.45 && now.A.triangles !== now.B.triangles, now.state.wipe);
  await shot(page, 'served-04-wipe-wire');
  await page.keyboard.press('w'); await page.keyboard.press('a');

  // Display levels change what is drawn, independently.
  await page.getByRole('group', { name: 'Display B source' }).getByRole('button', { name: 'Uniform' }).click(); await idle(page);
  const uni = await snap(page);
  check('display B changes without touching A', uni.B.topology !== start.B.topology && same(uni.A, start.A), uni.state.message);
  await page.getByRole('group', { name: 'Display B source' }).getByRole('button', { name: 'Proxy' }).click(); await idle(page);

  // A level that cannot pass.
  await page.keyboard.press('b');
  const before = await snap(page);
  const field = page.getByLabel('Triangles value in tris').last();
  await field.fill('400'); await field.press('Enter'); await idle(page);
  const low = await snap(page), d = low.state.displays?.B;
  check('an inadequate level is refused with a reason and rolled back', d?.rolledBack === true && Boolean(d.reason) && low.counts.B.triangles > 400, { d, message: low.state.message });
  await shot(page, 'served-05-rejected');
  const inspect = page.getByRole('button', { name: 'Inspect anyway' });
  if (await inspect.count()) {
    await inspect.first().click(); await idle(page);
    const seen = await snap(page);
    check('inspect shows the refused level and marks it', seen.state.displays?.B?.rejected === true && seen.counts.B.triangles < low.counts.B.triangles && /rejected/i.test(await page.locator('.view-tag.b').textContent()), seen.state.displays?.B);
    await shot(page, 'served-06-inspect');
  } else check('inspect shows the refused level and marks it', false, 'no button');
  void before;
  await page.getByRole('button', { name: 'Reset to the opened state' }).click(); await idle(page);
  await page.keyboard.press('a');

  // An impossible budget keeps the last valid mesh.
  const budget = page.getByLabel('Budget value in tris');
  await budget.fill('1000'); await budget.press('Enter'); await idle(page);
  const tight = await snap(page);
  check('an infeasible budget says so and keeps the last valid mesh', tight.state.status === 'infeasible' && same(tight.A, start.A) && /last valid/i.test(tight.state.message), { status: tight.state.status, message: tight.state.message });
  check('the view tag calls it the last valid mesh', /last valid/.test(await page.locator('.view-tag.a').textContent()));
  await shot(page, 'served-07-infeasible');
  await budget.fill('not a number'); await budget.press('Enter');
  check('text in a number field is refused', (await budget.getAttribute('aria-invalid')) === 'true');
  await budget.press('Escape');
  await page.keyboard.press('Control+z'); await idle(page);
  check('undo leaves the infeasible request', (await snap(page)).state.status === 'ok');

  // Section.
  await page.keyboard.press('c'); await idle(page); await page.waitForTimeout(600);
  const handle = await page.locator('.plane-handle').boundingBox(), o0 = (await snap(page)).state.section.offset;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down(); await page.mouse.move(handle.x + handle.width / 2 + 70, handle.y + handle.height / 2, { steps: 5 }); await page.mouse.up(); await idle(page);
  now = await snap(page);
  check('the section plane follows its handle', now.state.section.on && Math.abs(now.state.section.offset - o0) > 0.05, [o0, now.state.section.offset]);
  await page.waitForTimeout(500);
  check('the section reports deviation from the reference', /\d/.test(await page.locator('.section-numbers td').first().textContent()));
  await shot(page, 'served-08-section');
  await page.getByLabel('Cut away').click(); await page.getByRole('button', { name: 'Feature' }).click();
  await shot(page, 'served-09-section-cutaway');
  await page.getByLabel('Cut away').click(); await page.keyboard.press('c');

  // Diagnostics.
  await page.keyboard.press('d');
  for (const [name, file] of [['Density', '10-density'], ['Error', '11-error'], ['True surface', '12-true-surface'], ['Material', '13-material']]) {
    await page.getByRole('radio', { name }).click(); await idle(page); await page.waitForTimeout(150);
    if (name === 'Error') { await page.mouse.move(...line[2]); await page.waitForTimeout(150); const text = await page.locator('.readout').textContent(); check('the hover readout gives face, parents, material and anchor', /Face/.test(text) && /Parents/.test(text) && /Material/.test(text) && /anchor \d/.test(text), text); }
    check(`${name} has a legend`, (await page.locator('.legend').textContent()).length > 4);
    await shot(page, `served-${file}`);
  }
  await page.keyboard.press('d');

  // Held camera, orthographic views, grazing light.
  await page.keyboard.press('h'); await idle(page);
  const heldCam = (await snap(page)).state.camera;
  await page.mouse.wheel(0, 300);
  check('the held camera ignores zoom and shows its frame', same((await snap(page)).state.camera, heldCam) && await page.locator('.frame-guide').isVisible());
  await page.keyboard.press('l'); await shot(page, 'served-14-held-grazing'); await page.keyboard.press('l'); await page.keyboard.press('h');
  for (const [key, name] of [['1', 'front'], ['2', 'back'], ['3', 'left'], ['5', 'top']]) { await page.keyboard.press(key); await idle(page); if (key < 3) await shot(page, `served-15-ortho-${name}`); check(`orthographic ${name}`, (await snap(page)).state.camera.isOrtho); }
  await page.keyboard.press('0'); await idle(page);

  // Preset save and reload across a page load.
  await page.keyboard.press('g'); await dragPath(page, line.slice(0, 6));
  const saved = await snap(page);
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByLabel('Name for the saved preset').fill('Smoke'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await idle(page);
  await page.reload(); await page.waitForFunction(() => window.__clay); await page.evaluate(() => window.__clay.ready); await idle(page);
  await page.getByLabel('Open an example, preset or saved setup').selectOption('saved:Smoke'); await idle(page);
  const loaded = await snap(page);
  check('a saved preset reloads to the same hash after a page load', same(loaded.hash, saved.hash), [loaded.hash, saved.hash]);

  // Snapshot out and back in through the real download and file input.
  await page.getByRole('button', { name: 'File' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export snapshot/ }).click()]);
  const text = await readFile(await file.path(), 'utf8');
  check('the snapshot declares its schema', JSON.parse(text).schema === 'clay-snapshot/1');
  await page.getByLabel('Open an example, preset or saved setup').selectOption('scene:minimal'); await idle(page);
  const minimal = await snap(page);
  check('another example replaces the scene', minimal.hash.A !== saved.hash.A && minimal.state.status === 'ok', minimal.state.message);
  await page.getByLabel('Open a JSON file').setInputFiles({ name: 'snapshot.json', mimeType: 'application/json', buffer: Buffer.from(text) }); await page.waitForTimeout(200); await idle(page);
  check('an imported snapshot restores the hash', same((await snap(page)).hash, saved.hash));

  // Fixtures.
  await page.getByLabel('Open a JSON file').setInputFiles(join(root, 'fixtures/transfer-sleeve.json')); await page.waitForTimeout(200); await idle(page);
  const sleeve = await snap(page);
  check('the transfer sleeve imports from a file', sleeve.state.status === 'ok' && sleeve.hash.A !== saved.hash.A, sleeve.state.message);
  await page.getByLabel('Open a JSON file').setInputFiles(join(root, 'fixtures/negative-nonmanifold-edge.json')); await page.waitForTimeout(200); await idle(page);
  const refused = await snap(page);
  check('a bad fixture is refused and the bench is unchanged', /invalid input/i.test(refused.state.message) && same(refused.hash, sleeve.hash), refused.state.message);
  await page.getByLabel('Open an example, preset or saved setup').selectOption('preset:transferStamp'); await idle(page);
  await shot(page, 'served-16-transfer-stamp');
  check('the transfer stamp opens', (await snap(page)).state.strokes.length > 0);

  // Review.
  await page.getByLabel('Open an example, preset or saved setup').selectOption('preset:groove'); await idle(page);
  const bench = await snap(page);
  await page.getByRole('button', { name: 'Review' }).click();
  for (let i = 1; i <= 6; i++) {
    await page.waitForFunction((n) => document.querySelector('.review .count').textContent.startsWith(String(n)) && !document.querySelector('.review .strong').disabled, i, { timeout: 60000 });
    await page.waitForTimeout(500);
    await shot(page, `review-${i}`);
    await page.locator('.review .strong').click();
  }
  await page.waitForFunction(() => document.querySelector('.review').hidden); await idle(page); await page.waitForTimeout(300); await idle(page);
  check('the review runs six steps and puts the bench back', same((await snap(page)).hash, bench.hash));

  if (!process.argv.includes('--no-frames')) {
    // Timings, each step separate. Generation and validation are the core's own stage timers.
    for (const preset of ['budget40', 'budget120']) {
      await page.getByLabel('Open an example, preset or saved setup').selectOption(`preset:${preset}`); await idle(page);
      const host = await page.evaluate(() => window.__clay.timing()), counts = (await snap(page)).counts;
      await page.evaluate(() => window.__clay.clearTiming());
      await page.locator('.pick').last().click();
      const slider = page.getByLabel('Strength', { exact: true }), box = await slider.boundingBox(), from = box.x + box.width * (await slider.evaluate((e) => e.value / 1000));
      await page.mouse.move(from, box.y + box.height / 2); await page.mouse.down();
      for (let k = 1; k <= 40; k++) { await page.mouse.move(from + k * 0.5, box.y + box.height / 2); await page.waitForTimeout(16); }
      await page.waitForTimeout(400); await page.mouse.up(); await idle(page); await page.keyboard.press('Escape');
      const edit = await page.evaluate(() => { const t = window.__clay.timing(); return { inWorkerMs: t.previewInWorkerMs, roundTripMs: t.previewRoundTripMs }; });
      const frames = await page.evaluate(() => window.__clay.measureFrames(120));
      const s = host.host.timings, sum = (...k) => k.reduce((a, n) => a + (s[n] ?? 0), 0);
      report.timings[preset] = { triangles: counts,
        generationMs: sum('import', 'support', 'strokes', 'refine', 'eval'),
        validationMs: sum('measure', 'contact', 'displayA', 'displayB'), validationNote: 'the display stages also build the proxy meshes they check',
        coreStagesMs: s, hostRoundTripMs: host.host.hostMs, packForDisplayMs: host.host.packMs, sliderPreview: edit, ...frames };
    }
  }
  check('console stays clear of errors and warnings', problems.length === 0, problems);
  report.ignoredDriverMessages = ignored.length;
  await context.close();

  group = 'layout';
  for (const [w, hgt] of [[1280, 720], [390, 844]]) {
    const small = await openPage(url, { viewport: { width: w, height: hgt }, hasTouch: w < 500 });
    await shot(small.page, `layout-${w}x${hgt}`);
    const over = await small.page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight);
    check(`${w}x${hgt} does not overflow`, !over);
    if (w < 500) { await small.page.getByRole('button', { name: 'Show or hide the inspector' }).click(); await shot(small.page, 'layout-390-sheet'); check('the inspector opens as a sheet', await small.page.locator('.inspector').isVisible()); }
    check(`${w}x${hgt} console stays clear`, small.problems.length === 0, small.problems);
    await small.context.close();
  }
}

async function single() {
  group = 'single file';
  const url = pathToFileURL(join(root, 'dist/clay-workbench.html')).href;
  const { context, page, problems } = await openPage(url);
  check('the worker starts from file://', (await snap(page)).state.engine === 'worker');
  await core(page, 'single');
  await page.getByLabel('Open an example, preset or saved setup').selectOption('preset:transferStamp'); await idle(page);
  check('the embedded transfer fixture opens', (await snap(page)).state.status === 'ok');
  check('console stays clear of errors and warnings', problems.length === 0, problems);
  await context.close();
}

// Drawing the way a person does: stroke after stroke without waiting, off the edge and back, from just beside the piece.
async function drawing() {
  group = 'drawing';
  const { context, page, problems } = await openPage(pathToFileURL(join(root, 'dist/clay-workbench.html')).href, { viewport: { width: 1280, height: 800 } });
  const stroke = async (points) => { await page.mouse.move(...points[0]); await page.mouse.down(); for (const p of points.slice(1)) await page.mouse.move(...p); await page.mouse.up(); };
  const wave = (x, y, w, h, n = 14) => Array.from({ length: n + 1 }, (_, i) => [x + w * i / n, y + h * Math.sin(2 * Math.PI * i / n)]);
  const loop = (x, y, r, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos(2 * Math.PI * i / n), y + r * Math.sin(2 * Math.PI * i / n)]);
  const start = await snap(page), n0 = start.state.strokes.length;
  const plan = [['g', wave(230, 390, 280, 16)], ['r', wave(380, 230, 260, 12)], ['g', loop(470, 480, 34)], ['s', wave(240, 285, 120, 6)], ['r', wave(230, 520, 120, 8)], ['g', wave(390, 270, 220, 8)],
    ['g', wave(480, 440, 110, 8)], ['r', wave(790, 260, 80, 10)], ['g', wave(770, 330, 90, 10)], ['s', wave(560, 565, 90, 4)], ['g', wave(255, 500, 90, 20)], ['r', loop(300, 340, 22)]];
  const t0 = Date.now();
  for (const [key, points] of plan) { await page.keyboard.press(key); await stroke(points); }
  report.timings.drawing = { strokes: plan.length, paintedInMs: Date.now() - t0 };
  await idle(page);
  report.timings.drawing.builtInMs = Date.now() - t0;
  const all = await snap(page);
  report.timings.drawing.budget = all.state.request.budget.triangles;
  check(`${plan.length} strokes painted without a pause are all kept`, all.state.strokes.length === n0 + plan.length && all.state.status === 'ok', { strokes: all.state.strokes.length, message: all.state.message });
  check('they are in the drawn mesh', all.A.triangles === all.counts.A.triangles && all.hash.A !== start.hash.A);
  await page.mouse.move(700, 120); await shot(page, 'drawing-01-many');

  for (let k = 1; k <= 3; k++) { await page.keyboard.press('Control+z'); await idle(page); const now = await snap(page); check(`undo ${k} takes off one stroke`, now.state.strokes.length === n0 + plan.length - k && now.state.status === 'ok', now.state.strokes.length); }

  let before = await snap(page);
  await page.keyboard.press('g');
  await stroke(Array.from({ length: 30 }, (_, i) => [600 + i * 8, 215 + i])); await idle(page);
  let now = await snap(page);
  const added = now.state.strokes.slice(before.state.strokes.length);
  check('a stroke across the gap goes on where the next sheet begins', added.length === 2 && now.state.status === 'ok', { added: added.length, message: now.state.message });
  before = now;
  await stroke(wave(155, 440, 120, 5)); await idle(page);
  now = await snap(page);
  check('a stroke that begins just beside the piece paints', now.state.strokes.length === before.state.strokes.length + 1 && same(now.state.camera, before.state.camera), now.state.message);

  await page.getByLabel('Raise for new strokes').uncheck();
  before = now;
  await page.keyboard.press('s');
  await page.evaluate(() => { window.__clay.commands.brushInput('spacing', 0.03); });
  for (let k = 0; k < 2; k++) await stroke(wave(390, 340, 250, 60 + 20 * k, 40));
  await idle(page);
  now = await snap(page);
  check('with raising switched off a stroke over budget is refused, says so and leaves nothing behind', now.state.status === 'ok' && now.state.request.budget.triangles === before.state.request.budget.triangles && /not added/.test(now.state.message), [before.state.request.budget, now.state.message]);
  await shot(page, 'drawing-02-after');
  check('console stays clear of errors and warnings', problems.length === 0, problems);
  await context.close();
}

// The same file in an iframe sandbox without same-origin: no storage, an opaque origin, and workers refused by policy.
async function blocked() {
  group = 'sandboxed';
  const html = await readFile(join(root, 'dist/clay-workbench.html'), 'utf8');
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }), page = await context.newPage(), problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !driverNoise.test(m.text())) problems.push(m.text()); });
  await page.route('http://localhost:4999/*', (r) => r.request().url().endsWith('/inner') ? r.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': "worker-src 'none'" }, body: html }) : r.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><iframe sandbox="allow-scripts allow-downloads" src="/inner" style="border:0;width:100vw;height:100vh"></iframe>' }));
  await page.goto('http://localhost:4999/outer');
  const frame = page.frames().find((f) => f.url().endsWith('/inner')) ?? await page.waitForEvent('framenavigated');
  await frame.waitForFunction(() => window.__clay, null, { timeout: 30000 });
  await frame.evaluate(() => window.__clay.ready); await frame.evaluate(() => window.__clay.idle());
  const s = await frame.evaluate(() => ({ state: window.__clay.state, counts: window.__clay.counts, hash: window.__clay.hash }));
  check('falls back to the main thread', s.state.engine === 'main-thread' && s.state.status === 'ok', s.state.message);
  await frame.evaluate(() => window.__clay.commands.savePreset('X')); await frame.evaluate(() => window.__clay.idle());
  check('saving says that storage is blocked', /page only/.test((await frame.evaluate(() => window.__clay.state)).message));
  const line = await clearLine(frame);
  await page.keyboard.press('g');
  await page.mouse.move(...line[0]); await page.mouse.down(); for (const p of line.slice(1)) await page.mouse.move(...p, { steps: 2 }); await page.waitForTimeout(400); await page.mouse.up(); await frame.evaluate(() => window.__clay.idle());
  check('painting works on the main thread', (await frame.evaluate(() => window.__clay.hash)).A !== s.hash.A);
  // The policy refusal itself is reported by the browser and is the condition under test.
  const own = problems.filter((t) => !/Content Security Policy|worker-src|Failed to construct 'Worker'/i.test(t));
  check('no other console messages', own.length === 0, own);
  await context.close();
}

try {
  const url = await new Promise((resolve, reject) => { server.stdout.on('data', (b) => { const m = /http:\S+/.exec(b); if (m) resolve(m[0]); }); server.on('exit', () => reject(new Error('server stopped'))); });
  if (!only || only === 'served') await served(url);
  if (!only || only === 'single') await single();
  if (!only || only === 'drawing') await drawing();
  if (!only || only === 'blocked') await blocked();
} catch (error) {
  check('script completed', false, String(error.stack ?? error).slice(0, 1500));
} finally {
  server.kill();
  await browser.close();
}
const failed = results.filter((r) => !r.pass);
report.passed = results.length - failed.length; report.failed = failed.length;
await writeFile(join(root, only ? `results/browser-${only}.json` : 'results/browser.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`${report.passed} passed, ${report.failed} failed`);
process.exit(failed.length ? 1 : 0);
