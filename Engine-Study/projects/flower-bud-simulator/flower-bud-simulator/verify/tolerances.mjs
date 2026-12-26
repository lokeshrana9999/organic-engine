// All tolerances used by the verifier, in mm unless noted. README.md explains each one.
export const TOL = Object.freeze({
  cross: 1e-7,        // a triangle must reach this far to BOTH sides of the other plane, and share a segment this long
  touch: 1e-6,        // exact contact: triangle pairs this close get the deeper overlap test
  contact: 0.02,      // pairs this close or closer are labelled as in contact; the distance itself is always printed (--touch)
  depth: 1e-6,        // a sampled surface point must be this deep inside the other solid to count as overlap
  nudge: 1e-3,        // inward step used to tell coincident solids from solids that only share a face
  projArea: 0.05,     // mm^2, shared silhouette area above which a pair overlaps in projection
  degenerate: 1e-12,  // mm^2, triangle area treated as zero
  fixed: 1e-9,        // allowed movement of "fixed" vertices and of a reproduced pose
  spineDriftPct: 3,   // % target from the brief
  claimPct: 0.5,      // % by which a length or width stated in the snapshot may differ from the measured one
  foldCos: -0.99,     // neighbouring face normals more opposed than this are folded back on each other
  refineLengthPct: 0.5, refineAreaPct: 2, // % change that still counts as converged at double resolution
});
