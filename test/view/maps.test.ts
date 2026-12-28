// Numbers and findings drawn over an asset (#60): the values behind a map, the address of a fault, and what the pictures and the page show.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { chromium, type Browser } from 'playwright-core';
import type { Vec3 } from '../../src/contract/types.ts';
import type { Op } from '../../src/engine/edits.ts';
import { Studio } from '../../src/engine/studio.ts';
import { packOverlay } from '../../src/jobs/packet.ts';
import { dist } from '../../src/math/vec.ts';
import { buildRecipe } from '../../src/recipe/index.ts';
import { describe } from '../../src/mcp/words.ts';
import { Project, type Revision } from '../../src/store/index.ts';
import { Camera } from '../../src/view/capture.ts';
import { levelsOf, readOverlay } from '../../src/view/page/maps.ts';
import { Viewer } from '../../src/view/server.ts';

const folder = mkdtempSync(join(tmpdir(), 'organic-maps-')), studio = new Studio(), camera = new Camera(), SLOPE = Math.asin(0.8 / 40);
let viewer: Viewer, browser: Browser;
before(async () => { viewer = await new Viewer(studio).start(); browser = await chromium.launch({ executablePath: process.env.ORGANIC_BROWSER ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); });
after(async () => { await browser.close(); await camera.close(); await viewer.stop(); await studio.close(); rmSync(folder, { recursive: true, force: true }); });

const make = async (name: string, ops: object[]): Promise<{ p: Project; r: Revision; validity: string }> => {
  const p = Project.create(join(folder, name), name), got = await studio.apply(p, { base: p.state().head, ops: ops as Op[] });
  assert.notEqual(got.status, 'rejected', JSON.stringify(got).slice(0, 600));
  return { p, r: p.resolve('head'), validity: (got as { validity: string }).validity };
};
const plate = (z: number, slope: number): object => ({ type: 'sheet', length: 40, width: [[0.05, 30], [0.95, 30]], thickness: 1, base: { position: [0, 0, z], direction: [Math.cos(slope), 0, Math.sin(slope)], facing: [-Math.sin(slope), 0, Math.cos(slope)] } });
/** Two plates with 0.2 mm between them at one end and 1 mm at the other. */
const plates = [{ op: 'add', part: 'low', spec: plate(0, 0) }, { op: 'add', part: 'high', spec: plate(1.2, SLOPE) }, { op: 'set', path: 'detail.vertices', value: 4000 }];
/** A sheet that waves pull far beyond its limit. */
const pulled = [{ op: 'add', part: 'strip', spec: { type: 'sheet', length: 60, width: [[0.05, 20], [0.95, 20]], thickness: 1, material: { stretch: 0.1, squeeze: 0.5 }, base: { direction: [1, 0, 0], facing: [0, 0, 1] }, effects: { push: { do: 'displace', amount: 4, field: { make: 'waves', spacing: 20 } } } } }, { op: 'set', path: 'detail.vertices', value: 3000 }];
/** Red, as a finding is drawn, in the whole picture and in its middle. */
const red = async (png: Buffer): Promise<{ all: number; middle: number }> => {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
      const pen = c.getContext('2d')!; pen.drawImage(i, 0, 0);
      const { data } = pen.getImageData(0, 0, c.width, c.height), out = { all: 0, middle: 0 };
      for (let k = 0; k < data.length; k += 4) if (data[k] > 170 && data[k + 1] < 60 && data[k + 2] < 60) { const x = (k / 4) % c.width, y = Math.floor(k / 4 / c.width); if (y > 140) out.all++; if (Math.abs(x - c.width / 2) < c.width / 6 && Math.abs(y - c.height / 2) < c.height / 6) out.middle++; }
      return out;
    }, `data:image/png;base64,${png.toString('base64')}`);
  } finally { await page.close(); }
};

test('the gap map of two plates 0.2 to 1 mm apart is right at five places, also as the page reads it', async () => {
  const { p, r, validity } = await make('plates', plates);
  assert.equal(validity, 'valid');
  const { map } = await studio.map(p, r, 'gap', { only: ['low'] }), { mesh } = buildRecipe(r.recipe).ok!, packed = packOverlay({ map }), read = readOverlay(new Uint8Array(packed).buffer).map!;
  const front = mesh.parts[0].charts.findIndex((c) => c.id === 'front'), at = (v: number): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
  assert.equal(mesh.parts[0].name, 'low');
  for (const x of [1, 10, 20, 30, 38]) {
    const v = [...mesh.pointId.keys()].filter((i) => mesh.vertexPart[i] === 0 && mesh.vertexChart[i] === front && Math.abs(at(i)[1]) < 8).reduce((a, b) => (Math.abs(at(b)[0] - x) < Math.abs(at(a)[0] - x) ? b : a)), q = at(v);
    // The way up to the lower face of the other plate, square to it.
    const wanted = Math.sin(SLOPE) * q[0] - Math.cos(SLOPE) * (q[2] - 1.2) - 0.5;
    assert.ok(Math.abs(q[0] - x) < 3 && Math.abs(read.values[v] - wanted) < 1e-4, `${q} ${read.values[v]} ${wanted}`);
  }
  assert.ok(Math.abs(map!.least!.value - 0.2) < 2e-3 && map!.least!.address.part === 'low');
  assert.ok(mesh.vertexPart.every((part, v) => part === 0 || Number.isNaN(map!.values[v])));
  const { map: thick } = await studio.map(p, r, 'thickness');
  assert.ok(Math.abs(thick!.least!.value - 1) < 1e-3 && Math.abs(thick!.greatest!.value - 1) < 1e-3, JSON.stringify([thick!.least, thick!.greatest]));
  await assert.rejects(studio.map(p, r, 'contact'), /Nothing comes within/);
  assert.deepEqual(levelsOf({ from: 0.2, to: 1 }), [0.4, 0.6, 0.8]);
});

