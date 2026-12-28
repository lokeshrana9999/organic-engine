// The engine as an agent meets it: a real client, over standard input and output.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium, type Browser } from 'playwright-core';

const out = mkdtempSync(join(tmpdir(), 'organic-mcp-')), app = join(import.meta.dirname, '../..'), client = new Client({ name: 'test', version: '1' });
let browser: Browser;
type Answer = Record<string, any> & { isError: boolean; picture?: Buffer };
const call = async (name: string, args: object = {}): Promise<Answer> => {
  const { content, isError, structuredContent } = await client.callTool({ name, arguments: args as Record<string, unknown> }, { timeout: 120_000 }), [text, image] = content as { type: string; text?: string; data?: string }[];
  assert.equal(structuredContent, undefined);
  assert.ok(text.text!.length <= 11_000);
  return { ...JSON.parse(text.text!), isError: !!isError, ...(image ? { picture: Buffer.from(image.data!, 'base64') } : {}) };
};
const start = async (name: string): Promise<Answer> => call('open_project', { outputFolder: out, name });
const files = (): string[] => readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => !/^(node_modules|\.git|Engine-Study|captures)/.test(f)).sort();
const inApp = files();

before(async () => {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(app, 'src/mcp/main.ts')], cwd: out }));
  browser = await chromium.launch({ executablePath: process.env.ORGANIC_BROWSER ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { await browser.close(); await client.close(); rmSync(out, { recursive: true, force: true }); });

const STEM = { op: 'add', part: 'stem', spec: { type: 'stem', length: 60, radius: 3 } }, LEAF = { op: 'add', part: 'leaf', spec: { type: 'leaf', on: { part: 'stem', at: 0.5 }, length: 30, width: 10 } };

const STEM_ASIDE = { op: 'add', part: 'post', spec: { type: 'stem', base: { position: [-80, 0, 0], direction: [0, 0, 1] }, length: 40, bend: 30 } };

test('the tools explain themselves', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['apply_edit', 'checkout', 'clips', 'describe', 'export', 'history', 'human_notes', 'inspect', 'measure', 'open_project', 'render', 'run_script', 'section', 'sliders', 'validate']);
  for (const topic of (await call('describe')).topics) assert.ok(!(await call('describe', { topic })).isError, topic);
});

test('without a folder outside the engine nothing is stored', async () => {
  assert.equal((await call('open_project', { name: 'rose' })).error, 'no-folder');
  assert.equal((await call('open_project', { name: 'rose', outputFolder: join(app, 'out') })).error, 'inside-the-engine');
  assert.ok(!existsSync(join(app, 'out')));
});

test('an agent builds, changes one leaf, is refused, undoes and measures', async () => {
  const { asset, head } = await start('first');
  const made = await call('apply_edit', { asset, baseRevision: head, ops: [STEM, LEAF, { op: 'copy', part: 'leaf', to: 'leaf2', set: { 'on.at': 0.75, 'on.around': 180 } }], key: 'a' });
  assert.equal(made.validity, 'valid', JSON.stringify(made.failing));
  assert.equal((await call('apply_edit', { asset, baseRevision: head, ops: [STEM], key: 'a' })).status, 'already-done');

  const longer = await call('apply_edit', { asset, baseRevision: made.revision, ops: [{ op: 'set', path: 'parts.leaf.length', value: 40 }] });
  assert.equal(longer.validity, 'valid');
  assert.deepEqual(Object.keys(longer.movedAtMostMm), ['leaf']);
  assert.deepEqual(longer.unmoved.sort(), ['leaf2', 'stem']);

  const no = await call('apply_edit', { asset, baseRevision: longer.revision, ops: [{ op: 'set', path: 'look', value: 0.4 }, { op: 'set', path: 'parts.leaf2.thickness', value: 9 }] });
  assert.ok(no.isError);
  assert.equal(no.status, 'rejected');
  assert.equal(no.issues[0].operation, 1);
  assert.ok(no.issues[0].parts.includes('leaf2') && no.issues[0].message && typeof no.issues[0].limit === 'number', JSON.stringify(no.issues));
  assert.equal(no.lastValid, longer.revision);
  assert.equal((await call('apply_edit', { asset, baseRevision: made.revision, ops: [STEM] })).issues[0].code, 'stale-base');

  const { answers } = await call('measure', { asset, questions: [{ ask: 'distance', a: 'leaf', b: 'leaf2' }, { ask: 'thickness', part: 'leaf' }, { ask: 'place', part: 'stem', at: 0.5 }, { ask: 'distance', a: 'leaf', b: 'nothing' }] });
  assert.ok(answers[0].mm > 1 && !answers[0].joined);
  assert.ok(answers[1].middleMm > 0.3 && answers[1].middleMm < 0.8, JSON.stringify(answers[1]));
  assert.ok(Math.abs(answers[2].acrossMm - 6) < 0.3, JSON.stringify(answers[2]));
  assert.match(answers[3].error, /no part 'nothing'/);
  const { cuts } = await call('section', { asset, part: 'stem', at: 0.2 });
  assert.equal(cuts.length, 1);
  assert.ok(cuts[0].closed && Math.abs(cuts[0].areaMm2 - Math.PI * 9) < 0.5, JSON.stringify(cuts));

  assert.equal((await call('checkout', { asset, action: 'undo' })).head, made.revision);
  assert.deepEqual((await call('history', { asset, from: made.revision, to: longer.revision })).changed, { leaf: { length: { from: 30, to: 40 } } });
});

