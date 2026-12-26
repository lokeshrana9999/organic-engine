// The 3D scene for one sample: body, marks, outlines, press, support, stops, section and witnesses.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/LineMaterial.js';
import { boundingBox } from '../core/index.js';
import { lookupTable } from './colour.js';
import { Topology, capFromLoops, cutAway, indexLoops, loopsToSegments, toCorners, viewOutline } from './geometry.js';
import { pressGeometry } from './press-geometry.js';

const COLOUR = {
  gel: '#2c68b4',
  gelStale: '#8a9bb0',
  gelCut: '#8fb4e0',
  mapCut: '#c9d0d8',
  wireFill: '#eef2f7',
  wire: '#1d4f91',
  ink: '#14202e',
  ghost: '#5b6876',
  press: '#343b44',
  stop: '#a5803a',
  stopEdge: '#735517',
  support: '#d5dbe1',
  section: '#0f6b66',
  witness: '#b3261e',
};

const HAIR = 0.02;

/** Screen-width line segments. */
class FatLines extends LineSegments2 {
  constructor({ colour, width, opacity = 1, onTop = false, order = 0 }) {
    super(
      new LineSegmentsGeometry(),
      new LineMaterial({
        color: colour,
        linewidth: width,
        transparent: opacity < 1 || onTop,
        opacity,
        depthTest: !onTop,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -30 * (order + 1),
      }),
    );
    this.renderOrder = order;
    this.frustumCulled = false;
    this.visible = false;
  }

  set(segments) {
    this.geometry.dispose();
    this.geometry = new LineSegmentsGeometry();
    this.count = segments.length / 6;
    if (this.count) this.geometry.setPositions(segments);
  }

  show(on) {
    this.visible = on && this.count > 0;
  }
}

