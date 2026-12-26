/** Shared mesh validation and index-only connectivity helpers. Nothing here ever compares positions. */

export function checkMesh(mesh, who) {
  if (!mesh || mesh.positions == null || mesh.indices == null) throw new TypeError(`${who}: expected {positions, indices}`);
  if (mesh.positions.length % 3 !== 0) throw new RangeError(`${who}: positions length is not a multiple of 3`);
  if (mesh.indices.length % 3 !== 0) throw new RangeError(`${who}: indices length is not a multiple of 3`);
  return mesh;
}

export function checkLabels(labels, faceCount, who) {
  if (labels == null) return null;
  if (typeof labels.length !== 'number') throw new TypeError(`${who}: labels must be a per-face array`);
  if (labels.length !== faceCount) throw new RangeError(`${who}: ${labels.length} labels for ${faceCount} faces`);
  return labels;
}

/** CSR vertex -> incident faces, over all faces or the listed subset. */
export function vertexFaces(indices, vertexCount, faces = null) {
  const start = new Uint32Array(vertexCount + 1);
  const n = faces ? faces.length : indices.length / 3;
  for (let i = 0; i < n; i++) {
    const o = 3 * (faces ? faces[i] : i);
    start[indices[o] + 1]++; start[indices[o + 1] + 1]++; start[indices[o + 2] + 1]++;
  }
  for (let v = 0; v < vertexCount; v++) start[v + 1] += start[v];
  const fill = start.slice(0, vertexCount), list = new Uint32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const f = faces ? faces[i] : i, o = 3 * f;
    list[fill[indices[o]]++] = f; list[fill[indices[o + 1]]++] = f; list[fill[indices[o + 2]]++] = f;
  }
  return { start, list };
}

/** Quantile of an ascending array with linear interpolation; NaN when empty so that comparisons fail safe. */
export function quantile(sorted, q) {
  const n = sorted.length;
  if (!n) return NaN;
  const t = q * (n - 1), i = Math.floor(t), j = Math.min(n - 1, i + 1);
  return i === j || sorted[i] === sorted[j] ? sorted[i] : sorted[i] + (sorted[j] - sorted[i]) * (t - i);
}
