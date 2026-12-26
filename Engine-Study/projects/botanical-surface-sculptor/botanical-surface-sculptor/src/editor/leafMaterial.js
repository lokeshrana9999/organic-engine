// The leaf's surface looks. One lit material covers natural, matte blue, wire base and unlit;
// diagnostics and selection are tints driven by per-vertex marks, never by moved vertices.
import * as THREE from 'three';

export const LOOKS = { natural: 0, blue: 1, wire: 2, unlit: 3 };

// Three.js normalises the screen-space surface steps, which makes bump strength depend on zoom.
// Heights and positions are both in mm here, so the unnormalised steps give the true slope.
const MILLIMETRE_BUMP = THREE.ShaderChunk.bumpmap_pars_fragment
  .replace('normalize( dFdx( surf_pos.xyz ) )', 'dFdx( surf_pos.xyz )')
  .replace('normalize( dFdy( surf_pos.xyz ) )', 'dFdy( surf_pos.xyz )');

/** 1 x 1 flat height map used whenever no shading detail is shown. */
export function flatDetail() {
  const t = new THREE.DataTexture(new Uint16Array([0]), 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  t.needsUpdate = true;
  return t;
}

/** Pack the two baked halves into one height map: u across, v from -1 (right margin) to 1 (left margin). */
export function detailTexture({ nu, nv, left, right }) {
  const rows = 2 * nv - 1;
  const data = new Uint16Array(nu * rows);
  for (let j = 0; j < rows; j++) {
    const half = j >= nv - 1 ? left : right;
    const from = Math.abs(j - (nv - 1)) * nu;
    for (let i = 0; i < nu; i++) data[j * nu + i] = THREE.DataUtils.toHalfFloat(half[from + i]);
  }
  const t = new THREE.DataTexture(data, nu, rows, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function createLeafMaterial() {
  const uniforms = {
    uLook: { value: 0 }, uShowUnder: { value: 0 }, uShowSelected: { value: 0 }, uVeinColor: { value: 1 },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0, side: THREE.DoubleSide, bumpMap: flatDetail(), bumpScale: 1 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aAddress; attribute float aVein; attribute vec2 aMark;
        varying vec2 vAddress; varying float vVein; varying vec2 vMark;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAddress = aAddress; vVein = aVein; vMark = aMark;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <bumpmap_pars_fragment>', MILLIMETRE_BUMP)
      .replace('#include <common>', `#include <common>
        uniform float uLook, uShowUnder, uShowSelected, uVeinColor;
        varying vec2 vAddress; varying float vVein; varying vec2 vMark;
        float bssHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float bssNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(bssHash(i), bssHash(i + vec2(1, 0)), f.x), mix(bssHash(i + vec2(0, 1)), bssHash(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float u = vAddress.x, a = abs(vAddress.y);
          vec3 base;
          if (uLook < 0.5) {
            // Pigment only: tone varies with address, relief comes from the light.
            float mottling = bssNoise(vec2(u * 26.0, vAddress.y * 9.0)) * 0.6 + bssNoise(vec2(u * 71.0, vAddress.y * 27.0)) * 0.4;
            vec3 blade = mix(vec3(0.075, 0.185, 0.055), vec3(0.165, 0.300, 0.090), smoothstep(0.05, 1.0, a) * 0.55 + 0.25 * u);
            blade *= 0.9 + 0.22 * mottling;
            vec3 vein = vec3(0.42, 0.52, 0.22);
            base = mix(blade, vein, clamp(vVein, 0.0, 1.0) * 0.62 * uVeinColor);
            base = mix(base, vec3(0.34, 0.33, 0.12), smoothstep(0.02, -0.02, u) * 0.85);
            base = mix(base, vec3(0.38, 0.42, 0.16), smoothstep(0.975, 1.0, a) * 0.5 * step(0.0, u));
            if (!gl_FrontFacing) base = mix(base, vec3(0.42, 0.50, 0.31), 0.62);
          } else if (uLook < 1.5) base = gl_FrontFacing ? vec3(0.205, 0.365, 0.600) : vec3(0.265, 0.400, 0.590);
          else if (uLook < 2.5) base = vec3(0.86, 0.87, 0.83);
          else base = gl_FrontFacing ? vec3(0.40, 0.52, 0.36) : vec3(0.56, 0.64, 0.50);

          if (uShowSelected > 0.5) base = mix(base, vec3(0.80, 0.33, 0.03), 0.8 * smoothstep(0.35, 0.65, vMark.x));
          if (uShowUnder > 0.5 && vMark.y > 0.5) {
            float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0));
            base = mix(vec3(0.82, 0.50, 0.06), vec3(0.42, 0.20, 0.02), stripe);
          }
          diffuseColor.rgb = base;
        }`)
      .replace('#include <opaque_fragment>', `if (uLook > 2.5) outgoingLight = diffuseColor.rgb;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'bss-leaf';
  material.userData.uniforms = uniforms;
  return material;
}
