// Drives the delivered editor in headless Chromium, in the served and the single-file form.
// Prints a JSON summary, writes screenshots to docs/screenshots/ and exits non-zero on failure.
// Usage: node scripts/browser-check.mjs [--form=served|file]   (needs dist/, so run "npm run build" first)
import { chromium } from 'playwright';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serve } from '../serve.mjs';
import { build, createSample, damageFixture, defaultRequest, exportFixture, sectionArea, sectionLoops } from '../core/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'docs/screenshots');
const single = join(root, 'dist/soft-material-compression-studio.html');
// The software renderer reports its own read-backs as a warning; it says nothing about the page.
const DRIVER_NOISE = /GL Driver Message .*GPU stall due to ReadPixels/;

// The editor needs a request that fails a geometry check without being proven impossible. Which ones do
// depends on the core, so the first hard case that currently fails is used.
const gripped = { left: { enabled: true, gap: 0 }, right: { enabled: true, gap: 0 } };
const swollen = { mode: 'compressible', targetRatio: 1.2 };
const hardCase = [
  { compression: 0.36, press: { x: -30, tiltDeg: 15 } },
  { compression: 0.5, press: { x: 30 }, stops: gripped },
  { compression: 0.5, press: { tiltDeg: 8 }, stops: gripped, volume: swollen },
  { compression: 0.5, press: { x: 30 }, stops: gripped, volume: swollen },
].find((request) => {
  const result = build(defaultRequest(request), createSample('rounded-block'));
  return result.status === 'numerical-failure' && result.checks.some((c) => c.status === 'fail');
});

await mkdir(shots, { recursive: true });
await access(single).catch(() => { throw new Error('dist/ is missing. Run "npm run build" first.'); });

const server = await serve(0);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const forms = [
  { form: 'served', url: `http://127.0.0.1:${server.address().port}/` },
  { form: 'file', url: pathToFileURL(single).href },
].filter(({ form }) => !process.argv[2] || process.argv[2] === `--form=${form}`);
const summary = { browser: `Chromium ${browser.version()}`, forms: [] };
for (const form of forms) summary.forms.push(await run(form));
summary.failed = summary.forms.flatMap((f) => f.checks.filter((c) => !c.ok).map((c) => `${f.form}: ${c.name}`));
summary.ok = summary.failed.length === 0;
await browser.close();
server.close();
console.log(JSON.stringify(summary, null, 2));
process.exitCode = summary.ok ? 0 : 1;

