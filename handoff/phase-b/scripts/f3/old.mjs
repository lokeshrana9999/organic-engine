import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const from = 'E:/projects/personal/engine/test/solvers/leaf/', to = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/f3/oldtest/';
mkdirSync(to, { recursive: true });
for (const f of readdirSync(from)) writeFileSync(to + f, readFileSync(from + f, 'utf8').replaceAll("'../../../src/solvers/leaf/index.ts'", "'../before/index.ts'").replaceAll("'../../../", "'file:///E:/projects/personal/engine/").replaceAll("'../../support.ts'", "'file:///E:/projects/personal/engine/test/support.ts'"));
