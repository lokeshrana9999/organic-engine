// Opens dist/flower-bud-editor.html the way file previews do: inside a frame that blocks blob workers, all workers, or storage.
// Writes results/embed-test.json and results/screens/21-embedded-*.png. Exit code 1 if a check fails.
import { chromium } from 'playwright-core';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url)), html = await readFile(join(root, 'dist/flower-bud-editor.html'), 'utf8');
// Previews replace blob addresses with their own scheme, which a Worker then refuses to load.
const blobShim = "<script>{ let n = 0; URL.createObjectURL = () => `blob-request://blob-${++n}`; URL.revokeObjectURL = () => {}; }</script>";
const inline = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; worker-src";
const cases = [
  { name: 'no-restrictions', expected: 'blob' },
  { name: 'blob-addresses-replaced', shim: blobShim, expected: 'data' },
  { name: 'workers-blocked', shim: blobShim, csp: `${inline} 'none'`, expected: 'page' },
  { name: 'workers-blocked-by-policy-only', csp: `${inline} 'none'`, expected: 'page' },
  { name: 'sandboxed-frame', shim: blobShim, sandbox: 'allow-scripts', csp: `${inline} 'none'`, expected: 'page' },
];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const run = async (c) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('http://preview.test/**', (r) => (r.request().url().endsWith('/editor')
    ? r.fulfill({ contentType: 'text/html; charset=utf-8', headers: c.csp ? { 'content-security-policy': c.csp } : {}, body: html.replace('<head>', () => `<head>${c.shim ?? ''}`) })
    : r.fulfill({ contentType: 'text/html', body: `<body style="margin:0"><iframe src="/editor" ${c.sandbox ? `sandbox="${c.sandbox}"` : ''} style="border:0;width:100vw;height:100vh"></iframe>` })));
  const out = { name: c.name, expectedMode: c.expected };
  try {
    const t = Date.now();
    await page.goto('http://preview.test/');
    const frame = page.frames().find((f) => f.url().endsWith('/editor'));
    await frame.waitForFunction(() => window.__editor?.state.shown, null, { timeout: 60000 });
    out.firstPoseMs = Date.now() - t;
    Object.assign(out, await frame.evaluate(async () => {
      const e = __editor; e.setAutoDraw(false); await e.settled();
      const first = e.positionsHash(), closed = await e.setOpening(0);
      await e.select('R1P2'); e.app.set({ tab: 'petal' }); await e.settled();
      const box1 = document.querySelector('[data-field="lengthScale"]'); box1.focus(); box1.value = '110';
      box1.dispatchEvent(new Event('input', { bubbles: true })); box1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); box1.dispatchEvent(new Event('change', { bubbles: true })); box1.blur(); await e.settled();
      const edited = e.positionsHash(); e.app.undo(); await e.settled();
      const undone = e.positionsHash(); await e.runOrder();
      const box = { mode: e.solver.mode, status: e.state.attempt.status, first, closed, edited, undone, back: await e.setOpening(0.6), order: e.state.order?.pairs.length ?? 0 };
      e.draw(); return box;
    }));
    await page.screenshot({ path: join(root, `results/screens/21-embedded-${c.name}.png`) });
  } catch (e) { out.failure = e.message; }
  out.errors = errors; await page.close();
  out.pass = !out.failure && !errors.length && out.mode === c.expected && out.status === 'ok' && out.closed !== out.first && out.edited !== out.closed && out.undone === out.closed && out.back === out.first && out.order > 0;
  return out;
};
const results = [];
for (let i = 0; i < cases.length; i += 3) results.push(...await Promise.all(cases.slice(i, i + 3).map(run)));
await browser.close();
const same = new Set(results.map((r) => r.closed)).size === 1;
await writeFile(join(root, 'results/embed-test.json'), JSON.stringify({ generatedBy: 'node scripts/embed-test.mjs', sameMeshInEveryMode: same, results }, null, 2) + '\n');
for (const r of results) console.log(r.pass ? 'ok  ' : 'FAIL', r.name, r.mode, `${r.firstPoseMs} ms`, r.pass ? '' : JSON.stringify(r));
console.log('same mesh in every mode:', same);
process.exit(same && results.every((r) => r.pass) ? 0 : 1);
