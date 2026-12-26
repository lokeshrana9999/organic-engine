// Builds dist/flower-bud-editor.html: one file with the editor, the core, Three.js, the styles and the worker inside.
// It opens straight from disk and makes no network requests.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const alias = { name: 'vendor', setup(b) {
  b.onResolve({ filter: /^three$/ }, () => ({ path: join(root, 'vendor/three/three.module.js') }));
  b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: join(root, 'vendor/three/addons', a.path.slice(13)) }));
} };
const common = { bundle: true, write: false, minify: true, target: 'es2022', legalComments: 'none', charset: 'utf8', absWorkingDir: root, plugins: [alias], logLevel: 'warning' };
const one = async (entry, format, extra = {}) => (await build({ ...common, entryPoints: [entry], format, ...extra })).outputFiles[0].text;

const worker = await one('src/editor/worker.js', 'iife');
const main = await one('src/editor/main.js', 'iife', { logOverride: { 'empty-import-meta': 'silent' } });
const css = await readFile(join(root, 'src/editor/style.css'), 'utf8');
const licence = await readFile(join(root, 'vendor/three/LICENSE'), 'utf8');
const html = await readFile(join(root, 'index.html'), 'utf8');

const inScript = (code) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const swap = (text, find, by) => { if (!find.test(text)) throw new Error(`index.html changed: ${find} not found`); return text.replace(find, () => by); };
let out = swap(html, /<link rel="stylesheet"[^>]*>/, `<style>\n${css}</style>`);
out = swap(out, /<script type="importmap">[\s\S]*?<\/script>\n?/, '');
out = swap(out, /<script type="module"[^>]*><\/script>/, `<script>globalThis.__FLOWER_WORKER_SOURCE__ = ${inScript(JSON.stringify(worker))};</script>\n<script>${inScript(main)}</script>`);
out = out.replace('<head>', () => `<head>\n<!--\nContains Three.js 0.188.0.\n${licence.trim()}\n-->`);
await mkdir(join(root, 'dist'), { recursive: true });
const file = join(root, 'dist/flower-bud-editor.html');
await writeFile(file, out);
console.log(`${file} (${(out.length / 1e6).toFixed(2)} MB)`);
