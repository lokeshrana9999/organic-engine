// Tries to get a wrong 'ok': seeded shoots of random thickness, place and slant across blades of random width and columns.
import * as L from '../verify06/lib.ts';
const N = Number(process.argv[2] ?? 150), tally: Record<string, number> = {};
let ok = 0, wrong = 0, worst = 0, slow = 0, refused = 0, open = 0;
for (let s = 0; s < N; s++) {
  const r = L.rng(s + 9000), b = (x: number, y: number) => x + (y - x) * r(), tip = 0.25 * 10 ** b(0, 0.9), x = b(12, 62), z = b(-16, 16), dx = b(-14, 14), dz = b(-14, 14), end = b(-3, 16);
  const m: any = L.makeTube({ part: 'stem', points: [[130, -20.4, -110], [130, -20.4, 0], [128, -26, 70], [95, -80, 85], [x - dx, -80, 45 + z], [x - dx / 2, -45, z - dz / 2], [x, -12, z], [x + (dx * (end + 12)) / 45, end, z + (dz * (end + 12)) / 45]], radius: [[0, 20], [0.4, 20], [0.55, 5], [0.72, Math.max(tip, 0.8)], [0.85, tip], [1, tip]] });
  if (m.status !== 'ok') { refused++; continue; }
  const spec: any = { part: 'leaf', blade: { length: 260, maxWidth: b(16, 60), thickness: b(0.2, 0.9) }, controls: { cup: b(-10, 20) }, sampling: { across: [4, 6, 8, 12][Math.floor(4 * r())], stations: [160, 240, 320][Math.floor(3 * r())] }, base: { position: [0, 0, 0], direction: [1, 0, 0], facing: [0, 1, 0] } };
  const on = L.carrierObstacle(m.carrier), t = performance.now(), y: any = L.makeLeaf(spec, on); slow = Math.max(slow, performance.now() - t);
  const key = `${y.status} ${y.issues[0]?.code ?? ''}`; tally[key] = (tally[key] ?? 0) + 1;
  if (y.status === 'unverified') open++;
  if (y.status !== 'ok') continue;
  ok++;
  const d = L.deepest(y.carrier, on.clearance, 2600, 160); worst = Math.min(worst, d.d);
  if (d.d < -0.02) { wrong++; console.log(`seed ${s}: 'ok' but ${d.d.toFixed(4)} at ${d.c} ${d.u.toFixed(3)} ${d.v.toFixed(3)}, shoot ${tip.toFixed(2)}`); }
}
console.log({ N, refused, ok, wrong, worst, open, slowMs: slow }, tally);