test('an agent builds general parts with effects as the example shows, moves one, and reads what a preset stands for', async () => {
  const { asset, head } = await start('lamp'), { ops } = await call('describe', { topic: 'lamp' });
  const made = await call('apply_edit', { asset, baseRevision: head, ops: [...ops, STEM_ASIDE] });
  assert.equal(made.validity, 'valid', JSON.stringify(made.failing));
  const more = await call('apply_edit', { asset, baseRevision: made.revision, ops: [{ op: 'set', path: 'parts.fan.effects.tip.amount', value: -70 }] });
  assert.equal(more.validity, 'valid', JSON.stringify(more.failing));
  assert.deepEqual(Object.keys(more.movedAtMostMm), ['fan']);
  const { general } = (await call('inspect', { asset, parts: ['post'], expand: true })).parts.post;
  assert.equal(general.type, 'tube');
  const swapped = await call('apply_edit', { asset, baseRevision: more.revision, ops: [{ op: 'remove', part: 'post' }, { op: 'add', part: 'post', spec: general }] });
  assert.equal(swapped.validity, 'valid', JSON.stringify(swapped));
  assert.deepEqual(Object.values(swapped.movedAtMostMm).filter((mm) => (mm as number) > 1e-6), []);
});

test('a script goes through the same checker, and cannot call its own work valid', async () => {
  const { asset, head } = await start('script');
  const made = await call('run_script', { asset, baseRevision: head, code: "add('stem', { type: 'stem', length: 80, radius: 3 }); for (let i = 0; i < 2; i++) add(`leaf${i}`, { type: 'leaf', on: { part: 'stem', at: 0.4 + 0.3 * i, around: 137 * i }, length: 25, width: 9 });", check: false });
  assert.equal(made.validity, 'unchecked');
  assert.equal(made.lastValid, null);
  assert.equal((await call('validate', { asset })).validity, 'valid');
  const crossed = await call('run_script', { asset, baseRevision: made.revision, code: "add('rod', { type: 'stem', base: { position: [-20, 0, 20], direction: [1, 0, 0] }, length: 40 });" });
  assert.equal(crossed.validity, 'invalid');
  assert.equal(crossed.lastValid, made.revision);
  assert.ok(crossed.failing[0].issues[0].parts.includes('rod'));
});

