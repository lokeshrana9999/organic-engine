// The one scene: what the person sees and what agents get as pictures come from here. Everything it shows is told to it as data.
import * as T from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { coloursOf, FAULT_INK, LEVEL_INK, linesOf, outlineOf, REST_INK, type Fault, type ValueMap } from './maps.ts';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface Asset { name: string; vertices: number; triangles: number; parts: { name: string; owner: string }[]; min: T.Vector3; max: T.Vector3; geometry: T.BufferGeometry; vertexPart: Uint16Array; trianglePart: Uint16Array; /** Ways through what should be closed, drawn over everything. */ ways?: [number, number, number][][] }
export interface CutLine { part: string; closed: boolean; perimeterMm: number; areaMm2: number; points: [number, number, number][] }
export interface Section { point: [number, number, number]; normal: [number, number, number]; cuts?: CutLine[]; /** Outlines drawn over everything, such as those of two versions. */ outlines?: Outline[]; /** Lengths drawn over it, from place to place. */ lengths?: Length[] }
/** What the plane cuts out of one state of the asset: a version, or a moment of a clip. */
export interface Outline { name: string; cuts: CutLine[] }
export interface Length { from: [number, number, number]; to: [number, number, number]; mm: number }
/** Colours of the first and the second outline, and of lengths. */
export const INKS = ['#0b5cad', '#d1480f'] as const, LENGTH_INK = '#20291d';
export interface Look { /** Numbers for every vertex, shown as colours with lines of equal value. */ map?: ValueMap; /** A finding whose triangles are marked. */ fault?: Fault; /** The shape at rest, drawn as an outline over everything. */ rest?: Asset; isolate?: string[]; lines?: boolean; section?: Section; noise?: boolean; /** In the middle of a clip, where a way worked out at rest means nothing. */ moving?: boolean }
export interface View { name?: string; from?: [number, number, number]; to?: [number, number, number]; focus?: string }

const BACKGROUND = '#e9ece6', FOV = 30;
export const VIEWS: Record<string, [number, number, number]> = {
  front: [0, -1, 0.08], back: [0, 1, 0.08], left: [-1, 0, 0.08], right: [1, 0, 0.08], top: [0, -0.001, 1], bottom: [0, -0.001, -1], 'three-quarter': [0.62, -0.95, 0.5],
};

export function readPacket(name: string, bytes: ArrayBuffer): Asset {
  const long = new DataView(bytes).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long)));
  let at = 4 + long;
  const take = <A>(Kind: new (b: ArrayBuffer, o: number, n: number) => A, size: number, n: number): A => { const a = new Kind(bytes, at, n); at += size * n; return a; };
  const position = take(Float32Array, 4, 3 * head.vertices), normal = take(Float32Array, 4, 3 * head.vertices), index = take(Uint32Array, 4, head.indices), vertexPart = take(Uint16Array, 2, head.vertices), trianglePart = take(Uint16Array, 2, head.triangles);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new T.BufferAttribute(normal, 3));
  geometry.setIndex(new T.BufferAttribute(index, 1));
  return { name, vertices: head.vertices, triangles: head.triangles, parts: head.parts, min: new T.Vector3(...head.min), max: new T.Vector3(...head.max), geometry, vertexPart, trianglePart };
}

export interface Film { clip: string; seconds: number; loop: boolean; times: number[]; moving: Uint32Array; places: Float32Array; /** Inner control points of every step, when vertices follow a curve. */ inner?: Float32Array; facing: Int16Array; min: T.Vector3; max: T.Vector3 }