function mapMaterial(kind) {
  const table = new THREE.DataTexture(lookupTable(kind), 256, 1);
  table.minFilter = table.magFilter = THREE.LinearFilter;
  table.needsUpdate = true;
  return new THREE.ShaderMaterial({
    uniforms: { table: { value: table }, low: { value: 0 }, high: { value: 1 } },
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    vertexShader: `
      attribute float value;
      varying float vValue;
      varying vec3 vNormal;
      void main() {
        vValue = value;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    // Shading stays mild so a colour on the surface can still be matched with the legend.
    fragmentShader: `
      uniform sampler2D table;
      uniform float low, high;
      varying float vValue;
      varying vec3 vNormal;
      void main() {
        float t = clamp((vValue - low) / (high - low), 0.0, 1.0);
        vec3 colour = texture2D(table, vec2((t * 255.0 + 0.5) / 256.0, 0.5)).rgb;
        float light = 0.86 + 0.14 * clamp(dot(normalize(vNormal), normalize(vec3(-0.35, 0.8, 0.5))), 0.0, 1.0);
        gl_FragColor = vec4(colour * light, 1.0);
      }`,
  });
}

const surface = (colour, options = {}) =>
  new THREE.MeshStandardMaterial({
    color: colour, roughness: 0.78, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...options,
  });

export class SampleView {
  constructor() {
    this.scene = new THREE.Scene();
    this.#lights();
    this.#support();

    this.materials = {
      matte: surface(COLOUR.gel),
      displacement: mapMaterial('displacement'),
      strain: mapMaterial('strain'),
      wire: new THREE.MeshBasicMaterial({ color: COLOUR.wireFill, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    };
    this.body = new THREE.Mesh(new THREE.BufferGeometry(), this.materials.matte);
    this.body.castShadow = true;
    this.cap = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: COLOUR.gelCut, side: THREE.DoubleSide }));
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: COLOUR.wire, transparent: true, opacity: 0.55 }));

    const disc = new THREE.SphereGeometry(1, 14, 8);
    this.dotHalo = this.#instanced(disc, '#ffffff');
    this.dots = this.#instanced(disc, COLOUR.ink);

    this.lines = {
      rings: new FatLines({ colour: COLOUR.ink, width: 1.6, order: 2 }),
      restOutline: new FatLines({ colour: COLOUR.ghost, width: 1.4, opacity: 0.75, onTop: true, order: 6 }),
      outline: new FatLines({ colour: COLOUR.ink, width: 1.3, order: 1 }),
      contactCasing: new FatLines({ colour: COLOUR.ink, width: 4.2, order: 3 }),
      contact: new FatLines({ colour: '#ffffff', width: 2, order: 4 }),
      section: new FatLines({ colour: COLOUR.section, width: 3, order: 5 }),
      sectionFrame: new FatLines({ colour: COLOUR.section, width: 1.4, order: 1 }),
      trails: new FatLines({ colour: COLOUR.ink, width: 1.8, onTop: true, order: 8 }),
      pressEdges: new FatLines({ colour: COLOUR.press, width: 1.4, order: 1 }),
      stopEdges: new FatLines({ colour: COLOUR.stopEdge, width: 1.4, order: 1 }),
      witness: new FatLines({ colour: COLOUR.witness, width: 2.6, onTop: true, order: 9 }),
    };

    // The press underside lies exactly on the pressed surface; pushing it back lets the sample win there.
    this.press = new THREE.Mesh(new THREE.BufferGeometry(), surface(COLOUR.press, { roughness: 0.55, transparent: true, polygonOffsetFactor: 3, polygonOffsetUnits: 12 }));
    this.press.renderOrder = 7;
    this.stops = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: COLOUR.stop, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.stops.renderOrder = 7;
    this.sectionHandle = new THREE.Mesh(new THREE.SphereGeometry(3, 24, 16), new THREE.MeshBasicMaterial({ color: COLOUR.section }));
    this.sectionHandle.name = 'section-handle';

    this.scene.add(this.body, this.cap, this.wire, this.dotHalo, this.dots, this.press, this.stops, this.sectionHandle, ...Object.values(this.lines));
    this.shown = null;
  }

  #lights() {
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#a7b4c4', 1.9));
    const key = new THREE.DirectionalLight('#ffffff', 2.1);
    key.position.set(-90, -110, 190);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0006;
    Object.assign(key.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 20, far: 420 });
    this.scene.add(key);
  }

  #support() {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(200, 140, 4).translate(0, 0, -2 - HAIR), surface(COLOUR.support, { roughness: 1, transparent: true }));
    plate.receiveShadow = true;
    const points = [];
    for (let x = -100; x <= 100; x += 10) points.push(x, -70, 0, x, 70, 0);
    for (let y = -70; y <= 70; y += 10) points.push(-100, y, 0, 100, y, 0);
    const grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)),
      new THREE.LineBasicMaterial({ color: '#8d9aa8', transparent: true, opacity: 0.35 }),
    );
    this.support = plate;
    this.supportGrid = grid;
    this.scene.add(plate, grid);
  }

  #instanced(geometry, colour) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color: colour }), 1);
    mesh.count = 0;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Give an instanced mesh room for n instances. */
  #resize(name, n) {
    const old = this[name];
    if (old.instanceMatrix.count < n) {
      const next = new THREE.InstancedMesh(old.geometry, old.material, n);
      next.frustumCulled = false;
      next.renderOrder = old.renderOrder;
      this.scene.remove(old);
      this.scene.add(next);
      old.dispose();
      this[name] = next;
    }
    this[name].count = n;
    return this[name];
  }

  /**
   * Show a pose: {result, fixture, press (core press surface), stale, witnesses}.
   * view: {surface, show, range, section, cutaway}. sectionLoops: current outlines on the section plane.
   */
  update(pose, view, sectionLoops) {
    const { result, fixture } = pose;
    const { positions, indices, restPositions } = result.mesh;
    if (this.fixture !== fixture) {
      this.fixture = fixture;
      this.topology = new Topology(indices, restPositions);
      this.restNormals = this.topology.cornerNormals(restPositions);
      this.restBounds = boundingBox(restPositions);
    }
    if (this.shown !== result) {
      this.shown = result;
      this.normals = this.topology.cornerNormals(positions);
      this.corners = {
        positions: toCorners(positions, indices, 3),
        normals: this.normals,
        displacement: toCorners(result.fields.displacementMagnitude, indices, 1),
        strain: toCorners(result.fields.arealStrain, indices, 1),
      };
    }
    this.view = view;
    const cut = view.cutaway ? { axis: view.section.axis === 'x' ? 0 : 1, offset: view.section.offset, side: view.section.axis === 'x' ? 1 : -1 } : null;
    this.#body(pose, cut, sectionLoops);
    this.#marks(result, fixture);
    this.#press(pose);
    this.#stops(result, pose);
    this.#section(sectionLoops);
    this.#witnesses(pose);
  }

  #body(pose, cut, sectionLoops) {
    const { view, corners } = this;
    const kind = view.surface;
    let soup = { positions: corners.positions, normals: corners.normals, values: corners[kind] ?? corners.displacement };
    if (cut) soup = cutAway(soup, cut.axis, cut.offset, cut.side);
    setAttributes(this.body.geometry, { position: [soup.positions, 3], normal: [soup.normals, 3], value: [soup.values, 1] });
    this.body.material = this.materials[kind];
    if (kind === 'matte') this.materials.matte.color.set(pose.stale ? COLOUR.gelStale : COLOUR.gel);
    if (view.range && this.body.material.uniforms) {
      this.body.material.uniforms.low.value = view.range[0];
      this.body.material.uniforms.high.value = view.range[1];
    }

    this.cap.visible = Boolean(cut);
    if (cut) {
      setAttributes(this.cap.geometry, { position: [capFromLoops(sectionLoops, cut.axis), 3] });
      this.cap.material.color.set(kind === 'matte' && !pose.stale ? COLOUR.gelCut : COLOUR.mapCut);
    }

    this.wire.visible = kind === 'wire';
    if (this.wire.visible) {
      const { edges } = this.topology;
      const points = new Float32Array(edges.length * 3);
      const p = pose.result.mesh.positions;
      for (let i = 0; i < edges.length; i++) for (let k = 0; k < 3; k++) points[3 * i + k] = p[3 * edges[i] + k];
      setAttributes(this.wire.geometry, { position: [points, 3] });
    }

    // Marks on the removed side are clipped by the same plane.
    const normal = new THREE.Vector3();
    if (cut) normal.setComponent(cut.axis, -cut.side);
    const planes = cut ? [new THREE.Plane(normal, cut.offset * cut.side + 0.05)] : null;
    const clipped = [this.wire, this.lines.rings, this.lines.outline, this.lines.contact, this.lines.contactCasing, this.dots, this.dotHalo, this.lines.trails];
    for (const object of clipped) object.material.clippingPlanes = planes;
  }

  #marks(result, fixture) {
    const { show, surface: kind } = this.view;
    const { positions } = result.mesh;
    const onMap = kind !== 'matte';
    const count = show.dots ? fixture.anchors.length : 0;
    const radius = 1;
    const matrix = new THREE.Matrix4();
    const normal = new THREE.Vector3();
    const up = new THREE.Vector3(0, 0, 1);
    const spin = new THREE.Quaternion();
    const at = new THREE.Vector3();
    this.anchorNormals = fixture.anchors.map((anchor) => {
      const n = new THREE.Vector3();
      for (let k = 0; k < 3; k++) n.addScaledVector(new THREE.Vector3().fromArray(this.normals, 3 * (3 * anchor.triangle + k)), anchor.bary[k]);
      return n.normalize();
    });
    for (const [name, r, thick, on] of [['dots', radius, 0.16, true], ['dotHalo', radius + 0.45, 0.1, onMap]]) {
      const mesh = this.#resize(name, on ? count : 0);
      for (let i = 0; i < mesh.count; i++) {
        normal.copy(this.anchorNormals[i]);
        spin.setFromUnitVectors(up, normal);
        at.fromArray(result.anchors.current, 3 * i);
        mesh.setMatrixAt(i, matrix.compose(at, spin, new THREE.Vector3(r, r, thick)));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    this.lines.rings.set(loopsToSegments(result.markedSections.flatMap((m) => m.loops.map((l) => l.current))));
    this.lines.rings.show(show.rings);

    const contacts = Object.entries(result.contact).filter(([, patch]) => patch?.loops?.length);
    const segments = loopsToSegments(contacts.flatMap(([, patch]) => indexLoops(patch.loops, positions)));
    for (const line of [this.lines.contactCasing, this.lines.contact]) {
      line.set(segments);
      line.show(show.contact);
    }
  }

  #press({ press }) {
    this.press.geometry.dispose();
    const { solid, edges } = pressGeometry(press);
    this.press.geometry = solid;
    this.lines.pressEdges.set(edges);
    this.press.visible = this.view.show.press;
    this.lines.pressEdges.show(this.view.show.press);
    this.pressUp = new THREE.Vector3().fromArray(press.normal).negate();
    this.pressCentre = new THREE.Vector3().fromArray(press.centre);
  }

  #stops(result, { press }) {
    const { min, max } = this.restBounds;
    const reach = 14;
    const thickness = 3;
    const solid = [];
    const edges = [];
    for (const [name, axis, sign] of [['left', 0, -1], ['right', 0, 1], ['front', 1, -1], ['back', 1, 1]]) {
      const stop = result.request.stops[name];
      if (!stop.enabled) continue;
      const face = (sign < 0 ? min[axis] : max[axis]) + sign * stop.gap;
      const other = 1 - axis;
      const from = min[other] - reach;
      const to = max[other] + reach;
      const box = (height) => {
        const lo = [0, 0, 0];
        const hi = [0, 0, height];
        [lo[axis], hi[axis]] = sign < 0 ? [face - thickness, face] : [face, face + thickness];
        [lo[other], hi[other]] = [from, to];
        return [lo, hi];
      };
      // Drawn up to just under the press, so the two solids never overlap on screen.
      let height = max[2] + 4;
      for (let i = 0; i <= 12; i++) {
        for (const depth of [0, thickness]) {
          const point = [0, 0];
          point[axis] = face + sign * depth;
          point[other] = from + ((to - from) * i) / 12;
          height = Math.min(height, press.heightAt(point[0], point[1]) - 0.6);
        }
      }
      const geometry = boxGeometry(...box(Math.max(2, height)));
      solid.push(...geometry.faces);
      edges.push(...geometry.edges);
    }
    setAttributes(this.stops.geometry, { position: [Float32Array.from(solid), 3] });
    this.lines.stopEdges.set(Float32Array.from(edges));
    this.stops.visible = this.view.show.stops && solid.length > 0;
    this.lines.stopEdges.show(this.view.show.stops);
  }

  #section(loops) {
    const { section, show } = this.view;
    const axis = section.axis === 'x' ? 0 : 1;
    const other = 1 - axis;
    const { min, max } = this.restBounds;
    const lo = [0, 0, 0];
    const hi = [0, 0, max[2] + 16];
    lo[axis] = hi[axis] = section.offset;
    lo[other] = min[other] - 18;
    hi[other] = max[other] + 18;
    const corner = (a, b) => {
      const p = [0, 0, b ? hi[2] : 0];
      p[axis] = section.offset;
      p[other] = a ? hi[other] : lo[other];
      return p;
    };
    const ring = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    this.lines.sectionFrame.set(loopsToSegments([Float64Array.from(ring.flat())]));
    this.lines.section.set(loopsToSegments(loops));
    this.lines.section.show(show.section);
    this.lines.sectionFrame.show(show.section);
    this.sectionHandle.visible = show.section;
    this.sectionHandle.position.fromArray(corner(section.axis === 'x' ? 0 : 1, 1));
  }

  #witnesses({ witnesses }) {
    this.lines.witness.set(witnesses ?? new Float32Array());
    this.lines.witness.show(Boolean(witnesses));
  }

  /** Update everything that depends on where the camera is. */
  followCamera(camera) {
    const forward = camera.getWorldDirection(new THREE.Vector3());
    const eye = camera.isPerspectiveCamera ? { point: camera.position.toArray() } : { direction: forward.clone().negate().toArray() };
    const { show } = this.view;
    const { mesh, anchors } = this.shown;
    if (show.outline) this.lines.outline.set(viewOutline(this.topology, mesh.positions, this.normals, eye));
    this.lines.outline.show(show.outline);
    if (show.restOutline) this.lines.restOutline.set(viewOutline(this.topology, mesh.restPositions, this.restNormals, eye));
    this.lines.restOutline.show(show.restOutline);

    // The press turns transparent when the viewer looks down through it at the sample.
    const toEye = camera.isPerspectiveCamera ? camera.position.clone().sub(this.pressCentre).normalize() : forward.clone().negate();
    const covers = toEye.dot(this.pressUp);
    this.press.material.opacity = covers > 0.1 ? 0.24 : 0.94;
    this.press.material.depthWrite = covers <= 0.1;
    const below = (camera.isPerspectiveCamera ? camera.position.z : -forward.z) < 0;
    this.support.material.opacity = below ? 0.12 : 1;
    this.support.material.depthWrite = !below;

    this.#trails(anchors, toEye);
  }

  /** Displacement vectors: from where each visible dot was at rest to the dot itself. */
  #trails({ rest, current, magnitude }, toEye) {
    const segments = [];
    if (this.view.show.trails) {
      for (let i = 0; i < magnitude.length; i++) {
        if (this.anchorNormals[i].dot(toEye) < 0) continue;
        segments.push(...rest.subarray(3 * i, 3 * i + 3), ...current.subarray(3 * i, 3 * i + 3));
      }
    }
    this.lines.trails.set(Float32Array.from(segments));
    this.lines.trails.show(true);
  }

  /** Positions currently held by the drawn body, one xyz per mesh vertex. */
  displayedPositions() {
    const { indices } = this.shown.mesh;
    // A cutaway replaces the drawn triangles, so read the uncut corners in that case.
    const drawn = this.view.cutaway ? this.corners.positions : this.body.geometry.getAttribute('position').array;
    const out = new Float32Array(this.shown.mesh.positions.length);
    for (let c = 0; c < indices.length; c++) for (let k = 0; k < 3; k++) out[3 * indices[c] + k] = drawn[3 * c + k];
    return out;
  }
}

function setAttributes(geometry, attributes) {
  for (const [name, [array, size]] of Object.entries(attributes)) {
    const old = geometry.getAttribute(name);
    if (old && old.array.length === array.length) {
      old.array.set(array);
      old.needsUpdate = true;
    } else {
      // A buffer cannot change size on the GPU, so release it and start over.
      geometry.dispose();
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
  }
  geometry.computeBoundingSphere();
}

function boxGeometry(lo, hi) {
  const geometry = new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]).translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  return { faces: geometry.toNonIndexed().getAttribute('position').array, edges: new THREE.EdgesGeometry(geometry).getAttribute('position').array };
}
