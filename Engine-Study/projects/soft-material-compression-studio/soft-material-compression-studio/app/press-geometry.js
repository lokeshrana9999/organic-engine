// Solid press body built from the core's press surface: same contact outline, edge profile and slope.
import * as THREE from 'three';

const BODY_HEIGHT = 9;

/** Contact outline as [point, outward normal] pairs. Straight-sided presses get arcs at the corners. */
function rim(press) {
  const points = [];
  for (let i = 0; i < press.outline.length; i += 3) points.push([press.outline[i], press.outline[i + 1]]);
  const [cx, cy] = press.centre;
  if (points.length > 4) return points.map(([x, y]) => [x, y, (x - cx) / Math.hypot(x - cx, y - cy), (y - cy) / Math.hypot(x - cx, y - cy)]);
  return points.flatMap(([x, y]) => {
    const start = Math.atan2(Math.sign(y - cy), Math.sign(x - cx)) - Math.PI / 4;
    return Array.from({ length: 7 }, (_, i) => {
      const a = start + (Math.PI / 2) * (i / 6);
      return [x, y, Math.cos(a), Math.sin(a)];
    });
  });
}

/** {solid: BufferGeometry, edges: Float32Array of segments} for a surface from pressSurface(). */
export function pressGeometry(press) {
  const [cx, cy, z0] = press.centre;
  const slope = press.normal[0] / press.normal[2];
  const base = rim(press);
  const levels = [...press.profile, { outward: press.softness, up: press.softness + BODY_HEIGHT }];
  // The edge profile rises from the tilted plane at the moved point, exactly as the core measures it.
  const rings = levels.map(({ outward, up }) => base.map(([x, y, nx, ny]) => {
    const px = x + nx * outward;
    return [px, y + ny * outward, z0 - slope * (px - cx) + up];
  }));
  const centre = (up) => [cx, cy, z0 + up];

  const triangles = [];
  const n = base.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    triangles.push(centre(0), rings[0][j], rings[0][i]);
    for (let r = 0; r + 1 < rings.length; r++) {
      const [a, b, c, d] = [rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]];
      triangles.push(a, b, c, a, c, d);
    }
    const top = rings.at(-1);
    triangles.push(centre(press.softness + BODY_HEIGHT), top[i], top[j]);
  }
  const solid = new THREE.BufferGeometry();
  solid.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(), 3));
  solid.computeVertexNormals();

  const edges = [];
  for (const ring of [rings[0], rings.at(-1)]) for (let i = 0; i < n; i++) edges.push(...ring[i], ...ring[(i + 1) % n]);
  return { solid, edges: Float32Array.from(edges) };
}