export function readFilm(bytes: ArrayBuffer): Film {
  const long = new DataView(bytes).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))), n = head.moving, frames = head.times.length, bones = head.bones.length;
  let at = 4 + long;
  const moving = new Uint32Array(bytes, at, n);
  at += 4 * n;
  const places = new Float32Array(bytes, at, 3 * n * frames);
  at += 12 * n * frames;
  const inner = head.curve ? new Float32Array(bytes, at, 6 * n * (frames - 1)) : undefined;
  at += (inner?.byteLength ?? 0) + (bones ? 48 * bones * frames + 32 * head.vertices : 0);
  return { ...head, moving, places, inner, facing: new Int16Array(bytes, at, 3 * n * frames), min: new T.Vector3(...head.min), max: new T.Vector3(...head.max) };
}

/** Where a cubic with these control points is at a share of its time. The page can't reach `motion/curve.ts`; a test holds the two against each other. */
const along = (a: number, b: number, c: number, d: number, s: number): number => { const r = 1 - s; return r * r * r * a + 3 * r * r * s * b + 3 * r * s * s * c + s * s * s * d; };

const rests = new WeakMap<Asset, { position: Float32Array; normal: Float32Array; min: T.Vector3; max: T.Vector3 }>();
/** Puts an asset in the place it has at a moment of a clip, or back at rest. Between frames every vertex goes the way that was checked. */
export function pose(asset: Asset, film?: Film, t = 0): void {
  const position = asset.geometry.getAttribute('position') as T.BufferAttribute, normal = asset.geometry.getAttribute('normal') as T.BufferAttribute, p = position.array as Float32Array, q = normal.array as Float32Array;
  let rest = rests.get(asset);
  if (!rest) { if (!film) return; rests.set(asset, rest = { position: p.slice(), normal: q.slice(), min: asset.min, max: asset.max }); }
  if (film) {
    const { times, moving, places, inner, facing } = film, x = Math.min(film.seconds, Math.max(0, t)), k = Math.max(0, Math.min(times.length - 2, times.findLastIndex((a) => a <= x))), s = (x - times[k]) / (times[k + 1] - times[k]), n = 3 * moving.length;
    for (let i = 0; i < moving.length; i++) for (let j = 0; j < 3; j++) {
      const a = n * k + 3 * i + j, c = a + n * k, to = 3 * moving[i] + j;
      p[to] = inner ? along(places[a], inner[c], inner[c + n], places[a + n], s) : places[a] + s * (places[a + n] - places[a]);
      q[to] = (facing[a] + s * (facing[a + n] - facing[a])) / 32767;
    }
  } else { p.set(rest.position); q.set(rest.normal); }
  asset.min = film ? film.min : rest.min;
  asset.max = film ? film.max : rest.max;
  position.needsUpdate = normal.needsUpdate = true;
  asset.geometry.boundingSphere = null;
}

export function paint(asset: Asset, colours: Record<string, string>): void {
  const by = asset.parts.map((p) => new T.Color(colours[p.name] ?? '#9aa58f')), out = new Float32Array(3 * asset.vertices);
  asset.vertexPart.forEach((p, v) => { const c = by[p]; out[3 * v] = c.r; out[3 * v + 1] = c.g; out[3 * v + 2] = c.b; });
  asset.geometry.setAttribute('color', new T.BufferAttribute(out, 3));
}

/** The box round some parts, or round everything. */
export function boxOf(asset: Asset, owners?: readonly string[]): T.Box3 {
  if (!owners?.length) return new T.Box3(asset.min.clone(), asset.max.clone());
  const mine = asset.parts.map((p) => owners.includes(p.owner) || owners.includes(p.name)), box = new T.Box3(), p = asset.geometry.getAttribute('position'), v = new T.Vector3();
  asset.vertexPart.forEach((part, i) => { if (mine[part]) box.expandByPoint(v.fromBufferAttribute(p, i)); });
  return box.isEmpty() ? boxOf(asset) : box;
}

