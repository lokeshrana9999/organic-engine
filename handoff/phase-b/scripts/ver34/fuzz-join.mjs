// Verifier: a pipe with a mitred kink at or near its seam (must not pass) beside the same pipe bent along an arc (must not be called creased).
// node fuzz-join.mjs <seed> <count> [old]
const { check, make, rng, bad } = await import(process.argv[4] === 'old' ? './libold.mjs' : './lib.mjs');
const [seed, count] = [+process.argv[2], +process.argv[3]], R = rng(seed * 31337 + 1), t = {};
const add = (k) => { t[k] = (t[k] ?? 0) + 1; };
for (let k = 0; k < count; k++) {
  const r = 1 + 4 * R(), sides = 8 + Math.floor(R() * 33), kink = (8 + 62 * R()) * Math.PI / 180, smooth = R() < 0.4, step = r * (0.08 + 0.4 * R()), twist = R() < 0.5 ? 0 : 0.6 * R(), rho = r * (2 + 3 * R()), jitter = R() < 0.4 ? 0.25 * R() : 0;
  // How far along the pipe the seam lies from the kink, whole rows, at most 0.4 radii.
  const shift = R() < 0.4 ? 0 : Math.trunc((R() * 0.8 - 0.4) * r / step), nb = 12 + shift, na = 12 - shift, band = R() < 0.4 ? 0 : R(), n = na + nb;
  const wave = R() < 0.7 ? 0 : 0.3 * R(); // the seam ring waves up and down along the pipe
  const P = [], T = [];
  // Straight pipe coordinates (angle, s); bent into the xz plane.
  const place = (q, s) => {
    const x = r * Math.cos(q), y = r * Math.sin(q);
    if (smooth) { const L = rho * kink, u = s + L / 2, a = Math.min(kink, Math.max(0, u / rho)), over = u < 0 ? u : u > L ? u - L : 0; const c = [rho - rho * Math.cos(a) + Math.sin(a) * over, 0, rho * Math.sin(a) + Math.cos(a) * over]; return [c[0] + x * Math.cos(a), y, c[2] - x * Math.sin(a)]; }
    // Mitre: both straight pipes are cut at the plane half way between them.
    const m = Math.tan(kink / 2), z = s + (s < 0 ? -1 : s > 0 ? 1 : 0) * 0 - 0; if (s <= 0) return [x, y, z - x * m * (1 + z / (12 * step + 3 * r)) * (z > -(12 * step + 3 * r) ? 1 : 0)];
    const h = z + x * m * Math.max(0, 1 - z / (12 * step + 3 * r)); return [x * Math.cos(kink) + h * Math.sin(kink), y, -x * Math.sin(kink) + h * Math.cos(kink)];
  };
  const rows = []; for (let j = 0; j <= n; j++) rows.push((j - 12 + (j === 0 || j === n || j === 12 || !jitter ? 0 : jitter * (2 * R() - 1))) * step * 1);
  // rows[12] is the kink; the seam is row na.
  for (let j = 0; j <= n; j++) for (let i = 0; i < sides; i++) { const q = 2 * Math.PI * (i + (j % 2) * twist) / sides; P.push(place(q, rows[j])); }
  for (let j = 0; j < n; j++) for (let i = 0; i < sides; i++) { const a = j * sides + i, b = j * sides + (i + 1) % sides; T.push(...((!twist && R() < 0.5 && jitter) || (j % 2 === 0 && twist) ? [[a, b, a + sides], [b, b + sides, a + sides]] : [[a, b, b + sides], [a, b + sides, a + sides]])); }
  const part = T.map((_, i) => (Math.floor(i / (2 * sides)) < na ? 0 : 1));
  for (const [j, up] of [[0, false], [n, true]]) { const c = [0, 1, 2].map((d) => { let s = 0; for (let i = 0; i < sides; i++) s += P[j * sides + i][d]; return s / sides; }), o = P.push(c) - 1; for (let i = 0; i < sides; i++) { const a = j * sides + i, b = j * sides + (i + 1) % sides; T.push(up ? [a, b, o] : [b, a, o]); part.push(up ? 1 : 0); } }
  const s = make([{ name: 'a', P, T }]), m = s.mesh; m.parts = ['a', 'b'].map((name) => ({ ...m.parts[0], name, closed: true })); m.trianglePart = Uint16Array.from(part);
  T.forEach((x, i) => { if (part[i]) for (const v of x) m.vertexPart[v] = 1; });
  for (let j = 1; j < n; j++) if (Math.abs(j - na) * step <= band * r * 0.8 && band) for (let i = 0; i < sides; i++) m.vertexChart[j * sides + i] = 0xffff;
  s.joins = [{ a: 'a', b: 'b', radius: 0.95 * r * Math.cos(Math.PI / sides) }];
  const c = check(s), j = c.items.find((i) => i.name === 'join'), codes = j.issues.map((i) => i.code);
  add(`${smooth ? 'arc' : 'kink'} ${codes.includes('join-crease') ? 'creased' : j.outcome}`);
  if (!smooth && j.outcome === 'pass') console.log(`PASSES A KINK seed ${seed} case ${k}: ${(kink * 57.3).toFixed(1)} deg, r ${r.toFixed(2)} sides ${sides} step/r ${(step / r).toFixed(2)} shift ${shift} rows (${(shift * step / r).toFixed(2)} r) twist ${twist.toFixed(2)} jitter ${jitter.toFixed(2)} band ${band.toFixed(2)} valid ${c.valid} largest ${j.measured.largestCreaseDeg?.toFixed(2)} ${bad(c)}`);
  if (smooth && codes.includes('join-crease')) console.log(`calls an arc creased seed ${seed} case ${k}: bend ${(kink * 57.3).toFixed(1)} deg over radius ${(rho / r).toFixed(2)} r, sides ${sides} step/r ${(step / r).toFixed(2)} twist ${twist.toFixed(2)} jitter ${jitter.toFixed(2)} band ${band.toFixed(2)} observed ${j.issues[0].observed.toFixed(1)}`);
  if (![ 'topology', 'self-crossing' ].every((x) => c.items.find((i) => i.name === x).outcome === 'pass')) add(`(${smooth ? 'arc' : 'kink'} with other trouble: ${bad(c).split(' ')[0]})`);
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(t).sort())));
