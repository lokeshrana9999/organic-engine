// Minimal camera arithmetic for refinement weights (rendering and measurement live in src/metrics).
export function projector(cam) {
  const f = [0, 1, 2].map((i) => cam.target[i] - cam.position[i]), l = Math.hypot(...f);
  const d = f.map((x) => x / l), e = cam.position;
  if (cam.type === 'orthographic') {
    const s = cam.height / cam.orthoHeight;
    return { pxPerUnit: () => s, cosView: (x, y, z, nx, ny, nz) => d[0] * nx + d[1] * ny + d[2] * nz };
  }
  const k = cam.height / 2 / Math.tan((cam.fovY * Math.PI) / 360);
  return {
    pxPerUnit: (x, y, z) => k / Math.max(1e-9, (x - e[0]) * d[0] + (y - e[1]) * d[1] + (z - e[2]) * d[2]),
    cosView: (x, y, z, nx, ny, nz) => { const a = x - e[0], b = y - e[1], c = z - e[2]; return (a * nx + b * ny + c * nz) / Math.hypot(a, b, c); },
  };
}
