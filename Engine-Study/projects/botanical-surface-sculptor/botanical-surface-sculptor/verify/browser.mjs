// Runs the delivered editor in Chrome for Testing: served from localhost, then the single file from file://.
// Independent parts run side by side, each in a browser of its own; timing runs last and alone.
// Run: node verify/browser.mjs [--only <part, group or check>] [--jobs n] [--headed]   Writes verify/browser-report.json and verify/shots/.
import { fork, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Recorder, finish } from './lib/report.mjs';
import { compare, makeLocator, measuredHeights, scalarAt } from './lib/mesh.mjs';
import { heightOver, longest, slice } from './lib/section.mjs';
import { sub, unit } from './lib/vec.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), shots = `${root}verify/shots`, args = process.argv.slice(2), arg = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const started = performance.now(), r = new Recorder('node verify/browser.mjs'), timing = {};
mkdirSync(shots, { recursive: true });

function playwright() {
  const from = createRequire(import.meta.url);
  for (const p of ['playwright', '/opt/node22/lib/node_modules/playwright']) try { return from(p); } catch { /* next place */ }
  throw new Error('playwright is not installed: run npm ci');
}
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers')) process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';

/** Installed before the page's own scripts: notes the WebGL context and, when asked, times each drawn frame to completion. */
const probe = () => {
  const P = (window.__probe = { gl: null, on: false, draw: [], cpu: [], errors: [] });
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { const c = get.call(this, kind, ...rest); if (c && /webgl/.test(kind)) P.gl = c; return c; };
  const raf = window.requestAnimationFrame.bind(window);
  P.raf = raf;
  let calls = 0;
  for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const f = C?.prototype[k]; if (f) C.prototype[k] = function (...a) { calls++; return f.apply(this, a); }; }
  window.requestAnimationFrame = (fn) => raf((t) => {
    if (!P.on) return fn(t);
    calls = 0; const t0 = performance.now(); fn(t); const t1 = performance.now();
    if (calls && P.gl) { P.gl.readPixels(0, 0, 1, 1, P.gl.RGBA, P.gl.UNSIGNED_BYTE, new Uint8Array(4)); P.cpu.push(t1 - t0); P.draw.push(performance.now() - t0); }
  });
};
const stats = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), p = (f) => +s[Math.min(s.length - 1, Math.ceil(f * s.length) - 1)].toFixed(1); return { samples: a.length, p50: p(0.5), p95: p(0.95), worst: p(1) }; };

/** Fingerprint of what is on screen, taken from the displayed positions. */
const shown = (page) => page.evaluate(() => { const p = window.__bss.getDisplayedPositions(); if (!p) return null; const b = new Uint8Array(p.buffer, p.byteOffset, p.byteLength); let x = 0x811c9dc5; for (let i = 0; i < b.length; i++) x = Math.imul(x ^ b[i], 0x01000193); return `${p.length}:${(x >>> 0).toString(16)}`; });
/** Waits until the app reports that building and checking are done and the picture has stopped changing. */
async function settled(page, quiet = 500, limit = 30000) {
  await page.waitForTimeout(50); await page.evaluate(() => window.__bss.settled?.());
  const t0 = performance.now(); let last = await shown(page), since = performance.now();
  while (performance.now() - t0 < limit) { await page.waitForTimeout(60); const s = await shown(page); if (s !== last) { last = s; since = performance.now(); } if (last && performance.now() - since > quiet) return last; }
  return last;
}
const click = async (page, name) => { const b = page.getByRole('button', { name }).first(); if (!(await b.count())) return false; await b.click(); return true; };

async function open(browser, url, allowed) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), page = await context.newPage(), log = { console: [], errors: [], foreign: [], failed: [] };
  await page.addInitScript(probe); log.dialogs = [];
  page.on('dialog', (d) => { log.dialogs.push(d.type()); d.accept().catch(() => {}); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.console.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => log.errors.push(String(e.stack ?? e).split('\n').slice(0, 3).join(' | ')));
  context.on('request', (q) => { if (!/^(data|blob):/.test(q.url()) && !allowed(q.url())) log.foreign.push(q.url()); });
  context.on('requestfailed', (q) => log.failed.push(q.url()));
  context.on('response', (s) => { if (s.status() >= 400) log.failed.push(`${s.status()} ${s.url()}`); });
  const t0 = performance.now(); await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bss?.getDisplayedPositions?.()?.length > 0, null, { timeout: 60000 });
  log.startup = performance.now() - t0; await settled(page);
  return { page, log, context };
}
/** Chrome's own remarks about reading pixels in software come from this script's timing, not from the app. */
const own = (l) => /GPU stall due to ReadPixels/.test(l);

/** The displayed positions against a build made here in Node from the request the page reports. Also catches a single file built from an older core. */
async function compareWithCore(page, id, name, at) {
  const { state, seen } = await page.evaluate(() => ({ state: window.__bss.getState(), seen: Array.from(window.__bss.getDisplayedPositions()) }));
  const core = await import('../src/core/index.js'), m = core.build(state.request, state.fixture).mesh; let far = m && m.positions.length === seen.length ? 0 : Infinity;
  if (far === 0) for (let i = 0; i < seen.length; i++) far = Math.max(far, Math.abs(Math.fround(m.positions[i]) - seen[i]));
  r.add({ id, name, kind: 'exact', expected: 0, observed: far, tolerance: 0, units: 'mm', pass: far === 0, ...at, witness: { shown: seen.length / 3, built: m && m.positions.length / 3 } });
}

