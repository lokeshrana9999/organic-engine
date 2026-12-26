#!/usr/bin/env node
// Runs the real editor in Chrome and checks that it does what it shows.
//   node tools/browser-check.mjs [--shots-only] [--edits 60]
// Writes verify/out/browser.json and docs/screenshots/*.png. CHROME can point
// at another Chrome or Chromium binary.
import { chromium } from 'playwright-core';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { serve } from './serve.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url))), at = (p) => resolve(root, p), arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const shotsOnly = process.argv.includes('--shots-only'), editCount = Number(arg('--edits', 60)), checks = [], consoleLines = [], driverLines = [], network = [];
const check = (name, pass, detail = {}) => { checks.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'pass' : 'FAIL'}  ${name}${pass ? '' : `  ${JSON.stringify(detail)}`}`); };
await mkdir(at('verify/out'), { recursive: true }); await mkdir(at('docs/screenshots'), { recursive: true });

const server = await serve({ port: 0 }), origin = `http://127.0.0.1:${server.port}`;
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
function watch(page, label, allowed) {
  page.on('console', (m) => { if (!['error', 'warning'].includes(m.type())) return; const line = `${label}: [${m.type()}] ${m.text()}`; (/GL Driver Message/.test(m.text()) ? driverLines : consoleLines).push(line); });
  page.on('pageerror', (e) => consoleLines.push(`${label}: [exception] ${e.message}`)); page.on('requestfailed', (r) => consoleLines.push(`${label}: [request failed] ${r.url()}`));
  page.on('request', (r) => { if (!r.url().startsWith(allowed) && !/^(data|blob):/.test(r.url())) network.push(`${label}: ${r.url()}`); });
}
async function open(size, url = `${origin}/`, label = 'app') {
  const page = await browser.newPage({ viewport: size }); watch(page, label, url.startsWith('file:') ? 'file:' : origin); await page.goto(url); await page.waitForSelector('html[data-ready]', { timeout: 60000 });
  await page.evaluate(() => { window.S = window.__studio; window.rest = (ms) => new Promise((r) => setTimeout(r, ms)); return S.presented(); }); return page;
}
const page = await open({ width: 1280, height: 720 }), run = (f, a) => page.evaluate(f, a), shot = async (name, p = page, opts = {}) => { await p.evaluate(() => S.renderOnce()); await p.screenshot({ path: at(`docs/screenshots/${name}.png`), ...opts }); };
let speed = null, info = null;

