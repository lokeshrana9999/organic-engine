const { fixtures, keeps, read } = await import('file:///E:/projects/personal/engine/test/library/gasket.ts');
let kept = 0;
for (const f of fixtures) { let r: any, k = false; try { r = read(f); k = keeps(f, r); } catch (e: any) { r = { verdict: 'threw ' + e.message, states: [], codes: [] }; } if (k) kept++; console.log(k ? 'kept   ' : 'CHANGED', f.id.padEnd(32), f.category, f.expected.verdict.padEnd(16), r.verdict, r.states.join(), r.codes.join()); }
console.log(kept, 'of', fixtures.length);