async function exercise(id, session, where, only = null) {
  const { page, log } = session; r.group = id;
  const at = { fixture: where, parameters: { viewport: '1440x900' } };
  r.equal({ id: 'webgl', name: 'the page draws with WebGL', expected: true, observed: await page.evaluate(() => !!window.__probe.gl), ...at });
  await compareWithCore(page, 'truth', 'the displayed positions are the displaced geometry that src/core builds from the same request, vertex for vertex', at);
  const start = await shown(page);
  const names = await page.$$eval('[data-control]', (n) => n.filter((x) => x.querySelector('input[type=range]') && x.offsetParent).map((x) => x.dataset.control));
  r.add({ id: 'controls', name: 'sliders are on the page', kind: 'exact', expected: '>= 6', observed: names, pass: names.length >= 6, ...at });
  for (const n of [...new Set(names)].filter((x) => !only || only.includes(x))) {
    const row = page.locator(`[data-control="${n}"]`).filter({ has: page.locator('input[type=range]') }).first(), input = row.locator('input[type=range]');
    await input.scrollIntoViewIfNeeded(); const before = await shown(page), was = await input.evaluate((e) => [e.valueAsNumber, +e.min, +e.max]);
    const box = await input.boundingBox(), f = (was[0] - was[1]) / (was[2] - was[1]), to = f > 0.5 ? f - 0.2 : f + 0.2;
    await page.mouse.click(box.x + box.width * to, box.y + box.height / 2);
    const after = await settled(page), now = await input.evaluate((e) => e.valueAsNumber), problem = await page.evaluate(() => window.__bss.getResult?.()?.status ?? null);
    r.add({ id: `slider-${n}`, name: `"${n}" changes the displayed mesh`, kind: 'exact', expected: 'other positions', observed: { changed: after !== before, from: was[0], to: now, status: problem }, pass: after !== before && now !== was[0], ...at });
    if (after === before && now === was[0]) continue;
    await click(page, /^undo/i); const back = await settled(page);
    r.equal({ id: `undo-${n}`, name: `undo after "${n}" restores the displayed mesh bit for bit`, expected: before, observed: back, ...at });
  }
  for (const n of ['widthRight', 'tipCurl']) { const i = page.locator(`[data-control="${n}"] input[type=range]`).first(); if (await i.count()) { await i.focus(); for (let k = 0; k < 3; k++) await page.keyboard.press('PageUp'); await settled(page); } }
  const edited = await shown(page);
  r.add({ id: 'edited', name: 'keyboard edits change the mesh', kind: 'exact', expected: 'not the start', observed: edited, pass: edited !== start, ...at });
  const did = await click(page, /^reset/i); if (did) { const ok = page.getByRole('dialog').getByRole('button', { name: /reset|start over|yes/i }); if (await ok.count()) await ok.first().click(); }
  r.equal({ id: 'reset', name: 'reset restores the starting mesh bit for bit', expected: start, observed: did ? await settled(page) : 'no Reset button', ...at });
}

function clean(id, log, at) {
  r.group = id;
  r.equal({ id: 'console', name: 'no console errors or warnings and no exceptions', expected: [], observed: [...log.console.filter((l) => !own(l)), ...log.errors], ...at });
  r.equal({ id: 'network', name: 'no request leaves this machine', expected: [], observed: log.foreign, ...at });
  r.equal({ id: 'loads', name: 'no failed request', expected: [], observed: log.failed, ...at });
}

async function measure(page) {
  const box = await page.locator('canvas').first().boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const orbit = async (n) => { await page.mouse.move(cx, cy); await page.mouse.down(); for (let i = 0; i < n; i++) await page.mouse.move(cx + 120 * Math.sin(i / 6), cy + 40 * Math.cos(i / 9)); await page.mouse.up(); };
  await page.evaluate(() => { const P = window.__probe; P.on = true; P.draw = []; P.cpu = []; }); await orbit(60); await page.waitForTimeout(300);
  const drawn = await page.evaluate(() => { const P = window.__probe; P.on = false; return { draw: P.draw, cpu: P.cpu }; });
  await page.evaluate(() => { const P = window.__probe; P.frames = []; P.run = true; let last; const f = (t) => { if (last !== undefined) P.frames.push(t - last); last = t; if (P.run) P.raf(f); }; P.raf(f); }); await orbit(60);
  const frames = await page.evaluate(() => { const P = window.__probe; P.run = false; return P.frames; });
  // From the input event to the frame after the displayed positions changed.
  const edits = await page.evaluate(async () => {
    const input = document.querySelector('[data-control="tipCurl"] input[type=range]') ?? document.querySelector('[data-control] input[type=range]'); if (!input) return [];
    const out = [], raf = window.__probe.raf, key = () => { const p = window.__bss.getDisplayedPositions(); let s = 0; for (let i = 0; i < p.length; i += 7) s = (s * 31 + p[i]) % 1e9; return s; };
    for (let i = 0; i < 30; i++) { const before = key(), t0 = performance.now(); input.valueAsNumber = +input.min + (+input.max - input.min) * (0.25 + 0.01 * (i % 20) + 0.003 * i); input.dispatchEvent(new Event('input', { bubbles: true })); const t = await new Promise((done) => { const f = () => { if (key() !== before) raf(() => done(performance.now() - t0)); else if (performance.now() - t0 > 5000) done(null); else raf(f); }; raf(f); }); if (t !== null) out.push(t); }
    input.dispatchEvent(new Event('change', { bubbles: true })); return out;
  });
  const gpu = await page.evaluate(() => { const g = window.__probe.gl, e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); });
  Object.assign(timing, { units: 'ms', label: /swiftshader|llvmpipe|software/i.test(gpu) ? 'software rendered, no GPU' : 'hardware rendered', renderer: gpu, viewport: '1440x900 at 1x', drawing: stats(drawn.draw), drawingScriptOnly: stats(drawn.cpu), frameIntervalWhileOrbiting: stats(frames), inputToPresentedEdit: stats(edits), note: 'drawing is the frame callback until the pixels can be read back; presentation is measured with requestAnimationFrame, not on a display' });
}