test('the viewer follows new revisions without a reload, and pictures come from its scene', async () => {
  const { asset, head, viewer } = await start('seen'), page = await browser.newPage(), wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(String(e)));
  await page.goto(viewer);
  await page.evaluate(() => { (window as any).sameLoad = true; });
  const facts = (text: RegExp): Promise<unknown> => page.waitForFunction((t) => new RegExp(t).test(document.body.innerText), text.source, { timeout: 30_000 });
  const a = await call('apply_edit', { asset, baseRevision: head, ops: [STEM] });
  await facts(/Checked and valid[^]*Version 1,/);
  const bad = await call('apply_edit', { asset, baseRevision: a.revision, ops: [{ op: 'add', part: 'rod', spec: { type: 'stem', base: { position: [-20, 0, 20], direction: [1, 0, 0] }, length: 40 } }] });
  assert.equal(bad.validity, 'invalid');
  await facts(/last valid one is shown/);
  assert.match(await page.locator('#facts').innerText(), /^Version 1,/);
  await page.click('#undo');
  await page.waitForFunction(() => (document.getElementById('message') as HTMLElement).hidden);
  assert.equal((await call('history', { asset })).head, a.revision);

  await page.click('#pin');
  await page.locator('#canvas').click();
  await page.fill('#ask-text', 'Thicker here, please');
  await page.click('dialog .main');
  await facts(/Thicker here/);
  const [note] = (await call('human_notes', { asset })).notes;
  assert.equal(note.part, 'stem');
  assert.equal((await call('human_notes', { asset, resolve: note.id, answer: 'made it 4 mm' })).notes.length, 0);
  assert.equal(await page.evaluate(() => (window as any).sameLoad), true);
  assert.deepEqual(wrong, []);

  const shot = await call('render', { asset, compare: head, views: [{ name: 'front' }], width: 600, height: 400 });
  assert.equal(shot.picture!.subarray(1, 4).toString(), 'PNG');
  assert.equal(shot.picture!.readUInt32BE(16), 600);
  assert.ok(existsSync(shot.file) && shot.file.startsWith(asset));
  // Another page of the same browser gets nothing.
  assert.equal((await fetch(`${viewer.replace('/a/', '/api/')}/state`, { headers: { origin: 'http://elsewhere.example' } })).status, 403);
  await page.close();
});

test('sliders: tested before they are published, moved by the person, saved, and opened by another agent', async () => {
  const { asset, head, viewer } = await start('sliders'), made = await call('apply_edit', { asset, baseRevision: head, ops: [{ op: 'add', part: 'stem', spec: { type: 'stem', length: 40, radius: 3 } }, { op: 'set', path: 'detail.vertices', value: 3000 }] });
  const height = { id: 'height', label: 'Height', unit: '%', min: 50, max: 200, start: 100, step: 1, drives: [{ path: 'parts.stem.length', times: [[50, 0.5], [200, 2]] }] };
  // Far too thick for its length towards the end, so part of the range has to go.
  const curl = { id: 'curl', label: 'Curl', unit: 'degrees', min: 0, max: 300, start: 0, drives: [{ path: 'parts.stem.radius', times: [[0, 1], [300, 40]] }] };
  const bad = await call('sliders', { asset, action: 'publish', baseRevision: made.revision, sliders: [{ ...height, drives: [{ path: 'parts.stem.height', times: [[50, 0.5], [200, 2]] }] }] });
  assert.ok(bad.isError && bad.issues[0].code === 'bad-path');
  let got = await call('sliders', { asset, action: 'publish', baseRevision: made.revision, sliders: [height, curl] });
  while (got.status === 'working') got = await call('history', { job: got.job });
  assert.equal(got.status, 'published', JSON.stringify(got).slice(0, 800));
  assert.equal(got.validity, 'valid');
  assert.ok(got.tried >= 11);
  assert.ok(got.narrowed.some((n: { id: string }) => n.id === 'curl') && got.sliders.find((s: { id: string }) => s.id === 'curl').max < 300);

  const design = await call('inspect', { asset }), page = await browser.newPage(), wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(String(e)));
  await page.goto(viewer);
  await page.waitForSelector('#s-height');
  assert.equal(await page.locator('#sliders input[type=range]').count(), 2);
  // A slow solve: the first answer is held back while the slider moves on.
  const asked: number[] = [];
  await page.route('**/vary', async (route) => { asked.push(route.request().postDataJSON().values.height); if (asked.length === 1) await new Promise((go) => { setTimeout(go, 800); }); await route.continue(); });
  const move = (v: number, name = 'input'): Promise<void> => page.locator('#s-height').evaluate((e, [x, n]) => { (e as HTMLInputElement).value = String(x); e.dispatchEvent(new Event(n as string)); }, [v, name] as const);
  const grey = async (): Promise<number> => page.evaluate(() => { const c = document.getElementById('canvas') as HTMLCanvasElement, s = document.createElement('canvas'); s.width = c.width; s.height = c.height; const p = s.getContext('2d')!; p.drawImage(c, 0, 0); const d = p.getImageData(c.width / 2 - 8, c.height / 2 - 8, 16, 16).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === d[i + 1] && d[i] === d[i + 2]) n++; return n / 256; });
  assert.ok(await grey() < 0.1);
  await move(120);
  await page.waitForTimeout(300);
  assert.ok(await grey() > 0.9, 'noise while solving');
  await move(130); await move(140); await move(150); await move(160, 'change');
  await page.waitForFunction(() => /Variation: checked and valid/.test(document.body.innerText), null, { timeout: 30_000 });
  assert.deepEqual(asked, [120, 160]);
  assert.ok(await grey() < 0.1);
  assert.deepEqual((await call('inspect', { asset })), design);

  await page.click('#keep');
  await page.fill('#ask-text', 'Tall one');
  await page.click('dialog .main');
  await page.waitForFunction(() => /Tall one/.test(document.getElementById('variation')!.textContent!));
  await page.click('#reset');
  await page.waitForFunction(() => /^Checked and valid$/.test(document.getElementById('verdict')!.textContent!));
  assert.equal((await call('sliders', { asset, action: 'variations' })).variations[0].values.height, 160);
  const open = await call('sliders', { asset, action: 'open', name: 'Tall one' });
  assert.equal(open.validity, 'valid');
  assert.equal((await call('inspect', { asset })).parts.stem.spec.length, 64);
  assert.equal((await call('checkout', { asset, action: 'switch', name: 'main' })).head, got.revision);
  assert.deepEqual(wrong, []);
  await page.close();
});

