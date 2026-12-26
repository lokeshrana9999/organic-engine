import { readFileSync } from 'node:fs';
let s = readFileSync('calm.mjs', 'utf8').replace('[0, 8, 12, 14, 16, 18, 20, 22, 25]', '[16, 18, 20]').replace('x.sw <= calm)', 'x.sw <= calm || x.near <= flat || x.grid)').replace('for (const chain of [4, 6])', 'for (const flat of [1, 2, 2.5, 3, 4]) for (const chain of [6])').replace("'chain', chain", "'flat', flat");
(await import('node:fs')).writeFileSync('calm3.mjs', s);
