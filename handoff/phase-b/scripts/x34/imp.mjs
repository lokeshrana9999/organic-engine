import { readFileSync, writeFileSync } from 'node:fs';
const f = 'E:/projects/personal/engine/test/check/crossings.test.ts'; let s = readFileSync(f, 'utf8');
s = s.replace("import type { Vec3 } from", () => "import { buildTree, pairsOf } from '../../src/check/tree.ts';\nimport type { Vec3 } from").replace("import { triangleDistance }", () => "import { buildBvh, selfPairs } from '../../vendor/study/gasket/inspect/bvh.js';\nimport { triangleDistance }");
writeFileSync(f, s);
