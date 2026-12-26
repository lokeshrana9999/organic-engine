// Copies the leaf solver as it is now to f3/<name>, with its imports pointing back at the project.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const from = 'E:/projects/personal/engine/src/solvers/leaf/', to = `C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/${process.argv[2]}/`;
mkdirSync(to, { recursive: true });
for (const f of readdirSync(from)) writeFileSync(to + f, readFileSync(from + f, 'utf8').replaceAll("'../../", "'file:///E:/projects/personal/engine/src/"));