/** Camera place that shows a box whole from a direction. */
export function fit(box: T.Box3, direction: T.Vector3, aspect: number): { from: T.Vector3; to: T.Vector3 } {
  const to = box.getCenter(new T.Vector3()), d = direction.clone().normalize(), up = Math.abs(d.z) > 0.99 ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1), right = new T.Vector3().crossVectors(up, d).normalize(), over = new T.Vector3().crossVectors(d, right), half = Math.tan((FOV * Math.PI) / 360);
  let far = 1;
  for (let i = 0; i < 8; i++) {
    const c = new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(to);
    far = Math.max(far, c.dot(d) + Math.abs(c.dot(over)) / half, c.dot(d) + Math.abs(c.dot(right)) / (half * aspect));
  }
  return { from: to.clone().addScaledVector(d, far * 1.08), to };
}

export class Stage {
  readonly renderer: T.WebGLRenderer;
  readonly camera = new T.PerspectiveCamera(FOV, 1, 0.1, 1e5);
  private readonly scene = new T.Scene();
  private readonly sun = new T.DirectionalLight('#fff4e4', 2.7);
  private readonly material: T.MeshStandardMaterial;
  private readonly lines: T.MeshBasicMaterial;
  private readonly noise: T.ShaderMaterial;
  private readonly cap: T.MeshStandardMaterial;
  private readonly inks = [...INKS, LENGTH_INK].map((color, i) => new LineMaterial({ color, linewidth: i ? 2.5 : 3.5, depthTest: false, transparent: true }));
  private readonly mapped = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private readonly level = new LineMaterial({ color: LEVEL_INK, linewidth: 1.3 });
  private readonly restInk = new LineMaterial({ color: REST_INK, linewidth: 1.6, depthTest: false, transparent: true });
  private readonly faultInk = new LineMaterial({ color: FAULT_INK, linewidth: 2.5, depthTest: false, transparent: true });
  private readonly faultFill = new T.MeshBasicMaterial({ color: FAULT_INK, side: T.DoubleSide, depthTest: false, transparent: true, opacity: 0.55, toneMapped: false });
  /** Colours and lines of the last maps drawn, which are the same from every side. */
  private readonly drawn = new WeakMap<ValueMap, { colour: T.BufferAttribute; lines: LineSegmentsGeometry; triangles: number[] }>();
  private readonly group = new T.Group();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.localClippingEnabled = true;
    this.renderer.autoClear = false;
    this.camera.up.set(0, 0, 1);
    this.scene.background = new T.Color(BACKGROUND);
    this.scene.environment = new T.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment()).texture;
    this.scene.environmentIntensity = 0.5;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target, this.group);
    this.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, side: T.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    this.lines = new T.MeshBasicMaterial({ wireframe: true, color: '#16240f', transparent: true, opacity: 0.4 });
    this.cap = new T.MeshStandardMaterial({ color: '#f4e3b2', roughness: 0.9, side: T.DoubleSide });
    this.noise = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec3 n; void main() { n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float time; varying vec3 n;
        float hash(vec3 p) { p = fract(p * vec3(.1031, .11369, .13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
        void main() { float g = hash(vec3(floor(gl_FragCoord.xy / 2.0), floor(time * 24.0))); float light = .55 + .45 * normalize(n).z; gl_FragColor = vec4(vec3(g * light), 1.0); }`,
    });
  }

  resize(width: number, height: number, ratio: number): void { this.renderer.setPixelRatio(ratio); this.renderer.setSize(width, height, false); }

  /** Puts one asset in the scene as told. Cheap to call again: geometry stays on the graphics card. */
  private dress(asset: Asset | undefined, look: Look, eye: T.Vector3): void {
    for (const x of this.group.children) if (x instanceof LineSegments2 && x.material !== this.level) x.geometry.dispose();
    this.group.clear();
    if (!asset) return;
    const planes = look.section ? [new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(...look.section.normal).normalize().negate(), new T.Vector3(...look.section.point))] : [];
    for (const m of [this.material, this.lines, this.cap, this.mapped, this.level]) m.clippingPlanes = m === this.cap ? null : planes;
    this.material.side = this.mapped.side = planes.length ? T.DoubleSide : T.FrontSide;
    let shape = asset.geometry;
    if (look.isolate?.length) {
      const mine = asset.parts.map((p) => look.isolate!.includes(p.owner) || look.isolate!.includes(p.name)), index = asset.geometry.getIndex()!, keep: number[] = [];
      asset.trianglePart.forEach((p, t) => { if (mine[p]) keep.push(index.getX(3 * t), index.getX(3 * t + 1), index.getX(3 * t + 2)); });
      shape = new T.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) if (asset.geometry.hasAttribute(name)) shape.setAttribute(name, asset.geometry.getAttribute(name));
      shape.setIndex(keep);
    }
    const map = !look.noise && look.map?.values.length === asset.vertices ? look.map : undefined;
    if (map) {
      let known = this.drawn.get(map);
      if (!known) { const all = linesOf(asset, map); this.drawn.set(map, known = { colour: coloursOf(asset, map), lines: new LineSegmentsGeometry().setPositions(all.flatMap((l) => l.pairs).flat()), triangles: all.flatMap((l) => l.triangles) }); }
      const plain = shape;
      shape = new T.BufferGeometry();
      for (const name of ['position', 'normal']) shape.setAttribute(name, plain.getAttribute(name));
      shape.setAttribute('color', known.colour);
      shape.setIndex(plain.getIndex());
      // With some parts alone the lines on the others would float in the air.
      const mine = look.isolate?.length ? asset.parts.map((p) => look.isolate!.includes(p.owner) || look.isolate!.includes(p.name)) : undefined, own = mine && linesOf(asset, map).flatMap((l) => l.triangles.flatMap((t, i) => (mine[asset.trianglePart[t]] ? [...l.pairs[2 * i], ...l.pairs[2 * i + 1]] : [])));
      const lines = own ? new LineSegmentsGeometry().setPositions(own) : known.lines;
      if (known.triangles.length && (!own || own.length)) { const drawn = new LineSegments2(lines, this.level); drawn.frustumCulled = false; this.group.add(drawn); }
    }
    const mesh = new T.Mesh(shape, look.noise ? this.noise : map ? this.mapped : this.material);
    mesh.castShadow = mesh.receiveShadow = !look.noise && !map;
    this.group.add(mesh);
    if (look.lines && !look.noise) this.group.add(new T.Mesh(shape, this.lines));
    if (look.section?.cuts && !look.isolate?.length) for (const g of capsOf(look.section)) this.group.add(new T.Mesh(g, this.cap));
    // Drawn last and over everything, the second over the first, so that where they agree the first still shows on both sides.
    const over = (pairs: readonly (readonly [number, number, number])[], ink: LineMaterial, order: number): void => { if (!pairs.length) return; const line = new LineSegments2(new LineSegmentsGeometry().setPositions(pairs.flat()), ink); line.renderOrder = order; line.frustumCulled = false; this.group.add(line); };
    look.section?.outlines?.forEach(({ cuts }, i) => over(cuts.flatMap(({ points, closed }) => points.flatMap((p, k) => (k ? [points[k - 1], p] : closed ? [points.at(-1)!, p] : []))), this.inks[Math.min(i, 1)], 10 + i));
    over(look.section?.lengths?.flatMap(({ from, to }) => [from, to]) ?? [], this.inks[2], 20);
    if (!look.noise && !look.moving) over(asset.ways?.flatMap((way) => way.slice(1).flatMap((p, i) => [way[i], p])) ?? [], this.inks[1], 21);
    if (look.rest) over(outlineOf(look.rest, eye), this.restInk, 9);
    if (look.fault?.triangles?.length && !look.noise) {
      const marked = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(look.fault.triangles.flat(2), 3)), this.faultFill);
      marked.renderOrder = 30;
      this.group.add(marked);
      over(look.fault.triangles.flatMap(([a, b, c]) => [a, b, b, c, c, a]), this.faultInk, 31);
    }
    const size = asset.max.distanceTo(asset.min), middle = asset.min.clone().add(asset.max).multiplyScalar(0.5), box = this.sun.shadow.camera;
    this.sun.target.position.copy(middle);
    Object.assign(box, { left: -size / 1.6, right: size / 1.6, top: size / 1.6, bottom: -size / 1.6, near: size * 0.1, far: size * 5 });
    box.updateProjectionMatrix();
    this.sun.shadow.normalBias = size / 900;
  }

  /** Draws into a rectangle of the canvas, in CSS pixels from the top left. */
  draw(asset: Asset | undefined, look: Look, camera: T.PerspectiveCamera, at: { x: number; y: number; w: number; h: number }): void {
    this.dress(asset, look, camera.position);
    const total = this.renderer.getSize(new T.Vector2()), y = total.y - at.y - at.h;
    camera.aspect = at.w / at.h;
    const size = asset ? asset.max.distanceTo(asset.min) : 100, far = camera.position.distanceTo(this.sun.target.position);
    camera.near = Math.max(size / 1000, (far - size) / 2); camera.far = far + 4 * size;
    camera.updateProjectionMatrix();
    // The light comes over the viewer's left shoulder, whichever way they look.
    const back = camera.position.clone().sub(this.sun.target.position).normalize(), left = new T.Vector3().crossVectors(back, camera.up).normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(back.addScaledVector(left, 0.75).addScaledVector(camera.up, 0.9).normalize(), size * 2);
    this.renderer.setViewport(at.x, y, at.w, at.h);
    this.renderer.setScissor(at.x, y, at.w, at.h);
    this.renderer.setScissorTest(true);
    this.noise.uniforms.time.value = performance.now() / 1000;
    this.renderer.clear();
    this.renderer.render(this.scene, camera);
  }

  aim(camera: T.PerspectiveCamera, asset: Asset, view: View, aspect: number, isolate?: string[]): void {
    const { from, to } = view.from && view.to ? { from: new T.Vector3(...view.from), to: new T.Vector3(...view.to) } : fit(boxOf(asset, view.focus ? [view.focus] : isolate), new T.Vector3(...(VIEWS[view.name ?? ''] ?? VIEWS['three-quarter'])), aspect);
    camera.position.copy(from);
    camera.up.set(0, 0, 1);
    camera.lookAt(to);
  }
}

/** Flat faces for the lines of a cut. A line inside an odd number of others is the edge of a hole. */
function capsOf({ point, normal, cuts }: Section): T.BufferGeometry[] {
  const n = new T.Vector3(...normal).normalize(), x = new T.Vector3(...(Math.abs(n.z) < 0.9 ? [0, 0, 1] : [1, 0, 0]) as [number, number, number]).cross(n).normalize(), y = new T.Vector3().crossVectors(n, x), o = new T.Vector3(...point), q = new T.Vector3();
  const flat = cuts!.filter((c) => c.closed && c.points.length > 2).map((c) => c.points.map((p) => { q.set(...p).sub(o); return new T.Vector2(q.dot(x), q.dot(y)); }));
  const inside = (p: T.Vector2, loop: T.Vector2[]): boolean => { let odd = false; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) { const a = loop[i], b = loop[j]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd; } return odd; };
  const around = flat.map((l, i) => flat.flatMap((m, j) => (i !== j && inside(l[0], m) ? [j] : [])));
  return flat.flatMap((l, i) => {
    if (around[i].length % 2) return [];
    const holes = flat.filter((_, j) => around[j].length === around[i].length + 1 && around[j].includes(i)), all = [l, ...holes].flat(), out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(all.flatMap((p) => { const v = o.clone().addScaledVector(x, p.x).addScaledVector(y, p.y); return [v.x, v.y, v.z]; }), 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(all.flatMap(() => [n.x, n.y, n.z]), 3));
    out.setIndex(T.ShapeUtils.triangulateShape(l, holes).flat());
    return [out];
  });
}
