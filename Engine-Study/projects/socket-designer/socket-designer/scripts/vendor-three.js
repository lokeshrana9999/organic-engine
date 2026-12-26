// Copies the Three.js files the editor needs from node_modules into vendor/three,
// so the app runs offline without npm install. Usage: npm run vendor
import { mkdir, copyFile, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'node_modules', 'three');
const to = path.join(root, 'vendor', 'three');

const FILES = [
  'LICENSE',
  'build/three.core.js',
  'build/three.module.js',
  'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/lines/LineMaterial.js',
  'examples/jsm/lines/LineSegments2.js',
  'examples/jsm/lines/LineSegmentsGeometry.js',
];

const { version } = JSON.parse(await readFile(path.join(from, 'package.json'), 'utf8').catch(() => {
  console.error('node_modules/three is missing. Run "npm ci" first.');
  process.exit(1);
}));
if (version !== '0.188.0') {
  console.error(`Expected three 0.188.0, found ${version}.`);
  process.exit(1);
}

await rm(to, { recursive: true, force: true });
const manifest = { package: 'three', version, license: 'MIT', files: {} };
for (const file of FILES) {
  const target = path.join(to, file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(from, file), target);
  manifest.files[file] = createHash('sha256').update(await readFile(target)).digest('hex');
}
await writeFile(path.join(to, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Vendored three ${version}: ${FILES.length} files into vendor/three`);