/** A short review sequence. Steps that the editor offers no control for are recorded as skipped. */
async function sequence(page) {
  r.group = 'shots';
  const set = async (n, v) => { const box = page.locator(`[data-control="${n}"] input.number`).first(); if (!(await box.count())) throw new Error(`no control "${n}"`); await box.fill(String(v)); await box.press('Enter'); };
  const width = async () => page.locator('[data-control="widthRight"] input.number').first().inputValue();
  const steps = [
    ['01-start', async () => {}],
    ['02-right-half-doubled', async () => set('widthRight', 2 * Number(await width()))],
    ['03-tip-curled', async () => set('tipCurl', 110)],
    ['04-undone', async () => { await click(page, /^undo/i); await settled(page); await click(page, /^undo/i); }],
    ['05-refused', async () => set('tipCurl', 5000)],
  ];
  const seen = {};
  for (const [name, act] of steps) try {
    await act(); seen[name] = await settled(page); await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/${name}.png` });
    r.add({ id: name, name: `screenshot ${name}`, kind: 'sampled observation', expected: 'file', observed: `verify/shots/${name}.png`, pass: true });
  } catch (e) { r.add({ id: name, name: `review step ${name}`, kind: 'exact', expected: 'done', observed: String(e).split('\n')[0], pass: false }); }
  r.equal({ id: 'undo-sequence', name: 'two undos after widening and curling give the starting mesh back', expected: seen['01-start'], observed: seen['04-undone'] });
  r.equal({ id: 'last-valid', name: 'a refused value leaves the last valid mesh on screen', expected: seen['04-undone'], observed: seen['05-refused'] });
  await click(page, /^undo/i);
  for (const look of ['wire', 'unlit', 'grazing', 'shading']) { const b = page.getByRole('radio', { name: new RegExp(look, 'i') }).or(page.getByRole('button', { name: new RegExp(look, 'i') })).first(); if (await b.count()) { await b.click({ force: true }); await page.waitForTimeout(400); await page.screenshot({ path: `${shots}/view-${look}.png` }); } else r.skip({ id: `view-${look}`, name: `no control named "${look}" was found, no picture taken` }); }
}

/** Layer controls, muting everything, saving and reopening, and the displayed mesh against a build made here in Node. */
async function layers(page) {
  r.group = 'layers'; const at = { fixture: 'http://localhost' };
  await click(page, /^reset/i); await settled(page); await page.getByRole('tab', { name: 'Layers' }).click();
  const start = await shown(page);
  const truth = (id, name) => compareWithCore(page, id, name, at);
  for (const n of ['layer.strength', 'layer.params.count', 'layer.params.angle']) {
    const input = page.locator(`[data-control="${n}"] input[type=range]`).first(); if (!(await input.count())) { r.skip({ id: n, name: `no slider "${n}" in the opened layer`, ...at }); continue; }
    await input.scrollIntoViewIfNeeded(); const before = await shown(page); await input.focus(); for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowRight'); const after = await settled(page);
    r.add({ id: n, name: `"${n}" changes the displayed mesh`, kind: 'exact', expected: 'other positions', observed: after, pass: after !== before && before === start, ...at });
    for (let k = 0; k < 3; k++) await click(page, /^undo/i); r.equal({ id: `undo-${n}`, name: `undo after "${n}" restores the mesh`, expected: start, observed: await settled(page), ...at });
  }
  let muted = 0; for (;;) { const b = page.getByRole('button', { name: /^Mute / }).first(); if (!(await b.count()) || muted > 9) break; await b.click(); await settled(page); muted++; }
  const flat = await page.evaluate(() => { const p = window.__bss.getDisplayedPositions(), b = window.__bss.getResult().mesh.basePositions; let d = p.length === b.length ? 0 : Infinity; if (!d) for (let i = 0; i < p.length; i++) d = Math.max(d, Math.abs(p[i] - Math.fround(b[i]))); return d; });
  r.equal({ id: 'all-muted', name: `muting all ${muted} layers shows the smooth base exactly`, expected: 0, observed: flat, units: 'mm', ...at });
  await page.screenshot({ path: `${shots}/06-all-patterns-off.png` });
  // Save in this browser, change, reload the page, reopen.
  await click(page, /^reset/i); await settled(page); await page.getByRole('tab', { name: 'Leaf shape' }).click();
  const box = page.locator('[data-control="tipCurl"] input.number').first(); await box.fill('77'); await box.press('Enter'); await settled(page);
  await page.locator('#save').click(); await page.locator('#save-menu input').first().fill('Check preset'); await page.locator('#save-browser').click(); await page.keyboard.press('Escape');
  await page.reload(); await page.waitForFunction(() => window.__bss?.getDisplayedPositions?.()?.length > 0, null, { timeout: 60000 }); await settled(page);
  await page.locator('#save').click(); await page.locator('[data-preset="Check preset"]').click(); await settled(page, 1000);
  r.equal({ id: 'preset', name: 'a preset saved in the browser reopens after a reload', expected: 77, observed: await page.evaluate(() => window.__bss.getState().request.form.tipCurl), units: 'deg', ...at });
  await truth('preset-truth', 'and shows the mesh its request describes');
  // The examples in the menu: comparison leaves, a junction and the two known failures.
  for (const [file, name] of [['07-sparse', /^Sparse leaf/], ['08-strong', /^Strongly veined/], ['09-rippled', /^Irregular rippled/], ['10-junction', /^Vein junction/], ['11-too-fine', /^Detail too fine/], ['12-fold', /^Relief too high/]]) {
    await page.locator('#examples').click(); await page.locator('#examples-menu').getByRole('button', { name }).click(); await settled(page, 1500); await page.waitForTimeout(500);
    const st = await page.evaluate(() => { const a = window.__bss.getAttempt(); return { status: a.status, codes: [...new Set(a.diagnostics.map((d) => d.code))], displayed: window.__bss.getState().displayed }; });
    await page.screenshot({ path: `${shots}/${file}.png` });
    const want = { '11-too-fine': ['unverified', 'UNDERSAMPLED'], '12-fold': ['infeasible', 'FOLDED'] }[file];
    r.add({ id: `example-${file}`, name: `example ${file.slice(3)} opens with the right verdict`, kind: 'exact', expected: want ?? ['valid'], observed: st, pass: want ? st.status === want[0] && st.codes.includes(want[1]) : st.status === 'valid', ...at });
  }
}

const SERVED = { fixture: 'http://localhost' };
/** The mesh on screen: displayed positions with the base, addresses and paths of the result that they belong to. */
async function onScreen(page) {
  const d = await page.evaluate(() => { const x = window.__bss.getResult(), m = x.mesh, a = (k) => Array.from(m[k]); return { positions: Array.from(window.__bss.getDisplayedPositions()), base: a('basePositions'), indices: a('indices'), addresses: a('addresses'), networks: x.networks, state: window.__bss.getState() }; });
  const h = measuredHeights(d.positions, d.base, d.indices), find = makeLocator(d.addresses, d.indices);
  return { ...d, heights: h, highest: h.reduce((a, b) => Math.max(a, b), 0), lowest: h.reduce((a, b) => Math.min(a, b), 0), heightAt: (u, v) => scalarAt(h, find(u, v, 1e-6)) };
}
/** Page coordinates of leaf addresses, by the nearest mesh vertex. */
const pixels = (page, list) => page.evaluate((q) => { const { viewport, getResult } = window.__bss, m = getResult().mesh, box = viewport.canvas.getBoundingClientRect(); return q.map(([u, v]) => { let best = 0, d = Infinity; for (let i = 0; i < m.addresses.length / 2; i++) { const e = (m.addresses[2 * i] - u) ** 2 + (0.3 * (m.addresses[2 * i + 1] - v)) ** 2; if (e < d) { d = e; best = i; } } const p = viewport.toScreen(Array.from(m.positions.slice(3 * best, 3 * best + 3))); return [box.x + p.x, box.y + p.y]; }); }, list);
const tab = (page, name) => page.getByRole('tab', { name }).click();
const reset = async (page) => { await click(page, /^reset/i); return settled(page); };
const pressed = async (page, control, on) => { const b = page.locator(`[data-control="${control}"]`).first(); if ((await b.getAttribute('aria-pressed') === 'true') !== on) await b.click(); };
const radio = (page, control, text) => page.locator(`[data-control="${control}"] label`, { hasText: text }).first().click();
const row = (page, name) => page.locator('li.layer').filter({ hasText: name }).first();
const type = async (page, control, v) => { const b = page.locator(`[data-control="${control}"] input.number`).first(); await b.scrollIntoViewIfNeeded(); await b.fill(String(v)); await b.press('Enter'); return settled(page); };
const requestOf = (page) => page.evaluate(() => window.__bss.getState().request);
const shot = (page, name) => page.screenshot({ path: `${shots}/${name}.png` });

/** Painting with the mouse: raised, recessed, on the right place and with the right height. */
async function paint(page) {
  r.group = 'paint'; await reset(page); await tab(page, 'Layers'); await pressed(page, 'landmarks', false); await pressed(page, 'all-off', true); await settled(page);
  const strokes = async () => (await requestOf(page)).layers.filter((l) => l.type === 'strokes').flatMap((l) => l.params.strokes);
  const empty = await onScreen(page), before = (await strokes()).length;
  r.within({ id: 'smooth-start', name: 'the leaf is smooth before painting', expected: 0, observed: Math.max(empty.highest, -empty.lowest), tol: 1e-4, units: 'mm', ...SERVED });
  for (const [id, mode, line] of [['raised', 'Raised', [[0.4, 0.3], [0.47, 0.38], [0.54, 0.42], [0.6, 0.42]]], ['recessed', 'Recessed', [[0.4, -0.35], [0.47, -0.4], [0.54, -0.42], [0.6, -0.4]]]]) {
    await radio(page, 'tool', 'Paint'); await settled(page);
    if (await page.locator('[data-control="brush.mode"]').count()) await radio(page, 'brush.mode', mode); else r.skip({ id: `${id}-mode`, name: 'no raised/recessed control is shown yet for the first stroke', ...SERVED });
    const p = await pixels(page, line); await page.mouse.move(...p[0]); await page.mouse.down(); for (const q of p.slice(1)) { await page.mouse.move(...q, { steps: 8 }); await page.waitForTimeout(80); } await page.mouse.up(); await settled(page);
    const all = await strokes(), s = all.at(-1), now = await onScreen(page), strength = now.state.request.layers.filter((l) => l.type === 'strokes').at(-1).strength, want = s ? Math.abs(s.height) * strength * (id === 'raised' ? 1 : -1) : NaN;
    r.add({ id: `${id}-stored`, name: 'one more stroke is stored, on the painted half and in the painted direction', kind: 'exact', expected: 'one stroke, sign and side as painted', observed: { strokes: all.length, height: s?.height, points: s?.points.length }, pass: all.length === before + (id === 'raised' ? 1 : 2) && Math.sign(s.height) === (id === 'raised' ? 1 : -1) && s.points.length > 2 && s.points.every((q) => Math.sign(q[1]) === Math.sign(line[0][1])), ...SERVED });
    if (!s) continue;
    const near = Math.max(...line.map((q) => Math.min(...s.points.map((t) => Math.hypot(t[0] - q[0], 0.25 * (t[1] - q[1]))))));
    r.within({ id: `${id}-place`, name: 'the stroke is where the pointer went', expected: 0, observed: near, tol: 0.03, units: 'address', ...SERVED });
    const [u, v] = line[2]; r.add({ id: `${id}-relief`, name: 'the displayed surface is raised or pressed in there, and nowhere the other way', kind: 'sampled observation', expected: want, observed: { extreme: id === 'raised' ? now.highest : now.lowest, onStroke: now.heightAt(u, v), otherHalf: now.heightAt(u, -v) }, tolerance: '3% at the extreme', units: 'mm', pass: Math.abs((id === 'raised' ? now.highest : now.lowest) / want - 1) < 0.03 && Math.sign(now.heightAt(u, v)) === Math.sign(want), ...SERVED });
  }
  await compareWithCore(page, 'truth', 'the painted leaf on screen is the one the core builds', SERVED); await shot(page, '13-painted');
  await click(page, /^undo/i); await settled(page); r.equal({ id: 'undo', name: 'undo takes back the last stroke', expected: before + 1, observed: (await strokes()).length, units: 'strokes', ...SERVED });
  await radio(page, 'tool', 'Turn');
}

/** Solo, mute, all off, order of a replacing layer. */
async function stack(page) {
  r.group = 'stack'; await reset(page); await tab(page, 'Layers'); await page.locator('[data-add="undulation"]').click(); await settled(page);
  const names = await page.$$eval('li.layer .layer-name span:first-of-type', (n) => n.map((x) => x.textContent)), q = await requestOf(page), wave = q.layers.at(-1), veins = q.layers.find((l) => l.type === 'veins'), core = await import('../src/core/index.js');
  const alone = async (l) => { const m = core.build({ ...q, layers: [l] }, (await onScreen(page)).state.fixture).mesh; return measuredHeights(m.positions, m.basePositions, m.indices).reduce((a, b) => Math.max(a, b), 0); };
  const both = await onScreen(page); await row(page, veins.name).locator('[data-action="solo"]').click(); await settled(page); const solo = await onScreen(page);
  r.add({ id: 'solo', name: 'solo shows that layer alone', kind: 'sampled observation', expected: await alone(veins), observed: solo.highest, tolerance: 1e-3, units: 'mm', pass: Math.abs(solo.highest - await alone(veins)) < 1e-3 && compare(solo.heights, both.heights).max > 0.05, ...SERVED, witness: names });
  await pressed(page, 'all-off', true); await settled(page); const off = await onScreen(page);
  r.within({ id: 'solo-all-off', name: 'all patterns off gives the smooth leaf although a layer is on solo', expected: 0, observed: Math.max(off.highest, -off.lowest), tol: 1e-4, units: 'mm', ...SERVED }); await shot(page, '14-solo-all-off');
  await pressed(page, 'all-off', false); await settled(page); await row(page, veins.name).locator('[data-action="mute"]').click(); await settled(page); const muted = await onScreen(page);
  r.within({ id: 'solo-muted', name: 'a muted layer on solo stays hidden', expected: 0, observed: Math.max(muted.highest, -muted.lowest), tol: 1e-4, units: 'mm', ...SERVED });
  await row(page, veins.name).locator('[data-action="mute"]').click(); await settled(page); await row(page, veins.name).locator('[data-action="solo"]').click(); await settled(page);
  // The added layer replaces what is above it; moved to the top it has nothing to replace.
  await row(page, wave.name).locator('.layer-name').click(); const fold = page.locator('details[data-fold="how"]'); if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click();
  await page.locator('[data-control="layer.blend"] select').selectOption('replace'); await settled(page); const last = await onScreen(page), crest = last.networks[veins.id]?.paths.find((p) => /L03$/.test(p.id)) ?? both.networks[veins.id].paths.find((p) => /L03$/.test(p.id)), at = crest.points[Math.floor(crest.points.length * 0.4)];
  let moves = 0; for (; moves < 9; moves++) { const up = row(page, wave.name).locator('[data-action="up"]'); if (await up.isDisabled()) break; await up.click(); await settled(page); }
  const first = await onScreen(page);
  r.equal({ id: 'reorder', name: 'the up button moves the layer to the top of the stack', expected: wave.id, observed: first.state.request.layers[0].id, ...SERVED, witness: { moves } });
  r.add({ id: 'reorder-replace', name: 'last, the replacing layer covers the vein; first, the vein stands on it', kind: 'sampled observation', expected: '> 0.2 higher at a vein crest', observed: first.heightAt(...at) - last.heightAt(...at), units: 'mm', pass: first.heightAt(...at) - last.heightAt(...at) > 0.2, ...SERVED, witness: { address: at, last: last.heightAt(...at), first: first.heightAt(...at) } });
  await compareWithCore(page, 'truth', 'the reordered leaf on screen is the one the core builds', SERVED);
}

/** One vein, chosen by clicking it on the leaf. */
async function branch(page) {
  r.group = 'branch'; await reset(page); await tab(page, 'Leaf shape'); await pressed(page, 'landmarks', false);
  const a = await onScreen(page), layer = a.state.request.layers.find((l) => l.type === 'veins'), ps = a.networks[layer.id].paths, target = ps.find((p) => /L04$/.test(p.id)), [p] = await pixels(page, [target.points[Math.floor(target.points.length * 0.45)]]);
  await page.mouse.click(...p); await page.waitForTimeout(300);
  r.equal({ id: 'select', name: 'a click on a vein opens that vein', expected: target.id, observed: await page.evaluate(() => window.__bss.getState().branchId), ...SERVED });
  if (!(await page.locator('[data-control="branch.angle"]').count())) { r.unresolved({ id: 'edit', name: 'no editor for the vein, so it was not edited', ...SERVED }); return; }
  await type(page, 'branch.angle', 58); await type(page, 'branch.height', 0.9); await shot(page, '15-one-vein');
  const b = await onScreen(page), qs = b.networks[layer.id].paths, changed = qs.filter((q) => JSON.stringify(q) !== JSON.stringify(ps.find((x) => x.id === q.id))).map((q) => q.id), at = qs.find((q) => q.id === target.id).points, mid = at[Math.floor(at.length * 0.4)], other = ps.find((q) => /R04$/.test(q.id)).points, om = other[Math.floor(other.length * 0.4)];
  r.equal({ id: 'only', name: 'only the edited vein changes, all IDs stay', expected: [ps.map((x) => x.id), [target.id]], observed: [qs.map((x) => x.id), changed], ...SERVED });
  r.add({ id: 'relief', name: 'its relief on screen grows, its twin on the other half keeps its own', kind: 'sampled observation', expected: 'edited > 0.6, twin unchanged to 0.02', observed: { edited: b.heightAt(...mid), twinBefore: a.heightAt(...om), twinAfter: b.heightAt(...om) }, units: 'mm', pass: b.heightAt(...mid) > 0.6 && Math.abs(a.heightAt(...om) - b.heightAt(...om)) < 0.02, ...SERVED });
  await tab(page, 'Layers'); await page.locator('[data-action="branch-reset"]').click(); const back = await settled(page), c = await onScreen(page);
  r.equal({ id: 'clear', name: 'undoing the hand edits brings the vein back', expected: true, observed: JSON.stringify(c.networks[layer.id].paths) === JSON.stringify(ps), ...SERVED, witness: back });
}

/** The section view against a cut made here through the displayed triangles; the base view against a leaf without layers. */
async function section(page) {
  r.group = 'section'; await reset(page); await pressed(page, 'section', true); await page.waitForTimeout(300);
  const read = async () => { const t = await page.locator('.plot-foot').innerText(), n = (x) => (x ? Number(x[1]) : NaN); return { text: t.split('\n')[0], wide: n(/([\d.]+) mm wide/.exec(t)), above: n(/([\d.]+) mm above/.exec(t)) }; };
  const seen = [];
  for (const percent of [35, 52]) {
    await type(page, 'cut.u', percent); await page.waitForTimeout(300); const got = await read(), m = await onScreen(page), find = makeLocator(m.addresses, m.indices), P = (u) => { const f = find(u, 0, 1e-6); return [0, 1, 2].map((k) => f.vertices.reduce((s, v, j) => s + f.weights[j] * m.base[3 * v + k], 0)); }, u = percent / 100, plane = { origin: P(u), normal: unit(sub(P(u + 0.004), P(u - 0.004))) };
    const line = longest(slice(m.positions, m.indices, plane)).points, flat = longest(slice(m.base, m.indices, plane)).points, above = Math.max(...heightOver(line, flat, plane.normal, [0, 0, 1]).map((q) => q.h)), wide = Math.hypot(...sub(line[0], line.at(-1)));
    seen.push(got.text);
    r.within({ id: `relief-${percent}`, name: 'the relief the section states is the one cut here from the displayed triangles', expected: above, observed: got.above, tol: 0.03, units: 'mm', ...SERVED, witness: { text: got.text } });
    r.relative({ id: `width-${percent}`, name: 'and so is its width', expected: wide, observed: got.wide, tol: 0.03, units: 'mm', ...SERVED });
  }
  r.add({ id: 'moves', name: 'the section follows its position', kind: 'exact', expected: 'two readings', observed: seen, pass: seen[0] !== seen[1], ...SERVED }); await shot(page, '16-section');
  await pressed(page, 'section', false); await reset(page); await pressed(page, 'landmarks', false); await pressed(page, 'hold', true); await tab(page, 'Layers');
  const box = await page.locator('canvas').first().boundingBox(), clip = { x: box.x + box.width / 2 - 200, y: box.y + box.height / 2 - 110, width: 400, height: 220 };
  const picture = async () => { await settled(page); await page.mouse.move(5, 5); await page.waitForTimeout(500); return (await page.screenshot({ clip })).toString('base64'); };
  const differ = (a, b) => page.evaluate(async ([x, y]) => { const px = async (s) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; }; const p = await px(x), q = await px(y); let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 12) n++; return n / (p.length / 4); }, [a, b]);
  await radio(page, 'look', 'Natural'); const pics = {};
  for (const off of [false, true]) { await pressed(page, 'all-off', off); for (const s of ['Base surface', 'True geometry']) { await radio(page, 'surface', s); pics[`${s}${off ? ' off' : ''}`] = await picture(); } }
  const same = await differ(pics['Base surface'], pics['Base surface off']), other = await differ(pics['True geometry'], pics['True geometry off']);
  r.add({ id: 'base-view', name: 'the base surface looks the same with and without patterns, true geometry does not', kind: 'sampled observation', expected: 'base < 0.5% of pixels, geometry > 3%', observed: { base: same, geometry: other }, units: 'share of pixels', pass: same < 0.005 && other > 0.03, ...SERVED });
  await radio(page, 'surface', 'True geometry'); await pressed(page, 'hold', false);
}

/** Preset, recipe and snapshot files, and the move to the heart leaf. */
async function files(page) {
  r.group = 'files'; await reset(page); await tab(page, 'Leaf shape'); await type(page, 'widthRight', 38); await type(page, 'tipCurl', 64);
  const save = async (id) => { await page.locator('#save').click(); const [d] = await Promise.all([page.waitForEvent('download'), page.locator(`#${id}`).click()]); return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') }; };
  const openFile = async (name, text) => { await page.locator('#open-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) }); await page.waitForTimeout(400); return settled(page, 900); };
  const edited = await shown(page), request = await requestOf(page), fixtureId = () => page.evaluate(() => window.__bss.getState().fixture.id), dialog = page.locator('dialog[open]');
  const preset = await save('save-preset'), recipe = await save('export-recipe'), snap = await save('export-snapshot'), obj = await save('export-obj');
  r.equal({ id: 'kinds', name: 'the files are what they say', expected: ['bss/preset@1', 'bss/recipe@1', 'bss/snapshot@1', true], observed: [JSON.parse(preset.text).schema, JSON.parse(recipe.text).schema, JSON.parse(snap.text).schema, /^v /m.test(obj.text)], ...SERVED, witness: [preset.name, recipe.name, snap.name, obj.name] });
  const stored = JSON.parse(snap.text).mesh.positions.data, screen = (await onScreen(page)).positions;
  r.equal({ id: 'snapshot-is-screen', name: 'the exported snapshot holds the displayed positions', expected: true, observed: compare(Float64Array.from(stored, Math.fround), Float64Array.from(screen)).same, ...SERVED });
  await reset(page); await openFile(preset.name, preset.text);
  r.equal({ id: 'preset', name: 'opening the preset file brings the request back', expected: JSON.stringify(request), observed: JSON.stringify(await requestOf(page)), ...SERVED });
  await compareWithCore(page, 'preset-truth', 'and its leaf', SERVED);
  await reset(page); await openFile(snap.name, snap.text); const note = await page.locator('body').innerText();
  r.equal({ id: 'snapshot', name: 'opening the snapshot gives the stored form', expected: [64, 38], observed: await page.evaluate(() => { const f = window.__bss.getState().request.form; return [f.tipCurl, f.widthRight]; }), ...SERVED, witness: /[^\n]*Opened snapshot[^\n]*/.exec(note)?.[0] });
  // From here on the leaf on screen is another one, so a damaged file that is let in would show.
  const held = await reset(page);
  for (const [id, f] of Object.entries({ 'zero positions': (q) => q.mesh.positions.data.fill(0), 'turned triangle': (q) => { const t = q.mesh.indices.data; [t[0], t[1]] = [t[1], t[0]]; } })) { const q = JSON.parse(snap.text); f(q); await openFile('damaged.json', JSON.stringify(q)); const said = await page.locator('body').innerText(), now = await shown(page); r.add({ id: `snapshot-${id.replace(' ', '-')}`, name: 'a damaged snapshot file is refused and changes nothing', kind: 'exact', expected: 'the leaf from before, and no word of an opened snapshot', observed: { unchanged: now === held, saysOpened: /Opened snapshot/.test(said) }, pass: now === held && held !== edited && !/Opened snapshot/.test(said), ...SERVED }); }
  // Recipe on its own leaf.
  await reset(page); await tab(page, 'Layers'); await pressed(page, 'all-off', true); await settled(page); await openFile(recipe.name, recipe.text);
  r.equal({ id: 'recipe', name: 'a recipe opened on its own leaf restores the layers without questions', expected: [0, JSON.stringify(request.layers)], observed: [await dialog.count(), JSON.stringify((await requestOf(page)).layers)], ...SERVED });
  // Transfer from the menu, first cancelled.
  await reset(page); const own = await shown(page), source = await page.evaluate(() => window.__bss.getState()), core = await import('../src/core/index.js');
  const ask = async () => { await page.locator('#examples').click(); await page.locator('[data-example="heart"]').click(); await dialog.waitFor(); };
  await ask(); await dialog.getByRole('button', { name: 'Cancel' }).click(); await settled(page); r.equal({ id: 'transfer-cancel', name: 'cancelling the landmark dialog changes nothing', expected: [own, source.fixture.id], observed: [await shown(page), await fixtureId()], ...SERVED });
  await ask(); const pairs = await dialog.locator('select').evaluateAll((n) => n.filter((x) => x.value).map((x) => ({ source: x.dataset.source, target: x.value }))); await shot(page, '17-match-landmarks');
  await page.locator('#transfer-go').click(); await page.waitForTimeout(500); await settled(page, 900);
  const want = core.transferRecipe(core.toRecipe(source.request, source.fixture), source.fixture, core.heartFixture(), pairs), told = (await dialog.count()) ? await dialog.innerText() : ''; await shot(page, '18-heart-notes');
  r.equal({ id: 'transfer', name: 'the heart leaf carries the layers the core transfers for these pairs', expected: ['leaf-heart', JSON.stringify(want.recipe.layers)], observed: [await fixtureId(), JSON.stringify((await requestOf(page)).layers)], ...SERVED, witness: { pairs: pairs.length } });
  r.add({ id: 'transfer-notes', name: 'areas without a match and clipped motifs are listed', kind: 'exact', expected: { areas: want.ambiguous.length, clipped: want.clipped.length }, observed: told.split('\n').slice(0, 8), pass: want.ambiguous.length > 0 && /behind the base/.test(told) && (told.match(/behind the base/g) ?? []).length === want.ambiguous.filter((a) => /behind the base/.test(a.reason)).length, ...SERVED });
  if (await dialog.count()) await dialog.getByRole('button', { name: 'Close' }).click(); await compareWithCore(page, 'transfer-truth', 'the heart leaf on screen is the one the core builds', SERVED); await shot(page, '19-heart');
  // The ovate leaf's recipe file, opened while the heart leaf is shown.
  const heart = await shown(page); await openFile(recipe.name, recipe.text);
  r.equal({ id: 'recipe-other-leaf', name: 'a recipe of another leaf asks for the landmarks before anything changes', expected: [1, heart], observed: [await page.locator('#transfer-go').count(), await shown(page)], ...SERVED });
  if (await page.locator('#transfer-go').count()) { await page.locator('#transfer-go').click(); await page.waitForTimeout(500); await settled(page, 900); if (await dialog.count()) await dialog.getByRole('button', { name: 'Close' }).click(); await compareWithCore(page, 'recipe-other-truth', 'and after matching it is built from the transferred layers', SERVED); }
}

/** Unsaved work and the browser's own store. */
async function unsaved(page, log) {
  r.group = 'unsaved'; await reset(page); await tab(page, 'Leaf shape'); await type(page, 'tipCurl', 41); log.dialogs.length = 0; await page.reload(); await page.waitForFunction(() => window.__bss?.getDisplayedPositions?.()?.length > 0, null, { timeout: 60000 }); await settled(page);
  r.equal({ id: 'reload', name: 'reloading with unsaved work asks first', expected: ['beforeunload'], observed: [...log.dialogs], ...SERVED });
}

// ---- parts ---------------------------------------------------------------------------------------------------
const single = `${root}dist/botanical-surface-sculptor.html`, local = (u) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(u).hostname);
/** Each part: the check groups it holds, whether it wants the machine to itself, and what it does in a fresh page. */
const PARTS = {
  served: { groups: ['served', 'shots'], run: async (s) => { timing.startupServed = +s.log.startup.toFixed(0); await exercise('served', s, 'http://localhost'); await sequence(s.page); } },
  layers: { groups: ['layers'], run: async (s) => layers(s.page) },
  tools: { groups: ['paint', 'stack', 'branch', 'section'], run: async (s) => { for (const f of [paint, stack, branch, section]) await guarded(f, s.page); } },
  files: { groups: ['files', 'unsaved'], run: async (s) => { await guarded(files, s.page); await guarded(unsaved, s.page, s.log); } },
  'single-file': { groups: ['single-file'], file: single, run: async (s) => { timing.startupSingleFile = +s.log.startup.toFixed(0); await exercise('single-file', s, 'dist/botanical-surface-sculptor.html over file://', ['widthLeft', 'widthRight', 'tipCurl']); await shot(s.page, 'single-file'); } },
  timing: { groups: ['timing'], alone: true, run: async (s) => { await measure(s.page); r.group = 'timing'; r.add({ id: 'measured', name: 'drawing and presentation were timed', kind: 'sampled observation', expected: 'samples of each', observed: { drawing: timing.drawing?.samples, frames: timing.frameIntervalWhileOrbiting?.samples, edits: timing.inputToPresentedEdit?.samples }, pass: !!(timing.drawing && timing.frameIntervalWhileOrbiting && timing.inputToPresentedEdit), ...SERVED }); } },
};
/** A step that cannot be finished is a failure of its own and does not stop the ones after it. */
async function guarded(f, page, ...rest) {
  try { await f(page, ...rest); } catch (e) { r.add({ id: 'threw', name: `"${f.name}" ran to its end`, kind: 'exact', expected: 'no exception', observed: String(e).split('\n').slice(0, 4).join(' | '), pass: false, witness: String(e.stack).split('\n').filter((l) => /browser\.mjs/.test(l)).slice(0, 2).map((l) => l.trim()) }); await page.keyboard.press('Escape').catch(() => {}); await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close())).catch(() => {}); }
}

