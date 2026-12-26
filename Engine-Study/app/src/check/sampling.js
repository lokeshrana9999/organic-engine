// How finely the mesh samples the relief it carries. Counts mesh intervals across every raised line, on the
// vertices themselves; the design asks for five. Reported next to the verdict, because a coarse vein is a
// matter of fidelity and not of validity.
import { heightAt } from '../core/detail.js'; import { wellRows } from '../core/well.js'; import { rowStationsOf } from '../core/leaves.js';
export const WANT = 5;
const runs = (h, wrap) => { const n = h.length, out = [], on = Array.from(h, (x) => x > 0.04); if (on.every(Boolean)) return out; let i = 0; if (wrap) while (on[(i + n - 1) % n] && i < n) i++; for (let k = 0; k < n;) { if (!on[(i + k) % n]) { k++; continue; } let l = 0, top = 0; while (k + l < n && on[(i + k + l) % n]) { top = Math.max(top, h[(i + k + l) % n]); l++; } if (top > 0.12) out.push(l + 1); k += l; } return out; };
const stat = (a) => { a.sort((x, y) => x - y); return a.length ? { lines: a.length, least: a[0], median: a[a.length >> 1], enough: a.filter((x) => x >= WANT).length / a.length } : null; };
export function reliefSampling(r, T, { step = 1 } = {}) {
  const f = T.f, ad = { u: [], v: [] }, cut = [], byRow = new Map(); for (const [, i, j] of T.skin) { if (!byRow.has(i)) byRow.set(i, []); byRow.get(i).push(j); }
  for (const [i, js] of byRow) { if (js.length !== T.G.nTheta || i % (f * step)) continue; for (const j of js) { const a = T.address(i, j); ad.u.push(a[0]); ad.v.push(a[1]); } cut.push(js.length); }
  const h = heightAt(r, 'skin', Float64Array.from(ad.u), Float64Array.from(ad.v)), skin = []; let o = 0; for (const n of cut) { skin.push(...runs(h.subarray(o, o + n), true)); o += n; }
  const rows = wellRows(T.nW).filter((s) => s > 0.1 && s < 0.88), M = T.M, hw = heightAt(r, 'well', Float64Array.from({ length: rows.length * M }, (_, i) => rows[Math.floor(i / M)]), Float64Array.from({ length: rows.length * M }, (_, i) => (i % M) / M)), well = []; rows.forEach((_, k) => well.push(...runs(hw.subarray(k * M, k * M + M), true)));
  const L = T.leaves['R-1'], us = rowStationsOf(L.rows), rib = [], pick = []; for (let k = 8 * f; k < L.rows - 8 * f; k += 5 * f) pick.push(k); const c = L.cols[pick[0]], hr = heightAt(r, 'R-1', Float64Array.from({ length: pick.length * (c + 1) }, (_, i) => us[pick[Math.floor(i / (c + 1))]]), Float64Array.from({ length: pick.length * (c + 1) }, (_, i) => { const e = (2 * (i % (c + 1))) / c - 1, m = Math.abs(e); return Math.sign(e) * (1 - (1 - m) ** 1.4); })); pick.forEach((_, k) => rib.push(...runs(hr.subarray(k * (c + 1), (k + 1) * (c + 1)), false)));
  return { want: WANT, skin: stat(skin), well: stat(well), ribbon: stat(rib) };
}