if (!shotsOnly) {
  const start = await run(() => ({ digest: S.displayDigest(), core: S.current.status }));
  info = await run(() => ({ ...S.renderer, userAgent: navigator.userAgent }));
  check('page fits 1280 x 720 without scrolling', await run(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));

  // Every slider and switch, through the real DOM inputs.
  const moved = await run(async () => {
    const out = [], base = S.displayDigest(), baseBranch = S.displayDigest('branch');
    const nudge = { 'request.controls.rootBend': 25, 'request.controls.middleBend': -40, 'request.controls.tipBend': 60, 'request.controls.roll': 30, 'request.controls.curlLeft': 40, 'request.controls.curlRight': 40, 'request.controls.cup': 30, 'request.controls.looseTip': 50, 'request.route.wrap': 150, 'fixture.branch.radius': 12, 'fixture.branch.center.0': 70, 'fixture.branch.center.1': -20, 'fixture.branch.center.2': 6, 'fixture.branch.yaw': 12, 'fixture.branch.tilt': 8, 'fixture.branch.roll': 20, 'request.base.yaw': 6, 'request.base.pitch': 8, 'request.base.roll': 6, 'fixture.blade.length': 180, 'fixture.blade.maxWidth': 20, 'fixture.blade.thickness': 1, 'fixture.branch.oval': 0.8, 'fixture.branch.ovalAngle': 30, 'fixture.branch.taper': 0.03, 'fixture.branch.bend': 0.004 };
    for (const path of S.controls) {
      // The tip length acts through the tip bend, and roll angles show on an oval branch only.
      if (path.endsWith('looseTip')) await S.setControl('tipBend', 60); if (path.endsWith('ovalAngle') || path.endsWith('branch.roll')) await S.setControl('fixture.branch.oval', 0.7); if (path.endsWith('branch.roll')) await S.setControl('fixture.branch.ovalAngle', 25);
      const leaf = S.displayDigest(), branch = S.displayDigest('branch'), range = document.getElementById(`c-${path.replaceAll('.', '-')}-range`);
      range.value = nudge[path]; range.dispatchEvent(new Event('input', { bubbles: true })); await S.presented(); range.dispatchEvent(new Event('change', { bubbles: true })); await S.presented();
      const got = path.split('.').reduce((o, k) => o?.[k], S.current); out.push({ path, value: got, status: S.current.status, leafMoved: S.displayDigest() !== leaf, branchMoved: S.displayDigest('branch') !== branch });
      await S.reset(); if (S.displayDigest() !== base || S.displayDigest('branch') !== baseBranch) out.at(-1).resetFailed = true;
    }
    return out;
  });
  // Sliding a round branch along its own axis, or bending it away from the contact, rightly leaves the leaf alone.
  const branchOnly = moved.filter((m) => !m.leafMoved && m.branchMoved).map((m) => m.path);
  check('every slider changes the displayed mesh', moved.every((m) => (m.leafMoved || m.branchMoved) && m.status === 'ok') && branchOnly.every((p) => ['fixture.branch.center.2', 'fixture.branch.bend'].includes(p)), { sliders: moved.length, movedLeaf: moved.filter((m) => m.leafMoved).length, movedBranchOnly: branchOnly, stuck: moved.filter((m) => !(m.leafMoved || m.branchMoved) || m.status !== 'ok') });
  check('reset restores the exact display buffer after each slider', moved.every((m) => !m.resetFailed), { digest: start.digest, failed: moved.filter((m) => m.resetFailed) });

  const field = page.locator('#c-request-controls-middleBend'); await field.fill('-35.5'); await field.press('Enter'); await run(() => S.presented());
  check('typing in a number field edits the pose', await run((d) => S.current.request.controls.middleBend === -35.5 && S.displayDigest() !== d, start.digest)); const typed = await run(() => S.displayDigest());
  await field.press('Control+z'); await run(() => S.presented()); const undone = await run(() => S.displayDigest()); await page.keyboard.press('Control+Shift+Z'); await run(() => S.presented());
  check('undo and redo by keyboard restore exact buffers', undone === start.digest && (await run(() => S.displayDigest())) === typed, { undone, typed });
  await run(() => { document.activeElement.blur(); return S.reset(); });

  const toggles = await run(async () => { const o = {}, d = S.displayDigest(); for (const [k, find] of Object.entries({ direction: '#sect-route [data-value="front"]', mirror: '[aria-label="Mirror setup"]', lock: '#sect-base input[type=checkbox]' })) { if (k === 'mirror') await S.setControl('curlLeft', 45); const a = S.displayDigest(); document.querySelector(find).click(); await S.presented(); o[k] = S.displayDigest() !== a; if (k === 'lock') { o.lock = S.current.request.base.lockDirection === false; } await S.reset(); } o.back = S.displayDigest() === d; return o; });
  check('direction, mirror and base lock act, and reset undoes them', Object.values(toggles).every(Boolean), toggles);

  // Too long a wrap: the last valid pose stays, the request is a ghost, the fix works.
  const fail = await run(async () => { await S.loadPreset('half-turn'); await S.setControl('fixture.branch.radius', 20); const ok = S.current.status, leaf = S.displayDigest(), tip = [...S.valid.tip.position]; await S.setControl('wrap', 270); await rest(400); return { ok, now: S.current.status, code: S.current.issues[0]?.code, shortage: S.current.budget?.shortage, kept: S.displayDigest() === leaf, tipKept: tip.every((v, i) => v === S.valid.tip.position[i]), ghost: S.stage.ghost.group.visible && S.displayDigest('ghost') !== leaf, title: document.querySelector('#status h2').textContent, fixes: [...document.querySelectorAll('.fixes button')].map((b) => b.textContent) }; });
  check('an impossible request keeps the last valid leaf and draws a ghost', fail.ok === 'ok' && fail.now === 'infeasible' && fail.kept && fail.tipKept && fail.ghost, fail);
  const fixed = await run(async () => { document.querySelector('.fixes button.primary').click(); await S.presented(); return { status: S.current.status, wrap: S.current.request.route.wrap, ghost: S.stage.ghost.group.visible }; });
  check('the offered fix gives a valid pose', fixed.status === 'ok' && !fixed.ghost, fixed);
  const range = await run(async () => { await S.reset(); const d = S.displayDigest(); await S.setControl('fixture.branch.radius', 42); await rest(200); return { status: S.current.status, value: S.current.fixture.branch.radius, code: S.current.issues[0].code, kept: S.displayDigest() === d, invalid: document.querySelector('#c-fixture-branch-radius').getAttribute('aria-invalid') }; });
  check('an out-of-range number is reported, not clamped', range.status === 'infeasible' && range.value === 42 && range.kept && range.invalid === 'true', range);

  // Free and follow.
  const modes = await run(async () => {
    await S.loadPreset('default'); const a = S.displayDigest(); await S.setMode('free'); const same = S.displayDigest() === a, note = document.querySelector('.note').textContent; await S.setControl('middleBend', 40); const free = [...S.current.tip.position], path = [], step = []; let last = null;
    const watch = () => { const p = S.stage.solid.tip.position; if (last) step.push(Math.hypot(...p.map((v, i) => v - last[i]))); last = p; path.push(p); }; S.stage.addEventListener('drawn', watch); last = free; const t0 = performance.now(); S.setMode('follow'); while (S.ui.anim) await S.presented(); await S.presented(); S.stage.removeEventListener('drawn', watch);
    const end = S.current.tip.position; return { same, note, moved: Math.hypot(...end.map((v, i) => v - free[i])), frames: path.length, ms: performance.now() - t0, largestStep: Math.max(...step), said: document.querySelector('.note').textContent, arrived: S.stage.solid === S.current };
  });
  check('switching to free posing moves nothing', modes.same, { note: modes.note });
  check('switching to follow animates and reports the distance', modes.arrived && modes.frames > 2 && modes.largestStep < modes.moved && /moved/.test(modes.said), modes);
  await page.emulateMedia({ reducedMotion: 'reduce' }); check('reduced motion skips the animation', await run(async () => { await S.setMode('free'); await S.setControl('tipBend', -40); S.setMode('follow'); const direct = !S.ui.anim; await S.presented(); return direct && S.current.request.mode === 'follow'; })); await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pass = await run(async () => { await S.loadPreset('hanging'); await S.setControl('fixture.branch.center.0', 140); await rest(900); return { end: S.current.status, state: S.ui.lastMove?.state, note: document.querySelector('.note').textContent, ms: S.stats.raw.lastCheck.ms }; });
  check('a branch dragged through the leaf between two good poses is reported', pass.end === 'ok' && pass.state === 'conflict', pass);

  const touch = await run(async () => { await S.loadPreset('default'); await S.setMode('free'); await S.setControl('tipBend', -30); await rest(1500); return { end: S.current.status, state: S.ui.lastMove?.state, title: document.querySelector('.note b')?.textContent, bar: document.querySelectorAll('.note .track .unresolved').length, ms: S.stats.raw.lastCheck.ms }; });
  check('a move too close to prove is marked unresolved, not a conflict', touch.end === 'ok' && touch.state === 'unresolved' && touch.bar > 0, touch);
  const stuck = await run(async () => { await S.loadPreset('hanging'); const d = S.displayDigest(); await S.setMode('follow'); while (S.ui.anim) await S.presented(); const failed = S.current.status; await S.setControl('wrap', 270); const bad = S.current.status; await S.setMode('free'); return { failed, bad, mode: S.current.request.mode, status: S.current.status, d }; });
  check('free posing can be reached from a request that failed', stuck.mode === 'free' && stuck.status === 'ok', stuck);

  // Guide and gizmo.
  const guide = await run(async () => { await S.loadPreset('default'); const d = S.displayDigest(), near = S.aimGuide([70, -70, 0]); await S.presented(); const moved = S.displayDigest() !== d, wrap = S.current.request.route.wrap, d2 = S.displayDigest(), far = S.aimGuide([60, -14, 0]); await S.presented(); return { near, wrap, moved, far, kept: S.displayDigest() === d2 }; });
  check('the exit guide sets the wrap; an unreachable guide keeps the pose', guide.near.status === 'ok' && guide.moved && guide.far.lost && guide.kept, guide);
  await run(() => S.loadPreset('default')); const box = await page.locator('.guide').boundingBox(), before = await run(() => S.current.request.route.wrap); await page.mouse.move(box.x + 13, box.y + 13); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 5, { steps: 4 }); await run(() => S.presented()); await page.mouse.up(); await run(() => S.presented());
  const after = await run(() => ({ wrap: S.current.request.route.wrap, undoSteps: S.session.canUndo })); check('dragging the guide with the mouse changes the wrap', Math.abs(after.wrap - before) > 1, { before, after: after.wrap });
  const giz = await run(async () => { await S.loadPreset('default'); document.querySelector('[data-id="move"]').click(); await S.presented(); const g = S.stage; g.gizmo.dispatchEvent({ type: 'dragging-changed', value: true }); g.gizmo.dragging = true; const from = S.displayDigest('branch'); g.proxy.position.x += 6; g.gizmo.dispatchEvent({ type: 'objectChange' }); await S.presented(); g.gizmo.dragging = false; g.gizmo.dispatchEvent({ type: 'dragging-changed', value: false }); await S.presented(); const x = S.current.fixture.branch.center[0]; document.querySelector('[data-id="move"]').click(); return { x, moved: S.displayDigest('branch') !== from }; });
  check('the branch gizmo edits the branch', giz.x === 66 && giz.moved, giz);

  // Presets, files.
  await run(() => S.loadPreset('transfer')); await run(() => S.setControl('cup', 20)); const mine = await run(() => S.displayDigest());
  await page.click('#preset-button'); await page.fill('#preset-menu form input', 'My oval pose'); await page.press('#preset-menu form input', 'Enter'); await page.keyboard.press('Escape');
  await page.reload(); await page.waitForSelector('html[data-ready]'); await run(() => { window.S = window.__studio; window.rest = (ms) => new Promise((r) => setTimeout(r, ms)); return S.presented(); });
  await page.click('#preset-button'); await page.locator('#preset-menu .saved .entry').first().click(); await run(() => S.presented()); const again = await run(() => S.displayDigest()); check('a saved preset survives a page reload with the same shape', again === mine, { mine, again });
  await page.click('#preset-button'); await page.locator('#preset-menu .saved [aria-label^="Delete"]').first().click(); check('a saved preset can be deleted', (await page.locator('#preset-menu .saved').count()) === 0); await page.keyboard.press('Escape');
  const io = await run(async () => {
    const d = S.displayDigest(), snap = S.exportText('snapshot'), preset = S.exportText('preset'), obj = S.exportText('obj'), o = {}; const parsed = JSON.parse(snap); o.contact = parsed.contact.route.length; o.vertices = parsed.mesh.positions.data.length / 3; o.objVertices = (obj.match(/^v /gm) || []).length;
    await S.loadPreset('default'); o.snapshotSays = S.importText(snap, 'pose.json'); await S.presented(); o.snapshot = S.displayDigest() === d; await S.loadPreset('default'); S.importText(preset, 'preset.json'); await S.presented(); o.preset = S.displayDigest() === d;
    S.sequence.clear(); await S.loadPreset('default'); S.sequence.add(S.current, 'A'); await S.setControl('wrap', 180); S.sequence.add(S.current, 'B'); await S.setControl('wrap', 270); S.sequence.add(S.current, 'C, crosses'); const text = S.exportText('sequence'); S.sequence.clear(); o.sequenceSays = S.importText(text, 'sequence.json'); await S.presented(); o.steps = S.sequence.length; const atA = S.displayDigest();
    const r = document.querySelector('#sequence input'); r.value = 0.5; r.dispatchEvent(new Event('input')); await S.presented(); o.scrubMoves = S.displayDigest() !== atA; o.between = document.querySelector('#status h2').textContent; o.errors = [];
    const keep = JSON.stringify(S.current.request); for (const [n, t] of [['broken.json', '{"a":'], ['other.json', '{"format":"x"}'], ['old.json', snap.replace('"version":1', '"version":9')], ['bad.json', (() => { const q = JSON.parse(snap); q.mesh.positions.data[3] = null; return JSON.stringify(q); })()]]) try { S.importText(t, n); o.errors.push(`${n}: accepted`); } catch (e) { o.errors.push(e.message); } o.kept = JSON.stringify(S.current.request) === keep; return o;
  });
  check('exported leaf, preset and sequence load back to the same shape', io.snapshot && io.preset && io.steps === 3 && /Every step/.test(io.sequenceSays) && io.vertices === io.objVertices, io);
  check('bad files are refused with a reason and change nothing', io.errors.length === 4 && !io.errors.some((e) => /accepted/.test(e)) && io.kept, { errors: io.errors });
  check('scrubbing the sequence shows in-between shapes', io.scrubMoves && /Between/.test(io.between), io.between);
  const bad = page.locator('#file'); await bad.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"a":') }); await page.waitForTimeout(150); check('the file dialog path shows the error in the panel', /not valid JSON/.test(await page.locator('.note').textContent()));

  // Section, camera, insets, looks.
  const cuts = await run(async () => { await S.loadPreset('default'); const o = {}; for (const kind of ['leaf', 'branch', 'vertical']) { await S.setSection({ kind }); o[kind] = S.section; } const r = document.querySelector('#section-pane input[type=range]'), a = JSON.stringify(S.stage.sectionResult.plane); r.value = +r.value + 6; r.dispatchEvent(new Event('input')); await S.presented(); o.moves = JSON.stringify(S.stage.sectionResult.plane) !== a; await S.setSection(null); return o; });
  check('sections cut real triangles into closed loops with 0.6 mm thickness', ['leaf', 'branch', 'vertical'].every((k) => cuts[k].leafSegments > 0 && cuts[k].branchSegments > 0 && cuts[k].leafLoops > 0 && cuts[k].open === 0) && Math.abs(cuts.leaf.measured.t - 0.6) < 0.01 && cuts.moves, cuts);
  const hold = await run(async () => { await S.setView('top'); S.stage.hold = true; const a = JSON.stringify(S.camera); await S.loadPreset('hanging'); await S.reset(); await S.setControl('tipBend', 20); await S.undo(); const kept = JSON.stringify(S.camera) === a; S.stage.hold = false; await S.loadPreset('default'); return { kept, movesWhenOff: JSON.stringify(S.camera) !== a }; });
  check('hold camera keeps the camera through loads, resets, edits and undo', hold.kept && hold.movesWhenOff, hold);
  const cams = await run(async () => { const o = new Set(); for (const v of ['home', 'front', 'side', 'top', 'axis']) { await S.setView(v); o.add(JSON.stringify(S.camera.position.map((x) => +x.toFixed(2)))); } document.querySelector('[data-id="orthographic"]').click(); await S.presented(); const ortho = S.camera.projection; document.querySelector('[data-id="perspective"]').click(); await S.setView('home'); return { views: o.size, ortho }; });
  check('view presets and projection switch work', cams.views >= 4 && cams.ortho === 'orthographic', cams); // front and along branch agree while the branch axis is z
  const orbitFrom = await run(() => JSON.stringify(S.camera.position)); await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(720, 430, { steps: 3 }); await page.mouse.up(); const orbitTo = await run(() => JSON.stringify(S.camera.position)); await page.mouse.wheel(0, 240); await page.waitForTimeout(80); check('mouse orbit and zoom move the camera', orbitFrom !== orbitTo && orbitTo !== (await run(() => JSON.stringify(S.camera.position))));
  const pixels = await run(async () => { // read back each inset right after drawing it
    const gl = S.stage.renderer.getContext(), root = document.querySelector('#stage').getBoundingClientRect(), o = {}, read = (id) => { const b = document.querySelector(id).getBoundingClientRect(), w = Math.floor(b.width) - 2, h = Math.floor(b.height) - 2, px = new Uint8Array(4 * w * h); gl.readPixels(Math.ceil(b.left - root.left) + 1, Math.ceil(root.bottom - b.bottom) + 1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let on = 0, blue = 0, hash = 7; for (let i = 0; i < px.length; i += 4) { if (px[i + 3] > 40) on++; if (px[i + 2] > px[i] + 25 && px[i + 3] > 40) blue++; hash = Math.imul(hash ^ px[i] ^ (px[i + 3] << 8), 16777619); } return { covered: on / (w * h), blue, hash }; };
    await S.loadPreset('default'); const get = () => { S.stage.draw(); return { side: read('#view-side'), axis: read('#view-axis') }; }; const a = get(); await S.setControl('fixture.branch.yaw', 20); const b = get(); o.default = a; o.turned = b; await S.reset(); return o;
  });
  check('both inset views show the branch and the leaf, and follow a turned branch', ['side', 'axis'].every((k) => pixels.default[k].covered > 0.02 && pixels.default[k].blue > 20 && pixels.default[k].hash !== pixels.turned[k].hash), pixels);

  // Hover sync, region cue, trace.
  const ruler = await page.locator('#ruler').boundingBox(); await page.mouse.move(ruler.x + 14 + 200, ruler.y + 60); await run(() => S.presented()); const link = await run(() => ({ s: S.ui.hover, tag: !document.querySelector('#labels > .tag').hidden }));
  await page.mouse.move(5, 5); const back = await run(async () => { const r = document.querySelector('#stage').getBoundingClientRect(), p = S.stage.project(S.current.spine.frames[Math.round(78 * S.current.mesh.stations / S.current.fixture.blade.length)].P); return { x: r.left + p.x, y: r.top + p.y }; }); await page.mouse.move(back.x, back.y); await page.waitForTimeout(200); const s3 = await run(() => S.ui.hover); check('hovering the ruler marks the leaf, and hovering the leaf marks the ruler', link.s > 5 && link.tag && Math.abs(s3 - 78) < 4 && (await page.locator('#ruler .tip').count()) === 1, { link, s3 }); await page.mouse.move(5, 5);
  await page.hover('.row[data-path="request.controls.curlLeft"]'); check('hovering a slider shows its region on the ruler', (await page.locator('#ruler g[data-k=region] path').count()) === 1); await page.mouse.move(5, 5);
  check('scrubbing traces the tip and the trace can be cleared', await run(async () => { await S.loadPreset('default'); for (const v of [120, 130, 140, 150]) await S.drag('wrap', v); await S.drop(); const n = S.stage.lines.trace.count; [...document.querySelectorAll('#tools-bottom .btn')].find((b) => /Clear/.test(b.textContent)).click(); await S.presented(); return n === 3 && S.stage.lines.trace.count === 0; }));

  // Buffers are reused, and the time per edit is recorded.
  speed = await run(async (n) => { await S.loadPreset('default'); const alloc = S.allocations.leaf; S.stats.clear(); for (let i = 0; i < n; i++) { const t = i / (n - 1); await S.drag('wrap', 60 + 130 * (0.5 - 0.5 * Math.cos(4 * Math.PI * t))); } await S.drop(); return { ...S.stats.summary(), leafBufferAllocations: S.allocations.leaf - alloc, displayVertices: S.stage.leaf.geometry.attributes.position.count, coreVertices: S.current.mesh.positions.length / 3, coreTriangles: S.current.mesh.indices.length / 3 }; }, editCount);
  check('a drag rewrites the same buffers', speed.leafBufferAllocations === 0, { allocations: speed.leafBufferAllocations }); console.log(`      ${speed.label}: ${['generation', 'validation', 'drawSubmit', 'inputToPresented'].map((k) => `${k} p50 ${speed[k].p50.toFixed(1)} p95 ${speed[k].p95.toFixed(1)} worst ${speed[k].worst.toFixed(1)}`).join('; ')}`);
}

