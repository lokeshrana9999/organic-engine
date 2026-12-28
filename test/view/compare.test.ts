// Two states laid over each other and looked at with one camera (#50): what `section`, `render` and `measure` give, and the page.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium, type Browser } from 'playwright-core';

const out = mkdtempSync(join(tmpdir(), 'organic-view-')), app = join(import.meta.dirname, '../..'), client = new Client({ name: 'test', version: '1' }), kept = process.env.ORGANIC_KEEP_PICTURES;
let browser: Browser, asset: string, viewer: string, first: string, second: string;
type Answer = Record<string, any> & { picture?: Buffer };
const call = async (name: string, args: object = {}): Promise<Answer> => {
  const { content, isError } = await client.callTool({ name, arguments: args as Record<string, unknown> }, { timeout: 120_000 }), [text, image] = content as { text?: string; data?: string }[], got = JSON.parse(text.text!) as Answer;
  assert.ok(!isError, text.text!.slice(0, 600));
  if (kept && image) writeFileSync(join(kept, `${name}-${Date.now()}.png`), Buffer.from(image.data!, 'base64'));
  return { ...got, ...(image ? { picture: Buffer.from(image.data!, 'base64') } : {}) };
};
const done = async (a: Answer): Promise<Answer> => { while (a.status === 'working') a = await call('history', { job: a.job }); return a; };
const LENGTH = 'parts.pipe.length', WIDE = 'parts.pipe.radius', TILT = 'parts.pipe.effects.lean.amount';

before(async () => {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(app, 'src/mcp/main.ts')], cwd: out }));
  browser = await chromium.launch({ executablePath: process.env.ORGANIC_BROWSER ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const opened = await call('open_project', { outputFolder: out, name: 'pair' });
  ({ asset, viewer } = opened as unknown as { asset: string; viewer: string });
  const made = await done(await call('apply_edit', { asset, baseRevision: opened.head, ops: [
    { op: 'add', part: 'pipe', spec: { type: 'tube', length: 60, radius: 8, hollow: { wall: 2, open: 'both' }, effects: { lean: { do: 'bend', amount: 0, where: { along: [0.3, 0.7] } } } } },
    { op: 'add', part: 'post', spec: { type: 'tube', base: { position: [0, 60, 0] }, length: 40, radius: 4 } }, { op: 'set', path: 'detail.vertices', value: 16000 },
  ] }));
  assert.equal(made.validity, 'valid', JSON.stringify(made).slice(0, 600));
  first = made.revision;
  const clip = { id: 'grow', label: 'Grow', seconds: 1, drives: [{ path: LENGTH, to: [[0, 60], [1, 80]] }, { path: WIDE, to: [[0, 8], [1, 11]] }, { path: TILT, to: [[0, 0], [1, 30]] }] };
  const wide = await done(await call('apply_edit', { asset, baseRevision: first, ops: [{ op: 'set', path: WIDE, value: 10 }] })), got = await done(await call('clips', { asset, action: 'publish', baseRevision: wide.revision, clips: [clip] }));
  assert.equal(got.validity, 'valid', JSON.stringify(got).slice(0, 900));
  second = got.revision;
});
after(async () => { await browser.close(); await client.close(); rmSync(out, { recursive: true, force: true }); });

/** How many pixels of a picture are of a colour, about. */
const inked = async (png: Buffer, [r, g, b]: readonly number[]): Promise<number> => {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ([src, r, g, b]) => { const i = new Image(); i.src = src as string; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const p = c.getContext('2d')!; p.drawImage(i, 0, 0); const d = p.getImageData(0, 0, i.width, i.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - (r as number)) + Math.abs(d[k + 1] - (g as number)) + Math.abs(d[k + 2] - (b as number)) < 60) n++; return n; }, [`data:image/png;base64,${png.toString('base64')}`, r, g, b] as const);
  } finally { await page.close(); }
};
const BLUE = [11, 92, 173], RED = [209, 72, 15];

test('the section of a changed tube shows both outlines, with the lengths that section measures', async () => {
  const plane = { point: [0, 0, 10], normal: [0, 0, 1] }, both = await call('section', { asset, revision: second, compare: first, ...plane, picture: true, lengths: [[[0, 0, 10], [0, 60, 10]]], width: 800, height: 600 }), alone = await call('section', { asset, revision: first, ...plane });
  assert.deepEqual(both.other.cuts, alone.cuts);
  const around = (cuts: { part: string; perimeterMm: number }[]): number => Math.max(...cuts.filter((c) => c.part === 'pipe').map((c) => c.perimeterMm));
  assert.ok(Math.abs(around(both.cuts) - 2 * Math.PI * 10) < 0.2 && Math.abs(around(both.other.cuts) - 2 * Math.PI * 8) < 0.2, JSON.stringify(both.cuts));
  assert.equal(both.lengths[0].mm, 60);
  assert.ok(await inked(both.picture!, BLUE) > 300 && await inked(both.picture!, RED) > 300);
});

