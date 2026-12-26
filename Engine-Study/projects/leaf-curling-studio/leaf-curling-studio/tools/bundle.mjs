#!/usr/bin/env node
// Writes dist/leaf-curling-studio.html: the whole editor in one file that opens
// from disk, with no server and no network.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url))), at = (p) => resolve(root, p);
const vendored = { // same mapping as the import map in app/index.html
  name: 'vendored-three',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: at('vendor/three.module.js') }));
    b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: at(`vendor/addons/${a.path.slice('three/addons/'.length)}`) }));
  },
};
const js = await build({ entryPoints: [at('app/main.js')], bundle: true, format: 'esm', target: 'es2022', minify: true, legalComments: 'inline', charset: 'utf8', write: false, plugins: [vendored], logLevel: 'warning' });
const css = await readFile(at('app/styles.css'), 'utf8');
const code = js.outputFiles[0].text.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3C!--');
let html = await readFile(at('app/index.html'), 'utf8');
const swap = (pattern, text) => { if (!pattern.test(html)) throw new Error(`app/index.html no longer contains ${pattern}`); html = html.replace(pattern, () => text); };
swap(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
swap(/<link rel="stylesheet" href="styles.css">/, `<style>\n${css}</style>`);
swap(/<script type="module" src="main.js"><\/script>/, `<script type="module">\n${code}</script>`);
await mkdir(at('dist'), { recursive: true });
await writeFile(at('dist/leaf-curling-studio.html'), html);
console.log(`dist/leaf-curling-studio.html  ${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, self-contained`);