// Screenshots, all at the default or preset camera.
await page.mouse.move(5, 5); await run(async () => { document.activeElement?.blur(); if (S.sequence.length) S.sequence.clear(); S.stage.hold = false; await S.setMode('follow'); await S.loadPreset('default'); }); if (!shotsOnly) { await page.reload(); await page.waitForSelector('html[data-ready]'); await run(() => { window.S = window.__studio; window.rest = (ms) => new Promise((r) => setTimeout(r, ms)); return S.presented(); }); }
await shot('default'); for (const [name, id] of [['strip', 'strip'], ['wrap-180', 'half-turn'], ['shortage', 'too-short'], ['conflict', 'edge-clip'], ['transfer', 'transfer']]) { await run((p) => S.loadPreset(p), id); await shot(name); }
await run(async () => { await S.loadPreset('hanging'); await S.setControl('fixture.branch.center.0', 140); await rest(900); }); await shot('pass-through'); await run(async () => { await S.loadPreset('default'); await S.setLook('wire'); }); await shot('wire'); await run(async () => { await S.setLook('matte'); await S.setSection({ kind: 'branch' }); }); await shot('section'); await run(async () => { await S.setSection(null); await S.show({ diagnostics: true }); }); await shot('diagnostics');
const large = await open({ width: 1920, height: 1080 }, undefined, '1920'); await shot('default-1920', large); check('page fits 1920 x 1080 without scrolling', await large.evaluate(() => document.documentElement.scrollHeight <= innerHeight)); await large.close();
const phone = await open({ width: 390, height: 844 }, undefined, 'phone'); check('phone width has no sideways scroll and stacks the view first', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#stage').getBoundingClientRect().top < document.querySelector('#panel').getBoundingClientRect().top)); await shot('phone', phone, { fullPage: true }); await phone.close();

if (!shotsOnly) { // the one-file build, opened from disk
  execFileSync(process.execPath, [at('tools/bundle.mjs')], { cwd: root }); const file = await open({ width: 1280, height: 720 }, pathToFileURL(at('dist/leaf-curling-studio.html')).href, 'bundle'), same = await file.evaluate(async () => { const a = S.displayDigest(); await S.setControl('wrap', 150); return { digest: a, changed: S.displayDigest() !== a, status: S.current.status }; });
  check('the one-file build opens from file:// and draws the same leaf', same.changed && same.status === 'ok' && same.digest === (await run(async () => { await S.loadPreset('default'); return S.displayDigest(); })), { ...same, bytes: (await readFile(at('dist/leaf-curling-studio.html'))).length }); await file.close();
}
check('no console errors, warnings or failed requests from the app', consoleLines.length === 0, { lines: consoleLines.slice(0, 10) }); check('no request leaves the page origin', network.length === 0, { network });
await browser.close(); await server.close(); const failed = checks.filter((c) => !c.pass);
if (!shotsOnly) await writeFile(at('verify/out/browser.json'), JSON.stringify({ ranAt: new Date().toISOString(), browser: info, hardware: { cpu: cpus()[0]?.model, threads: cpus().length, note: 'Software rendering when the GPU line names SwiftShader; drawing times are then far slower than on a graphics card.' }, passed: checks.length - failed.length, failed: failed.length, checks, timing: speed, driverMessages: { note: 'Chrome prints these when a test reads pixels back or takes a screenshot. They do not come from the app and are not counted as app warnings.', count: driverLines.length, sample: driverLines[0] ?? null } }, null, 1));
console.log(`\n${checks.length - failed.length} of ${checks.length} checks passed.`); process.exit(failed.length ? 1 : 0);
