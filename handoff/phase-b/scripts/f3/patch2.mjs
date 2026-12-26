import { readFileSync, writeFileSync } from 'node:fs';
const file = 'E:/projects/personal/engine/src/solvers/leaf/spine.ts';
let t = readFileSync(file, 'utf8');
const swap = (a, b) => { const n = t.split(a).length - 1; if (n !== 1) throw new Error(`${n} matches: ${a.slice(0, 80)}`); t = t.replace(a, () => b); };
swap("  if (!(on.clearance(root.P) >= d0)) return fail(", `  const room = on.clearance(root.P);
  // No answer is not the same as no room: nothing is known about whether the leaf is possible.
  if (!Number.isFinite(room)) return fail('numerical-failure', 'no-distance', \`'\${on.part}' gives no distance at the root of '\${leaf.part}'.\`, { hint: 'Move the root a little.' });
  if (room < d0) return fail(`);
swap("{ observed: on.clearance(root.P), limit: d0", "{ observed: room, limit: d0");
swap("sights = grazes(on, d0, mad(root.P, root.T, pivot), root, sg, REACH * L);\n", `eye = mad(root.P, root.T, pivot), sights = grazes(on, d0, eye, root, sg, REACH * L);
  if (!sights && !Number.isFinite(on.clearance(eye))) return fail('numerical-failure', 'no-distance', \`'\${on.part}' gives no distance just ahead of the root of '\${leaf.part}'.\`, { at: eye, hint: 'Move the root a little.' });
`);
writeFileSync(file, t);
