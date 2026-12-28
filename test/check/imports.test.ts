// The checker must share no code with the solvers. This walks every import reachable from src/check
// and fails on anything outside the short list it may use.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const slash = (p: string): string => relative(root, p).replaceAll('\\', '/');

const FILES = [/^src\/check\//, /^src\/contract\//, /^vendor\/study\/gasket\/inspect\//, /^vendor\/study\/gasket\/core\/snapshot\.js$/];
const PACKAGES = new Set(['three-mesh-bvh']);
const allowedFile = (file: string): boolean => FILES.some((r) => r.test(file));

/** Every module name a source file mentions, static or dynamic. Comments are dropped first. */
function importsOf(source: string): { names: string[]; opaque: boolean } {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const names: string[] = [];
  for (const r of [/\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const found of code.matchAll(r)) names.push(found[1]);
  }
  // A computed import could reach anything, so none is allowed at all.
  const opaque = /\b(?:import|require)\s*\(\s*[^'"\s)]/.test(code) || /\bcreateRequire\b|\beval\s*\(|new Function\b/.test(code);
  return { names, opaque };
}

function walk(starts: string[]): { files: Set<string>; problems: string[] } {
  const files = new Set<string>(), problems: string[] = [];
  const queue = [...starts];
  while (queue.length) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!allowedFile(slash(file))) problems.push(`${slash(file)} is not allowed`);
    const { names, opaque } = importsOf(readFileSync(file, 'utf8'));
    if (opaque) problems.push(`${slash(file)} loads code in a way that cannot be followed`);
    for (const name of names) {
      if (isBuiltin(name)) continue;
      if (!name.startsWith('.')) {
        if (!PACKAGES.has(name)) problems.push(`${slash(file)} imports the package ${name}`);
        continue;
      }
      const target = resolve(dirname(file), name);
      if (!existsSync(target)) problems.push(`${slash(file)} imports ${name}, which does not exist`);
      else queue.push(target);
    }
  }
  return { files, problems };
}

test('nothing reachable from the checker is solver code', () => {
  const folder = resolve(root, 'src', 'check');
  const starts = readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).map((f) => resolve(folder, f));
  assert.ok(starts.some((f) => slash(f) === 'src/check/index.ts'));
  const { files, problems } = walk(starts);
  assert.deepEqual(problems, []);
  // Proof that the walk really follows imports into the vendored code.
  assert.ok(files.has(resolve(root, 'vendor/study/gasket/inspect/predicates.js')));
});

test('the walk notices solver code', () => {
  const { problems } = walk([resolve(root, 'vendor/study/leaf/core/index.js')]);
  assert.ok(problems.some((p) => p.startsWith('vendor/study/leaf/core/spine.js')), problems.join('\n'));
  assert.deepEqual(importsOf("import a from './a.js';\nexport { b } from \"./b.js\";\nimport './c.js';\nawait import('./d.js');").names, ['./a.js', './b.js', './c.js', './d.js']);
  assert.equal(importsOf('await import(name)').opaque, true);
});

test('the checker knows nothing of the test kit, and the damage of the kit nothing of the engine', () => {
  const kit = resolve(root, 'test', 'kit'), checker = resolve(root, 'src', 'check'), reached = walk(readdirSync(checker).filter((f) => f.endsWith('.ts')).map((f) => resolve(checker, f))).files;
  assert.deepEqual([...reached].map(slash).filter((f) => f.startsWith('test/')), []);
  // The guard above would notice it.
  assert.ok(!allowedFile(slash(resolve(kit, 'damage.ts'))));
  assert.deepEqual([...walk([resolve(kit, 'damage.ts')]).files].map(slash).sort(), ['src/contract/types.ts', 'test/kit/damage.ts', 'test/support.ts']);
});
