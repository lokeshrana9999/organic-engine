// The movable section: a plane through three handle points, posed by presets and sliders or by dragging.
import { ShapeUtils, Vector2 } from 'three';
import { sectionMesh } from '../src/core/index.js';
import { add, boundsOf, cross, dot, length, normalize, rotate, sub } from './geometry.js';

export class SectionTool {
  constructor() {
    this.visible = false;
    this.clip = 'none'; // none | front | back: which side of the plane is hidden
    this.pose = { offset: 0, turn: 0, tip: 0 };
    this.base = null;
    this.preset = 'long';
  }

  /** Places the triangle for a named plane through the socket axis. */
  usePreset(name, frame, positions) {
    this.preset = name;
    this.frame = frame;
    const { u, v, n, origin } = frame, r = boundsOf(positions).radius * 0.62;
    const planes = {
      long: [add(origin, u, r), add(origin, n, r * 1.35), add(origin, u, -r)], // contains the tube axis and u
      cross: [add(origin, v, -r), add(origin, n, r * 1.35), add(origin, v, r)], // contains the tube axis and v
      level: [0, 120, 240].map((a) => { // parallel to the aperture, a little way downstream
        const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180);
        return add(add(add(origin, n, r * 0.25), u, c * r * 0.8), v, s * r * 0.8);
      }),
    };
    this.base = planes[name];
    this.pose = { offset: 0, turn: 0, tip: 0 };
  }

  setPose(patch) { Object.assign(this.pose, patch); }

  /** Takes hand-placed points as the new base. */
  setPoints(points) {
    const area = length(cross(sub(points[1], points[0]), sub(points[2], points[0])));
    if (!(area > 1e-3)) return false; // three points on a line do not define a plane
    this.base = points;
    this.pose = { offset: 0, turn: 0, tip: 0 };
    this.preset = 'custom';
    return true;
  }

  get points() {
    if (!this.base) return null;
    const { offset, turn, tip } = this.pose, axis = this.frame.n, pivot = this.frame.origin;
    let pts = this.base.map((p) => sub(p, pivot));
    pts = pts.map((p) => rotate(p, axis, (turn * Math.PI) / 180));
    const n0 = normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    let hinge = cross(axis, n0);
    hinge = length(hinge) > 1e-6 ? normalize(hinge) : this.frame.v;
    pts = pts.map((p) => rotate(p, hinge, (tip * Math.PI) / 180));
    const n = normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    return pts.map((p) => add(add(p, pivot), n, offset));
  }

  get plane() {
    const pts = this.points;
    if (!pts) return null;
    return { point: [0, 1, 2].map((k) => (pts[0][k] + pts[1][k] + pts[2][k]) / 3), normal: normalize(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))) };
  }

  /** Clipping planes for the viewer: keeps the half space the normal points into. */
  get clipping() {
    if (!this.visible || this.clip === 'none' || !this.base) return [];
    const { point, normal } = this.plane;
    return [{ point, normal: this.clip === 'front' ? normal.map((x) => -x) : normal }];
  }

  cut(mesh) { return this.base ? sectionMesh(mesh, this.plane) : []; }

  /** 2D axes in the plane. The vertical axis follows world z, or y when the plane is level. */
  axes() {
    const { point, normal } = this.plane;
    const z = Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
    const y = normalize(add(z, normal, -dot(z, normal)));
    let x = cross(y, normal);
    if (x[0] < -1e-6 || (Math.abs(x[0]) <= 1e-6 && x[1] < 0)) x = x.map((k) => -k);
    return { origin: point, x, y };
  }

  /** Projects contours to 2D millimetres. Coordinates are measured from the aperture origin. */
  flatten(contours) {
    const { x, y } = this.axes(), o = this.frame.origin;
    return contours.map(({ points, closed }) => ({ closed, points: points.map((p) => { const d = sub(p, o); return [dot(d, x), dot(d, y)]; }) }));
  }

  /** Triangles that fill closed contours, honouring holes, for the cut face of a solid wall. */
  cap(contours) {
    const { x, y, origin } = this.axes(), out = [];
    const loops = contours.filter((c) => c.closed && c.points.length > 2).map(({ points }) => {
      const flat = points.map((p) => { const d = sub(p, origin); return new Vector2(dot(d, x), dot(d, y)); });
      return { points, flat, area: Math.abs(ShapeUtils.area(flat)), depth: 0, holes: [] };
    }).sort((a, b) => b.area - a.area);
    const inside = (q, poly) => {
      let odd = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
      }
      return odd;
    };
    loops.forEach((loop, i) => {
      const parents = loops.slice(0, i).filter((o) => inside(loop.flat[0], o.flat));
      loop.depth = parents.length;
      if (loop.depth % 2) parents.at(-1).holes.push(loop);
    });
    for (const loop of loops.filter((l) => l.depth % 2 === 0)) {
      const outer = ShapeUtils.isClockWise(loop.flat) ? { flat: [...loop.flat].reverse(), points: [...loop.points].reverse() } : loop;
      const holes = loop.holes.map((q) => (ShapeUtils.isClockWise(q.flat) ? q : { flat: [...q.flat].reverse(), points: [...q.points].reverse() }));
      const vertices = [outer, ...holes].flatMap((q) => q.points);
      for (const f of ShapeUtils.triangulateShape(outer.flat, holes.map((q) => q.flat))) out.push(...f.flatMap((k) => vertices[k]));
    }
    return out;
  }
}
