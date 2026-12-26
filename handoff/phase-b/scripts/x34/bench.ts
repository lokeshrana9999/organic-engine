// node bench.ts <old|new> <kinks> <file filter> <shard/of>: verdicts of the join item on saved fillets, smooth and with a planted crease.
import { readdirSync } from 'node:fs';
import { load, planted } from './plant.ts';
const [which, kinks, filter = '', shard = '0/1'] = process.argv.slice(2);
const R = which === 'old' ? './old/src/check/' : 'file:///E:/projects/personal/engine/src/check/';
const { prepare } = await import(R + 'prepare.ts'), { joinItem } = await import(R + 'join.ts');
const [i0, of] = shard.split('/').map(Number);
const files = readdirSync(new URL('./fillets/', import.meta.url)).filter((f) => new RegExp(filter).test(f)).filter((_, i) => i % of === i0);
for (const f of files) {
  const d = load(new URL('./fillets/' + f, import.meta.url).pathname.slice(1));
  for (const kink of kinks.split(',').map(Number)) {
    const s = planted(d.subject, kink, 0.5 * d.fillet), t0 = performance.now(), it = joinItem(prepare(s.mesh), s), ms = performance.now() - t0;
    const c = it.issues.find((x: any) => x.code === 'join-crease'), u = it.issues.find((x: any) => x.code === 'join-unresolved');
    const [kind, seed, type, share, way, k] = f.replace('.bin', '').split('_');
    console.log(JSON.stringify({ kind, seed: +seed, type, share: +share, way, k: +k, kink, v: c ? 'crease' : u ? 'open' : 'ok', wide: it.issues.some((x: any) => x.code === 'blend-too-wide'), said: +(c ?? u)?.observed?.toFixed(2) || 0, msg: u?.message.match(/: ([\d.]+ degrees, give or take [\d.]+)/)?.[1], at: (c ?? u)?.at?.map((x: number) => +x.toFixed(3)), turn: +d.turn.toFixed(1), ms: Math.round(ms), tri: s.mesh.indices.length / 3 }));
  }
}
