// Bundles the editor into one self-contained HTML file that opens by double click.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sampleKinds } from '../core/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = 'dist/soft-material-compression-studio.html';

const bundle = async (options) => {
  const result = await build({ absWorkingDir: root, bundle: true, minify: true, write: false, target: 'es2022', legalComments: 'none', logLevel: 'warning', ...options });
  return result.outputFiles[0].text;
};

const alias = {
  three: `${root}vendor/three.module.js`,
  'three/addons/OrbitControls.js': `${root}vendor/addons/OrbitControls.js`,
  'three/addons/LineSegments2.js': `${root}vendor/addons/LineSegments2.js`,
  'three/addons/LineSegmentsGeometry.js': `${root}vendor/addons/LineSegmentsGeometry.js`,
  'three/addons/LineMaterial.js': `${root}vendor/addons/LineMaterial.js`,
};

// Review cases, plus the fixtures they use that the core cannot generate by name.
const readJSON = async (path) => JSON.parse(await readFile(root + path, 'utf8'));
const index = await readJSON('examples/index.json');
const files = { 'examples/index.json': index };
for (const { file, fixture } of index.cases) {
  files[`examples/${file}`] = await readJSON(`examples/${file}`);
  const path = fixture.replace('../', '');
  if (!sampleKinds.includes(path.match(/([\w-]+)\.json$/)[1])) files[path] = await readJSON(path);
}

const worker = await bundle({ entryPoints: ['app/validate-worker.js'], format: 'iife' });
const script = await bundle({
  entryPoints: ['app/main.js'],
  format: 'esm',
  alias,
  define: { INLINE_FILES: JSON.stringify(files), INLINE_WORKER: JSON.stringify(worker), 'import.meta.url': '""' },
});
const style = await bundle({ entryPoints: ['app/styles.css'] });
const licence = await readFile(`${root}vendor/THREE-LICENSE.txt`, 'utf8');

// A replacer function keeps "$" sequences in the code literal; "</script" must not end the tag early.
const inline = (html, pattern, text) => {
  if (!pattern.test(html)) throw new Error(`index.html no longer contains ${pattern}`);
  return html.replace(pattern, () => text);
};
let html = await readFile(`${root}index.html`, 'utf8');
html = inline(html, /<link rel="stylesheet"[^>]*>/, `<style>${style}</style>`);
html = inline(html, /<script type="importmap">[\s\S]*?<\/script>\n/, '');
html = inline(html, /<script type="module" src=[^>]*><\/script>/, `<!-- Includes Three.js\n${licence}-->\n<script type="module">${script.replaceAll('</script', '<\\/script')}</script>`);

await mkdir(`${root}dist`, { recursive: true });
await writeFile(root + output, html);
console.log(`${output}: ${(Buffer.byteLength(html) / 1024).toFixed(0)} kB`);
