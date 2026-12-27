// Writes test/locked/expected.json again and prints what changed. Tests never run this. A changed value needs its
// reason in the commit and a line under `## deviations` in the plan. On a machine other than the one the results were taken
// on, it only shows how they differ, because a new exact mesh there could come from the machine or from the engine.
// `--new-machine` writes them all the same: use it on a commit whose results are known to be right.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { differences, EXPECTED, lockOf, machine, NAMES, readExpected, sameMachine } from '../test/locked/lock.ts';

const newMachine = process.argv.includes('--new-machine');
const git = (...args) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
const before = existsSync(EXPECTED) ? readExpected() : undefined, here = machine(), exact = !!before && sameMachine(before.machine, here);
if (before && !exact) console.log(`Locked before with ${JSON.stringify(before.machine)}, now with ${JSON.stringify(here)}: exact meshes are not compared.`);
// The commit whose engine made these values: a change that is not committed would make that a lie.
if (git('status', '--porcelain', '--', 'src', 'vendor', 'package-lock.json', 'test/locked/objects.ts', 'test/locked/lock.ts', 'test/locked/recipes')) throw new Error('Commit the changes to the engine and to what is locked first. Nothing was written.');
const locks = {};
let changed = 0;
for (const name of NAMES) {
  const now = locks[name] = lockOf(name), was = before?.locks[name], off = was ? differences(was, now, exact) : ['new'];
  if (!now.valid) throw new Error(`The checker does not call '${name}' valid. Nothing was written.`);
  changed += off.length ? 1 : 0;
  if (was && !exact && (was.sha256 !== now.sha256 || was.vertices !== now.vertices || was.triangles !== now.triangles)) console.log(`${name}: another exact mesh, was ${was.vertices} vertices, ${was.triangles} triangles, ${was.sha256}`);
  console.log(`${name}: ${now.vertices} vertices, ${now.triangles} triangles, ${now.sha256}\n${off.length ? off.map((x) => `  ${x}`).join('\n') : '  unchanged'}`);
}
if (before && exact && !changed) console.log('Nothing changed, so nothing was written.');
else if (before && !exact && !newMachine) { console.log('Nothing was written, because this is another machine. See --new-machine at the top of tools/lock.mjs.'); process.exitCode = 1; }
else {
  const text = JSON.stringify({ machine: here, commit: git('rev-parse', 'HEAD'), locks }, null, 1);
  // One line for each grid, so that a difference between two versions of the file can be read.
  writeFileSync(EXPECTED, `${text.replace(/\[[^\][]*\]/g, (list) => list.replace(/\s+/g, ''))}\n`);
  console.log(`Wrote ${changed} changed results.`);
}
