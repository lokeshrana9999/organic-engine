// Copies the prototype solver sources from Engine-Study (read-only) into vendor/study,
// byte for byte, and records a SHA-256 for each file.
// Usage: node tools/vendor-study.mjs           copy and rewrite the checksum list
//        node tools/vendor-study.mjs --check   compare only, write nothing
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const STUDY = join(root, 'Engine-Study');
export const VENDOR = join(root, 'vendor', 'study');
export const LIST = join(VENDOR, 'CHECKSUMS.json');

const P = 'projects';
/** [folder or file inside Engine-Study, target inside vendor/study] */
const SOURCES = [
  [`${P}/botanical-surface-sculptor/botanical-surface-sculptor/src/core`, 'botanical/core'],
  [`${P}/clay-workbench/clay-workbench/src/core`, 'clay/core'],
  [`${P}/clay-workbench/clay-workbench/src/metrics`, 'clay/metrics'],
  [`${P}/clay-workbench/clay-workbench/fixtures/transfer-sleeve.json`, 'clay/fixtures/transfer-sleeve.json'],
  [`${P}/duct-routing-studio-v1/duct-routing-studio/core`, 'duct/core'],
  [`${P}/flower-bud-simulator/flower-bud-simulator/src/core`, 'bud/core'],
  [`${P}/gasket-closure-bench-v1/gasket-closure-bench/src`, 'gasket'],
  [`${P}/leaf-curling-studio/leaf-curling-studio/core`, 'leaf/core'],
  [`${P}/socket-designer/socket-designer/src/core`, 'socket/core'],
  [`${P}/soft-material-compression-studio/soft-material-compression-studio/core`, 'soft/core'],
];

const slash = (p) => p.replaceAll('\\', '/');
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function walk(path) {
  if (!existsSync(path)) throw new Error(`missing source: ${path}`);
  try {
    return readdirSync(path, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name));
  } catch (error) {
    if (error.code === 'ENOTDIR') return [path];
    throw error;
  }
}

/** Every vendored file: { target, source, sha256 of the original }. Needs Engine-Study. */
export function originals() {
  return SOURCES.flatMap(([from, to]) => {
    const base = join(STUDY, from);
    return walk(base).map((file) => {
      const inner = slash(relative(base, file));
      return {
        target: inner ? `${to}/${inner}` : to,
        source: slash(relative(STUDY, file)),
        sha256: sha(file),
      };
    });
  }).sort((a, b) => (a.target < b.target ? -1 : 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = originals();
  if (process.argv.includes('--check')) {
    const bad = files.filter((f) => !existsSync(join(VENDOR, f.target)) || sha(join(VENDOR, f.target)) !== f.sha256);
    for (const f of bad) console.error(`differs: ${f.target}`);
    console.log(`${files.length - bad.length} of ${files.length} match`);
    process.exit(bad.length ? 1 : 0);
  }
  for (const f of files) {
    const out = join(VENDOR, f.target);
    mkdirSync(dirname(out), { recursive: true });
    cpSync(join(STUDY, f.source), out);
  }
  writeFileSync(LIST, `${JSON.stringify(files, null, 1)}\n`);
  console.log(`copied ${files.length} files`);
}
