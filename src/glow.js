// The LED light in the 3D preview: how much of it reaches each spot of the tiles,
// and how tiles, blades and the wall of the room show it. Only a picture, nothing
// here changes the parts.
import * as THREE from 'three';
import { pointInPolygon } from './shapes.js';

const N = 128;
const LED_Z = 8;      // the strip's height on the rail, mm
const BOUNCE = 0.35;  // light thrown back by the white box, as part of the average

// Light on the back of the tiles, N x N spots over span mm (row 0 at the bottom).
// Every bit of strip shines inwards from the rail; 1 is the average inside.
// A strip facing the wall lights it, and the wall throws it back in: as if the
// wall shone, and softer.
export function lightField(rings, depth, span) {
  const leds = [], total = rings.reduce((a, r) => a + r.length, 0), step = Math.max(8, total / 220);
  for (const { outline: rail, glowFrom } of rings) {
    const outline = glowFrom || rail;
    let next = 0, at = 0;
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length], l = Math.hypot(bx - ax, by - ay);
      if (!l) continue;
      for (; next < at + l; next += step) leds.push([ax + (bx - ax) * (next - at) / l, ay + (by - ay) * (next - at) / l, -(by - ay) / l, (bx - ax) / l]);
      at += l;
    }
  }
  const field = new Float32Array(N * N), dz = Math.max(6, depth - LED_Z), z2 = dz * dz;
  let sum = 0, count = 0;
  const inside = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N - 0.5) * span, y = ((j + 0.5) / N - 0.5) * span;
    let e = 0;
    for (const [lx, ly, nx, ny] of leds) {
      const dx = x - lx, dy = y - ly, out = dx * nx + dy * ny;
      if (out <= 0) continue; // behind the strip
      const r2 = dx * dx + dy * dy + z2;
      e += (out * dz) / (r2 * r2); // both cosines and the distance squared
    }
    field[j * N + i] = e;
    if (rings.some((r) => pointInPolygon(x, y, r.edge))) { inside[j * N + i] = 1; sum += e; count++; }
  }
  const mean = sum / (count || 1) || 1;
  // the eye sees brightness less than linearly; so does the picture
  const soft = rings.some((r) => r.glowFrom && r.glowFrom !== r.outline), bounce = soft ? 0.55 : BOUNCE;
  for (let q = 0; q < field.length; q++) field[q] = bounce + (1 - bounce) * Math.pow(field[q] / mean, soft ? 0.5 : 0.7);
  return { field, inside, size: N };
}

function texture(values, channels = 1) {
  const half = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) half[i] = THREE.DataUtils.toHalfFloat(values[i]);
  const t = new THREE.DataTexture(half, N, N, channels === 1 ? THREE.RedFormat : THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// The light behind one design: { tex, span, dispose }
// An LED colour at full strength (a blue strip shines as brightly as a white one)
export function setLed(c, hex) {
  c.set(hex);
  return c.multiplyScalar(1 / Math.max(c.r, c.g, c.b, 1e-3));
}

// led: the strip's colour; setLed(glow.led, hex) recolours everything at once.
export function makeGlow(rings, depth, size, led = '#ffffff') {
  const span = 1.15 * size, { field, inside } = lightField(rings, depth, span);
  const tex = texture(field);
  return { tex, span, inside, field, led: setLed(new THREE.Color(), led), dispose: () => tex.dispose() };
}

// Lets a material show the light from behind. clear: how much comes through its
// filament; spill: colour of light that only grazes it, from the tiles between the blades
// (opaque blades); fade: mm of height over which the light gets weaker.
export function litFromBehind(m, glow, { clear = 0, spill = null, fade = 40 }) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey?.() || '';
  m.customProgramCacheKey = () => `${key} glow`;
  m.onBeforeCompile = (sh, r) => {
    before?.call(m, sh, r);
    sh.uniforms.glowTex = { value: glow.tex };
    sh.uniforms.glowSpan = { value: glow.span };
    sh.uniforms.glowClear = { value: clear };
    sh.uniforms.glowSpill = { value: spill ? new THREE.Color(spill) : new THREE.Color(0, 0, 0) };
    sh.uniforms.glowFade = { value: fade };
    sh.uniforms.glowLed = { value: glow.led }; // shared: a new colour needs no rebuild
    sh.vertexShader = 'varying vec3 vGlowPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlowPos = position;');
    sh.fragmentShader = 'varying vec3 vGlowPos;\nuniform sampler2D glowTex;\nuniform float glowSpan, glowClear, glowFade;\nuniform vec3 glowSpill, glowLed;\n'
      + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    vec3 light = glowLed * texture2D(glowTex, vGlowPos.xy / glowSpan + 0.5).r;
    vec3 gn = normalize(cross(dFdx(vGlowPos), dFdy(vGlowPos)));
    if (vGlowPos.z < 0.01 && cameraPosition.z < 0.0) light = vec3(0.0); // a tile seen from behind
    float up = max(vGlowPos.z, 0.0);
    // faces towards the wall show nothing, steep ones less than flat ones
    float facing = smoothstep(-0.45, 0.35, gn.z) * (0.62 + 0.38 * gn.z);
    totalEmissiveRadiance += diffuseColor.rgb * light * facing * glowClear * exp(-up / glowFade);
    totalEmissiveRadiance += (diffuseColor.rgb * 0.85 + 0.04) * glowSpill * light * (1.0 - 0.8 * abs(gn.z)) * exp(-up / 9.0);
  }`);
  };
  return m;
}

// The shimmer the panel throws on the wall round it: a flat sheet just in front of the wall.
export function wallShimmer(glow, colour, z) {
  // blurred over about a tenth of the panel, on a sheet twice as wide
  const wide = 2.2, src = new Float32Array(N * N), at = (i) => ((i + 0.5) / N - 0.5) * wide + 0.5;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = Math.floor(at(i) * N), v = Math.floor(at(j) * N);
    if (u >= 0 && v >= 0 && u < N && v < N && glow.inside[v * N + u]) src[j * N + i] = 1;
  }
  let a = src;
  for (let pass = 0; pass < 3; pass++) for (const [di, dj] of [[1, 0], [0, 1]]) {
    const b = new Float32Array(N * N), R = 6;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let s = 0;
      for (let o = -R; o <= R; o++) { const p = i + di * o, q = j + dj * o; if (p >= 0 && q >= 0 && p < N && q < N) s += a[q * N + p]; }
      b[j * N + i] = s / (2 * R + 1);
    }
    a = b;
  }
  const c = new THREE.Color(colour), px = new Float32Array(N * N * 4);
  for (let q = 0; q < a.length; q++) { px[4 * q] = c.r * a[q]; px[4 * q + 1] = c.g * a[q]; px[4 * q + 2] = c.b * a[q]; px[4 * q + 3] = 1; }
  const map = texture(px, 4);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(glow.span * wide, glow.span * wide),
    new THREE.MeshBasicMaterial({ map, color: glow.led, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.4 }));
  mesh.material.userData.shimmer = 0.4;
  mesh.material.addEventListener('dispose', () => map.dispose());
  mesh.position.z = z;
  return mesh;
}
