import { readFileSync, writeFileSync } from 'node:fs';
let s = readFileSync('feat.mjs', 'utf8');
s = s.replaceAll("return usual ? open(worst.angle) : worst;", "return usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() };").replace("const res = usual ? open(worst.angle) : worst;", "const res: any = usual ? open(worst.angle) : { ...worst, alone: (worst.grid && plain <= DRAWN) || plain - more <= mark / 2 || calm() };");
s = s.replace("put('  return usual", "put('error: 0, alone: calm() } : open(between);', 'error: 0, alone: calm(), f: { plain, near: -1, seen: [between], usual: false, raw: [between, 0], sw: calm() ? 0 : 99 } } as any : open(between);');\nput('  return usual").replace("...c.f });", "alone: c.alone, ...c.f });");
s = s.replace("return res;');", "return res;');").replace("grid: c.grid, e:", "grid: c.grid, alone: c.alone, e:");
writeFileSync('feat3.mjs', s);
let t = readFileSync('share.ts', 'utf8'); if (!t.includes('alone:')) writeFileSync('share.ts', t.replace('grid: c.grid,', 'grid: c.grid, alone: c.alone,'));
let l = readFileSync('look2.mjs', 'utf8'); writeFileSync('look2.mjs', l.replace("logs/only.jsonl', 'utf8').trim().split('\\n')", "logs/only.jsonl', 'utf8').trim().split('\\n').slice(-13)").replace("filter((x) => !x.usual)", "filter((x) => x.alone || x.raw[0] > 60)").replace("grid ${x.grid}", "grid ${x.grid} alone ${x.alone}"));
