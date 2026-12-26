// Screen-width lines with fixed-capacity buffers that are rewritten in place.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export class FatLine {
  constructor({ color, width = 2, capacity = 512, dashed = false, dash = 3, gap = 2, opacity = 1, depthTest = true, order = 0 }) {
    this.capacity = capacity; this.count = 0;
    this.material = new LineMaterial({ color, linewidth: width, dashed, dashSize: dash, gapSize: gap, transparent: opacity < 1 || !depthTest, opacity, depthTest });
    this.object = new LineSegments2(new LineSegmentsGeometry(), this.material);
    this.object.frustumCulled = false; this.object.renderOrder = order; this.object.visible = false;
    this.#allocate();
  }
  #allocate() {
    const g = new LineSegmentsGeometry(); g.setPositions(new Float32Array(6 * this.capacity));
    this.d = new THREE.InstancedInterleavedBuffer(new Float32Array(2 * this.capacity), 2, 1);
    g.setAttribute('instanceDistanceStart', new THREE.InterleavedBufferAttribute(this.d, 1, 0)); g.setAttribute('instanceDistanceEnd', new THREE.InterleavedBufferAttribute(this.d, 1, 1));
    this.xyz = g.attributes.instanceStart.data; this.object.geometry.dispose(); this.object.geometry = g; g.instanceCount = 0;
  }
  /** Separate segments: [[a, b], ...] with points as [x, y, z]. */
  segments(list, continuous = false) {
    if (list.length > this.capacity) { this.capacity = Math.ceil(list.length * 1.5); this.#allocate(); }
    const x = this.xyz.array, d = this.d.array; let run = 0;
    list.forEach(([a, b], i) => {
      x[6 * i] = a[0]; x[6 * i + 1] = a[1]; x[6 * i + 2] = a[2]; x[6 * i + 3] = b[0]; x[6 * i + 4] = b[1]; x[6 * i + 5] = b[2];
      if (!continuous) run = 0; d[2 * i] = run; run += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); d[2 * i + 1] = run;
    });
    this.xyz.needsUpdate = this.d.needsUpdate = true; this.count = list.length;
    this.object.geometry.instanceCount = list.length; this.object.visible = list.length > 0;
  }
  polyline(points) { const s = []; for (let i = 0; i + 1 < points.length; i++) s.push([points[i], points[i + 1]]); this.segments(s, true); }
  clear() { this.segments([]); }
}
