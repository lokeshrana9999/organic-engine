// node wait.mjs <text> : returns when exits.txt contains it, or after 9 minutes
import { readFileSync } from 'node:fs';
const f = 'C:/Users/lokes/AppData/Local/Temp/claude/s/622419409127/scratchpad/fbud/final/exits.txt', end = Date.now() + 540e3;
const look = () => { const t = readFileSync(f, 'utf8'); if (t.includes(process.argv[2]) || Date.now() > end) console.log(t); else setTimeout(look, 3000); };
look();
