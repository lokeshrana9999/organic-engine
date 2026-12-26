import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runScript } from '../../src/script/run.ts';
import { Project } from '../../src/store/index.ts';

const root = mkdtempSync(join(tmpdir(), 'organic-script-')), project = Project.create(join(root, 'p'), 'p'), { recipe } = project.resolve();
after(() => rmSync(root, { recursive: true, force: true }));
const run = (code: string, limit?: number) => runScript(project.folder, code, recipe, limit);

test('a script gives back edits, the same ones every time', async () => {
  const code = "add('stem', { type: 'stem' }); for (let i = 0; i < 3; i++) add(`leaf${i}`, { type: 'leaf', on: { part: 'stem', at: Math.random() } }); console.log(recipe.seed);";
  const [a, b] = await Promise.all([run(code), run(code)]);
  assert.equal(a.error, undefined);
  assert.equal(a.ops!.length, 4);
  assert.deepEqual(a, b);
  assert.equal(a.output.trim(), '1');
  assert.deepEqual(readdirSync(join(project.folder, 'files')), []);
});

test('a script gets a recipe of any size', async () => {
  const parts = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`leaf${i}`, { type: 'leaf', on: { part: 'stem', at: 0.5, around: i } }]));
  const { ops, error } = await runScript(project.folder, "set('parts.stem.length', Object.keys(recipe.parts).length);", { ...recipe, parts } as typeof recipe);
  assert.equal(error, undefined);
  assert.deepEqual(ops, [{ op: 'set', path: 'parts.stem.length', value: 3000 }]);
});

test('a script may write in the project files and nowhere else', async () => {
  const outside = join(root, 'outside.txt'), write = (path: string) => `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(path)}, 'x');`;
  assert.equal((await run(write('note.txt'))).error, undefined);
  assert.equal(readFileSync(join(project.folder, 'files', 'note.txt'), 'utf8'), 'x');
  for (const path of [outside, join(project.folder, 'reports', 'fake.json'), join(project.folder, 'refs.json'), '../../outside.txt']) assert.match((await run(write(path))).error!, /ERR_ACCESS_DENIED|has been restricted|requires full/);
  assert.match((await run(`import { symlinkSync, writeFileSync } from 'node:fs'; symlinkSync(${JSON.stringify(root)}, 'out'); writeFileSync('out/outside.txt', 'x');`)).error!, /ERR_ACCESS_DENIED|has been restricted|requires full/);
  assert.match((await run(`import { readFileSync } from 'node:fs'; readFileSync(${JSON.stringify(import.meta.filename)});`)).error!, /ERR_ACCESS_DENIED|has been restricted|requires full/);
  assert.ok(!existsSync(outside));
});

test('a script starts no process and reaches no network', async () => {
  let calls = 0;
  const server = createServer((_, r) => { calls++; r.end(); }).listen(0, '127.0.0.1');
  await new Promise((go) => { server.once('listening', go); });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  for (const code of [
    "import { execSync } from 'node:child_process'; execSync('id');", "import { Worker } from 'node:worker_threads'; new Worker('1', { eval: true });",
    `await fetch('${url}');`, `import http from 'node:http'; http.get('${url}');`, `const { get } = await import('http'); get('${url}');`, `process.getBuiltinModule('http').get('${url}');`,
    "process.binding('tcp_wrap');", `import { createRequire } from 'node:module'; createRequire(import.meta.url)('http').get('${url}');`, "import 'data:text/javascript,import \"node:net\"';",
  ]) assert.ok((await run(code)).error, code);
  server.close();
  assert.equal(calls, 0);
});

test('a script that never ends is stopped', async () => {
  const start = Date.now(), got = await run('while (true) {}', 1000);
  assert.equal(got.stopped, true);
  assert.ok(Date.now() - start < 5000);
});
