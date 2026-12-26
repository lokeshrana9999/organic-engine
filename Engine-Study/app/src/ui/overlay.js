// Diagnostic overlays: conflict points, seam state, passive landmarks and the ruler. Hidden unless asked for,
// apart from conflict points of a rejected request.
import { THREE } from './view.js';
export class Overlay {
  constructor(view, layer) { this.view = view; this.layer = layer; this.groups = {}; this.labels = []; }
  clear(k) { this.view.invalidate(); const g = this.groups[k]; if (g) { this.view.overlay.remove(g); g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); delete this.groups[k]; } this.labels = this.labels.filter((l) => { if (l.k !== k) return true; l.el.remove(); return false; }); }
  #group(k) { this.clear(k); const g = this.groups[k] = new THREE.Group(); g.renderOrder = 10; this.view.overlay.add(g); this.view.invalidate(); return g; }
  #mat(c, o = 1) { return new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: o }); }
  label(k, p, text, cls = '') { this.view.invalidate(); const el = document.createElement('div'); el.className = `mark ${cls}`; el.textContent = text; this.layer.append(el); this.labels.push({ k, p: new THREE.Vector3(...p), el }); }
  dots(k, pts, color, r = 1.5) { const g = this.groups[k] ?? this.#group(k), m = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 12, 8), this.#mat(color, 0.95), pts.length), q = new THREE.Matrix4(); pts.forEach((p, i) => m.setMatrixAt(i, q.makeTranslation(...p))); m.renderOrder = 11; m.frustumCulled = false; g.add(m); return g; }
  line(k, pts, color, closed = false) { const g = this.groups[k] ?? this.#group(k), l = new THREE.Line(new THREE.BufferGeometry().setFromPoints((closed ? [...pts, pts[0]] : pts).map((p) => new THREE.Vector3(...p))), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true })); l.renderOrder = 11; l.frustumCulled = false; g.add(l); return g; }
  tube(k, pts, color, r = 0.8) { if (pts.length < 2) return null; const g = this.groups[k] ?? this.#group(k), m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), Math.max(8, pts.length * 2), r, 8), this.#mat(color, 0.9)); m.renderOrder = 11; m.frustumCulled = false; g.add(m); return g; }
  tick() { const { camera, canvas } = this.view, w = canvas.clientWidth, h = canvas.clientHeight, v = new THREE.Vector3(); for (const l of this.labels) { v.copy(l.p).project(camera); l.el.style.left = `${((v.x + 1) / 2) * w}px`; l.el.style.top = `${((1 - v.y) / 2) * h}px`; l.el.style.display = v.z < 1 ? '' : 'none'; } }
}
