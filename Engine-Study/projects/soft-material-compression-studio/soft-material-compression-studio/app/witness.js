// Turns check witnesses (triangle, vertex, edge or point references) into line segments to draw.

const BY_VERTEX = new Set(['min-thickness', 'support-penetration', 'press-penetration', 'stop-left', 'stop-right', 'stop-front', 'stop-back', 'pinned-base', 'finite']);
const BY_EDGE = new Set(['closed', 'manifold', 'oriented']);
const BY_POINT = new Set(['interior-orientation', 'thickness-bound']);
const BY_TRIANGLE = new Set(['inverted-faces', 'press-facets', 'degenerate', 'index-range']);

const CROSS = 2;

/** Segments marking where a failed attempt broke its checks, or null when nothing can be located. */
export function witnessSegments(slot) {
  const { attempt, fixture, pose } = slot;
  if (!attempt || attempt.status === 'ok') return null;
  // Connectivity is shared by all poses of a fixture, so references can be shown on the pose on display.
  const positions = pose?.fixture === fixture ? pose.result.mesh.positions : fixture.mesh.positions;
  const { indices } = fixture.mesh;
  const vertex = (v) => Array.from(positions.subarray(3 * v, 3 * v + 3));
  const cross = (p) => [0, 1, 2].flatMap((k) => [-CROSS, CROSS].flatMap((d) => p.map((x, i) => (i === k ? x + d : x))));
  const outline = (t) => [0, 1, 2].flatMap((e) => [...vertex(indices[3 * t + e]), ...vertex(indices[3 * t + ((e + 1) % 3)])]);

  const groups = attempt.checks.filter((c) => c.status === 'fail').map((c) => [c.id, c.witnesses]);
  if (attempt.failure.code === 'thickness-bound') groups.push(['thickness-bound', attempt.failure.witnesses.filter(Boolean)]);
  const segments = groups.flatMap(([id, witnesses]) => witnesses.flatMap((w) => {
    if (BY_POINT.has(id)) return cross(w);
    if (BY_VERTEX.has(id)) return cross(vertex(w));
    if (BY_EDGE.has(id)) return [...vertex(w[0]), ...vertex(w[1])];
    if (BY_TRIANGLE.has(id)) return outline(w);
    if (id === 'self-intersection') return [...outline(w[0]), ...outline(w[1])];
    return [];
  }));
  return segments.length ? Float32Array.from(segments) : null;
}
