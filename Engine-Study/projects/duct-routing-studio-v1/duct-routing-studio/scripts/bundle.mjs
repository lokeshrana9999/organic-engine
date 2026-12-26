// Writes duct-routing-studio.html: the whole studio in one file that opens from disk without a server.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const { outputFiles } = await build({
  entryPoints: [at('studio/main.js')], bundle: true, write: false, format: 'esm', target: 'es2022', minify: true, legalComments: 'inline', charset: 'utf8',
  alias: { three: at('vendor/three/three.module.js') },
});
// An HTML parser would end the inline script at the first closing tag, even inside a string.
const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script'), style = await readFile(at('studio/style.css'), 'utf8');

let html = await readFile(at('index.html'), 'utf8');
const swap = (from, to) => {
  if (!html.includes(from)) throw new Error(`index.html no longer contains ${from}`);
  html = html.replace(from, () => to);
};
swap('<link rel="stylesheet" href="./studio/style.css">', `<style>\n${style}</style>`);
swap('<script type="importmap">{ "imports": { "three": "./vendor/three/three.module.js" } }</script>\n', '');
swap('<script type="module" src="./studio/main.js"></script>', `<script type="module">\n${script}</script>`);

const out = at('duct-routing-studio.html');
await writeFile(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
