// Drives the real app in headless Chrome and checks that controls move the displayed mesh, that undo and
// reset restore it bit for bit, and that refusals keep the last valid duct. Run: node scripts/browser-check.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { cpus, tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), shots = `${root}docs/screens`;
const executablePath = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && existsSync(p));
if (!executablePath) { console.error('Chrome was not found. Set CHROME_PATH.'); process.exit(1); }

const checks = [], consoleProblems = [], externalRequests = [];
let driverNotices = 0;
const check = (name, pass, observed = null) => { checks.push({ name, pass: Boolean(pass), observed }); console.log(`${pass ? 'pass' : 'FAIL'}  ${name}${pass || observed === null ? '' : `  observed: ${JSON.stringify(observed)}`}`); };
// Software WebGL reports this when a screenshot reads pixels back. Only this exact message is set aside.
const DRIVER_NOTICE = /^\[\.WebGL-0x[0-9a-f]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels( \(this message will no longer repeat\))?$/;

function watch(page, allowed) {
  page.on('console', (m) => {
    if (DRIVER_NOTICE.test(m.text())) driverNotices++;
    else if (['error', 'warning'].includes(m.type())) consoleProblems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleProblems.push(`page error: ${e.stack}`));
  page.on('requestfailed', (r) => consoleProblems.push(`request failed: ${r.url()}`));
  page.on('request', (r) => { if (!allowed.some((a) => r.url().startsWith(a))) externalRequests.push(r.url()); });
}
const startServer = (port) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [`${root}serve.mjs`, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.on('data', (d) => { const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(d); if (m) resolve({ child, port: Number(m[1]), url: m[0] }); });
  child.on('exit', (code) => reject(new Error(`serve.mjs exited with ${code}`)));
});
const fetchRaw = (port, path) => new Promise((resolve, reject) => { get({ host: '127.0.0.1', port, path }, (r) => { r.resume(); resolve({ status: r.statusCode, type: r.headers['content-type'] }); }).on('error', reject); });

const server = await startServer(0), second = await startServer(server.port), work = await mkdtemp(`${tmpdir()}/duct-studio-`);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
await mkdir(shots, { recursive: true });

/** Helpers bound to one page. Positions are compared inside the page, as the Float32 values on the GPU. */
function driver(page) {
  const frames = (n = 2) => page.evaluate((k) => new Promise((r) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : r()); f(); }), n);
  const d = {
    frames,
    state: () => page.evaluate(() => window.__studio.state()),
    camera: () => page.evaluate(() => JSON.stringify(window.__studio.camera())),
    keep: (key) => page.evaluate((k) => { (window.__kept ??= {})[k] = window.__studio.displayedPositions(); }, key),
    /** Largest coordinate difference to a kept mesh; 0 only when every value is identical. */
    drift: (key) => page.evaluate((k) => { const a = window.__kept[k], b = window.__studio.displayedPositions(); return a.length !== b.length ? Infinity : a.reduce((m, v, i) => (Object.is(v, b[i]) ? m : Math.max(m, Math.abs(v - b[i]) || Number.MIN_VALUE)), 0); }, key).then((v) => v ?? Infinity),
    step: async (i) => { await page.locator('#review button').nth(i - 1).click(); await frames(); },
    type: async (label, value) => { const f = page.getByRole('textbox', { name: label, exact: true }); await f.fill(String(value)); await f.press('Enter'); await frames(); },
    press: async (name, within = page) => { await within.getByRole('button', { name, exact: true }).click(); await frames(); },
    pickStation: async (k) => { await page.locator('#in-section .segmented button').nth(k).click(); await frames(); },
    explained: () => page.waitForFunction(() => window.__studio.state().explanation.state !== 'working', null, { timeout: 20000 }),
    centre: async (selector) => { const b = await page.locator(selector).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; },
    drag: async (selector, dx, dy) => {
      await page.locator(selector).first().scrollIntoViewIfNeeded();
      const [x, y] = await d.centre(selector);
      await page.mouse.move(x, y); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8); await frames(1); }
      await page.mouse.up(); await frames();
    },
    file: async (button, path) => { const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', { name: button, exact: true }).click(); await (await chooser).setFiles(path); await page.waitForTimeout(400); await frames(); },
    download: async (button, name) => { const wait = page.waitForEvent('download'); await page.getByRole('button', { name: button, exact: true }).click(); const path = `${work}/${name}`; await (await wait).saveAs(path); return path; },
    notice: () => page.locator('#notice').textContent(),
    shot: async (name) => { await page.mouse.move(2, 2); await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/${name}.png` }); },
  };
  return d;
}

let timing = null, environment = null, failure = null;
try {
  // Server
  const paths = [['/', 200, 'text/html'], ['/studio/main.js', 200, 'text/javascript'], ['/studio/style.css', 200, 'text/css'], ['/examples/options.json', 200, 'application/json'],
    ['/../package.json/../../../etc/passwd', 404], ['/%2e%2e/%2e%2e/etc/passwd', 404], ['/..%2f..%2fetc/passwd', 404], ['/.git/config', 404], ['/studio', 404], ['/missing.js', 404]];
  const wrong = [];
  for (const [path, status, type] of paths) { const r = await fetchRaw(server.port, path); if (r.status !== status || (type && !r.type.startsWith(type))) wrong.push([path, r]); }
  check('server: MIME types, no path traversal, no dot files', wrong.length === 0, wrong);
  check('server: a taken port falls to the next free one', second.port > server.port, [server.port, second.port]);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }), page = await context.newPage(), ui = driver(page);
  watch(page, [server.url, 'data:', 'blob:']);
  await page.goto(server.url);
  await page.waitForFunction(() => window.__studio);
  await ui.frames(3); await ui.explained(); await ui.frames();

  // Start state
  let s = await ui.state();
  check('starts on the straight coupon with the beam in conflict', s.status === 'ok' && s.step === 0 && s.goals.find((g) => g.name === 'clearance').verdict === 'fail', s.goals);
  check('names the handles as the lock in the way and marks them', s.explanation.value.cause === 'handles' && await page.locator('[data-lock="handles"].in-the-way').count() === 1, s.explanation.value);
  await ui.keep('coupon');
  await ui.shot('1-straight-coupon');
  await ui.press('Slide the handles');
  s = await ui.state();
  check('the offered handle slide clears the beam', s.goals.every((g) => g.verdict === 'pass'), s.goals);
  await ui.press('Reset');
  check('reset restores the start mesh bit for bit', await ui.drift('coupon') === 0, await ui.drift('coupon'));

  // Every control class, by typing into the real field: mesh changes, undo restores, redo repeats.
  const controls = [
    ['handle x', 'H1 x', 3], ['handle z', 'H2 z', -1.6], ['inlet tangent length', 'Inlet length', 2], ['outlet tangent length', 'Outlet length', 0.9], ['length target', 'Target', 11],
    ['perimeter', 'Perimeter', 3.6], ['aspect', 'Aspect', 2.4], ['roundness', 'Roundness', 0.5], ['crown offset', 'Crown offset', 0.15], ['right offset', 'Right offset', 0.15], ['floor offset', 'Floor offset', -0.1], ['left offset', 'Left offset', 0.2],
    ['twist at .35', 'Station .35', 20], ['twist at .60', 'Station .60', 40], ['twist at .85', 'Station .85', -30],
  ];
  await ui.step(2); await ui.pickStation(2); await ui.keep('base');
  const roundTrip = async (name, act) => {
    await act();
    const moved = await ui.drift('base'), { status } = await ui.state();
    await ui.keep('edited');
    await ui.press('Undo');
    const back = await ui.drift('base');
    await ui.press('Redo');
    const again = await ui.drift('edited');
    await ui.press('Undo');
    check(`control: ${name} changes the displayed mesh; undo and redo are exact`, status === 'ok' && moved > 1e-3 && back === 0 && again === 0, { status, moved, back, again });
  };
  for (const [name, label, value] of controls) await roundTrip(name, () => ui.type(label, value));
  await ui.type('H1 y', 0.4);
  check('a sideways handle that turns the seam off the outlet mark is refused, not clamped', (await ui.state()).code === 'OUTLET_PHASE_MISMATCH' && await ui.drift('base') === 0);
  await ui.step(2); await page.locator('#in-flanges').getByRole('button', { name: 'Turn duct' }).click(); await ui.frames(); await ui.keep('base');
  await roundTrip('handle y, with the outlet mark adapter on', () => ui.type('H1 y', 0.4));
  await ui.step(2); await ui.keep('base');
  await roundTrip('hold area', async () => { await page.evaluate(() => window.__studio.edit((d) => { d.request.stations[2].aspect = 2; })); await ui.keep('held'); await ui.press('Area'); await ui.explained(); check('a perimeter missed by holding area names the hold setting', (await ui.state()).explanation.value.cause === 'hold'); check('hold area changes the mesh against hold perimeter', await ui.drift('held') > 1e-3); await page.evaluate(() => window.__studio.undo()); });
  await ui.step(2);
  await roundTrip('outlet cover', () => ui.press('Covered'));
  await ui.step(4); await ui.keep('base');
  for (const [name, label, value] of [['cover offset', 'Offset', 0.8], ['cover tilt', 'Tilt about right', 20], ['second cover tilt', 'Tilt about crown', -10], ['cover shift', 'Shift to right', 0.2], ['shoulder scale', 'Shoulder scale', 0.6], ['closure height', 'Closure height', 0.7]]) await roundTrip(name, () => ui.type(label, value));
  s = await ui.state();
  check('cover declares three boundary loops and one open aperture', /3 boundary loops, 1 open aperture/.test(await page.locator('#in-outlet').textContent()));
  await ui.press('Reset');
  check('reset after all edits restores the start mesh bit for bit', await ui.drift('coupon') === 0);

  // Mesh sampling and flange position
  await ui.step(2); await ui.keep('base');
  await page.getByRole('combobox', { name: 'Along the duct' }).selectOption('160'); await ui.frames();
  check('sampling rebinds to a denser mesh', (await ui.state()).shown.vertices === 161 * 64, (await ui.state()).shown);
  await ui.press('Undo');
  check('undo returns to the first sampling exactly', await ui.drift('base') === 0);
  await ui.type('Outlet z', 0.5);
  check('moving the outlet flange moves the mesh', await ui.drift('base') > 0.1 && (await ui.state()).status === 'ok');
  await ui.press('Undo');
  await ui.type('Outlet y', 1);
  s = await ui.state();
  const stayed = await ui.drift('base');
  check('a sideways outlet that breaks the seam mark is refused, last valid stays', s.status === 'unsupported' && s.code === 'OUTLET_PHASE_MISMATCH' && stayed === 0, { code: s.code, stayed });
  await ui.press('Turn the duct into the mark');
  check('the offered adapter resolves it', (await ui.state()).status === 'ok' && await ui.drift('base') > 0.1);

  // Beam
  await ui.step(2);
  const gap = async () => (await ui.state()).goals.find((g) => g.name === 'clearance');
  const g0 = await gap(); await ui.type('Centre z', -0.4); const g1 = await gap();
  check('beam position changes the measured clearance', g0.verdict === 'pass' && g1.verdict === 'fail' && g1.achieved < g0.achieved, [g0.achieved, g1.achieved]);
  await ui.explained();
  await ui.step(2); await ui.type('Clearance', 1.2);
  check('required clearance is judged as a goal, not as validity', (await gap()).verdict === 'fail' && (await ui.state()).status === 'ok');
  await ui.explained();

  // Real mouse drags
  await ui.step(2); await ui.keep('base');
  const before = (await ui.state()).request.route.handles[0], builds = await page.evaluate(() => window.__studio.session.builds);
  await ui.drag('#elevation [data-grip="handle0"]', -20, 24);
  s = await ui.state();
  const after = s.request.route.handles[0], ran = await page.evaluate(() => window.__studio.session.builds) - builds;
  check('mouse: dragging a handle in the side elevation moves the route', await ui.drift('base') > 0.05 && after[0] < before[0] - 0.2 && after[2] < before[2] - 0.2 && after[1] === before[1], { before, after });
  check('mouse: the drag rebuilt on several frames', ran >= 4, ran);
  await ui.press('Undo');
  check('mouse: the whole drag is one undo step', await ui.drift('base') === 0);
  await ui.drag('#elevation [data-grip="tangent0"]', 30, 0);
  check('mouse: dragging a tangent grip lengthens the tangent', (await ui.state()).request.route.tangentLengths[0] > 1.3 && await ui.drift('base') > 1e-3);
  await ui.press('Undo');
  await ui.drag('#elevation [data-grip="beam"]', 40, 0);
  check('mouse: dragging the beam moves it', (await ui.state()).fixture.obstacle.center[0] > 5.5);
  await ui.press('Undo');
  await page.locator('#in-flanges').getByRole('button', { name: 'Turn duct' }).click(); await ui.press('Plan x, y'); await ui.drag('#elevation [data-grip="handle1"]', 0, -12);
  check('mouse: the plan edits y and leaves z alone', (await ui.state()).request.route.handles[1][1] > 0 && (await ui.state()).request.route.handles[1][2] === -1.1 && await ui.drift('base') > 1e-3, (await ui.state()).request.route.handles);
  await ui.press('Undo'); await ui.press('Undo'); await ui.press('Side x, z');
  await ui.drag('svg.section [data-grip="offset0"]', 0, 14);
  check('mouse: dragging the crown grip sets a crown offset', (await ui.state()).request.stations[2].offsets[0] < -0.05 && await ui.drift('base') > 1e-3);
  await ui.press('Undo');
  await ui.drag('svg.section [data-grip="aspect"]', 30, 12);
  check('mouse: dragging the corner grip sets aspect', (await ui.state()).request.stations[2].aspect > 1.3 && await ui.drift('base') > 1e-3);
  await ui.press('Undo');
  const slider = page.getByLabel('Aspect slider'), box = await slider.boundingBox(), knob = box.x + 4 + ((1 - 0.2) / 11.8) * (box.width - 8);
  await page.mouse.move(knob, box.y + 10); await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(knob + i * 5, box.y + 10); await ui.frames(1); }
  await page.mouse.up(); await ui.frames();
  check('mouse: a slider drag edits the mesh', await ui.drift('base') > 1e-3 && (await ui.state()).request.stations[2].aspect > 2, (await ui.state()).request.stations[2]);
  await ui.press('Undo');
  check('mouse: the slider drag is one undo step', await ui.drift('base') === 0);
  await page.locator('#elevation [data-grip="handle0"]').focus(); await page.keyboard.press('ArrowDown'); await ui.frames();
  check('keyboard: arrow keys move a focused handle', Math.abs((await ui.state()).request.route.handles[0][2] + 1.15) < 1e-9);
  await page.keyboard.press('Control+z'); await ui.frames();
  check('keyboard: Ctrl+Z undoes', await ui.drift('base') === 0);
  await page.keyboard.press('Control+Shift+Z'); await ui.frames();
  check('keyboard: Ctrl+Shift+Z redoes', await ui.drift('base') > 1e-3);
  await page.keyboard.press('Control+z'); await ui.frames();
  await page.locator('#plot [data-station="3"]').click(); await ui.frames();
  check('clicking a station in the plot selects it', (await ui.state()).selected === 3);

  // Refusals: nothing is clamped and the last valid mesh stays on display.
  await ui.type('Target', 8); await ui.explained(); await ui.frames();
  s = await ui.state();
  check('length 8 is refused as infeasible', s.status === 'infeasible' && s.code === 'LENGTH_BELOW_CHORD' && s.request.route.lengthLock.target === 8, s.code);
  check('length 8 keeps the last valid mesh bit for bit', s.stale && await ui.drift('base') === 0);
  check('length 8 is shown as typed, with request and limit', await page.getByRole('textbox', { name: 'Target', exact: true }).inputValue() === '8' && /Showing last valid result.*Requested 8\.000 du, limit 10\.000 du/.test(await page.locator('.situation').textContent()), await page.locator('.situation').textContent());
  check('length 8 marks the length lock', s.explanation.value.cause === 'length' && await page.locator('[data-lock="length"].in-the-way').count() === 1);
  await ui.press('Release the length lock');
  check('releasing the lock recovers', (await ui.state()).status === 'ok');
  await ui.step(2); await ui.pickStation(2); await ui.type('Aspect', 20);
  s = await ui.state();
  check('aspect 20 is refused as unsupported and not clamped', s.status === 'unsupported' && s.request.stations[2].aspect === 20 && await page.getByRole('textbox', { name: 'Aspect', exact: true }).inputValue() === '20' && await ui.drift('base') === 0);
  await ui.explained(); await ui.frames();
  check('aspect 20 marks the aspect control', await page.locator('[data-lock="section aspect"].in-the-way').count() === 1);
  await ui.press('Undo');
  await ui.type('Aspect', 'wide');
  check('text that is not a number changes nothing and says so', (await ui.state()).status === 'ok' && /not a number/.test(await ui.notice()));
  await ui.step(2); await ui.pickStation(0); await ui.type('Aspect', 1.6); await ui.explained(); await ui.press('Show control'); await ui.frames();
  s = await ui.state();
  check('station 0 against the fixed flange loop is refused', s.code === 'FLANGE_SHAPE_CONFLICT' && await ui.drift('base') === 0, s.code);
  await ui.shot('station-0-conflict');
  await page.locator('#results').getByRole('button', { name: 'Recut flange loop to match' }).click(); await ui.frames();
  check('recutting the flange loop is offered and works', (await ui.state()).status === 'ok' && await ui.drift('base') > 1e-3);

  // Held camera
  await ui.press('Reset'); await page.getByLabel('Hold camera').check(); const held = await ui.camera(), moves = [];
  const steady = async (what) => { if (await ui.camera() !== held) moves.push(what); };
  await ui.type('H1 z', -2); await steady('edit');
  for (const i of [2, 3, 4, 5, 6, 1]) { await ui.step(i); await steady(`step ${i}`); }
  await ui.press('Presets'); await ui.press('U-turn'); await steady('preset');
  await ui.press('Undo'); await steady('undo'); await ui.press('Reset'); await steady('reset');
  check('held camera stays put across edits, steps, presets, undo and reset', moves.length === 0, moves);
  await page.getByLabel('Hold camera').uncheck();
  await ui.step(6);
  check('without the hold, a step frames its scene', await ui.camera() !== held);

  // Views and layers
  await ui.step(2);
  const looks = {};
  for (const name of ['Side', 'Top', 'End', 'Perspective']) { await ui.press(name); const c = JSON.parse(await ui.camera()), v = c.position.map((p, k) => p - c.target[k]), l = Math.hypot(...v); looks[name] = { kind: c.kind, dir: v.map((x) => Math.round((x / l) * 100) / 100 + 0) }; }
  check('side, top and end are orthographic along the axes', looks.Side.kind === 'orthographic' && looks.Side.dir.join() === '0,-1,0' && looks.Top.dir.join() === '0,0,1' && looks.End.dir.join() === '-1,0,0' && looks.Perspective.kind === 'perspective', looks);
  const [cx, cy] = await ui.centre('.stage'), c0 = await ui.camera();
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 60, cy + 20, { steps: 3 }); await page.mouse.up(); const c1 = await ui.camera();
  await page.mouse.wheel(0, -300); await ui.frames(); const c2 = await ui.camera();
  await page.mouse.down({ button: 'right' }); await page.mouse.move(cx + 90, cy + 50, { steps: 3 }); await page.mouse.up({ button: 'right' }); const c3 = await ui.camera();
  check('orbit, zoom and pan move the camera', new Set([c0, c1, c2, c3]).size === 4 && JSON.parse(c2).target.join() !== JSON.parse(c3).target.join());
  await ui.press('Perspective');
  const stage = page.locator('.stage'), picture = async () => { await ui.frames(3); return stage.screenshot(); }, same = [];
  for (const name of ['Seam', 'Flanges', 'Beam', 'Envelope', 'Stations', 'Frames', 'Diagnostics']) {
    const t = page.locator('.layers').getByLabel(name, { exact: true }), a = await picture(); await t.click(); const b = await picture(); await t.click();
    if (a.equals(b)) same.push(name);
  }
  check('every layer toggle changes the picture', same.length === 0, same);
  await page.locator('.layers').getByLabel('Envelope', { exact: true }).check();
  check('the envelope is labelled as an offset, not a thickness', /offset by 0\.100 du of clearance\. Not a wall thickness/.test(await page.locator('.shellnote').textContent()));
  await page.locator('.layers').getByLabel('Envelope', { exact: true }).uncheck();
  const solid = await picture(); await ui.press('Wire');
  check('wire view changes the picture', !(await picture()).equals(solid));
  await ui.shot('wire-view'); await ui.press('Surface');

  // Section cut, measured on the displayed triangles
  await ui.step(1);
  const cutAt = async (v) => { await page.getByLabel('Section cut position along the duct').fill(String(v)); await ui.frames(); return (await ui.state()).cut; };
  const cuts = []; for (const v of [0.1, 0.3, 0.5, 0.7, 0.9]) cuts.push(await cutAt(v));
  check('section cut on the coupon measures perimeter 4 and area 4/pi within 1%', cuts.every((c) => c.closed && Math.abs(c.perimeter / 4 - 1) < 0.01 && Math.abs(c.area / (4 / Math.PI) - 1) < 0.01), cuts.map((c) => [c.perimeter, c.area]));
  await ui.step(3); const flat = await cutAt(0.6);
  check('section cut at the flattened station keeps perimeter 4 within 1% while area falls', Math.abs(flat.perimeter / 4 - 1) < 0.01 && flat.area < 1.05, flat);
  await ui.shot('section-cut'); await page.getByLabel('Section cut', { exact: true }).uncheck();

  // Radial comparison
  await ui.step(2); await ui.press('Load one that folds'); await page.locator('.index').getByRole('button', { name: 'Section' }).click();
  check('the radial comparison marks the wall it loses', await page.locator('svg.section .lost').count() > 20 && /Radial folds or misses/.test(await page.locator('.radial-note').textContent()));
  await ui.shot('radial-comparison'); await page.getByLabel('Radial comparison').uncheck();

  // Presets and files
  await ui.step(3); await ui.keep('mine'); await ui.press('Presets'); await page.getByLabel('Preset name').fill('Site visit'); await page.keyboard.press('Enter');
  check('saving a preset is confirmed', /Saved preset "Site visit"/.test(await ui.notice()), await ui.notice());
  const presetFile = await ui.download('Export file', 'preset.json');
  await page.evaluate(() => { sessionStorage.setItem('kept', JSON.stringify(window.__kept.mine)); });
  await page.reload(); await page.waitForFunction(() => window.__studio); await ui.frames(3);
  await page.evaluate(() => { window.__kept = { mine: JSON.parse(sessionStorage.getItem('kept')) }; });
  await ui.press('Presets'); await ui.press('Site visit');
  check('a saved preset survives a page reload and restores the mesh exactly', await ui.drift('mine') === 0);
  await ui.press('Reset'); await ui.press('Presets'); await ui.file('Import file', presetFile);
  check('an exported preset file imports to the same mesh', await ui.drift('mine') === 0, await ui.notice());
  const snapshotFile = await ui.download('Export snapshot', 'snapshot.json');
  await ui.press('Reset'); await ui.file('Load snapshot', snapshotFile);
  check('an exported snapshot loads and rebuilds to the same mesh', await ui.drift('mine') === 0 && /equals the stored one exactly/.test(await ui.notice()), await ui.notice());
  await writeFile(`${work}/bad.json`, '{"schema":"something-else"}'); await ui.file('Load snapshot', `${work}/bad.json`);
  check('a foreign file is rejected with a reason and changes nothing', /was not loaded/.test(await ui.notice()) && await ui.drift('mine') === 0, await ui.notice());

  // Supplied presets, including the transfer fixture, which omits optional fields
  for (const name of ['Awkward flanges', 'U-turn', 'Transfer S-bend', 'Flat under beam', 'Beam bypass']) {
    await ui.press('Presets'); await ui.press(name); await ui.frames();
    check(`supplied preset "${name}" loads as ok`, (await ui.notice()) === `Loaded preset "${name}".` && await page.evaluate(() => window.__studio.session.attempt.status) === 'ok', await ui.notice());
    if (name === 'Transfer S-bend') await page.screenshot({ path: `${shots}/transfer.png` });
  }

  // Comparison
  await ui.step(7); await page.waitForFunction(() => window.__studio.state().options, null, { timeout: 30000 }); await ui.frames();
  s = await ui.state();
  check('three options compared, with the length lock blocking the failing one', s.options.length === 3 && s.options.filter((o) => !o.goalsMet).map((o) => o.cause).join() === 'length' && /Blocked by: Length lock/.test(await page.locator('#compare').textContent()), s.options);
  await ui.shot('7-compare');
  await ui.keep('shown'); await page.locator('#compare').getByRole('button', { name: 'Use this option' }).nth(1).click(); await ui.frames();
  check('using an option loads it', (await ui.state()).request.stations[1].aspect === 1.8 && await ui.drift('shown') > 1e-3);

  // Pictures of the review sequence
  for (const [i, name] of [[2, '2-clear-the-beam'], [3, '3-flatten'], [4, '4-cover'], [5, '5-refused-length'], [6, '6-self-crossing']]) { await ui.step(i); await ui.explained(); await ui.frames(); await ui.shot(name); }
  s = await ui.state();
  check('the self-crossing is refused and drawn as an attempt', s.code === 'REMOTE_SECTION_COLLISION' && s.stale && await page.locator('#elevation .ghost-edge').count() > 0);
  await page.setViewportSize({ width: 1180, height: 800 }); await ui.step(2); await ui.frames(4); await ui.shot('narrow-1180');
  const overflow = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth + document.documentElement.scrollHeight - innerHeight, toolbar: document.querySelector('.toolbar').scrollWidth - document.querySelector('.toolbar').clientWidth, results: document.querySelector('.results').scrollWidth - document.querySelector('.results').clientWidth, index: document.querySelector('.index').scrollWidth - document.querySelector('.index').clientWidth }));
  check('1180 wide: no page scroll and nothing overflows', Object.values(overflow).every((v) => v <= 0), overflow);
  await page.setViewportSize({ width: 1440, height: 900 }); await ui.step(2); await ui.frames(4);

  // Timing: 60 edits, one per presented frame
  const sample = await page.evaluate(async () => {
    const studio = window.__studio, { stats } = studio, wait = () => new Promise((r) => requestAnimationFrame(r)), from = { b: stats.buildMs.length, d: stats.drawMs.length, p: stats.presentMs.length };
    for (let i = 0; i < 60; i++) {
      studio.edit((d) => { d.request.route.handles[0][2] = -1.1 - 0.4 * Math.sin(i / 5); });
      const want = from.p + i + 1; while (stats.presentMs.length < want) await wait();
    }
    const gl = document.createElement('canvas').getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
    return { buildMs: stats.buildMs.slice(from.b), drawMs: stats.drawMs.slice(from.d), presentMs: stats.presentMs.slice(from.p), renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) };
  });
  const summary = (list) => { const a = [...list].sort((x, y) => x - y), q = (f) => Number(a[Math.min(a.length - 1, Math.ceil(f * a.length) - 1)].toFixed(2)); return { samples: a.length, p50: q(0.5), p95: q(0.95), worst: q(1) }; };
  timing = { label: 'SOFTWARE-RENDERED (SwiftShader on the CPU), not representative of a GPU', edits: 60, mesh: '80 x 64', unit: 'ms',
    build: { ...summary(sample.buildMs), meaning: 'core build() including validation' }, draw: { ...summary(sample.drawMs), meaning: 'CPU time inside renderer.render(); GPU work is not included' },
    presentation: { ...summary(sample.presentMs), meaning: 'edit call to the first animation frame after the render' } };
  environment = { chrome: browser.version(), webgl: sample.renderer, cpu: cpus()[0].model, logicalCpus: cpus().length, node: process.version, viewport: '1440 x 900' };
  check('60 edits each produced one build and one presentation', sample.buildMs.length === 60 && sample.presentMs.length === 60, [sample.buildMs.length, sample.presentMs.length]);

  // Storage switched off
  const blocked = await browser.newContext({ viewport: { width: 1440, height: 900 } }), quiet = await blocked.newPage(), q = driver(quiet);
  await quiet.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }));
  watch(quiet, [server.url, 'data:', 'blob:']); await quiet.goto(server.url); await quiet.waitForFunction(() => window.__studio);
  await q.press('Presets'); await quiet.getByLabel('Preset name').fill('Temporary'); await quiet.keyboard.press('Enter');
  check('with storage blocked, presets still work until the page closes', /until this page closes/.test(await q.notice()) && await quiet.getByRole('button', { name: 'Temporary', exact: true }).count() === 1, await q.notice());
  await blocked.close();

  // Standalone file, straight from disk with the network off
  await new Promise((resolve, reject) => spawn(process.execPath, [`${root}scripts/bundle.mjs`], { stdio: 'inherit' }).on('exit', (code) => (code ? reject(new Error('bundle failed')) : resolve())));
  const offline = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true }), file = await offline.newPage(), f = driver(file), address = pathToFileURL(`${root}duct-routing-studio.html`).href;
  watch(file, [address, 'data:', 'blob:']);
  await file.goto(address); await file.waitForFunction(() => window.__studio); await f.frames(3); await f.keep('start');
  await f.step(2);
  const opened = await f.drift('start'), clears = (await f.state()).goals.every((g) => g.verdict === 'pass');
  await f.type('Target', 8); const refusal = (await f.state()).code; await f.press('Reset');
  check('standalone html works from file:// with no server and no network', opened > 0.1 && clears && refusal === 'LENGTH_BELOW_CHORD' && await f.drift('start') === 0, { opened, clears, refusal });
  await f.step(7); await file.waitForFunction(() => window.__studio.state().options, null, { timeout: 30000 });
  check('standalone html has the examples inside', (await f.state()).options.length === 3);
} catch (e) {
  failure = e.stack;
  check('the script ran to the end', false, e.message.split('\n')[0]);
} finally {
  await browser.close();
  for (const { child } of [server, second]) { child.removeAllListeners('exit'); child.kill(); }
  await rm(work, { recursive: true, force: true });
}
check('no console errors, warnings or page errors', consoleProblems.length === 0, consoleProblems);
check('no external requests', externalRequests.length === 0, externalRequests);

const failed = checks.filter((c) => !c.pass).length;
const report = {
  schema: 'duct-browser-report/1', command: 'node scripts/browser-check.mjs', date: new Date().toISOString(), environment, summary: { checks: checks.length, passed: checks.length - failed, failed }, timing,
  filteredDriverNotices: { count: driverNotices, pattern: DRIVER_NOTICE.source, why: 'Software WebGL prints this performance notice when a screenshot reads pixels back. Only this exact message is excluded.' }, failure, checks,
};
await writeFile(`${root}docs/browser-report.json`, `${JSON.stringify(report, null, 1)}\n`);
console.log(`\n${checks.length - failed} of ${checks.length} checks passed. ${driverNotices} software-GL notices set aside.`);
if (timing) console.log(`Software-rendered, ms (p50 / p95 / worst): ${['build', 'draw', 'presentation'].map((k) => `${k} ${timing[k].p50} / ${timing[k].p95} / ${timing[k].worst}`).join(', ')}`);
process.exit(failed ? 1 : 0);
