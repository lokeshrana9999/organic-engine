// Drives the real editor in headless Chrome and records what happened.
// Writes results/browser-test.json and results/screens/*.png. Chrome path: CHROME_PATH or /usr/bin/google-chrome.
import { chromium } from 'playwright-core';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const screens = join(root, 'results/screens');
await mkdir(screens, { recursive: true });
// Fingerprint of the code under test, so that an old result file can be told from a current one.
const fingerprint = {};
for (const dir of ['src/core', 'src/editor']) { const h = createHash('sha256'); for (const f of (await readdir(join(root, dir))).sort()) h.update(f).update(await readFile(join(root, dir, f))); fingerprint[dir] = h.digest('hex').slice(0, 16); }
const checks = [], consoleLines = [], outside = [], shots = [];
const check = (name, pass, detail = {}) => { checks.push({ name, pass: !!pass, ...detail }); console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ${JSON.stringify(detail)}`}`); };

const { server, url } = await startServer();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const watch = (page, allowed) => {
  // Chrome's own note that reading back a pixel stalls the pipeline comes from the timing code below, not from the editor.
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall due to ReadPixels/.test(m.text())) consoleLines.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => consoleLines.push(`exception: ${e.message}`));
  page.on('request', (r) => { if (!allowed(r.url())) outside.push(r.url()); });
};
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
watch(page, (u) => u.startsWith(url) || u.startsWith('blob:') || u.startsWith('data:'));
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = () => ev(() => __editor.settled());
const hash = async () => { await settle(); return ev(() => __editor.positionsHash()); };
const shot = async (name) => { await ev(() => { __editor.draw(); }); await page.screenshot({ path: join(screens, `${name}.png`) }); shots.push(`${name}.png`); };
const type = async (field, value) => { const box = page.locator(`[data-field="${field}"]`); await box.fill(String(value)); await box.press('Enter'); return hash(); };
const status = () => ev(() => __editor.state.attempt.status);
const tab = async (name) => { await page.click(`#tab-${name}`); await settle(); };
const press = async (key) => { await ev(() => document.activeElement?.blur()); await page.locator('body').press(key); return hash(); };

