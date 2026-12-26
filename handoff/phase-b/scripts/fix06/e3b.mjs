import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('e3.mjs', 'utf8');
const go = (a, b) => { if (t.split(a).length !== 2) throw new Error(a); t = t.replace(a, () => b); };
go("      // Seen the other way round the edge is the same, and so is its bulge: its tangents turn their backs and trade places.\n", '');
go('plain(-widths[i] / A, -widths[i + 1] / A)', 'plain(widths[i] / A, widths[i + 1] / A)');
go('swell(w, acrossway, m[0], m[1], wide0), swell(w, acrossway, m[2], m[3], wide1)', 'swell(w, acrossway, m[1], m[0], wide0), swell(w, acrossway, m[3], m[2], wide1)');
go("        // A corner that was not measured is known to be further off than its neighbours, or lies behind one of them.\n        const q = k[j], known = Number.isNaN(perPoint[q]) ? (q < sheet ? q + sheet : q - sheet) : q;\n        if (!Number.isNaN(perPoint[known])) concave",
"        const q = k[j], back = q < sheet ? q + sheet : q - sheet;\n        if (Number.isNaN(perPoint[q]) && Number.isNaN(perPoint[back])) ask(q);\n        const known = Number.isNaN(perPoint[q]) ? back : q;\n        concave");
writeFileSync('e3.mjs', t);
