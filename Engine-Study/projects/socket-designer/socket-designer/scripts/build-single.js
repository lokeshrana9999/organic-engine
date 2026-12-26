// Packs the editor, Three.js, the fixtures and the presets into one HTML file that runs
// from a double-click or any web page, with no server. Usage: npm run single
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { catalog } from '../server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = (file) => readFile(path.join(root, file), 'utf8');

const files = { 'catalog.json': await catalog(root) };
for (const dir of ['fixtures', 'fixtures/negative', 'presets']) {
  for (const name of await readdir(path.join(root, dir))) if (name.endsWith('.json')) files[`${dir}/${name}`] = JSON.parse(await text(`${dir}/${name}`));
}

const { outputFiles } = await build({
  absWorkingDir: root, bundle: true, write: false, format: 'esm', target: 'es2022', charset: 'utf8', legalComments: 'inline', minifySyntax: true, minifyWhitespace: true,
  stdin: { contents: "import './app/main.js';\nimport './app/single.js';", resolveDir: root },
  alias: { three: './vendor/three/build/three.module.js', 'three/addons': './vendor/three/examples/jsm' },
});

const description = 'Socket Designer is an interactive 3D CAD workbench that fits a pipe socket into a formed sheet-metal panel. Change width, length, offset, tilt and panel flex with sliders, watch the mesh update, and read the checks, cross-sections and curvature. It includes three fixtures, presets, damaged test inputs and a guided review. It runs entirely in the page.';
const script = outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const data = JSON.stringify(files).replace(/</g, '\\u003c');
const icon = `data:image/svg+xml;base64,${Buffer.from(await text('app/icon.svg')).toString('base64')}`;
const swap = (html, from, to) => {
  if (html.split(from).length !== 2) throw new Error(`app/index.html changed: expected exactly one ${from}`);
  return html.replace(from, () => to);
};

let html = await text('app/index.html');
html = swap(html, '<title>Socket Designer</title>', `<title>Socket Designer</title>\n  <meta name="claude:search" content="${description}">`);
html = swap(html, 'href="icon.svg"', `href="${icon}"`);
html = swap(html, '<link rel="stylesheet" href="style.css">', `<style>\n${await text('app/style.css')}</style>`);
html = swap(html, html.match(/<script type="importmap">[\s\S]*?<\/script>/)[0], '');
html = swap(html, '<script type="module" src="main.js"></script>', `<script type="application/json" id="files">${data}</script>\n  <script type="module">${script}</script>`);

const out = path.join(root, 'dist', 'socket-designer.html');
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, html);
console.log(`wrote dist/socket-designer.html, ${(html.length / 1e6).toFixed(1)} MB`);
