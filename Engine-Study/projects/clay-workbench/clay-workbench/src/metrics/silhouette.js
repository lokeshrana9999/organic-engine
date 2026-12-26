import { checkMesh, checkLabels } from './mesh.js';
import { cameraBasis } from './camera.js';
import { rasterize, BACKGROUND } from './raster.js';

// Sample buffers are tens of megabytes; faulting them in on every call would cost more than drawing. They are pure
// scratch: fully overwritten before use and never returned.
const scratch = { a: new Int32Array(0), b: new Int32Array(0), z: new Float32Array(0) };
function buffers(n) {
  if (scratch.z.length < n) { scratch.a = new Int32Array(n); scratch.b = new Int32Array(n); scratch.z = new Float32Array(n); }
  return scratch;
}
/** Free the retained scratch buffers (about 69 MB after a 1440x1000 comparison at supersample 2). */
export function releaseSilhouetteBuffers() { scratch.a = scratch.b = new Int32Array(0); scratch.z = new Float32Array(0); }

const CELL = 16; // samples; outline points are bucketed so a query only looks at its own neighbourhood

/**
 * Bidirectional distance, in output pixels, between the depth-tested outlines of two meshes at a fixed camera.
 *
 * The outline of a label is every border between visible samples that carry it and samples that do not: against the
 * background and against other labels in front of or behind it. Labels default to mesh.faceComponent, else one label
 * for the whole mesh; give region labels to include contours where one part of a component hides another. Outlines
 * are compared label by label, so a component that vanishes or changes depth order shows up.
 *
 * Options: labelsRef, labelsTest, supersample (2), searchPx (64).
 * Returns {
 *   status: 'ok' | 'empty' (nothing drawn by either mesh; maxPx is NaN so no limit passes),
 *   maxPx, p95Px (the worse direction of each), refToTest, testToRef: {maxPx, p95Px, samples},
 *   lowerBound: true when some outline had no counterpart within searchPx. maxPx is then searchPx and only a lower
 *     bound; `unmatched` counts such outline samples and `missingLabels` lists labels drawn by one mesh only,
 *   changedPixels (output pixels with any differing sample), changedSamples,
 *   witness: {x, y, label, direction, distancePx, lowerBound} | null, touchesFrame (an outline may continue outside
 *     the image, where nothing was compared), resolutionPx, uncertaintyPx }.
 *
 * Accuracy: outlines are located on a grid of resolutionPx = 1/supersample, each within half a step of the true
 * edge. Distances are therefore quantised and can differ from the true value by up to uncertaintyPx =
 * sqrt(2)/supersample. Zero means "same samples", not "identical". Parts thinner than resolutionPx can be missed.
 */
