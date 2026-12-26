import { cases } from './cases.ts';
import { fileURLToPath } from 'node:url';
const E = 'file:///E:/projects/personal/engine/';
const { manifoldJoin } = await import(E + 'src/join/index.ts'), { savePng } = await import(E + 'tools/render.ts');
const [name, x, y, z, h, fx, fy, fz] = process.argv.slice(2), c = cases[name], a = c.a(), b = c.b();
const r = await manifoldJoin.join({ a: { mesh: a.tessellate(c.e), carrier: a }, b: { mesh: b.tessellate(c.e), carrier: b }, join: { a: a.part, b: b.part, radius: c.r }, edge: c.e });
for (const v of ['key', 'grazing', 'blend']) savePng(fileURLToPath(new URL(`./${name}-${v}.png`, import.meta.url)), r.mesh, { target: [+x, +y, +z], height: +h, from: [+fx, +fy, +fz], ...(v === 'grazing' ? { light: 'grazing', tint: 'plain' } : v === 'blend' ? { tint: 'blend' } : {}) });
