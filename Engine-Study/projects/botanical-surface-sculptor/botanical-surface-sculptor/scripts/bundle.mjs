#!/usr/bin/env node
// Builds dist/botanical-surface-sculptor.html: one self-contained file that opens by double-click.
// The page, styles, Three.js, the editor, the core and the build worker are all inlined.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, 'dist', 'botanical-surface-sculptor.html');
const at = (...p) => join(ROOT, ...p);
const coreDir = process.env.BSS_CORE ? resolve(process.env.BSS_CORE) : null; // development only

const plugins = [{
  name: 'vendored-three',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: at('vendor/three/build/three.module.js') }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: at('vendor/three/addons', a.path.slice('three/addons/'.length)) }));
    if (coreDir) b.onResolve({ filter: /core\/index\.js$/ }, () => ({ path: join(coreDir, 'index.js') }));
  },
}];
// import.meta is only used by the unbundled page to find worker.js; the bundle inlines the worker.
const common = { bundle: true, minify: true, write: false, target: 'es2022', charset: 'utf8', legalComments: 'inline', plugins, logLevel: 'warning',
  logOverride: { 'empty-import-meta': 'silent' } };

const worker = await build({ ...common, entryPoints: [at('src/editor/worker.js')], format: 'iife' });
const app = await build({
  ...common, entryPoints: [at('src/editor/main.js')], format: 'iife',
  define: { __BSS_WORKER_SOURCE__: JSON.stringify(worker.outputFiles[0].text) },
});
const css = await build({ ...common, entryPoints: [at('src/editor/style.css')], loader: { '.svg': 'dataurl' } });

const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
let html = await readFile(at('index.html'), 'utf8');
const swap = (pattern, text) => {
  if (!pattern.test(html)) throw new Error(`index.html no longer contains ${pattern}`);
  html = html.replace(pattern, () => text);
};
swap(/<link rel="stylesheet"[^>]*>/, `<style>${css.outputFiles[0].text}</style>`);
swap(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
swap(/<script type="module" src="[^"]*"><\/script>/, `<script>${safeScript(app.outputFiles[0].text)}</script>`);

await mkdir(at('dist'), { recursive: true });
await writeFile(OUT, html);
console.log(`Wrote ${OUT} (${(html.length / 1024).toFixed(0)} KB)`);