test('clips: certified before they are published, played by the person, and worked out again for a variation', async () => {
  const { asset, head, viewer } = await start('clips'), made = await call('apply_edit', { asset, baseRevision: head, ops: [{ op: 'add', part: 'stem', spec: { type: 'stem', length: 40, radius: 3, joints: [{ at: 0.5, soft: 0.4 }] } }, { op: 'set', path: 'detail.vertices', value: 3000 }] });
  assert.equal(made.validity, 'valid', JSON.stringify(made).slice(0, 600));
  const nod = { id: 'nod', label: 'Nod', seconds: 1, loop: true, drives: [{ path: 'parts.stem.joints.0.bend', to: [[0, 0], [0.5, 40], [1, 0]] }] }, finish = async (a: Answer): Promise<Answer> => { while (a.status === 'working') a = await call('history', { job: a.job }); return a; };
  const bad = await call('clips', { asset, action: 'publish', baseRevision: made.revision, clips: [{ ...nod, drives: [{ path: 'parts.stem.joints.0.bend', to: [[0, 0], [1, 40]] }] }] });
  assert.ok(bad.isError && bad.issues[0].code === 'open-loop');
  const got = await finish(await call('clips', { asset, action: 'publish', baseRevision: made.revision, clips: [nod] }));
  assert.deepEqual([got.status, got.validity, got.clips[0].certifiedShare], ['published', 'valid', 1], JSON.stringify(got).slice(0, 800));
  const slid = await finish(await call('sliders', { asset, action: 'publish', baseRevision: got.revision, sliders: [{ id: 'height', label: 'Height', min: 80, max: 120, start: 100, drives: [{ path: 'parts.stem.length', times: [[80, 0.8], [120, 1.2]] }] }] }));
  assert.equal(slid.validity, 'valid');
  assert.ok((await call('validate', { asset })).checks['interval (nod)'].outcome === 'pass');
  const shot = await call('render', { asset, clip: 'nod', times: [0, 0.5], views: [{ name: 'right' }], width: 400, height: 300 });
  assert.ok(shot.picture, JSON.stringify(shot).slice(0, 300));

  const page = await browser.newPage(), wrong: string[] = [], films: object[] = [];
  page.on('pageerror', (e) => wrong.push(String(e)));
  page.on('request', (q) => { if (q.url().endsWith('/film') && q.method() === 'POST') films.push(q.postDataJSON().judge ?? false); });
  await page.goto(viewer);
  const look = (): Promise<string> => page.evaluate(() => (document.getElementById('canvas') as HTMLCanvasElement).toDataURL()), play = page.locator('#play'), at = async (v: number): Promise<string> => { await page.locator('#when').evaluate((e, x) => { (e as HTMLInputElement).value = String(x); e.dispatchEvent(new Event('input')); }, v); await page.waitForFunction(() => document.getElementById('play')!.textContent === 'Play'); await page.waitForTimeout(200); return look(); };
  await play.waitFor();
  await page.waitForTimeout(300);
  const still = await look(), bent = await at(0.5);
  assert.notEqual(bent, still);
  await page.click('#rest');
  await page.waitForTimeout(200);
  assert.equal(await look(), still, 'back at rest it looks as before');
  await play.click();
  await page.waitForFunction(() => Number((document.getElementById('when') as HTMLInputElement).value) > 0.2);
  assert.equal(await play.textContent(), 'Pause');
  await page.locator('#s-height').evaluate((e) => { (e as HTMLInputElement).value = '120'; e.dispatchEvent(new Event('change')); });
  await page.waitForFunction(() => /Variation: checked and valid/.test(document.body.innerText) && document.getElementById('play')!.textContent === 'Pause', null, { timeout: 60_000 });
  assert.ok(films.length >= 2, 'the clip was worked out again, then checked');
  assert.notEqual(await at(0.5), bent);
  assert.equal(await page.locator('#message').isVisible(), false, await page.locator('#message').textContent() ?? '');
  assert.deepEqual(wrong, []);
  await page.close();
});

