// Collects the studio into one folder that any static web host can serve.
// Usage: node scripts/make-web.mjs <new or empty folder>
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (!process.argv[2]) { console.error('Usage: node scripts/make-web.mjs <new or empty folder>'); process.exit(2); }
const out = resolve(process.argv[2]);
if (existsSync(out) && readdirSync(out).length) { console.error(`${out} is not empty.`); process.exit(2); }
mkdirSync(out, { recursive: true });
for (const part of ['app', 'src', 'vendor/three', 'examples/transfer']) cpSync(join(root, part), join(out, part), { recursive: true, filter: (f) => !/index\.html$|SHA256SUMS$|LICENSE$|expected\.json$/.test(f) });
cpSync(join(root, 'vendor/three/LICENSE'), join(out, 'vendor/three/LICENSE.txt'));
const about = 'Inspection studio for a split gasket mesh. Set the closing travel, skew, taper, crown and offset of a 3D gasket, or open a fault library or a mesh file, and see whether the contact strip is closed, open, faulty or unresolved, with an unrolled seam map, a section, a magnifier and the leak route. Light bench-instrument layout with a matte blue model.';
const page = readFileSync(join(root, 'app/index.html'), 'utf8')
  .replace('</title>', `</title>\n<meta name="claude:search" content="${about}">`)
  .replace('href="./styles.css"', 'href="./app/styles.css"').replace('src="./main.js"', 'src="./app/main.js"').replace('"../vendor/', '"./vendor/');
writeFileSync(join(out, 'index.html'), page);
console.log(`Written: ${out}`);
