import * as THREE from 'three';
import { sequential, diverging, rampBytes } from './ramp.js';
import { pendingDeclare, pendingShade, pendingUniforms } from './pending.js';

function rampTexture(stops) {
  const t = new THREE.DataTexture(rampBytes(stops), 256, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export const COLOR = { clay: 0, density: 1, error: 1, limit: 2, material: 3 };

// Everything the views need lives in one material: matte clay, wire, heat ramps, material tints and the brush ring.
// Wire comes from barycentrics of the non-indexed corners, so switching clay to wire touches one uniform and
// nothing about framing or geometry can change.
export function createClayMaterial(shared) {
  const uniforms = {
    ...shared,
    uSeq: { value: rampTexture(sequential) },
    uDiv: { value: rampTexture(diverging) },
  };
  const material = new THREE.MeshStandardMaterial({ color: 0x5f83aa, roughness: 0.94, metalness: 0, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uKeyDir; attribute float aScalar; attribute vec3 aTint; attribute float aComp;
        varying vec3 vCorner; varying float vScalar; varying vec3 vTint; varying float vComp; varying vec3 vWorld; varying vec3 vWorldN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        int corner = gl_VertexID % 3;
        vCorner = vec3(corner == 0, corner == 1, corner == 2);
        vScalar = aScalar; vTint = aTint; vComp = aComp; vWorld = position; vWorldN = normal;`);
    // Three offsets shadow lookups along the vertex normal. These sheets are open and lit from either side, so the
    // offset has to point towards the light or the far side shadows itself.
    shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(
      /(vec3 shadowWorldNormal = [^;]+;)/, '$1 if (dot(shadowWorldNormal, uKeyDir) < 0.0) shadowWorldNormal = -shadowWorldNormal;'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uSeq, uDiv;
        uniform int uColor; uniform float uWire; uniform float uPixel;
        uniform vec4 uBrush; uniform float uBrushInner; uniform float uBrushComp; uniform vec3 uBrushN; uniform vec3 uAccent;
        varying vec3 vCorner; varying float vScalar; varying vec3 vTint; varying float vComp; varying vec3 vWorld; varying vec3 vWorldN;${pendingDeclare}
        float wireAmount() {
          vec3 d = fwidth(vCorner);
          float width = 0.62 * uPixel;
          vec3 a = smoothstep(d * max(0.0, width - 0.5), d * (width + 0.5), vCorner);
          float line = 1.0 - min(a.x, min(a.y, a.z));
          // Where triangles shrink to a few pixels, full-strength lines merge into a black patch. Fading with the
          // on-screen triangle height keeps the form and the density gradient readable at 40k and above.
          float heightPx = 1.0 / max(d.x, max(d.y, d.z));
          return line * mix(0.42, 0.92, smoothstep(2.0 * uPixel, 11.0 * uPixel, heightPx));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uColor == 1) diffuseColor.rgb = texture2D(uSeq, vec2(clamp(vScalar, 0.002, 0.998), 0.5)).rgb;
        else if (uColor == 2) diffuseColor.rgb = texture2D(uDiv, vec2(clamp(vScalar, 0.002, 0.998), 0.5)).rgb;
        else if (uColor == 3) diffuseColor.rgb = vTint;
        else {
          if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.42, 0.5), 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.69, 0.84), uWire);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${pendingShade}`)
      .replace('#include <opaque_fragment>', `
        if (uColor == 1 || uColor == 2) {
          // Data colours keep most of their own lightness so that they can be read against the legend.
          float relief = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)) / max(0.02, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
          outgoingLight = diffuseColor.rgb * mix(0.93, clamp(relief, 0.4, 1.15), 0.38);
        }
        if (uWire > 0.0) {
          vec3 ink = uColor == 1 || uColor == 2 ? vec3(0.004, 0.012, 0.03) : vec3(0.008, 0.03, 0.085);
          outgoingLight = mix(outgoingLight, ink, wireAmount() * uWire * (uColor == 1 ? 0.55 : 1.0));
        }
        if (uBrush.w > 0.0 && abs(vComp - uBrushComp) < 0.5 && dot(vWorldN, uBrushN) > 0.1) {
          float d = distance(vWorld, uBrush.xyz), f = max(fwidth(d), 1e-6);
          float ring = 1.0 - smoothstep(0.7 * uPixel, 1.5 * uPixel, abs(d - uBrush.w) / f);
          float inner = 0.55 * (1.0 - smoothstep(0.3 * uPixel, 1.1 * uPixel, abs(d - uBrushInner) / f));
          float dotc = 1.0 - smoothstep(1.4 * uPixel, 2.4 * uPixel, d / f);
          float halo = 0.5 * (1.0 - smoothstep(1.5 * uPixel, 3.0 * uPixel, abs(d - uBrush.w) / f));
          outgoingLight = mix(outgoingLight, vec3(0.93, 0.95, 0.97), halo);
          outgoingLight = mix(outgoingLight, uAccent, max(max(ring, inner), dotc));
        }
        #include <opaque_fragment>`);
  };
  return material;
}

export function sharedUniforms() {
  return {
    ...pendingUniforms(),
    uColor: { value: 0 }, uWire: { value: 0 }, uPixel: { value: 1 },
    uBrush: { value: new THREE.Vector4(0, 0, 0, 0) }, uBrushInner: { value: 0 }, uBrushComp: { value: -1 },
    uBrushN: { value: new THREE.Vector3(0, 0, 1) }, uKeyDir: { value: new THREE.Vector3(0, 0, 1) }, uAccent: { value: new THREE.Color('#b5482a') },
  };
}