try {
  const loadStart = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__editor?.state.shown, null, { timeout: 60000 });
  const loadMs = Date.now() - loadStart;
  // There is no graphics card here: stop the draw loop and the background checks, draw only the frames that are looked at.
  await ev(() => { __editor.setAutoDraw(false); __editor.setAutoChecks(false); });
  await settle();
  const first = await hash();
  check('the default flower is solved and shown', (await status()) === 'ok', { hash: first });
  check('the screen holds the solver positions bit for bit', await ev(() => __editor.view.displayIsExact()));
  await shot('01-natural-60');

  // ---- opening ----
  const seen = {};
  for (const o of [1, 0.3, 0.1, 0.02, 0]) { seen[o] = await ev((x) => __editor.setOpening(x), o); await ev(() => __editor.app.frame()); await shot(`02-opening-${String(o * 100).padStart(3, '0')}`); }
  check('every opening gives a different pose', new Set([...Object.values(seen), first]).size === 6, seen);
  await page.fill('.opening-box', '60'); await page.press('.opening-box', 'Enter');
  check('typing 60% returns to the first pose', (await hash()) === first);
  const magnified = await page.locator('.magnified').boundingBox();
  await page.mouse.click(magnified.x + magnified.width / 2, magnified.y + 12);
  await settle();
  const half = await ev(() => __editor.state.opening);
  check('the magnified lane covers 0 to 10%', Math.abs(half - 0.05) < 0.001, { middle: half });
  await ev(() => document.activeElement.blur());
  await press('ArrowRight');
  check('arrow keys scrub', Math.abs((await ev(() => __editor.state.opening)) - half - 0.01) < 1e-6);
  await ev(() => __editor.setOpening(0.6));

  // ---- picking ----
  const point = await ev(() => { const v = __editor.view, r = v.renderer.domElement.getBoundingClientRect(); v.camera.updateMatrixWorld(); for (let y = 0.2; y < 0.8; y += 0.03) for (let x = 0.3; x < 0.7; x += 0.03) { const px = r.left + r.width * x, py = r.top + r.height * y, id = v.pick(px, py); if (id && document.elementFromPoint(px, py) === v.renderer.domElement) return { px, py, id }; } return null; });
  await page.mouse.click(point.px, point.py); await settle();
  check('clicking a petal selects it', (await ev(() => __editor.state.selected)) === point.id, { id: point.id });
  await page.locator('.map-inset [data-petal="R0P2"]').dispatchEvent('click'); await settle();
  check('clicking the plan map selects a petal', (await ev(() => __editor.state.selected)) === 'R0P2');

  // ---- every control moves the mesh, undo and reset restore it ----
  await ev(() => { __editor.app.set({ tab: 'petal' }); });
  await ev(() => __editor.select('R1P2'));
  const base = await hash();
  check('selecting does not move the mesh', base === first);
  const sweep = async (name, field, value, from = base) => {
    const h = await type(field, value), st = await status();
    const undone = await press('z');
    check(`${name} changes the mesh and undo restores it`, st === 'ok' && h !== from && undone === from, { value, status: st });
  };
  for (const [name, field, value] of [['length', 'lengthScale', 112], ['width', 'widthScale', 88], ['thickness', 'thickness', 0.3], ['tip curl', 'tipCurl', 25], ['cup', 'cup', 12], ['edge roll', 'edgeRoll', 15], ['side bias', 'sideBias', 0.3], ['azimuth shift', 'azimuthShift', 4]]) await sweep(name, field, value);
  await tab('ring');
  await page.locator('.panel [role="radio"][data-value="1"]').first().click(); await settle();
  for (const label of ['Petal size', 'Closed shape', 'Open shape']) await page.locator('.group summary', { hasText: label }).click();
  for (const [name, field, value] of [['ring radius', 'radius', 4.9], ['angular offset', 'angularOffset', 30], ['attachment angle', 'attachAngle', 24], ['ring scale', 'ringScale', 104], ['petal length of a ring', 'petal.length', 33], ['petal width of a ring', 'petal.width', 15], ['belly radius', 'closed.bellyRadius', 8.6], ['opening angle', 'open.angle', 44], ['recurve', 'open.recurve', 30]]) await sweep(name, field, value);
  await page.locator('.panel [role="radio"]', { hasText: /^Clockwise$/ }).click();
  check('overlap direction changes the mesh', (await hash()) !== base && (await status()) === 'ok', { status: await status() });
  await press('z');
  await tab('flower');
  for (const [name, field, value] of [['base radius x', 'base.radiusX', 7.6], ['base height', 'base.height', 4.6], ['clearance', 'clearance', 0.1]]) await sweep(name, field, value);
  // The lean fades out as the flower opens, so it is tested on a nearly closed bud.
  await ev(() => __editor.setOpening(0.05));
  const budPose = await hash();
  for (const [name, field, value] of [['apex lean', 'apexLean.amount', 1], ['lean direction', 'apexLean.direction', 60]]) await sweep(name, field, value, budPose);
  await ev(() => __editor.setOpening(0.6));

  // ---- slider drag is one undo step and requests are merged ----
  await tab('petal');
  const depth = await ev(() => __editor.state.history.depth), before = await ev(() => ({ ...__editor.solver.stats }));
  const slider = await page.locator('.field', { hasText: 'Length' }).first().locator('input[type="range"]').boundingBox();
  await page.mouse.move(slider.x + slider.width / 2, slider.y + slider.height / 2); await page.mouse.down();
  for (let i = 1; i <= 24; i++) { await page.mouse.move(slider.x + slider.width / 2 + i * 0.8, slider.y + slider.height / 2); await page.waitForTimeout(12); }
  await page.mouse.up(); await settle();
  const after = await ev(() => ({ ...__editor.solver.stats }));
  check('a slider drag is one undo step', (await ev(() => __editor.state.history.depth)) === depth + 1);
  check('requests are merged while dragging', after.solved - before.solved < after.requested - before.requested, { requested: after.requested - before.requested, solved: after.solved - before.solved });
  check('undo after the drag restores the mesh', (await press('z')) === base);
  const redone = await press('Shift+Z');
  check('redo applies the drag again', redone !== base); await press('z');

  // ---- reset ----
  await type('tipCurl', 20); await type('lengthScale', 108);
  await page.click('[data-action="reset-petal"]');
  check('reset petal restores the mesh', (await hash()) === base);
  await type('widthScale', 90); await page.getByRole('button', { name: 'Reset', exact: true }).click();
  check('reset everything restores the mesh', (await hash()) === base);

  // ---- schedule ----
  const bar = page.locator('.ring-bar').nth(1), box = await bar.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 8); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 - 40, box.y + 8, { steps: 4 }); await page.mouse.up();
  const moved = await hash(), start = await ev(() => __editor.state.doc.rings[1].schedule.start);
  check('dragging a ring bar changes its start and the mesh', moved !== base && start < 0.1, { start }); await press('z');
  const grip = await page.locator('.ring-bar').nth(0).locator('.grip.right').boundingBox();
  await page.mouse.move(grip.x + 4, grip.y + 8); await page.mouse.down(); await page.mouse.move(grip.x + 64, grip.y + 8, { steps: 4 }); await page.mouse.up();
  check('dragging a bar end changes its duration and the mesh', (await hash()) !== base && (await ev(() => __editor.state.doc.rings[0].schedule.duration)) > 0.75); await press('z');
  await page.locator('.ring-lanes select').first().selectOption('linear');
  check('easing changes the mesh', (await hash()) !== base); await ev(() => document.activeElement.blur());
  check('undo restores the schedule', (await press('z')) === base);

  // ---- looks and views do not touch the mesh; held camera ----
  for (const [look, name] of [['matte', 'Matte blue'], ['wire', 'Wire'], ['inspection', 'Inspection'], ['natural', 'Natural']]) { await page.locator('.group-right [role="radio"]', { hasText: name }).click(); await shot(`03-look-${look}`); }
  for (const name of ['Overhead', 'Front', 'Side', 'Top', 'Exterior']) { await page.locator('.group-left [role="radio"]', { hasText: new RegExp(`^${name}$`) }).click(); await shot(`04-view-${name.toLowerCase()}`); }
  check('looks and views leave the pose alone', (await hash()) === base && await ev(() => __editor.view.displayIsExact()));
  check('front, side and top are orthographic', await ev(() => { const r = ['front', 'side', 'top'].every((v) => { __editor.app.setView(v); return __editor.view.projection === 'orthographic'; }); __editor.app.setView('exterior'); return r; }));
  const camera = () => ev(() => __editor.view.cameraState().join());
  await page.click('[data-action="hold"]');
  const held = await camera();
  await ev(() => __editor.setOpening(0.1)); await page.locator('.group-left [role="radio"]', { hasText: 'Overhead' }).click(); await press('f');
  await page.mouse.move(400, 500); await page.mouse.down(); await page.mouse.move(520, 440, { steps: 3 }); await page.mouse.up();
  check('the held camera does not move', (await camera()) === held);
  await page.click('[data-action="hold"]');
  await page.mouse.move(400, 500); await page.mouse.down(); await page.mouse.move(520, 440, { steps: 3 }); await page.mouse.up();
  check('orbit works again after release', (await camera()) !== held);
  const orbited = await camera(); await page.mouse.move(500, 380); await page.mouse.wheel(0, -300);
  check('zoom moves the camera', (await camera()) !== orbited);
  await ev(() => { __editor.app.setView('exterior'); __editor.app.select(null); });

  // ---- inspection returns to the exact pose ----
  await ev(() => __editor.setOpening(0.03)); await ev(() => __editor.select('R1P2')); await tab('inspect');
  const inspected = await hash(), exactBefore = await ev(() => __editor.displayedHash());
  const toggle = (text) => page.locator('.toggle', { hasText: text }).click();
  await toggle('Cut the flower');
  const cut = await ev(() => { const c = __editor.view.cut; return { sections: c.sections.length, open: c.openLoops, positiveArea: c.sections.every((s) => s.area > 0), capTriangles: c.sections.reduce((n, s) => n + s.triangles.length / 3, 0) }; });
  check('the cut closes every petal it meets', cut.sections > 10 && cut.open === 0 && cut.positiveArea, cut);
  // independent area check: caps must cover exactly the area inside the cut loops
  const areas = await ev(() => __editor.view.cut.sections.map((s) => { const P = __editor.view.cut.positions; let a = 0; for (let i = 0; i < s.triangles.length; i += 3) { const [x, y, z] = [0, 1, 2].map((k) => [P[3 * s.triangles[i + k]], P[3 * s.triangles[i + k] + 1], P[3 * s.triangles[i + k] + 2]]); const u = y.map((q, k) => q - x[k]), v = z.map((q, k) => q - x[k]); a += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return Math.abs(a - s.area) / s.area; }));
  check('cut surfaces fill the section outlines', Math.max(...areas) < 1e-3, { worstRelativeError: Math.max(...areas) });
  await page.locator('.button', { hasText: 'Face the cut' }).click(); await shot('05-cut-vertical');
  const at0 = await ev(() => __editor.displayedHash());
  await page.fill('[data-field="section.offset"]', '3'); await page.press('[data-field="section.offset"]', 'Enter');
  check('moving the cut changes the section', (await ev(() => __editor.displayedHash())) !== at0);
  await page.fill('[data-field="section.azimuth"]', '30'); await page.press('[data-field="section.azimuth"]', 'Enter');
  await page.locator('.panel [role="radio"]', { hasText: 'Horizontal' }).click(); await page.locator('.button', { hasText: 'Face the cut' }).click(); await shot('06-cut-horizontal');
  await toggle('Pull petals apart'); await toggle('Cut the flower'); await ev(() => __editor.app.setView('exterior')); await shot('07-exploded');
  check('the exploded view moves the display only', (await ev(() => __editor.displayedHash())) !== exactBefore && (await hash()) === inspected);
  await toggle('Show only the selected petal'); await ev(() => __editor.app.frame()); await shot('08-isolated');
  await page.click('[data-action="leave-inspection"]'); await settle();
  check('leaving inspection returns the exact pose', (await ev(() => __editor.view.displayIsExact())) && (await ev(() => __editor.displayedHash())) === exactBefore && (await hash()) === inspected, { note: await page.locator('.exact-note').textContent() });

  // ---- diagnostics, coverage, report ----
  await ev(() => __editor.app.setView('exterior')); await ev(() => __editor.setOpening(0.35)); await ev(() => __editor.runGaps());
  for (const t of ['Tightest gaps', 'Tips', 'Margins', 'Petal names', 'Show the target']) await toggle(t);
  const drawn = await ev(() => { const v = __editor.view; return [v.gapDots, v.tips, v.leftLine, v.rightLine, v.targetDisc].every((x) => x.visible) && v.labelNodes.length === __editor.state.shown.conn.petals.length; });
  check('all diagnostics draw', drawn); await shot('09-diagnostics');
  for (const t of ['Tightest gaps', 'Tips', 'Margins', 'Petal names', 'Show the target']) await toggle(t);
  check('all diagnostics switch off', await ev(() => { const v = __editor.view; return ![v.gapDots, v.tips, v.leftLine, v.rightLine, v.targetDisc].some((x) => x.visible) && !v.labelNodes.length; }));
  await ev(() => __editor.setOpening(0)); await page.click('[data-action="coverage"]');
  await page.waitForFunction(() => __editor.state.coverage?.views, null, { timeout: 60000 });
  const coverage = await ev(() => __editor.state.coverage.views.map((v) => [v.name, v.coveredFraction]));
  check('coverage is measured from above and six oblique directions', coverage.length === 7, { coverage });
  await ev(() => { __editor.app.setView('overhead'); __editor.app.select(null); }); await shot('10-bud-overhead');
  await ev(() => { __editor.app.set({ diagnostics: { gaps: false, tips: false, margins: false, ids: false, target: false } }); __editor.app.setView('exterior'); }); await ev(() => __editor.setOpening(0.6)); await ev(() => __editor.select('R1P2')); await tab('report');
  await page.click('[data-action="curves"]'); await page.waitForFunction(() => __editor.state.curves?.state === 'done', null, { timeout: 180000 });
  check('petal measurements over the opening are charted', (await page.locator('.charts figure').count()) === 3); await shot('11-report');
  const [reportFile] = await Promise.all([page.waitForEvent('download'), page.click('[data-action="report-json"]')]);
  const report = JSON.parse(await readFile(await reportFile.path(), 'utf8'));
  check('the petal report lists every petal with asked and achieved values', report.petals.length === 21 && report.petals.every((p) => p.requested.spineLength > 0 && p.achieved.spineLength > 0));

  // ---- count change needs Rebuild ----
  await tab('ring'); await page.locator('.panel [role="radio"][data-value="0"]').first().click(); await settle();
  const conn = await ev(() => __editor.state.shown.conn.hash);
  await page.fill('#ring-count', '6'); await settle();
  check('a staged count does not change the flower', (await hash()) === base && (await ev(() => __editor.state.doc.rings[0].count)) === 5); await shot('12-staged-count');
  await page.click('[data-action="rebuild"]'); await settle();
  const rebuilt = await ev(() => ({ status: __editor.state.attempt.status, count: __editor.state.doc.rings[0].count, petals: __editor.state.shown.conn.petals.length, conn: __editor.state.shown.conn.hash }));
  check('Rebuild makes the new petals', rebuilt.count === 6 && (rebuilt.status !== 'ok' || (rebuilt.petals === 22 && rebuilt.conn !== conn)), rebuilt); await shot('13-rebuilt');
  await ev(() => document.activeElement.blur());
  check('undo of the rebuild restores the mesh', (await press('z')) === base);
  const guard = await ev(async () => { const core = await import('./src/core/index.js'); const r = core.defaultRequest(), p = core.prepare(r); r.rings[0].count = 6; return core.solve(p, { request: r }).messages[0].code; });
  check('the core refuses a count change without a rebuild', guard === 'REBUILD_REQUIRED', { code: guard });

  // ---- failure keeps the last valid mesh ----
  await ev(() => { __editor.app.set({ look: 'natural' }); __editor.app.select(null); }); await tab('petal'); await ev(() => __editor.setOpening(0.02));
  const valid = await hash(), shownBefore = await ev(() => __editor.displayedHash());
  await ev(() => { __editor.app.edit('Enlarge a ring', (d) => { d.rings[2].petal.length = 40; d.rings[2].petal.width = 24; }); }); await settle();
  await ev(() => __editor.runScan());
  const failed = await ev(() => ({ status: __editor.state.attempt.status, text: __editor.describe(), scan: __editor.state.scan.text, stop: __editor.state.scan.reached, blockers: __editor.state.blockers, ghost: __editor.view.ghost.visible }));
  check('a ring that is too large is reported as infeasible with blockers', failed.status === 'infeasible' && failed.blockers.length > 0, failed);
  check('the last valid mesh stays on screen', (await ev(() => __editor.positionsHash())) === valid && (await ev(() => __editor.displayedHash())) === shownBefore);
  check('the strip shows where closing stops', (await page.locator('.blocked-strip i').count()) > 0 && failed.stop > 0); await shot('14-infeasible');
  await ev(() => { __editor.app.undo(); __editor.app.setOpening(0.6); }); check('undo leaves the failure', (await hash()) === base && (await status()) === 'ok');
  await ev(() => __editor.select('R1P2')); await type('thickness', 4);
  check('an out-of-range value is refused, not clamped', (await status()) === 'invalid' && (await page.inputValue('[data-field="thickness"]')) === '4.00' && (await ev(() => __editor.positionsHash())) === base, { text: await ev(() => __editor.describe()) }); await shot('15-invalid');
  check('undo clears the invalid value', (await press('z')) === base);

  // ---- overlap order ----
  await tab('order');
  await page.locator('[data-meet="R0P0|R0P1"]').click(); await settle(); const swapped = await ev(() => ({ status: __editor.state.attempt.status, ex: __editor.state.doc.orderExceptions, hash: __editor.positionsHash() }));
  check('swapping two neighbours adds a local exception', swapped.ex.length === 1 && swapped.ex[0].above === 'R0P1', swapped);
  await page.locator('[data-meet="R0P1|R0P2"]').click(); await settle(); await ev(() => __editor.runOrder()); await settle();
  check('a contradictory order is flagged', (await ev(() => __editor.state.order.conflicts.length)) > 0 && (await page.locator('.conflicts .warning').count()) > 0); await shot('16-order-conflict');
  await press('z'); await press('z');

  // ---- starting pose, presets, snapshots ----
  await ev(() => { __editor.app.select(null); }); await ev(() => __editor.setOpening(0)); await page.locator('.timeline .button', { hasText: 'Save start' }).click();
  await ev(() => __editor.setOpening(1)); await ev(() => __editor.setOpening(0.4)); await page.locator('.timeline .button', { hasText: 'Return to start' }).click();
  await page.waitForFunction(() => __editor.state.startNote?.kind, null, { timeout: 60000 });
  check('return to the starting pose is bitwise exact', (await ev(() => __editor.state.startNote)).kind === 'good', await ev(() => __editor.state.startNote));
  await ev(() => __editor.select('R2P3')); await tab('petal'); await type('lengthScale', 115); await type('tipCurl', 20); await ev(() => __editor.setOpening(0.5));
  const preset = await hash();
  await page.click('[data-action="presets"]'); await page.fill('.save-row input', 'Test preset'); await page.press('.save-row input', 'Enter'); await shot('17-presets');
  const [presetFile] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: 'Download preset file' }).click()]);
  const presetText = await readFile(await presetFile.path(), 'utf8');
  await page.reload(); await page.waitForFunction(() => window.__editor?.state.shown, null, { timeout: 60000 }); await ev(() => { __editor.setAutoDraw(false); __editor.setAutoChecks(false); });
  check('a fresh page shows the default flower again', (await hash()) === first);
  await page.click('[data-action="presets"]'); await page.locator('.preset-row .menu-item', { hasText: 'Test preset' }).click(); await page.waitForFunction(() => Object.keys(__editor.state.doc.petals).length === 1); 
  check('a preset survives a reload and gives the same mesh', (await hash()) === preset);
  await ev(() => __editor.app.resetAll()); await ev(() => __editor.app.setOpening(0.2)); await ev((t) => __editor.app.loadPreset(JSON.parse(t)), presetText);
  check('a preset file gives the same mesh', (await hash()) === preset);
  await page.click('[data-action="files"]');
  const [snapFile] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: 'Snapshot of this pose' }).click()]);
  const snapshot = await readFile(await snapFile.path(), 'utf8');
  await ev(() => __editor.setOpening(0.9));
  const loaded = await ev((t) => __editor.app.loadSnapshotText(t), snapshot);
  check('a snapshot loads and the solver reproduces it bit for bit', loaded.match && loaded.hash === preset && (await hash()) === preset, loaded);
  check('a broken snapshot is refused with a reason', (await ev((t) => __editor.app.loadSnapshotText(t.replace('"version":1', '"version":9')), snapshot)) === false && /version 9/.test(await page.locator('.toast').textContent()));

  await ev(async () => { const core = await import('./src/core/index.js'); await __editor.app.loadPreset(core.twoPetalRequest()); }); await settle();
  const two = await ev(() => ({ status: __editor.state.attempt.status, petals: __editor.state.shown.conn.petals.length }));
  check('the two-petal example loads', two.status === 'ok' && two.petals === 2, two); await ev(() => __editor.app.frame()); await shot('18-two-petals');
  await press('z'); await ev(() => __editor.setOpening(0.5));
  check('undo of a load brings the earlier flower back', (await hash()) === preset);

  // ---- playback ----
  await ev(() => __editor.app.loadPreset({ ...__editor.state.saved, petals: {} })); await settle();
  await ev(() => { __editor.app.set({ range: 'last', direction: -1, speed: 0.25, loop: 'once' }); __editor.app.setOpening(0.1); }); await settle();
  await ev(() => document.activeElement?.blur()); await page.locator('body').press(' '); await page.waitForFunction(() => !__editor.state.playing && __editor.state.opening === 0, null, { timeout: 90000 }); await settle();
  check('space plays the last 10% and stops closed', (await ev(() => __editor.state.shown.opening)) === 0);
  check('playback ends on the same pose as scrubbing', (await hash()) === seen[0]);
  await ev(() => { __editor.app.set({ direction: 1 }); __editor.app.play(); }); await page.waitForTimeout(600); await ev(() => __editor.app.pause()); await settle();
  const paused = await ev(() => __editor.state.opening); await page.waitForTimeout(300);
  check('pause stops, reverse opens', paused > 0 && paused === (await ev(() => __editor.state.opening)), { paused });

  // ---- layouts ----
  await ev(() => { __editor.app.set({ range: 'full', tab: 'petal' }); __editor.app.select('R0P0'); }); await ev(() => __editor.setOpening(0.6));
  for (const [w, h] of [[1100, 700], [820, 1100]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150); await ev(() => __editor.app.setView('exterior')); await shot(`19-layout-${w}x${h}`);
    const spill = await ev(() => ({ page: document.documentElement.scrollWidth - innerWidth, panel: (() => { const b = document.querySelector('.panel-body'); return b.scrollWidth - b.clientWidth; })(), view: document.querySelector('.viewport').clientHeight }));
    check(`the layout fits ${w} x ${h}`, spill.page <= 0 && spill.panel <= 0 && spill.view > 220, spill);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const unnamed = await ev(() => [...document.querySelectorAll('button, input, select, [role="slider"], [role="button"]')].filter((n) => n.offsetParent !== null || n.ownerSVGElement).filter((n) => !(n.getAttribute('aria-label') || n.textContent.trim() || n.labels?.length || n.title)).map((n) => n.outerHTML.slice(0, 90)));
  check('every visible control has a name', unnamed.length === 0, { unnamed });

  // ---- timings ----
  await page.waitForTimeout(200); await ev(() => __editor.app.setView('exterior'));
  const timings = await ev(async () => {
    const e = __editor, frame = () => new Promise((r) => requestAnimationFrame(r)), rows = [];
    e.setAutoDraw(true); await frame(); await frame();
    for (let i = 0; i < 40; i++) {
      const t0 = performance.now();
      e.app.edit('Timing', (d) => { d.petals.R1P2 = { lengthScale: 1 + 0.002 * (i + 1) }; }, { key: 'timing' });
      await e.solver.settled(); const solved = performance.now();
      await frame(); await frame();                                     // the first frame draws, the second starts after it was handed over
      rows.push({ inputToPresented: performance.now() - t0, inputToSolved: solved - t0, draw: e.view.lastDrawMs, core: Object.fromEntries(Object.entries(e.state.attempt.timings).filter(([, v]) => typeof v === 'number')) });
    }
    e.store.endGesture(); e.setAutoDraw(false);
    const finished = []; for (let i = 0; i < 12; i++) { const t = performance.now(); e.view.draw(); e.view.finish(); finished.push(performance.now() - t); }
    const box = document.querySelector('.stage canvas');
    return { rows, finished, canvas: [box.width, box.height], vertices: e.state.shown.positions.length / 3, triangles: e.state.shown.conn.indices.length / 3 };
  });
  const stats = (list) => { const s = [...list].sort((a, b) => a - b), q = (p) => Number(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(1)); return { p50: q(0.5), p95: q(0.95), worst: q(1), count: s.length }; };
  const keys = ['generateMs', 'fitMs', 'validateMs', 'measureMs'];
  const measured = {
    note: 'Software rendering (SwiftShader) without a graphics card, so drawing times are far above those of a normal computer. Presentation is taken from the requestAnimationFrame callback after the frame that drew the result; the display itself is not observed.',
    hardware: `${cpus()[0].model}, ${cpus().length} logical processors`, browser: browser.version(), canvas: timings.canvas, vertices: timings.vertices, triangles: timings.triangles, pageLoadToFirstPoseMs: loadMs,
    inputToSolvedMs: stats(timings.rows.map((r) => r.inputToSolved)), inputToPresentedMs: stats(timings.rows.map((r) => r.inputToPresented)), drawSubmitMs: stats(timings.rows.map((r) => r.draw)), drawAndFinishMs: stats(timings.finished),
    coreMs: Object.fromEntries(keys.map((k) => [k, stats(timings.rows.map((r) => r.core[k] ?? 0))])),
  };
  console.log(JSON.stringify(measured, null, 1));

  // ---- standalone file ----
  execFileSync(process.execPath, [join(root, 'scripts/bundle-standalone.mjs')], { stdio: 'inherit' });
  const alone = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const file = pathToFileURL(join(root, 'dist/flower-bud-editor.html')).href;
  watch(alone, (u) => u === file || u.startsWith('blob:') || u.startsWith('data:'));
  await alone.context().setOffline(true); await alone.goto(file);
  await alone.waitForFunction(() => window.__editor?.state.shown, null, { timeout: 60000 });
  await alone.evaluate(() => { __editor.setAutoDraw(false); __editor.setAutoChecks(false); }); await alone.evaluate(() => __editor.settled());
  check('the standalone file opens from disk without a network and gives the same mesh', (await alone.evaluate(() => __editor.positionsHash())) === first);
  await alone.evaluate(() => { __editor.draw(); }); await alone.screenshot({ path: join(screens, '20-standalone.png') }); shots.push('20-standalone.png');

  check('the console is clean', consoleLines.length === 0, { lines: consoleLines.slice(0, 10) });
  check('no request leaves this computer', outside.length === 0, { outside });
  await writeFile(join(root, 'results/browser-test.json'), JSON.stringify({ format: 'flower-bud-browser-test', date: new Date().toISOString(), sources: fingerprint, passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, checks, timings: measured, screens: shots }, null, 2));
} catch (e) {
  check('the test ran to the end', false, { error: e.stack });
  await page.screenshot({ path: join(screens, 'error.png') }).catch(() => {});
  await writeFile(join(root, 'results/browser-test.json'), JSON.stringify({ format: 'flower-bud-browser-test', date: new Date().toISOString(), sources: fingerprint, passed: checks.filter((c) => c.pass).length, failed: checks.filter((c) => !c.pass).length, checks, console: consoleLines }, null, 2));
} finally { await browser.close(); server.close(); }
const bad = checks.filter((c) => !c.pass);
console.log(`\n${checks.length - bad.length} passed, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
