// Writes test/locked/expected.json again and prints what changed. Tests never run this. A changed value needs its
// reason in the commit and a line under `## deviations` in the plan.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { differences, EXPECTED, lockOf, machine, NAMES, readExpected, sameMachine } from '../test/locked/lock.ts';

const git = (...args) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
const before = existsSync(EXPECTED) ? readExpected() : undefined, here = machine(), exact = !!before && sameMachine(before.machine, here);
if (before && !exact) console.log(`Locked before with ${JSON.stringify(before.machine)}, now with ${JSON.stringify(here)}: exact meshes are not compared.`);
const locks = {};
let changed = 0;
for (const name of NAMES) {
  const now = locks[name] = lockOf(name), was = before?.locks[name], off = was ? differences(was, now, exact) : ['new'];
  if (!now.valid) throw new Error(`The checker does not call '${name}' valid. Nothing was written.`);
  changed += off.length ? 1 : 0;
  console.log(`${name}: ${now.vertices} vertices, ${now.triangles} triangles, ${now.sha256}\n${off.length ? off.map((x) => `  ${x}`).join('\n') : '  unchanged'}`);
}
if (before && exact && !changed) console.log('Nothing changed, so nothing was written.');
else {
  // The commit whose engine made these values: a change of src/ that is not committed would make that a lie.
  if (git('status', '--porcelain', '--', 'src', 'vendor', 'package-lock.json')) throw new Error('Commit the changes under src/ first. Nothing was written.');
  const text = JSON.stringify({ machine: here, commit: git('rev-parse', 'HEAD'), locks }, null, 1);
  // One line for each grid, so that a difference between two versions of the file can be read.
  writeFileSync(EXPECTED, `${text.replace(/\[[^\][]*\]/g, (list) => list.replace(/\s+/g, ''))}\n`);
  console.log(`Wrote ${changed} changed results.`);
}
