// Is a small target disc at the bud centre hidden? Parallel rays from the disc towards each viewer; only petals block.
import { Tree } from './geom.mjs';

export function targetDisc(snap, override = {}) {
  const { P, base } = snap; let b = [0, 0, 0, 0], top = 0;
  if (base) { b = [Infinity, Infinity, -Infinity, -Infinity]; top = -Infinity; for (let v = base.vertexStart; v < base.vertexStart + base.vertexCount; v++) { const x = P[3 * v], y = P[3 * v + 1]; b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; top = Math.max(top, P[3 * v + 2]); } }
  return { center: override.center ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, top + 0.01], radius: override.radius ?? 1.5 };
}

export function coverage(snap, { samples = 600, elevation = 45, center, radius } = {}) {
  const target = targetDisc(snap, { center, radius }), tris = [];
  for (const p of snap.petals) for (let i = 0; i < p.indexCount / 3; i++) tris.push(p.indexStart / 3 + i);
  const tree = new Tree(snap.P, snap.I, tris), e = elevation * Math.PI / 180;
  const dirs = [{ name: 'above', d: [0, 0, 1] }];
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; dirs.push({ name: `oblique ${k * 60}deg`, d: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)] }); }
  const g = Math.PI * (3 - Math.sqrt(5));
  const views = dirs.map(({ name, d }) => {
    let seen = 0; const leaks = [];
    for (let i = 0; i < samples; i++) {
      const r = target.radius * Math.sqrt((i + 0.5) / samples), a = i * g, x = target.center[0] + r * Math.cos(a), y = target.center[1] + r * Math.sin(a);
      if (!tree.ray(x, y, target.center[2], ...d, 0, Infinity, null, true)) { seen++; if (leaks.length < 3) leaks.push([x, y, target.center[2]]); }
    }
    return { view: name, visibleFraction: seen / samples, hidden: seen === 0, leaks };
  });
  return { target, elevation, samples, views, hiddenFromAll: views.every((v) => v.hidden) };
}