test('a planted fault: its address leads back to its triangle, and the picture marks it', async () => {
  const { p, r, validity } = await make('pulled', pulled);
  assert.equal(validity, 'invalid');
  const [fault] = await studio.faults(p, r), b = buildRecipe(r.recipe).ok!, { first } = fault;
  assert.deepEqual([fault.fault, fault.code, first?.part], [1, 'stretched', 'strip']);
  const there = b.carriers.get('strip')!.evaluate(first!.chart!, first!.u!, first!.v!).point;
  assert.ok(dist(there, first!.at) < 0.3, `${there} ${first!.at}`);
  assert.equal(b.mesh.parts[b.mesh.trianglePart[first!.triangle]].name, 'strip');
  assert.ok(dist(first!.at, fault.at!) < 3);
  const shot = { revision: r.id, views: [{}], width: 700, height: 600 }, marked = await red((await camera.take(viewer.address(p.folder), { ...shot, fault })).png), bare = await red((await camera.take(viewer.address(p.folder), shot)).png);
  assert.ok(marked.middle > 40 && marked.middle > 0.9 * marked.all, JSON.stringify(marked));
  assert.equal(bare.all, 0);
});

test('strain is that of the checker, and the shape at rest lies flat', async () => {
  const p = Project.open(join(folder, 'pulled')), r = p.resolve('head'), { map, rest } = await studio.map(p, r, 'strain', { rest: true }), [fault] = await studio.faults(p, r);
  assert.ok(Math.abs(map!.greatest!.value - fault.observed!) < 1e-6, `${map!.greatest!.value} ${fault.observed}`);
  assert.deepEqual(map!.limits, [{ name: 'stretch', value: 0.1 }, { name: 'squeeze', value: -0.5 }]);
  const z = [...rest!].filter((x, i) => i % 3 === 2 && !Number.isNaN(x));
  assert.ok(z.length > 100 && Math.max(...z.map(Math.abs)) < 0.5 + 1e-6);
});

test('the page shows a map with its scale, and a finding when it is chosen', async () => {
  const p = Project.open(join(folder, 'pulled')), page = await browser.newPage({ viewport: { width: 1200, height: 760 } }), wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(String(e)));
  try {
    await page.goto(viewer.address(p.folder));
    await page.waitForSelector('#found button');
    await page.selectOption('#map', 'strain');
    await page.waitForSelector('#scale:not([hidden])');
    await page.click('#at-rest');
    await page.click('#found button');
    assert.match(await page.innerText('#found p'), /Triangle \d+ of strip, (front|back) at u [\d.]+, v [\d.]+/);
    assert.match(await page.innerText('#found p'), /limit 0\.1/);
    assert.ok((await red(await page.screenshot())).all > 20);
    assert.deepEqual(wrong, []);
  } finally { await page.close(); }
});

test('the picture of the help, and one of a finding, answer with their numbers', async () => {
  const client = new Client({ name: 'test', version: '1' }), app = join(import.meta.dirname, '../..');
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(app, 'src/mcp/main.ts')], cwd: app, stderr: 'ignore' }));
  const call = async (name: string, args: object): Promise<{ got: Record<string, any>; image?: string }> => { const { content, isError } = await client.callTool({ name, arguments: args as Record<string, unknown> }, { timeout: 120_000 }), [text, image] = content as { text?: string; data?: string }[]; assert.ok(!isError, text.text); return { got: JSON.parse(text.text!), image: image?.data }; };
  try {
    const { example } = describe('pictures') as { example: { tool: string; arguments: object } }, { got, image } = await call(example.tool, { ...example.arguments, asset: join(folder, 'plates') });
    assert.ok(image && image.length > 5000);
    assert.ok(Math.abs(got.map[0]?.least?.value - 0.2) < 2e-3 || Math.abs(got.map.least?.value - 0.2) < 2e-3, JSON.stringify(got.map));
    const marked = await call('render', { asset: join(folder, 'pulled'), fault: 1, rest: 'over', map: 'strain' });
    assert.deepEqual([marked.got.fault.code, marked.got.fault.first.part], ['stretched', 'strip']);
    assert.ok((await red(Buffer.from(marked.image!, 'base64'))).all > 20);
  } finally { await client.close(); }
});
