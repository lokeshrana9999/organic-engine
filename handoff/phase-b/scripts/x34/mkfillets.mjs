// Makes a copy of r4/run3.ts that saves the meshes instead of judging them, so the joint check can be tried on them again and again.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
const S = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/';
copyFileSync(S + 'r4/lib.ts', S + 'x34/lib.ts');
let t = readFileSync(S + 'r4/run3.ts', 'utf8').replaceAll('\r', '');
const swap = (a, b) => { if (!t.includes(a)) throw new Error(a.slice(0, 60)); t = t.replace(a, () => b); };
swap("endsWith('run3.ts')", "endsWith('fillets.ts')");
swap("import { writeFileSync } from 'node:fs';", "import { writeFileSync } from 'node:fs';\nimport { serialize } from 'node:v8';");
const from = t.indexOf('          const m = way(), q = facets(s, m)'), to = t.indexOf('        }\n      }\n    } catch');
t = t.slice(0, from) + `          const m = way(), sub = subject(s, m, kind !== 'leaf' ? ['tube', 'tube'] : ['tube', 'sheet'], !['grid', 'long'].includes(name)); delete sub.resolve;
          writeFileSync('${S}x34/fillets/' + [kind, seed, s.type, s.share, name, k].join('_') + '.bin', serialize({ subject: sub, fillet: s.fillet, turn: facets(s, m).turn }));
` + t.slice(to);
writeFileSync(S + 'x34/fillets.ts', t);
