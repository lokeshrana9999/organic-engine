/**
 * Camera maths shared by the rasteriser, ray probes and the app.
 *
 * camera = {type:'perspective'|'orthographic', position, target, up, fovY (full vertical angle, degrees),
 *           orthoHeight (full vertical extent, du), width, height (px), near?}
 *
 * Pixel convention: continuous coordinates, origin at the top-left corner, x right, y down. Pixel (i,j) covers
 * [i,i+1) x [j,j+1), so its centre is (i+0.5, j+0.5). `depth` is distance along the view direction, not range.
 * near defaults to 1e-4 of the eye-target distance (perspective) or 0 (orthographic).
 */
export function cameraBasis(camera) {
  const { type = 'perspective', position: e, target: t, width, height } = camera;
  const up = camera.up ?? [0, 1, 0];
  if (type !== 'perspective' && type !== 'orthographic') throw new RangeError(`camera: unknown type ${type}`);
  if (!(width > 0 && height > 0)) throw new RangeError('camera: width and height must be positive');
  let fx = t[0] - e[0], fy = t[1] - e[1], fz = t[2] - e[2];
  const dist = Math.hypot(fx, fy, fz);
  if (!(dist > 0 && dist < Infinity)) throw new RangeError('camera: position and target must be finite and distinct');
  fx /= dist; fy /= dist; fz /= dist;
  let rx = fy * up[2] - fz * up[1], ry = fz * up[0] - fx * up[2], rz = fx * up[1] - fy * up[0];
  const rl = Math.hypot(rx, ry, rz);
  // Substituting another up vector would silently roll the held view, so a degenerate one is an error.
  if (!(rl > 1e-12 * Math.hypot(up[0], up[1], up[2]))) throw new RangeError('camera: up is parallel to the view direction');
  rx /= rl; ry /= rl; rz /= rl;
  const ortho = type === 'orthographic';
  let pxPerUnit;
  if (ortho) {
    if (!(camera.orthoHeight > 0)) throw new RangeError('camera: orthographic needs orthoHeight > 0');
    pxPerUnit = height / camera.orthoHeight;
  } else {
    if (!(camera.fovY > 0 && camera.fovY < 180)) throw new RangeError('camera: perspective needs fovY in (0,180) degrees');
    pxPerUnit = height / 2 / Math.tan(camera.fovY * Math.PI / 360);
  }
  const near = camera.near ?? (ortho ? 0 : 1e-4 * dist);
  if (!ortho && !(near > 0)) throw new RangeError('camera: perspective needs near > 0');
  return {
    type, ortho, width, height, distance: dist,
    eye: [e[0], e[1], e[2]], right: [rx, ry, rz], forward: [fx, fy, fz],
    up: [ry * fz - rz * fy, rz * fx - rx * fz, rx * fy - ry * fx],
    /** px per du (orthographic) or px per unit of tan(angle) (perspective). */
    pxPerUnit,
    near,
  };
}

const asBasis = (c) => (c.pxPerUnit !== undefined && c.forward ? c : cameraBasis(c));

/**
 * World point -> [xPx, yPx, depth]. In perspective a point at or behind the eye plane has no image, so x and y are
 * NaN and the (non-positive) depth is still returned. Accepts a camera or a precomputed basis.
 */
export function projectPoint(camera, p) {
  const b = asBasis(camera), { eye, right, up, forward } = b;
  const x = p[0] - eye[0], y = p[1] - eye[1], z = p[2] - eye[2];
  const depth = x * forward[0] + y * forward[1] + z * forward[2];
  if (!b.ortho && !(depth > 0)) return [NaN, NaN, depth];
  const s = b.ortho ? b.pxPerUnit : b.pxPerUnit / depth;
  return [
    b.width / 2 + (x * right[0] + y * right[1] + z * right[2]) * s,
    b.height / 2 - (x * up[0] + y * up[1] + z * up[2]) * s,
    depth,
  ];
}

/** Ray through a continuous pixel coordinate: {origin, direction}, direction of unit length. */
export function cameraRay(camera, xPx, yPx) {
  const b = asBasis(camera), { eye, right, up, forward } = b;
  const u = (xPx - b.width / 2) / b.pxPerUnit, v = (b.height / 2 - yPx) / b.pxPerUnit;
  const off = [0, 1, 2].map((k) => right[k] * u + up[k] * v);
  if (b.ortho) return { origin: [0, 1, 2].map((k) => eye[k] + off[k]), direction: forward.slice() };
  const d = [0, 1, 2].map((k) => forward[k] + off[k]), l = Math.hypot(d[0], d[1], d[2]);
  return { origin: eye.slice(), direction: [d[0] / l, d[1] / l, d[2] / l] };
}
