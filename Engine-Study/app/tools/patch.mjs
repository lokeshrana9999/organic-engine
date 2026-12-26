// Small exact-match patch helper for development. import { patch } ...; every search string must exist.
import fs from 'node:fs';
export const patch = (f, pairs) => { let s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); for (const [a, b] of pairs) { if (a.exec ? !a.exec(s) : !s.includes(a)) throw new Error(`${f}: missing ${String(a).slice(0, 90)}`); s = s.replace(a, () => b); } fs.writeFileSync(f, s); };
