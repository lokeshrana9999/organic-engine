// Builds dist/clay-workbench.html: the whole editor in one file that opens by double-click, with no network access.
// Usage: node scripts/build-app.mjs
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureFiles } from '../src/app/store.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => join(root, ...p);
const bundle = async (entry) => {
  const out = await build({
    entryPoints: [at(entry)], bundle: true, write: false, minify: true, legalComments: 'none', format: 'iife', target: 'es2022', charset: 'ascii',
    alias: { three: at('vendor/three/three.module.js') }, logOverride: { 'empty-import-meta': 'silent' },
  });
  return out.outputFiles[0].text;
};
// Inline scripts end at the first closing tag, wherever it appears.
const safe = (text) => text.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

const [main, worker, css, html, licence] = await Promise.all([
  bundle('src/app/main.js'), bundle('src/app/worker.js'), readFile(at('src/app/styles.css'), 'utf8'), readFile(at('index.html'), 'utf8'), readFile(at('vendor/three/LICENSE'), 'utf8'),
]);
const fixtures = [];
for (const [name] of fixtureFiles) fixtures.push(`<script type="application/json" id="fixture-${name}">${JSON.stringify(JSON.parse(await readFile(at('fixtures', `${name}.json`), 'utf8'))).replace(/</g, '\\u003c')}</script>`);

const page = html
  .replace(/<link rel="stylesheet"[^>]*>\n/, () => `<style>\n${css}</style>\n`)
  .replace(/<script type="importmap">.*?<\/script>\n/, () => `<!-- Includes three.js 0.188.0\n${licence.trim()}\n-->\n`)
  .replace(/<script type="module"[^>]*><\/script>/, () => `${fixtures.join('\n')}\n<script type="text/plain" id="worker-source">${safe(worker)}</script>\n<script>${safe(main)}</script>`);
if (/src="src\/app|href="src\/app|from ?["']three/.test(page)) throw new Error('An external reference survived in the single-file build');
await mkdir(at('dist'), { recursive: true });
await writeFile(at('dist/clay-workbench.html'), page);
console.log(`dist/clay-workbench.html  ${(Buffer.byteLength(page) / 1e6).toFixed(2)} MB`);