export function silhouetteDeviation(refMesh, testMesh, camera, { labelsRef = null, labelsTest = null, supersample = 2, searchPx = 64 } = {}) {
  checkMesh(refMesh, 'silhouetteDeviation'); checkMesh(testMesh, 'silhouetteDeviation');
  if (!(Number.isInteger(supersample) && supersample >= 1)) throw new RangeError('silhouetteDeviation: supersample must be a positive integer');
  if (!(searchPx > 0)) throw new RangeError('silhouetteDeviation: searchPx must be positive');
  const la = checkLabels(labelsRef ?? refMesh.faceComponent, refMesh.indices.length / 3, 'silhouetteDeviation');
  const lb = checkLabels(labelsTest ?? testMesh.faceComponent, testMesh.indices.length / 3, 'silhouetteDeviation');
  const basis = cameraBasis(camera), W = Math.round(basis.width * supersample), H = Math.round(basis.height * supersample);
  const { a, b, z } = buffers(W * H);
  rasterize(refMesh, basis, la, supersample, W, H, a, z);
  rasterize(testMesh, basis, lb, supersample, W, H, b, z);

  const oa = outline(a, b, W, H), ob = outline(b, a, W, H);
  const { changedSamples, changedPixels } = countChanged(a, b, W, H, supersample);
  const resolutionPx = 1 / supersample, uncertaintyPx = Math.SQRT2 / supersample;
  const total = oa.total + ob.total, drawn = total > 0 || a[0] !== BACKGROUND || b[0] !== BACKGROUND;
  if (!drawn) {
    const none = { maxPx: NaN, p95Px: NaN, samples: 0 };
    return { status: 'empty', maxPx: NaN, p95Px: NaN, refToTest: none, testToRef: none, lowerBound: false, unmatched: 0, missingLabels: [],
      changedPixels: 0, changedSamples: 0, witness: null, touchesFrame: false, resolutionPx, uncertaintyPx, searchPx };
  }
  const search = 2 * searchPx * supersample; // half-sample units, as used by outline points
  const ab = distances(oa, ob, W, H, search), ba = distances(ob, oa, W, H, search);
  const toPx = (r) => ({ maxPx: Math.min(searchPx, r.max / (2 * supersample)), p95Px: Math.min(searchPx, r.p95 / (2 * supersample)), samples: r.samples });
  const refToTest = toPx(ab), testToRef = toPx(ba);
  const refWorse = ab.max >= ba.max, w = refWorse ? ab : ba;
  const unmatched = ab.unmatched + ba.unmatched;
  const missingLabels = [...oa.labels].filter((l) => !ob.labels.has(l)).concat([...ob.labels].filter((l) => !oa.labels.has(l))).sort((p, q) => p - q);
  if (total === 0 && changedSamples > 0) {
    // The whole frame changed label without any outline in view, so there is nothing to measure a distance to.
    const all = { maxPx: searchPx, p95Px: searchPx, samples: 0 };
    return { status: 'ok', maxPx: searchPx, p95Px: searchPx, refToTest: all, testToRef: all, lowerBound: true, unmatched: changedSamples, missingLabels,
      changedPixels, changedSamples, witness: null, touchesFrame: true, resolutionPx, uncertaintyPx, searchPx };
  }
  return {
    status: 'ok',
    maxPx: Math.max(refToTest.maxPx, testToRef.maxPx), p95Px: Math.max(refToTest.p95Px, testToRef.p95Px),
    refToTest, testToRef, lowerBound: unmatched > 0, unmatched, missingLabels, changedPixels, changedSamples,
    witness: w.max > 0 ? {
      x: w.x / (2 * supersample), y: w.y / (2 * supersample), label: w.label, direction: refWorse ? 'refToTest' : 'testToRef',
      distancePx: Math.min(searchPx, w.max / (2 * supersample)), lowerBound: w.max === Infinity,
    } : null,
    touchesFrame: touchesFrame(a, W, H) || touchesFrame(b, W, H), resolutionPx, uncertaintyPx, searchPx,
  };
}

/**
 * Outline points of `id` in half-sample units (x odd: on a horizontal step, and so on). Points whose label border is
 * also present in `ref` at the same place have distance zero and are only counted; `open` lists the others.
 */
function outline(id, ref, W, H) {
  let px = new Int32Array(8192), py = new Int32Array(8192), pl = new Int32Array(8192), zero = new Uint8Array(8192), n = 0;
  const labels = new Set();
  const grow = () => {
    const g = (o) => { const m = new o.constructor(2 * o.length); m.set(o); return m; };
    px = g(px); py = g(py); pl = g(pl); zero = g(zero);
  };
  const add = (x, y, l, p, q) => {
    if (n === px.length) grow();
    px[n] = x; py[n] = y; pl[n] = l; zero[n] = (p === l) !== (q === l) ? 1 : 0; n++;
    labels.add(l);
  };
  for (let y = 0; y < H; y++) {
    const row = y * W, lastRow = y === H - 1;
    let c = id[row];
    for (let x = 0, i = row; x < W; x++, i++) {
      if (x < W - 1) {
        const r = id[i + 1];
        if (c !== r) {
          if (c !== BACKGROUND) add(2 * x + 2, 2 * y + 1, c, ref[i], ref[i + 1]);
          if (r !== BACKGROUND) add(2 * x + 2, 2 * y + 1, r, ref[i], ref[i + 1]);
        }
        if (!lastRow) {
          const d = id[i + W];
          if (c !== d) {
            if (c !== BACKGROUND) add(2 * x + 1, 2 * y + 2, c, ref[i], ref[i + W]);
            if (d !== BACKGROUND) add(2 * x + 1, 2 * y + 2, d, ref[i], ref[i + W]);
          }
        }
        c = r;
      } else if (!lastRow) {
        const d = id[i + W];
        if (c !== d) {
          if (c !== BACKGROUND) add(2 * x + 1, 2 * y + 2, c, ref[i], ref[i + W]);
          if (d !== BACKGROUND) add(2 * x + 1, 2 * y + 2, d, ref[i], ref[i + W]);
        }
      }
    }
  }
  return { px, py, pl, zero, total: n, labels };
}