test('render gives the pair from one camera, of two revisions and of two moments', async () => {
  const look = { asset, revision: second, cut: { point: [0, 0, 10], normal: [0, 0, 1] }, views: [{ from: [60, -120, 160], to: [0, 20, 10] }], width: 900, height: 450 };
  for (const pair of [{ compare: first }, { clip: 'grow', times: [0, 1] }]) { const { picture } = await call('render', { ...look, ...pair }); assert.ok(await inked(picture!, BLUE) > 300 && await inked(picture!, RED) > 300, JSON.stringify(pair)); }
});

test('length, least wall and distance at a moment are those of the still with the same numbers', async () => {
  const questions = [{ ask: 'place', part: 'pipe', at: 0.5 }, { ask: 'walls', part: 'pipe' }, { ask: 'distance', a: 'pipe', b: 'post' }], half = await call('measure', { asset, revision: second, clip: 'grow', time: 0.5, questions });
  // Halfway the values have gone half of their way.
  const bare = await call('clips', { asset, action: 'remove', baseRevision: second, ids: ['grow'] });
  const still = await done(await call('apply_edit', { asset, baseRevision: bare.revision, ops: [{ op: 'set', path: LENGTH, value: 70 }, { op: 'set', path: WIDE, value: 9.5 }, { op: 'set', path: TILT, value: 15 }] }));
  const same = await call('measure', { asset, revision: still.revision, questions }), [a, b] = [half.answers, same.answers];
  assert.ok(Math.abs(a[0].lengthMm - b[0].lengthMm) < 1e-3, JSON.stringify([a[0], b[0]]));
  assert.ok(Math.abs(a[1].leastMm - b[1].leastMm) < 5e-3, JSON.stringify([a[1], b[1]]));
  assert.ok(Math.abs(a[2].mm - b[2].mm) < 0.02, JSON.stringify([a[2], b[2]]));
  const { cuts } = await call('section', { asset, revision: second, clip: 'grow', time: 0, otherTime: 1, point: [0, 0, 5], normal: [0, 0, 1] });
  assert.ok(cuts.length > 0);
});

test('on the page one camera moves both sides, and a cut shows both outlines with their lengths', async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } }), wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(String(e)));
  await page.goto(viewer);
  await page.locator('#versions button').filter({ hasText: /./ }).first().waitFor();
  const pick = async (id: string): Promise<void> => { await page.selectOption('#compare-with', id); }, sides = (): Promise<[string, string]> => page.evaluate(() => new Promise<[string, string]>((go) => requestAnimationFrame(() => requestAnimationFrame(() => { const c = document.getElementById('canvas') as HTMLCanvasElement, w = c.width / 2; go([0, 1].map((k) => { const s = document.createElement('canvas'); s.width = w; s.height = c.height; s.getContext('2d')!.drawImage(c, k * w, 0, w, c.height, 0, 0, w, c.height); return s.toDataURL(); }) as [string, string]); }))));
  await page.waitForFunction(() => !(document.getElementById('compare') as HTMLButtonElement).disabled);
  await page.click('#compare');
  await pick(first);
  await page.waitForFunction(() => /Version/.test(document.getElementById('half-a')!.textContent!));
  await page.click('#cut');
  await page.selectOption('#cut-axis', 'z');
  await page.waitForFunction(() => /around[^]*around/.test(document.getElementById('lengths')!.innerText), null, { timeout: 30_000 });
  const words = await page.locator('#lengths').innerText();
  assert.match(words, /pipe: [\d.]+ mm around/);
  const was = await sides();
  await page.mouse.move(850, 300);
  await page.mouse.down();
  await page.mouse.move(700, 250, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const now = await sides();
  assert.ok(was[0] !== now[0] && was[1] !== now[1], 'both sides have turned');
  if (kept) await page.screenshot({ path: join(kept, 'page-versions.png') });

  // The same version at another moment of its clip.
  await page.locator('#versions button').filter({ hasText: 'Changed the clips' }).last().click();
  await page.waitForFunction(() => [...(document.getElementById('compare-with') as HTMLSelectElement).options].some((o) => o.value === '~moment'), null, { timeout: 30_000 });
  await pick('~moment');
  await page.locator('#compare-at').evaluate((e) => { (e as HTMLInputElement).value = '1'; e.dispatchEvent(new Event('input')); });
  await page.waitForFunction(() => document.getElementById('half-a')!.textContent === 'At 1.00 s' && document.getElementById('half-b')!.textContent === 'At 0.00 s' && document.querySelectorAll('#lengths p').length === 2, null, { timeout: 30_000 });
  if (kept) await page.screenshot({ path: join(kept, 'page-moments.png') });
  assert.deepEqual(wrong, []);
  await page.close();
});