/** Colours of a picture, row by row, as the browser reads them. */
const pixelsOf = async (png: Buffer): Promise<{ width: number; height: number; data: number[] }> => {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const p = c.getContext('2d')!; p.drawImage(i, 0, 0); return { width: i.width, height: i.height, data: [...p.getImageData(0, 0, i.width, i.height).data] }; }, `data:image/png;base64,${png.toString('base64')}`);
  } finally { await page.close(); }
};

test('pictures: one view fills a wide picture, and a cut at a moment of a clip lies on the moved part', async () => {
  const { asset, head } = await start('cuts'), post = { type: 'tube', length: 40, radius: 6 }, finish = async (a: Answer): Promise<Answer> => { while (a.status === 'working') a = await call('history', { job: a.job }); return a; };
  const made = await call('apply_edit', { asset, baseRevision: head, ops: [{ op: 'add', part: 'fixed', spec: { ...post, base: { position: [-30, 0, 0] } } }, { op: 'add', part: 'post', spec: { ...post, base: { position: [0, 0, 0] } } }, { op: 'set', path: 'detail.vertices', value: 3000 }] });
  assert.equal(made.validity, 'valid', JSON.stringify(made).slice(0, 600));
  const wide = await pixelsOf((await call('render', { asset, views: [{ name: 'front', focus: 'post' }], width: 900, height: 300 })).picture!), at = (x: number, y: number): number[] => wide.data.slice(4 * (y * wide.width + x), 4 * (y * wide.width + x) + 3);
  assert.notDeepEqual(at(450, 150), at(5, 5), 'the part stands in the middle of the picture');
  const got = await finish(await call('clips', { asset, action: 'publish', baseRevision: made.revision, clips: [{ id: 'slide', label: 'Slide', seconds: 1, drives: [{ path: 'parts.post.base.position.0', to: [[0, 0], [1, 25]] }] }] }));
  assert.equal(got.validity, 'valid', JSON.stringify(got).slice(0, 600));
  await call('clips', { asset, action: 'remove', baseRevision: got.revision, ids: ['slide'] });
  const there = await finish(await call('apply_edit', { asset, baseRevision: (await call('inspect', { asset })).revision, ops: [{ op: 'set', path: 'parts.post.base.position.0', value: 25 }] }));
  assert.equal(there.validity, 'valid', JSON.stringify(there).slice(0, 600));
  const look = { asset, views: [{ from: [0, -160, 30], to: [0, 0, 20] }], cut: { point: [0, 0, 0], normal: [0, -1, 0] }, width: 400, height: 300 };
  const [moment, still, first] = await Promise.all([{ revision: got.revision, clip: 'slide', times: [1] }, { revision: there.revision }, { revision: made.revision }].map(async (r) => (await pixelsOf((await call('render', { ...look, ...r })).picture!)).data));
  const off = (a: number[], b: number[]): number => a.filter((x, i) => Math.abs(x - b[i]) > 24).length / a.length;
  assert.ok(off(moment, still) < 0.002, `${off(moment, still)} of the picture differs from the part standing there`);
  assert.ok(off(moment, first) > 0.02, 'and it is not the picture of the start');
});

test('nothing was written into the engine', () => { assert.deepEqual(files(), inApp); });