function distances(from, to, W, H, search) {
  const { px, py, pl, zero, total } = from, C = 2 * CELL;
  const gw = Math.floor((2 * W) / C) + 1, gh = Math.floor((2 * H) / C) + 1;
  let grid = null;
  const build = () => {
    const start = new Uint32Array(gw * gh + 1), n = to.total;
    const cell = (i) => Math.floor(to.py[i] / C) * gw + Math.floor(to.px[i] / C);
    for (let i = 0; i < n; i++) start[cell(i) + 1]++;
    for (let i = 0; i < gw * gh; i++) start[i + 1] += start[i];
    const fill = start.slice(0, gw * gh), list = new Uint32Array(n);
    for (let i = 0; i < n; i++) list[fill[cell(i)]++] = i;
    return { start, list };
  };
  const nonzero = [];
  let max = 0, x = 0, y = 0, label = null, unmatched = 0;
  for (let i = 0; i < total; i++) {
    if (zero[i]) continue;
    const X = px[i], Y = py[i], L = pl[i];
    let best = search * search, found = false;
    if (to.labels.has(L)) {
      grid ??= build();
      const cx = Math.floor(X / C), cy = Math.floor(Y / C);
      for (let r = 0; ; r++) {
        // Every point in ring r is at least this far away.
        const gap = r === 0 ? 0 : Math.min(X - (cx - r + 1) * C, (cx + r) * C - X, Y - (cy - r + 1) * C, (cy + r) * C - Y);
        if (gap * gap > best || gap > search) break;
        if (cx - r < 0 && cy - r < 0 && cx + r >= gw && cy + r >= gh) break;
        for (let gy = Math.max(0, cy - r); gy <= Math.min(gh - 1, cy + r); gy++) {
          const edgeRow = gy === cy - r || gy === cy + r, step = edgeRow || r === 0 ? 1 : 2 * r;
          for (let gx = cx - r; gx <= cx + r; gx += step) {
            if (gx < 0 || gx >= gw) continue;
            const c = gy * gw + gx;
            for (let k = grid.start[c]; k < grid.start[c + 1]; k++) {
              const j = grid.list[k];
              if (to.pl[j] !== L) continue;
              const dx = to.px[j] - X, dy = to.py[j] - Y, d = dx * dx + dy * dy;
              if (d < best || (d === best && !found)) { best = d; found = true; }
            }
          }
        }
      }
    }
    const d = found ? Math.sqrt(best) : Infinity;
    if (!found) unmatched++;
    nonzero.push(d);
    if (d > max) { max = d; x = X; y = Y; label = L; }
  }
  const sorted = Float64Array.from(nonzero).sort();
  // Quantile over the implicit array [0 x zeros, ...sorted].
  const zeros = total - sorted.length, t = 0.95 * (total - 1), at = (i) => (i < zeros ? 0 : sorted[i - zeros]);
  const i0 = Math.floor(t), i1 = Math.min(total - 1, i0 + 1);
  const p95 = !total ? 0 : at(i0) === at(i1) ? at(i0) : at(i0) + (at(i1) - at(i0)) * (t - i0);
  return { max, p95, samples: total, x, y, label, unmatched };
}

function countChanged(a, b, W, H, ss) {
  let changedSamples = 0, changedPixels = 0;
  const w = Math.ceil(W / ss), mark = new Uint8Array(w);
  for (let y0 = 0; y0 < H; y0 += ss) {
    let any = false;
    for (let i = y0 * W, e = Math.min(H, y0 + ss) * W; i < e; i++) if (a[i] !== b[i]) {
      changedSamples++; any = true; mark[Math.floor((i % W) / ss)] = 1;
    }
    if (any) for (let x = 0; x < w; x++) { changedPixels += mark[x]; mark[x] = 0; }
  }
  return { changedSamples, changedPixels };
}

function touchesFrame(id, W, H) {
  for (let x = 0; x < W; x++) if (id[x] !== BACKGROUND || id[(H - 1) * W + x] !== BACKGROUND) return true;
  for (let y = 0; y < H; y++) if (id[y * W] !== BACKGROUND || id[y * W + W - 1] !== BACKGROUND) return true;
  return false;
}