async function runPart(name, url) {
  const part = PARTS[name]; let browser;
  try {
    if (part.file && !existsSync(part.file)) { r.group = name; r.unresolved({ id: 'missing', name: 'dist/botanical-surface-sculptor.html has not been built (npm run bundle)' }); return; }
    const { chromium } = playwright(), address = part.file ? pathToFileURL(part.file).href : url;
    browser = await chromium.launch({ channel: 'chromium', headless: !args.includes('--headed'), args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
    timing.browser = `Chrome for Testing ${browser.version()}`;
    const s = await open(browser, address, part.file ? (u) => u.split(/[?#]/)[0] === address : local);
    await part.run(s); clean(name, s.log, { fixture: part.file ? 'file://' : 'http://localhost' });
  } catch (e) { r.group = name; r.add({ id: 'threw', name: 'this part of the browser check ran to its end', kind: 'exact', expected: 'no exception', observed: String(e).split('\n').slice(0, 4).join(' | '), pass: false }); } finally { await browser?.close(); }
}

if (process.send && process.env.BSS_PART) {
  await runPart(process.env.BSS_PART, process.env.BSS_URL);
  process.send({ checks: r.checks, timing }, () => process.exit(0));
} else {
  const only = arg('--only'), names = Object.keys(PARTS).filter((n) => !only || n === only || PARTS[n].groups.some((g) => only === g || only.startsWith(`${g}/`)) || only.startsWith(`${n}/`));
  if (!names.length) { console.error(`Nothing is called "${only}". Parts: ${Object.entries(PARTS).map(([n, p]) => `${n} (${p.groups.join(', ')})`).join('; ')}`); process.exit(2); }
  const server = spawn(process.execPath, [`${root}scripts/serve.mjs`, '--port', '5391'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise((ok, no) => { let s = ''; server.stdout.on('data', (d) => { s += d; const m = /http:\/\/\S+/.exec(s); if (m) ok(m[0]); }); server.on('exit', (c) => no(new Error(`server ended with ${c}`))); setTimeout(() => no(new Error('server did not start')), 15000); });
  const found = {}, one = (name) => new Promise((done) => {
    const t = performance.now(), child = fork(fileURLToPath(import.meta.url), args, { env: { ...process.env, BSS_PART: name, BSS_URL: url } }); let got = null;
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => { if (!got) { const x = new Recorder('node verify/browser.mjs'); x.group = name; x.add({ id: 'crashed', name: 'the part reported its checks', kind: 'exact', expected: 'a report', observed: `exit ${code}`, pass: false }); got = { checks: x.checks, timing: {} }; } found[name] = got.checks; Object.assign(timing, got.timing); process.stderr.write(`  ${name} ${((performance.now() - t) / 1000).toFixed(1)} s, ${got.checks.filter((c) => c.pass === false).length} failed\n`); done(); });
  });
  const queue = names.filter((n) => !PARTS[n].alone); await Promise.all(Array.from({ length: Math.min(+(arg('--jobs') ?? 3), queue.length) }, async () => { while (queue.length) await one(queue.shift()); }));
  for (const n of names.filter((x) => PARTS[x].alone)) await one(n);
  server.kill();
  const all = names.flatMap((n) => found[n]), checks = only && !PARTS[only] ? all.filter((c) => c.id.startsWith(only) || /\/(threw|crashed)$/.test(c.id)) : all;
  console.log(JSON.stringify(timing, null, 1));
  process.exitCode = finish(checks, { file: only ? null : `${root}verify/browser-report.json`, title: 'Browser check', seconds: (performance.now() - started) / 1000, extra: { timing } });
}
