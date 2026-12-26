// The press: pose over the load/release cycle, contact outline and lower surface.

/** Depth along Y of the plate and the bar. Both overhang every sample on both sides. */
const PRESS_DEPTH = 120;

/** How far past the contact outline the material stays on the contact plane, mm. */
const OVERHANG = 0.8;

/** Travel over which a tilted press reaches its full angle, as a fraction of sample height. */
const TILT_RAMP = 0.05;

/**
 * C2 minimum of a and b that is exact once they differ by k. `share` is the derivative with respect
 * to a: 1 where a is free to grow, 0 where b holds it.
 */
export function smoothMinShare(a, b, k) {
  const gap = Math.abs(a - b);
  if (gap >= k) return { value: Math.min(a, b), share: a < b ? 1 : 0 };
  const h = 1 - gap / k;
  const near = 0.5 * h * h;
  return { value: Math.min(a, b) - (h * h * h * k) / 6, share: a < b ? 1 - near : near };
}

/**
 * Where the press is and which load the shape corresponds to.
 * Release retraces loading; with a residual set the shape stops recovering at `set` of the stroke
 * while the press keeps lifting.
 */
export function poseOf(request, height) {
  const { phase, compression, press, recovery } = request;
  const effectivePhase = phase <= 1 ? phase : 2 - phase;
  const release = phase > 1;
  const shapePhase = release ? Math.max(effectivePhase, recovery.set) : effectivePhase;
  const stroke = compression * height;
  // The press turns while it travels. Turning at zero travel would cut into the resting sample.
  const fullTilt = press.tiltDeg * Math.min(1, compression / TILT_RAMP);
  return {
    phase,
    direction: release ? 'release' : 'load',
    travelMm: stroke * effectivePhase,
    effectivePhase,
    pressZ: height - stroke * effectivePhase,
    tiltDeg: fullTilt * effectivePhase,
    shapePhase,
    shapeTravelMm: stroke * shapePhase,
    shapeTiltDeg: fullTilt * shapePhase,
  };
}

/** Press geometry for one height and angle. */
export function pressGeometry(request, height, travel, tiltDeg) {
  const { type, x, y, width, softness } = request.press;
  const unbounded = request.model === 'calibration';
  const slope = Math.tan((tiltDeg * Math.PI) / 180);
  const z0 = height - travel;
  const hx = width / 2, hy = PRESS_DEPTH / 2;
  const round = type === 'pad';

  const outside = (px, py) => {
    if (unbounded) return 0;
    if (round) return Math.max(0, Math.hypot(px - x, py - y) - hx);
    return Math.hypot(Math.max(0, Math.abs(px - x) - hx), Math.max(0, Math.abs(py - y) - hy));
  };
  const plane = (px) => z0 - slope * (px - x);

  // Soft material does not follow a tight press edge; it hangs from it in a wider curve that grows
  // with depth. It also stays on the contact plane slightly past the outline, so that straight mesh
  // facets across the outline clear the rounded press edge as well as the vertices do.
  const hang = 1.5 * softness + 4 + 0.35 * travel;

  return {
    type, z0, slope, softness, hx, hy, round, x, y, unbounded, outside,
    /** Lower surface of the press body. */
    heightAt: (px, py) => plane(px) + outside(px, py) ** 2 / (2 * softness),
    /** Upper limit used for the material; never above heightAt. */
    drapeAt: (px, py) => plane(px) + Math.max(0, outside(px, py) - OVERHANG) ** 2 / (2 * hang),
  };
}

function outlinePoints(press) {
  const { x, y, hx, hy, round, z0, slope } = press;
  const flat = [];
  if (round) {
    for (let i = 0; i < 96; i++) {
      const a = (2 * Math.PI * i) / 96;
      flat.push([x + hx * Math.cos(a), y + hx * Math.sin(a)]);
    }
  } else flat.push([x - hx, y - hy], [x + hx, y - hy], [x + hx, y + hy], [x - hx, y + hy]);
  const out = new Float64Array(3 * flat.length);
  flat.forEach(([px, py], i) => out.set([px, py, z0 - slope * (px - x)], 3 * i));
  return out;
}

/** The press as drawn: heightAt, contact outline, edge profile, centre and downward normal. */
export function describePress(request, height) {
  const pose = poseOf(request, height);
  const press = pressGeometry(request, height, pose.travelMm, pose.tiltDeg);
  const length = Math.hypot(1, press.slope);
  const arc = [];
  // Circular edge of radius `softness`, from the contact outline to the vertical side.
  for (let i = 0; i <= 12; i++) {
    const a = (Math.PI / 2) * (i / 12);
    arc.push({ outward: press.softness * Math.sin(a), up: press.softness * (1 - Math.cos(a)) });
  }
  return {
    type: press.type,
    heightAt: press.heightAt,
    outline: outlinePoints(press),
    profile: arc,
    centre: [press.x, press.y, press.z0],
    normal: [-press.slope / length, 0, -1 / length],
    tiltDeg: pose.tiltDeg,
    halfExtents: press.round ? [press.hx, press.hx] : [press.hx, press.hy],
    softness: press.softness,
  };
}
