import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } return () => writeFileSync(R + f, s); };
edit('crease.ts', [
 ['  const tight = Math.max(Math.abs(a.rate), Math.abs(b.rate)) * 2 * blur > TIGHT;', '  const tight = Math.max(Math.abs(a.rate), Math.abs(b.rate)) * 2 * blur > TIGHT || Math.max(Math.abs(a.turn), Math.abs(b.turn)) > SQUARED;'],
 ['/** A bend no tighter than this', '/** A round of fewer than six steps cannot be told from a bar with corners. */\nconst SQUARED = 60 + 1e-6;\n/** A bend no tighter than this'],
])();
