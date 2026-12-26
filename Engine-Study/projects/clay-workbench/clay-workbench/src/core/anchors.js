// Dyadic anchors: the persistent identity of every vertex in every mesh.
// An anchor is a root (coarse triangle) plus integer barycentrics summing to D.

export const D = 8192; // 2^13: thirteen 1->4 levels, or 26 bisections, before an anchor stops being an integer
const M = D + 1;
const ID_STRIDE = M * M;

export function anchorIdOf(face, b0, b1) {
  return face * ID_STRIDE + b0 * M + b1;
}

export function anchorFromId(id) {
  const face = Math.floor(id / ID_STRIDE);
  const rest = id - face * ID_STRIDE;
  const b0 = Math.floor(rest / M);
  const b1 = rest - b0 * M;
  return { face, bary: [b0, b1, D - b0 - b1] };
}

// Writes [face, b0, b1, b2] of the canonical anchor into out. A point on a shared coarse edge or vertex is
// always described in its lowest incident root, so each point of the surface has exactly one identity and is
// evaluated through exactly one patch (hence identical bits at every resolution).
export function canonicalAnchor(topo, face, b0, b1, b2, out) {
  if (b0 !== 0 && b1 !== 0 && b2 !== 0) {
    out[0] = face; out[1] = b0; out[2] = b1; out[3] = b2;
    return out;
  }
  const corner = b0 === D ? 0 : b1 === D ? 1 : b2 === D ? 2 : -1;
  if (corner >= 0) {
    const v = topo.tri[3 * face + corner];
    out[0] = topo.vertFace[v];
    out[1] = out[2] = out[3] = 0;
    out[1 + topo.vertCorner[v]] = D;
    return out;
  }
  // edge e runs corner e -> e+1; the point is on e when the third coordinate vanishes
  const e = b2 === 0 ? 0 : b0 === 0 ? 1 : 2;
  const g = topo.adj[3 * face + e];
  if (g < 0 || g > face) {
    out[0] = face; out[1] = b0; out[2] = b1; out[3] = b2;
    return out;
  }
  const ge = topo.adjEdge[3 * face + e];
  const ba = e === 0 ? b0 : e === 1 ? b1 : b2; // weight at corner e, which is corner ge+1 of g
  out[0] = g;
  out[1] = out[2] = out[3] = 0;
  out[1 + ((ge + 1) % 3)] = ba;
  out[1 + ge] = D - ba;
  return out;
}

// Face identity: root * 2^29 + [2^28 if the face comes from 1->4 splitting] + sentinel-prefixed path.
// Bisection paths carry one bit per level, 1->4 paths two bits per level.
export const FACE_STRIDE = 2 ** 29;
export const UNIFORM_TAG = 2 ** 28;

export const rootFaceId = (root) => root * FACE_STRIDE + 1;

export function decodeFaceId(id) {
  const root = Math.floor(id / FACE_STRIDE);
  let path = id - root * FACE_STRIDE;
  const uniform = path >= UNIFORM_TAG;
  if (uniform) path -= UNIFORM_TAG;
  const bits = 31 - Math.clz32(path);
  return { root, path, uniform, depth: uniform ? bits / 2 : bits };
}

export function parentFaceId(id) {
  const { root, path, uniform } = decodeFaceId(id);
  if (path === 1) return -1;
  const p = uniform ? path >>> 2 : path >>> 1;
  return root * FACE_STRIDE + p + (uniform && p !== 1 ? UNIFORM_TAG : 0);
}

export function isAncestorFace(ancestor, id) {
  const a = decodeFaceId(ancestor), b = decodeFaceId(id);
  if (a.root !== b.root) return false;
  if (a.path === 1) return true;
  if (a.uniform !== b.uniform || a.depth > b.depth) return false;
  return (b.path >>> ((b.depth - a.depth) * (a.uniform ? 2 : 1))) === a.path;
}
