import * as THREE from 'three';

const DEG = Math.PI / 180;
export const orthoViews = {
  front: [0, 0], back: [180, 0], right: [90, 0], left: [-90, 0], top: [0, 90], bottom: [0, -90],
};

// Yaw/pitch/distance about a target. Perspective and orthographic share the state, so switching keeps the framing at
// the target plane, and the orientation is built from angles, so exact top and bottom views have no pole problem.
export class CameraRig {
  constructor() {
    this.perspective = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -50, 100);
    this.target = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.distance = 8; this.fov = 32;
    this.isOrtho = false;
    this.held = null;
    this.home = null;
    this.width = this.height = 1;
  }

  get camera() { return this.isOrtho ? this.ortho : this.perspective; }

  setHome(camera, bounds) { this.home = camera; this.bounds = bounds; }

  fromRequest(c) {
    const d = new THREE.Vector3().fromArray(c.position).sub(new THREE.Vector3().fromArray(c.target));
    this.target.fromArray(c.target);
    this.distance = d.length();
    this.yaw = Math.atan2(d.x, d.z) / DEG;
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y / this.distance))) / DEG;
    this.isOrtho = c.type === 'orthographic';
    this.fov = c.fovY ?? 32;
    // Editing zooms by distance; an orthographic request is matched by picking the distance that spans its height.
    if (this.isOrtho && c.orthoHeight) this.distance = c.orthoHeight / 2 / Math.tan(this.fov * DEG / 2);
    this.frameAspect = c.width / c.height;
  }

  state() { return { target: this.target.toArray(), yaw: this.yaw, pitch: this.pitch, distance: this.distance, fov: this.fov, isOrtho: this.isOrtho }; }
  setState(s) {
    if (s.target) this.target.fromArray(s.target);
    for (const k of ['yaw', 'pitch', 'distance', 'fov', 'isOrtho']) if (s[k] !== undefined) this[k] = s[k];
  }

  // The part of the viewport that shows the 1440 x 1000 measured frame, in CSS pixels.
  frameRect() {
    const aspect = this.held.width / this.held.height, margin = 14;
    const w = Math.min(this.width - 2 * margin, (this.height - 2 * margin) * aspect), hgt = w / aspect;
    return { x: (this.width - w) / 2, y: (this.height - hgt) / 2, w, h: hgt };
  }

  apply(width, height) {
    this.width = width; this.height = height;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.pitch * DEG, this.yaw * DEG, 0, 'YXZ'));
    // Without a held frame, keep the whole measured frame visible in narrower windows instead of cropping the sides.
    let halfV = Math.tan(this.fov * DEG / 2);
    const frame = this.frameAspect ?? 1.44;
    if (this.held) halfV *= height / this.frameRect().h;
    else if (width / height < frame) halfV *= frame / (width / height);
    const p = this.perspective, o = this.ortho;
    p.fov = 2 * Math.atan(halfV) / DEG; p.aspect = width / height;
    p.near = Math.max(0.01, this.distance * 0.02); p.far = this.distance + 60;
    const hh = halfV * this.distance;
    o.top = hh; o.bottom = -hh; o.right = hh * width / height; o.left = -o.right; o.near = -40; o.far = this.distance + 60;
    for (const c of [p, o]) {
      c.quaternion.copy(q);
      c.position.set(0, 0, this.distance).applyQuaternion(q).add(this.target);
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
    }
    this.halfV = halfV;
  }

  orbit(dx, dy) {
    this.yaw -= dx * 0.35;
    this.pitch = Math.max(-90, Math.min(90, this.pitch + dy * 0.35));
  }

  pan(dx, dy) {
    const s = 2 * this.halfV * this.distance / this.height;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.target.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
  }

  // Zoom towards the pointer: the point under it stays put on the target plane.
  zoom(factor, nx = 0, ny = 0) {
    const next = Math.max(0.08, Math.min(60, this.distance * factor)), change = this.distance - next;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const s = this.halfV * change;
    this.target.addScaledVector(right, nx * s * this.width / this.height).addScaledVector(up, ny * s);
    this.distance = next;
  }

  ray(xPx, yPx) {
    const nx = xPx / this.width * 2 - 1, ny = 1 - yPx / this.height * 2;
    const q = this.camera.quaternion, hh = this.halfV, aspect = this.width / this.height;
    if (this.isOrtho) {
      const o = new THREE.Vector3(nx * hh * this.distance * aspect, ny * hh * this.distance, 0).applyQuaternion(q).add(this.ortho.position);
      const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      return { origin: o.addScaledVector(d, -40), direction: d };
    }
    return { origin: this.perspective.position.clone(), direction: new THREE.Vector3(nx * hh * aspect, ny * hh, -1).applyQuaternion(q).normalize() };
  }

  project(p, out = new THREE.Vector3()) {
    out.copy(p).project(this.camera);
    return { x: (out.x + 1) / 2 * this.width, y: (1 - out.y) / 2 * this.height, z: out.z };
  }

  pixelsPerUnit(p) {
    if (this.isOrtho) return this.height / (2 * this.halfV * this.distance);
    return this.height / (2 * this.halfV * Math.max(0.01, this.perspective.position.distanceTo(p)));
  }
}
