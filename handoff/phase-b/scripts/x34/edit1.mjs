import { readFileSync, writeFileSync } from 'node:fs';
const R = 'E:/projects/personal/engine/src/check/';
const edit = (f, pairs) => { let s = readFileSync(R + f, 'utf8'); for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(f + ': ' + s.split(a).length + ' ' + a.slice(0, 80)); s = s.replace(a, () => b); } writeFileSync(R + f, s); };
edit('interval.ts', [
 [`  /** Parts with a declared contact, and for their triangles the others of the same part close to them at any time. */`, `  /**
   * Parts with a declared contact, and for their triangles the others of the same body close to them at any time.
   * The body counts, not the part: the two skins of a leaf may be two parts, and neither is thin by itself.
   */`],
 [`      if (m.part[i] !== m.part[j] || !resting.has(m.part[i])) return;`, `      if (m.part[i] !== m.part[j] && m.bodyOf[i] !== m.bodyOf[j]) return;
      if (!resting.has(m.part[i]) && !resting.has(m.part[j])) return;`],
]);
edit('interval-contact.ts', [
 ['those of its own part that may come within', 'those of its own body that may come within'],
 ['closer than `level` to the far side of its own part.', 'closer than `level` to the far side of its own body.'],
 ['/** Triangles of one part further apart than this, mm, never matter to a contact. */', '/** Triangles of one body further apart than this, mm, never matter to a contact. */'],
]);
edit('contact.ts', [
 [`    const p = triangleP`, ``],
].slice(1));