async function run({ form, url }) {
  const checks = [];
  const console_ = [];
  const requests = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('console', (m) => { if (!DRIVER_NOISE.test(m.text())) console_.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => console_.push(`pageerror: ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));

  const check = async (name, body) => {
    try {
      const { ok, ...detail } = await body();
      checks.push({ name, ok: Boolean(ok), ...detail });
    } catch (error) {
      checks.push({ name, ok: false, error: error.message.split('\n')[0] });
    }
  };
  const settle = async () => {
    await page.evaluate(() => window.__studio.idle());
    await page.evaluate(() => window.__studio.render());
  };
  const shot = async (name) => {
    if (form !== 'served') return;
    await settle();
    await page.screenshot({ path: join(shots, `${name}.png`) });
  };
  const positions = (name) => page.evaluate((n) => Array.from(window.__studio.positions(n)), name);
  const status = (name) => page.evaluate((n) => window.__studio.status(n), name);
  const both = async () => ({ A: await positions('A'), B: await positions('B') });
  const difference = (p, q) => (p.length === q.length ? p.reduce((m, v, i) => Math.max(m, Math.abs(v - q[i])), 0) : Infinity);
  const same = (p, q) => difference(p.A, q.A) === 0 && difference(p.B, q.B) === 0;
  const button = (name) => page.getByRole('button', { name, exact: true });
  const radio = (group, name) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name, exact: true });
  const slide = (id, value) => page.locator(`#${id}`).fill(String(value));
  const preset = async (id) => { await page.getByLabel('Preset', { exact: true }).selectOption(id); await settle(); };
  const reset = async () => { await button('Reset').click(); await settle(); };
  const file = async (menuItem, path) => {
    const chooser = page.waitForEvent('filechooser');
    await menuItem();
    await (await chooser).setFiles(path);
  };
  const saveFrom = async (menuName, itemName) => {
    const download = page.waitForEvent('download', { timeout: 60000 });
    await button(menuName).click();
    await button(itemName).click();
    const path = join(tmpdir(), `smcs-${form}-${Date.now()}`);
    await (await download).saveAs(path);
    return path;
  };

  await page.goto(url);
  await page.waitForFunction(() => window.__studio);
  await settle();
  const start = await both();
  const camera = await page.evaluate(() => window.__studio.camera());
  await check('starts verified', async () => ({ ok: (await status('A')) === 'verified' && (await status('B')) === 'verified', points: start.A.length / 3 }));
  await shot('01-default-1440x900');

  // Every control must change the drawn mesh, and one undo must bring it back exactly.
  const controls = [
    ['compression', () => slide('c-compression', 20)],
    ['tilt', () => slide('c-tilt', 6)],
    ['position X', () => slide('c-position-x', 12), 'bar'],
    ['position Y', () => slide('c-position-y', 8), 'pad'],
    ['contact width', () => slide('c-contact-width', 30), 'bar'],
    ['edge softness', () => slide('c-edge-softness', 10), 'bar'],
    ['press bar', () => radio('Press', 'Bar').click()],
    ['press pad', () => radio('Press', 'Pad').click()],
    ['press plate', () => radio('Press', 'Plate').click(), 'pad'],
    ['shape pear', () => page.locator('#c-shape').selectOption('pear')],
    ['shape calibration block', () => page.locator('#c-shape').selectOption('rectangular-block')],
    ['mesh refinement', () => radio('Mesh', '2× finer').click()],
    ['uniform response', () => radio('Response', 'Uniform').click()],
    ['base slide', () => radio('Base', 'Slide').click()],
    ['spread', () => slide('c-spread-x-y', 0.8)],
    ...['left', 'right', 'front', 'back'].map((side) => [`stop ${side}`, () => page.locator(`#c-stop-${side}`).check()]),
    ['volume change', () => radio('Volume', 'Change').click()],
    ['load/release scrubber', () => page.getByLabel('Load and release').fill('0.4')],
  ];
  for (const [name, act, type] of controls) {
    await check(`control: ${name}`, async () => {
      if (type) await radio('Press', type === 'bar' ? 'Bar' : 'Pad').click();
      await settle();
      const before = await both();
      await act();
      await settle();
      const after = await both();
      const states = [await status('A'), await status('B')];
      await button('Undo').click();
      await settle();
      const undone = await both();
      await reset();
      const moved = Math.max(difference(before.A, after.A), difference(before.B, after.B));
      return { ok: moved > 0.01 && same(before, undone), largestChangeMm: Number.isFinite(moved) ? Number(moved.toFixed(3)) : 'different mesh size', undoExact: same(before, undone), states };
    });
  }
  await check('control: volume target and partial recovery', async () => {
    await radio('Volume', 'Change').click();
    await settle();
    const before = await both();
    await slide('c-target-ratio', 0.85);
    await settle();
    const target = await both();
    await page.getByLabel('Load and release').fill('2');
    await settle();
    const full = await both();
    await radio('Recovery', 'Partial').click();
    await settle();
    const partial = await both();
    await slide('c-remaining', 0.3);
    await settle();
    const more = await both();
    const steps = [difference(before.A, target.A), difference(full.A, partial.A), difference(partial.A, more.A)];
    return { ok: steps.every((d) => d > 0.01), largestChangeMm: steps.map((d) => Number(d.toFixed(3))) };
  });
  await check('control: stop gap and sample B options', async () => {
    await reset();
    await radio('Sample to edit', 'Sample B').click();
    const before = await both();
    await page.getByLabel('Left −X stop gap', { exact: true }).fill('6');
    await settle();
    const after = await both();
    await radio('Sample to edit', 'Sample A').click();
    return { ok: difference(before.A, after.A) === 0 && difference(before.B, after.B) > 0.01, onlyBChanged: true };
  });

  await check('reset restores the start exactly', async () => {
    await preset('off-centre');
    const changed = await both();
    await reset();
    return { ok: !same(changed, start) && same(await both(), start) };
  });
  await check('one slider drag is one undo step', async () => {
    const box = await page.locator('#c-compression').boundingBox();
    const y = box.y + box.height / 2;
    const at = (percent) => box.x + 6.5 + (box.width - 13) * (percent / 50);
    await page.mouse.move(at(30), y);
    await page.mouse.down();
    for (let p = 30; p >= 12; p -= 2) await page.mouse.move(at(p), y);
    await page.mouse.up();
    await settle();
    const dragged = await page.evaluate(() => window.__studio.design().motion.compression);
    await button('Undo').click();
    await settle();
    const restored = same(await both(), start);
    await button('Redo').click();
    await settle();
    const redone = await page.evaluate(() => window.__studio.design().motion.compression);
    await reset();
    return { ok: dragged < 0.2 && restored && redone === dragged, dragged };
  });
  await check('unverified state appears before the full checks finish', async () => {
    const seen = await page.evaluate(async () => {
      const list = [];
      window.__studio.change((d) => { d.motion.compression = 0.28; });
      const until = performance.now() + 4000;
      while (performance.now() < until && list.at(-1) !== 'verified') {
        const now = window.__studio.status('A');
        if (now !== list.at(-1) && !(now === 'verified' && !list.length)) list.push(now);
        await new Promise((r) => setTimeout(r, 5));
      }
      return list;
    });
    await reset();
    return { ok: seen[0] === 'unverified' && seen.at(-1) === 'verified', seen };
  });
  await check('press in the picture is the press of the core', async () => {
    const worst = await page.evaluate(() => {
      window.__studio.change((d) => { Object.assign(d.motion.press, { type: 'bar', width: 16, tiltDeg: 10, x: 6 }); });
      return window.__studio.idle().then(() => {
        const { press } = window.__studio.slot('A').pose;
        const p = window.__studio.scene('A').press.geometry.getAttribute('position').array;
        const [cx, cy] = press.centre;
        let below = 0;
        let flat = 0;
        for (let i = 0; i < p.length; i += 3) {
          below = Math.max(below, press.heightAt(p[i], p[i + 1]) - p[i + 2]);
          if (Math.abs(p[i] - cx) <= press.halfExtents[0] - 1e-3 && Math.abs(p[i + 1] - cy) <= press.halfExtents[1] - 1e-3 && p[i + 2] < press.centre[2] + 2) flat = Math.max(flat, Math.abs(press.heightAt(p[i], p[i + 1]) - p[i + 2]));
        }
        return { below, flat };
      });
    });
    await reset();
    return { ok: worst.below < 1e-4 && worst.flat < 1e-4, mm: worst };
  });
  await check('press travel is equal for samples A and B', async () => {
    await preset('block-pear');
    const travel = await page.evaluate(() => ['A', 'B'].map((n) => window.__studio.slot(n).attempt.pose.travelMm));
    return { ok: Math.abs(travel[0] - travel[1]) < 1e-9, travel };
  });
  await shot('02-bar-block-and-pear');

  // Failures: the drawn mesh stays, the state is named and the limit is a number.
  await check('infeasible keeps the last valid shape and states the bound', async () => {
    await reset();
    const before = await positions('B');
    await preset('closed');
    const kept = difference(before, await positions('B')) === 0;
    const text = await page.locator('.cell').nth(1).innerText();
    return { ok: kept && (await status('B')) === 'infeasible' && /Showing the last valid pose/.test(text) && /at most [\d,]+ mm³/.test(text), text: text.replace(/\s+/g, ' ') };
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await button('Diagnostics').click();
  await shot('03-infeasible-1280x720');
  await page.setViewportSize({ width: 1440, height: 900 });
  await check('numerical failure is a separate state and marks the place', async () => {
    if (!hardCase) return { ok: false, skipped: 'no listed hard case fails numerically in this core; add one that does' };
    await reset();
    const before = await positions('A');
    await page.evaluate((hard) => window.__studio.change((d) => {
      d.motion.compression = hard.compression;
      Object.assign(d.motion.press, hard.press);
      Object.assign(d.samples.A.stops, hard.stops);
      Object.assign(d.samples.A.volume, hard.volume);
    }), hardCase);
    await settle();
    const result = await page.evaluate(() => {
      const failed = ['A', 'B'].filter((n) => window.__studio.status(n) === 'numerical');
      return { failed, marks: failed.map((n) => window.__studio.scene(n).lines.witness.count) };
    });
    return { ok: result.failed.includes('A') && result.marks[0] > 0 && difference(before, await positions('A')) === 0, ...result, request: hardCase };
  });
  await shot('04-numerical-failure-markers');
  await check('out-of-range input is reported, not adjusted', async () => {
    await reset();
    await page.getByLabel('Tilt, °').fill('20');
    await page.getByLabel('Tilt, °').press('Enter');
    await settle();
    const value = await page.evaluate(() => window.__studio.design().motion.press.tiltDeg);
    return { ok: value === 20 && (await status('A')) === 'invalid' && same(await both(), start), value };
  });
  await check('damaged sample file is refused and the last shape stays', async () => {
    await reset();
    const path = join(tmpdir(), `smcs-damaged-${form}.json`);
    await writeFile(path, JSON.stringify(exportFixture(damageFixture(createSample('rounded-block'), 40))));
    await file(() => page.locator('#c-shape').selectOption('import'), path);
    await page.waitForFunction(() => window.__studio.status('A') === 'invalid');
    await settle();
    const text = await page.locator('.cell').first().innerText();
    const marks = await page.evaluate(() => window.__studio.scene('A').lines.witness.count);
    return { ok: same(await both(), start) && /Closed surface/.test(text) && marks > 0, text: text.replace(/\s+/g, ' '), markedEdges: marks };
  });
  await reset();
  await button('Diagnostics').click();

  // Section and cutaway against section areas from the core, computed here in Node.
  await check('cutaway cap fills the section outline', async () => {
    await preset('off-centre');
    await page.getByLabel('Section position, mm').fill('10');
    await page.getByLabel('Cutaway').check();
    await settle();
    const { drawn, mesh } = await page.evaluate(() => {
      const p = window.__studio.scene('A').cap.geometry.getAttribute('position').array;
      let area = 0;
      for (let i = 0; i < p.length; i += 9) area += Math.abs((p[i + 4] - p[i + 1]) * (p[i + 8] - p[i + 2]) - (p[i + 7] - p[i + 1]) * (p[i + 5] - p[i + 2])) / 2;
      const { positions, indices } = window.__studio.slot('A').pose.result.mesh;
      return { drawn: area, mesh: { positions: Array.from(positions), indices: Array.from(indices) } };
    });
    const expected = sectionArea(sectionLoops(Float64Array.from(mesh.positions), Uint32Array.from(mesh.indices), 'x', 10));
    return { ok: Math.abs(drawn / expected - 1) < 1e-4, capMm2: drawn, coreMm2: expected };
  });
  await radio('Surface', 'Strain').click();
  await shot('05-strain-cutaway');
  await page.getByLabel('Cutaway').uncheck();
  await radio('Surface', 'Displacement').click();
  await shot('06-displacement-off-centre');
  await check('legends name quantity and unit', async () => {
    const displacement = await page.locator('#legend').innerText();
    await radio('Surface', 'Strain').click();
    const strain = await page.locator('#legend').innerText();
    await radio('Surface', 'Matte').click();
    return { ok: /Displacement from rest, mm/.test(displacement) && /Geometric strain estimate, %/.test(strain) && /\b0\b/.test(strain) };
  });
  await check('section plane drags in the 3D view', async () => {
    const [x, y] = await page.evaluate(() => window.__studio.handleOnScreen('A'));
    const before = await page.evaluate(() => window.__studio.view().section.offset);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 25, y + 10, { steps: 4 });
    await page.mouse.up();
    const after = await page.evaluate(() => window.__studio.view().section.offset);
    return { ok: after - before > 3, before, after };
  });
  const cameraNow = () => page.evaluate(() => window.__studio.camera());
  // Switching views recomputes the camera from its angles, which can change the last digits.
  const cameraMoved = async () => {
    const { position, target } = await cameraNow();
    return Math.max(difference(position, camera.position), difference(target, camera.target));
  };
  await check('camera is held through all of this', async () => ({ ok: (await cameraMoved()) === 0 }));
  await check('camera views, fit and keyboard orbit', async () => {
    const seen = [];
    for (const name of ['Top', 'Front', 'Side', '3D']) {
      await radio('Camera', name).click();
      seen.push((await cameraNow()).view);
    }
    const back = (await cameraMoved()) < 1e-6;
    await page.locator('#stage canvas').focus();
    await page.keyboard.press('ArrowRight');
    const turned = (await cameraMoved()) > 1;
    await button('Fit').click();
    return { ok: seen.join() === 'top,front,side,perspective' && back && turned, seen, back, turned };
  });
  await radio('Camera', 'Top').click();
  await radio('Surface', 'Wire').click();
  await shot('07-top-wire');
  await radio('Surface', 'Matte').click();
  await radio('Camera', '3D').click();
  await check('single-sample view', async () => {
    await radio('Samples shown', 'B').click();
    const cells = await page.locator('.cell').count();
    await shot('08-sample-B-only');
    await radio('Samples shown', 'A + B').click();
    return { ok: cells === 1 };
  });

  await check('full recovery returns every dot to rest', async () => {
    await reset();
    await page.getByLabel('Load and release').fill('0');
    await button('Play').click();
    await page.waitForFunction(() => window.__studio.design().motion.phase === 2, null, { timeout: 30000 });
    await settle();
    const residual = await page.evaluate(() => Math.max(...['A', 'B'].flatMap((n) => Array.from(window.__studio.slot(n).pose.result.anchors.magnitude))));
    return { ok: residual <= 0.1, residualMm: residual };
  });
  await check('nothing is drawn while idle', async () => {
    const before = await page.evaluate(() => window.__studio.framesDrawn());
    await page.waitForTimeout(600);
    return { ok: (await page.evaluate(() => window.__studio.framesDrawn())) === before };
  });

  // Files and presets, through the real menus.
  await check('measurement table has a row per pose and sample', async () => {
    await reset();
    const rows = (await readFile(await saveFrom('File', 'Export measurements, 21 poses (CSV)'), 'utf8')).trim().split('\n');
    return { ok: rows.length === 43, rows: rows.length - 1, columns: rows[0].split(',').length };
  });
  await check('snapshot round trip gives the identical shape', async () => {
    await preset('off-centre');
    const before = await positions('A');
    const path = await saveFrom('File', 'Export snapshot of sample A');
    await reset();
    await button('File').click();
    await file(() => button('Load snapshot…').click(), path);
    await page.getByText('The rebuilt shape matches').waitFor();
    return { ok: difference(before, await positions('A')) === 0 };
  });
  await check('comparison export replays with the same measurements', async () => {
    await preset('block-pear');
    const path = await saveFrom('File', 'Export replayable comparison');
    await reset();
    await button('File').click();
    await file(() => button('Load and replay comparison…').click(), path);
    await page.getByText('All 42 stored poses were rebuilt').waitFor({ timeout: 60000 });
    await button('Pause').click();
    const design = await page.evaluate(() => window.__studio.design());
    return { ok: design.samples.B.shape === 'pear' && design.motion.press.type === 'bar' };
  });
  await check('review cases from examples/ give the listed outcome', async () => {
    const { cases } = JSON.parse(await readFile(join(root, 'examples/index.json'), 'utf8'));
    const names = { ok: 'verified', infeasible: 'infeasible', 'invalid-input': 'invalid', 'numerical-failure': 'numerical' };
    const wrong = [];
    for (const { file: name, expected } of cases) {
      await reset();
      const before = await page.evaluate(() => JSON.stringify(window.__studio.design()));
      await page.getByLabel('Preset', { exact: true }).selectOption(`case-${name}`);
      await page.waitForFunction((old) => JSON.stringify(window.__studio.design()) !== old, before);
      await settle();
      const got = await status('A');
      if (got !== names[expected]) wrong.push({ name, expected, got });
    }
    return { ok: wrong.length === 0, cases: cases.length, wrong };
  });
  await check('example snapshot and comparison load through the menus', async () => {
    await reset();
    await button('File').click();
    await file(() => button('Load snapshot…').click(), join(root, 'examples/snapshot-offset-pad.json'));
    await page.getByText('The rebuilt shape matches').waitFor();
    await button('File').click();
    await file(() => button('Load and replay comparison…').click(), join(root, 'examples/comparison-block-pear.json'));
    await page.getByText(/All \d+ stored poses were rebuilt/).waitFor({ timeout: 60000 });
    await button('Pause').click();
    return { ok: true };
  });
  await check('saved preset survives a page reload', async () => {
    await preset('off-centre');
    await slide('c-compression', 22);
    await button('Presets').click();
    await page.getByLabel('Name for the current setup').fill('Check preset');
    await button('Save').click();
    const saved = await page.evaluate(() => window.__studio.design());
    await page.reload();
    await page.waitForFunction(() => window.__studio);
    await settle();
    await page.getByLabel('Preset', { exact: true }).selectOption({ label: 'Check preset' });
    await settle();
    const loaded = await page.evaluate(() => window.__studio.design());
    await button('Presets').click();
    await button('Delete selected preset').click();
    return { ok: JSON.stringify(saved) === JSON.stringify(loaded) };
  });

  for (const [width, height] of [[1440, 900], [1280, 720], [900, 700]]) {
    await check(`layout fits ${width}x${height}`, async () => {
      await page.setViewportSize({ width, height });
      await settle();
      const found = await page.evaluate(() => {
        const clipped = [...document.querySelectorAll('button, label, h1, h2:not(.sr), h3, .chip, th, output')]
          .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible')
          .map((e) => e.textContent);
        const cut = [...document.querySelectorAll('button, .chip, output, .plot-head > *')].filter((e) => {
          const box = e.getBoundingClientRect();
          return e.offsetParent && (box.right > innerWidth + 1 || box.left < -1);
        }).map((e) => e.textContent);
        const { scrollWidth, scrollHeight } = document.documentElement;
        return { clipped, cut, scroll: scrollWidth > innerWidth || scrollHeight > innerHeight };
      });
      return { ok: !found.scroll && !found.clipped.length && !found.cut.length, ...found };
    });
  }
  await shot('09-narrow-900x700');
  await page.setViewportSize({ width: 1280, height: 720 });
  await reset();
  await shot('10-default-1280x720');

  await check('no force or pressure wording', async () => {
    const words = await page.evaluate(() => {
      const body = document.body.cloneNode(true);
      for (const code of body.querySelectorAll('script, style')) code.remove();
      const text = [body.textContent, ...[...document.querySelectorAll('[title],[aria-label]')].map((e) => `${e.title} ${e.getAttribute('aria-label')}`)].join(' ');
      return text.match(/\b(force|pressure|stress|newton|pascal|kpa)\w*/gi) ?? [];
    });
    return { ok: words.length === 0, words };
  });
  await check('no requests outside the project', async () => {
    const outside = requests.filter((u) => !u.startsWith(form === 'served' ? url : 'file:') && !u.startsWith('blob:') && !u.startsWith('data:'));
    return { ok: outside.length === 0, count: requests.length, outside };
  });
  await check('console stays clean', async () => ({ ok: console_.length === 0, messages: console_ }));
  await check('full checks still run without a worker', async () => {
    const plain = await context.newPage();
    await plain.addInitScript(() => { delete window.Worker; });
    await plain.goto(url);
    await plain.waitForFunction(() => window.__studio?.status('A') === 'verified' && window.__studio.status('B') === 'verified');
    await plain.close();
    return { ok: true };
  });
  const timings = await page.evaluate(() => window.__studio.timings());
  await context.close();
  return { form, passed: checks.filter((c) => c.ok).length, total: checks.length, timings, checks };
}
