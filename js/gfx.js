// Rendering: one shared surface shader, then sky and sea drawn over the scene's depth,
// ambient occlusion, bloom, tone and edge smoothing.
import * as THREE from 'three';
import { hash2 } from './util.js';

const V2 = THREE.Vector2,
  V3 = THREE.Vector3,
  V4 = THREE.Vector4;
const C = h => new THREE.Color(h);

/* ---------- light and weather per place ---------- */
// ui and paper: colour of the type on the sky, and of the sheet behind the pause screen
export const ENV = {
  morning: {
    sun: [-0.74, 0.6, -0.3],
    sunCol: '#ffedd0',
    sunI: 4.6,
    hor: '#b4def6',
    zen: '#1c68c2',
    skyK: 5,
    glow: 0.8,
    cov: 0.52,
    cloud: '#ffffff',
    cloudD: '#a9bccb',
    sky: '#a4cdf0',
    gnd: '#6f7a5c',
    hemi: 1.5,
    deep: '#04566c',
    abs: [0.34, 0.085, 0.07],
    sand: '#8d8a78',
    fog: 0.0024,
    grassA: '#5c8f28',
    grassB: '#9db03a',
    exp: 1.6,
    warm: [1.02, 1, 0.97],
    ui: '#10242b',
    paper: '#d5e8f1',
  },
  evening: {
    sun: [-0.72, 0.33, -0.42],
    sunCol: '#ffba78',
    sunI: 4.6,
    hor: '#f3b98c',
    zen: '#2f6cb4',
    skyK: 5.2,
    glow: 1,
    cov: 0.5,
    cloud: '#ffd8bc',
    cloudD: '#9a86a0',
    sky: '#a3b6dc',
    gnd: '#6b5a50',
    hemi: 1.15,
    deep: '#0b3a4c',
    abs: [0.32, 0.1, 0.085],
    sand: '#7a6d5c',
    fog: 0.0027,
    grassA: '#6d7a28',
    grassB: '#a8953a',
    exp: 1.45,
    warm: [1.02, 1, 0.98],
    ui: '#1b1f2a',
    paper: '#f0d6bf',
  },
  mist: {
    sun: [0.66, 0.5, -0.42],
    sunCol: '#ffe9bd',
    sunI: 3.6,
    hor: '#d2e4de',
    zen: '#5f9cae',
    skyK: 3.4,
    glow: 0.95,
    cov: 0.4,
    cloud: '#f4f3e8',
    cloudD: '#9fb4ba',
    sky: '#b4d2d6',
    gnd: '#66735c',
    hemi: 1.45,
    deep: '#0a6160',
    abs: [0.36, 0.09, 0.09],
    sand: '#7c8270',
    fog: 0.0058,
    grassA: '#4c8a30',
    grassB: '#93a844',
    exp: 1.45,
    warm: [1, 1, 0.99],
    ui: '#122a2c',
    paper: '#dfeae5',
  },
  aurora: {
    sun: [0.72, 0.34, -0.3],
    sunCol: '#ffb6a2',
    sunI: 2.7,
    hor: '#76789f',
    zen: '#0c2050',
    skyK: 4.2,
    glow: 0.55,
    cov: 0.78,
    cloud: '#6f6a92',
    cloudD: '#2a335c',
    sky: '#6a93cc',
    gnd: '#27405a',
    hemi: 1.15,
    deep: '#053650',
    abs: [0.4, 0.12, 0.085],
    sand: '#3a4248',
    fog: 0.0034,
    grassA: '#3c5a34',
    grassB: '#5a6c40',
    exp: 1.6,
    warm: [1, 1, 1.02],
    stars: 1,
    aurora: 1,
    ui: '#f2f3f6',
    paper: '#26305a',
  },
  storm: {
    sun: [-0.4, 0.6, 0.35],
    sunCol: '#a9c0d8',
    sunI: 1.5,
    hor: '#53626d',
    zen: '#1a222c',
    skyK: 1.7,
    glow: 0.2,
    cov: 0.3,
    cloud: '#4a5763',
    cloudD: '#1f2830',
    sky: '#7088a0',
    gnd: '#2c3438',
    hemi: 1.35,
    deep: '#0a2a30',
    abs: [0.42, 0.14, 0.13],
    sand: '#3a4040',
    fog: 0.0085,
    grassA: '#3f5c30',
    grassB: '#61703c',
    exp: 1.9,
    warm: [0.98, 1, 1.03],
    rain: 1,
    beam: 1,
    chop: 1.9,
    ui: '#eef1f2',
    paper: '#28333b',
  },
  dawn: {
    sun: [0.05, 0.17, -0.98],
    sunCol: '#ffc48c',
    sunI: 3.6,
    hor: '#ffd3a8',
    zen: '#5b8fc6',
    skyK: 2.2,
    glow: 1.5,
    cov: 0.5,
    cloud: '#ffe3cc',
    cloudD: '#b49cac',
    sky: '#c0c6dc',
    gnd: '#7a6a60',
    hemi: 1.3,
    deep: '#0f4c60',
    abs: [0.32, 0.09, 0.075],
    sand: '#8a7f70',
    fog: 0.0032,
    grassA: '#6d8a30',
    grassB: '#a39a3e',
    exp: 1.45,
    warm: [1.04, 1, 0.96],
    ui: '#1b2430',
    paper: '#f3dcc6',
  },
};

/* ---------- noise: r height, gb its slope, a fine speckle ---------- */
function noiseTexture() {
  const N = 256,
    h = new Float32Array(N * N),
    sp = new Float32Array(N * N);
  const octave = (out, cells, amp, seed) => {
    const g = new Float32Array(cells * cells),
      k = cells / N;
    for (let i = 0; i < g.length; i++) g[i] = hash2((i % cells) + seed * 71, ((i / cells) | 0) + seed * 37);
    for (let y = 0; y < N; y++) {
      const fy = y * k,
        y0 = fy | 0,
        v = fy - y0,
        vv = v * v * (3 - 2 * v),
        a = y0 * cells,
        b = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < N; x++) {
        const fx = x * k,
          x0 = fx | 0,
          u = fx - x0,
          uu = u * u * (3 - 2 * u),
          x1 = (x0 + 1) % cells;
        const p = g[a + x0] + (g[a + x1] - g[a + x0]) * uu,
          q = g[b + x0] + (g[b + x1] - g[b + x0]) * uu;
        out[y * N + x] += (p + (q - p) * vv) * amp;
      }
    }
  };
  [
    [8, 0.42],
    [16, 0.26],
    [32, 0.16],
    [64, 0.1],
    [128, 0.06],
  ].forEach(([c, a], i) => octave(h, c, a, i + 1));
  octave(sp, 64, 0.6, 9);
  octave(sp, 128, 0.4, 11);
  let lo = 9,
    hi = -9;
  for (const v of h) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const d = new Uint8Array(N * N * 4),
    byte = v => Math.max(0, Math.min(255, v));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const gx = (h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)]) * 11;
      const gy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) * 11;
      d[i * 4] = ((h[i] - lo) / (hi - lo)) * 255;
      d[i * 4 + 1] = byte(gx * 127 + 128);
      d[i * 4 + 2] = byte(gy * 127 + 128);
      d[i * 4 + 3] = sp[i] * 255;
    }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/* ---------- uniforms shared by every surface ---------- */
export const U = {
  uTime: { value: 0 },
  uWater: { value: 0 },
  uWet: { value: 0 },
  uHigh: { value: 3 },
  uNoise: { value: null },
  uPl: { value: new V3() },
  uBlob: { value: new V3(0, 0.4, 0) },
  uSun: { value: new V3(0, 1, 0) },
  uGA: { value: C('#5f8a2c') },
  uGB: { value: C('#93a63c') },
  uLamp: { value: [new V4(), new V4(), new V4()] },
  uCaus: { value: 1 },
  uWind: { value: 1 },
};

const SURFACE_HEAD = `
uniform float uTime, uWater, uWet, uHigh, uCaus;
uniform sampler2D uNoise;
uniform vec3 uPl, uBlob, uSun, uGA, uGB;
uniform vec4 uLamp[3];
varying vec3 vWP, vWN;
varying vec4 vInfo;
varying vec2 vGr;
float s_rough, s_metal;
vec2 s_bump;
vec3 s_glow;`;

// vInfo: surface number, grass flag, random, height within a column. vGr: along and across the grain.
const SURFACE = `
{
  vec3 P = vWP, N = normalize(vWN);
  int M = int(vInfo.x + .5);
  float rnd = vInfo.z, ly = vInfo.w, up = clamp(N.y, 0., 1.);
  vec2 q = abs(N.y) > .6 ? P.xz : (abs(N.x) > abs(N.z) ? P.zy : P.xy);
  vec4 t1 = texture2D(uNoise, q * .055 + rnd), t2 = texture2D(uNoise, q * .31), t3 = texture2D(uNoise, P.xz * .021);
  vec3 c = diffuseColor.rgb;
  float rough = .92, metal = 0.;
  s_glow = vec3(0.);
  vec2 bump = vec2(0.);

  if (M == 1) { // basalt, with turf on top where it is flagged
    c *= .62 + .5 * t1.r + .36 * t2.r;
    float side = 1. - smoothstep(.2, .6, up);
    float j = abs(fract(P.y * .38 + rnd * 9. + t1.r * .06) - .5) * 2.;
    c *= 1. - side * .5 * smoothstep(.955, .99, j);
    c *= 1. + side * .22 * (texture2D(uNoise, vec2(dot(P.xz, vec2(.9, .7)) * .4, P.y * .035)).r - .5) * 2.;
    c *= 1. + .45 * smoothstep(.15, .5, up) * (1. - smoothstep(.75, .97, up));
    c *= 1. - side * .42 * smoothstep(.2, -.3, cos(6. * atan(N.z, N.x)));
    float li = smoothstep(.56, .72, texture2D(uNoise, q * .12 + 3.7).r) * smoothstep(.3, .6, t2.r);
    c = mix(c, vec3(.34, .33, .2), li * .38 * (1. - vInfo.y));
    bump = (t2.gb - .5) * .55;
    if (vInfo.y > .5) {
      float hang = texture2D(uNoise, P.xz * .42).r, drip = .1 + .55 * hang * hang;
      float g = max(smoothstep(.45, .7, up), smoothstep(-drip - .05, -drip + .04, ly));
      c = mix(c, mix(uGA, uGB, smoothstep(.3, .7, t3.r)) * (.5 + .75 * t2.r) * (.8 + .4 * t1.r), g);
    }
  } else if (M == 2) { // wood
    float gr = texture2D(uNoise, vec2(vGr.x * .05, vGr.y * 1.1)).r, fine = texture2D(uNoise, vec2(vGr.x * .12, vGr.y * 4.2)).r;
    c *= .55 + .6 * gr + .3 * fine;
    bump = vec2(fine - .5, 0.) * .4;
  } else if (M == 3) { // ice under snow
    float side = 1. - smoothstep(.35, .8, up);
    float band = texture2D(uNoise, vec2(dot(P.xz, vec2(.7, -.7)) * .03, P.y * .16)).r;
    vec3 ice = mix(vec3(.1, .38, .52), vec3(.5, .78, .87), band * .8 + t1.r * .35), snow = vec3(.8, .88, .93) * (.86 + .2 * t2.r);
    float bare = smoothstep(.5, .75, t1.r);
    c = mix(mix(snow, vec3(.52, .76, .84), bare * .6), ice, side) * mix(vec3(1.), diffuseColor.rgb * 2., .35);
    s_glow = vec3(.012, .05, .07) * (side * .9 + .25);
    rough = mix(.5, .16, side * .7 + .3 * bare);
    bump = (t2.gb - .5) * .3;
  } else if (M == 4) { // sand
    float rp = sin((P.z + t1.r * 5.) * 3.2 + P.x * .6);
    c *= (.7 + .35 * t1.r + .3 * t2.a) * (1. + .07 * rp * up);
    bump = vec2(0., rp * .05) + (t2.gb - .5) * .2;
  } else if (M == 5) { // turf roof
    c = mix(uGA, uGB, smoothstep(.3, .7, t3.r)) * (.45 + .8 * t2.r) * (.75 + .5 * t1.r);
    bump = (t2.gb - .5) * .8;
  } else if (M == 6) { // feathers
    float rim = 1. - abs(dot(normalize(cameraPosition - P), N));
    c *= 1. + rim * rim * .5;
    rough = .85;
  } else if (M == 7) { // light
    s_glow = c * 3.2;
  } else if (M == 8) { // iron
    float rust = smoothstep(.5, .72, t1.r * .6 + t2.r * .4);
    c = mix(c, vec3(.24, .1, .045) * (.6 + t2.r), rust * .75);
    metal = .5 * (1. - rust);
    rough = mix(.42, .95, rust);
  } else if (M == 9) { // painted boards
    float gr = texture2D(uNoise, vec2(vGr.x * .05, vGr.y * 1.1)).r;
    float wear = smoothstep(.6, .78, texture2D(uNoise, vec2(vGr.x * .09, vGr.y * .7)).r * .65 + t2.r * .4);
    c = mix(c * (.75 + .4 * gr), vec3(.27, .24, .21) * (.6 + .7 * gr), wear * .7);
    rough = mix(.68, .95, wear);
  } else if (M == 10) { // plaster and concrete
    float st = texture2D(uNoise, vec2(dot(P.xz, vec2(.71, .7)) * .35, P.y * .018)).r;
    c *= .82 + .26 * t1.r;
    c = mix(c, c * vec3(.62, .6, .56), smoothstep(.55, .8, st) * .6 * (1. - smoothstep(.3, .7, up)));
    bump = (t2.gb - .5) * .15;
  } else c *= .9 + .18 * t2.r;

  // What the sea has done to it: weed below high water, dark while wet, light through waves, foam at the edge
  if (M != 6 && M != 7) {
    float n = t2.r - .5, lap = uWater + .05 * sin(uTime * 1.7 + P.x * .8 + P.z * 1.1);
    if (M != 3 && M != 0 && M != 4) {
      float tl = smoothstep(uHigh + .3, uHigh - .15, P.y + n * .7);
      vec3 weed = mix(vec3(.055, .06, .022), vec3(.12, .1, .03), t1.r);
      c = mix(c, weed, tl * smoothstep(.36, .62, t2.r + .28 * (uHigh - P.y) * .3) * .62);
      float shells = smoothstep(uHigh + .25, uHigh - .1, P.y + n * .5) * smoothstep(uHigh - 1.5, uHigh - .4, P.y);
      c = mix(c, vec3(.42, .41, .36), shells * smoothstep(.62, .7, texture2D(uNoise, q * 1.7).a) * .65);
    }
    float wet = smoothstep(uWet + .22, uWet - .02, P.y + n * .35);
    c *= mix(1., .58, wet);
    rough = mix(rough, .3, wet * .8);
    float under = smoothstep(.0, -.25, P.y - lap);
    vec2 cu = P.xz * .13 + P.y * .05;
    float ca = max(1. - abs(texture2D(uNoise, cu + uTime * .017).r - texture2D(uNoise, cu * 1.13 - uTime * .014 + .4).r) * 7., 0.);
    ca *= ca * ca;
    float near = smoothstep(2.6, 0., P.y - lap) * step(lap, P.y) * (1. - up) * .35;
    c *= 1. + ca * uCaus * (under * 1.7 * (.35 + .65 * up) + near);
    c = mix(c, vec3(.8, .87, .88), smoothstep(.14, .02, abs(P.y - lap - .03 - n * .16)) * .75);
  }

  // Round shadow straight below the bird, so a landing can be judged
  if (uBlob.z > .01 && up > .5) {
    float r = distance(P.xz, uPl.xz);
    c *= 1. - uBlob.z * (1. - smoothstep(uBlob.y * .25, uBlob.y, r)) * smoothstep(.5, .2, abs(P.y - uBlob.x));
  }

  // Warm pools of lamplight
  for (int i = 0; i < 3; i++) {
    vec3 L = uLamp[i].xyz - P;
    float d2 = dot(L, L);
    s_glow += c * vec3(1., .5, .2) * uLamp[i].w * max(.15 + dot(N, L) / sqrt(d2 + .01), 0.) / (1. + d2 * .55) * smoothstep(90., 30., d2);
  }
  diffuseColor.rgb = c;
  s_rough = rough;
  s_metal = metal;
  s_bump = bump;

  // Anything right in front of the lens thins out
  float dc = distance(P, cameraPosition);
  if (dc < 2.6) {
    float k = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    if (k > (dc - 1.1) / 1.5) discard;
  }
}`;

export function surface({ hex = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !hex, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWP, vWN;
        varying vec4 vInfo;
        varying vec2 vGr;
        ${hex ? 'attribute vec4 iInfo;' : 'attribute float aMat; attribute vec2 aGr;'}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 w4 = vec4(transformed, 1.);
        vec3 n4 = objectNormal;
        #ifdef USE_INSTANCING
          w4 = instanceMatrix * w4;
          n4 = mat3(instanceMatrix) * n4;
        #endif
        vWP = (modelMatrix * w4).xyz;
        vWN = mat3(modelMatrix) * n4;
        ${hex ? 'vInfo = vec4(iInfo.xyz, position.y); vGr = vec2(0.);' : 'vInfo = vec4(aMat, 0., 0., 0.); vGr = aGr;'}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SURFACE_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = s_rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = s_metal;')
      .replace(
        '#include <normal_fragment_maps>',
        `{
        vec3 N = normalize(vWN);
        vec3 b = abs(N.y) > .6 ? vec3(s_bump.x, 0., s_bump.y) : (abs(N.x) > abs(N.z) ? vec3(0., s_bump.y, s_bump.x) : vec3(s_bump.x, s_bump.y, 0.));
        normal = normalize(normal - (viewMatrix * vec4(b, 0.)).xyz);
      }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += s_glow;',
      );
  };
  m.customProgramCacheKey = () => 'surface' + hex;
  return m;
}

// Grass blades and flowers: bend with the wind and away from the bird
export function bladeMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime, uWind; uniform vec3 uPl; uniform sampler2D uNoise; varying float vH; varying vec2 vXZ;',
      )
      .replace(
        '#include <begin_vertex>',
        `
        vec3 transformed = position;
        vH = position.y;
        vXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
        float w = texture2D(uNoise, vXZ * .03 - uTime * vec2(.05, .03) * uWind).r, k = position.y * position.y * 1.6;
        vec3 off = vec3(sin(uTime * 2.3 + vXZ.x) * .05 + (w - .45) * 1.1 * uWind, 0., cos(uTime * 1.9 + vXZ.y) * .05 + (w - .45) * .5);
        vec2 d = vXZ - uPl.xz;
        float r = length(d);
        if (r < 1.1 && abs(instanceMatrix[3][1] - uPl.y) < .8) off.xz += normalize(d + .001) * (1.1 - r) * 1.4;
        mat3 g = mat3(instanceMatrix);
        transformed += vec3(dot(g[0], off), 0., dot(g[2], off)) / max(dot(g[0], g[0]), .01) * k;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vH; varying vec2 vXZ; uniform vec3 uGA, uGB; uniform sampler2D uNoise;',
      )
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
      )
      .replace(
        '#include <color_fragment>',
        `
        if (vColor.r < .99) {
          vec3 g = mix(uGA, uGB, smoothstep(.3, .7, texture2D(uNoise, vXZ * .021).r));
          diffuseColor.rgb = g * mix(.62, 1.75, smoothstep(0., .42, vH)) * (vColor.g * .7 + .62);
        } else diffuseColor.rgb = mix(uGA * .6, vec3(vColor.r * .86, vColor.g, vColor.b), smoothstep(.26, .3, vH));`,
      );
  };
  return m;
}

// Spray column of a blowhole. Drawn after the sea, blended, and tested against the scene's depth by hand.
export function sprayMaterial(g) {
  const u = g.sea;
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.uTime,
      uNoise: U.uNoise,
      uSun: U.uSun,
      uPl: U.uPl,
      uWater: U.uWater,
      tD: u.tD,
      uRes: u.uRes,
      uNearZ: u.uNearZ,
      uFarZ: u.uFarZ,
      uHor: u.uHor,
      uFog: u.uFog,
      uLevel: { value: 0 },
      uAmb: { value: C('#ffffff') },
      uSeed: { value: 0 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      uniform float uLevel, uTime, uSeed;
      uniform sampler2D uNoise;
      varying vec2 vU;
      varying vec3 vN2, vP;
      varying float vZ;
      void main() {
        vU = uv;
        vec3 p = position;
        float w = textureLod(uNoise, vec2(uv.x + uSeed, uv.y * 1.4 - uTime * 1.3), 0.).r;
        p.xz *= (.7 + .65 * w) * (1. + uv.y * uv.y * 1.1);
        p.y *= uLevel;
        vN2 = normal;
        vP = (modelMatrix * vec4(p, 1.)).xyz;
        vec4 v = viewMatrix * vec4(vP, 1.);
        vZ = -v.z;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform float uTime, uWater, uNearZ, uFarZ, uFog, uSeed;
      uniform sampler2D uNoise, tD;
      uniform vec3 uAmb, uSun, uPl, uHor;
      uniform vec2 uRes;
      varying vec2 vU;
      varying vec3 vN2, vP;
      varying float vZ;
      void main() {
        if (vP.y < uWater - .05) discard;
        float d = texture2D(tD, gl_FragCoord.xy / uRes).r, sz = uNearZ * uFarZ / (uFarZ - d * (uFarZ - uNearZ));
        if (sz < vZ) discard;
        vec2 q = vec2(vU.x + uSeed, vU.y);
        float n = texture2D(uNoise, vec2(q.x, q.y * 1.3 - uTime * 1.4)).r * .5 + texture2D(uNoise, vec2(q.x * 3., q.y * 3. - uTime * 2.3)).r * .5;
        float th = .24 + .36 * vU.y * vU.y, face = abs(dot(normalize(vN2), normalize(cameraPosition - vP)));
        float a = smoothstep(th, th + .3, n) * (1. - .6 * vU.y * vU.y) * smoothstep(0., .55, face) * smoothstep(0., .6, sz - vZ);
        float dc = distance(vP, cameraPosition);
        a *= smoothstep(1.5, 6., dc);
        if (dc < distance(uPl, cameraPosition) + .4) a *= mix(1., .35, smoothstep(5., 2., distance(vP.xz, uPl.xz)));
        vec3 c = uAmb * (.7 + .5 * n + .3 * max(dot(normalize(vN2), uSun), 0.));
        gl_FragColor = vec4(mix(c, uHor, 1. - exp(-pow(dc * uFog, 1.25))), a * .9);
      }`,
  });
}

/* ---------- screen passes ---------- */
const VS = 'varying vec2 vU; void main() { vU = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const pass = (fragmentShader, uniforms, defines = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: VS,
    fragmentShader,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
  });

const AO_FS = `
varying vec2 vU;
uniform sampler2D tD;
uniform mat4 uIP;
uniform vec2 uPx;
uniform float uP1;
vec3 at(vec2 u) { vec4 p = uIP * vec4(u * 2. - 1., texture2D(tD, u).r * 2. - 1., 1.); return p.xyz / p.w; }
void main() {
  if (texture2D(tD, vU).r > .99999) { gl_FragColor = vec4(1.); return; }
  vec3 p = at(vU);
  vec3 dx = at(vU + vec2(uPx.x, 0.)) - p, dx2 = p - at(vU - vec2(uPx.x, 0.));
  vec3 dy = at(vU + vec2(0., uPx.y)) - p, dy2 = p - at(vU - vec2(0., uPx.y));
  if (abs(dx2.z) < abs(dx.z)) dx = dx2;
  if (abs(dy2.z) < abs(dy.z)) dy = dy2;
  vec3 n = normalize(cross(dx, dy));
  float R = 1.5, rs = min(R * uP1 / -p.z, .16), o = 0.;
  float a0 = 6.283 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
  for (int i = 0; i < 10; i++) {
    float f = (float(i) + .5) / 10., a = a0 + f * 15.7;
    vec3 v = at(vU + vec2(cos(a), sin(a) * uPx.y / uPx.x) * rs * f) - p;
    float l = dot(v, v);
    o += max(dot(v, n) - .02 + .004 * p.z, 0.) / (l + .08) * step(l, R * R * 1.6) * (1. - l / (R * R * 1.6));
  }
  gl_FragColor = vec4(clamp(1. - o * .2, 0., 1.));
}`;

const SEA_FS = `
varying vec2 vU;
uniform sampler2D tC, tD, tAO, uNoise, uShore;
uniform mat4 uIP, uCW, uVP;
uniform vec3 uCam, uSun, uSunC, uHor, uZen, uClA, uClB, uDeep, uAbs, uBeamD;
uniform vec4 uShB, uBeamP, uRip[6];
uniform vec2 uRes;
uniform float uTime, uW, uSkyK, uGlow, uCov, uFog, uStars, uAur, uNearZ, uFarZ, uLvl, uChop, uBeam;

vec3 skyBase(vec3 d) {
  vec3 c = mix(uHor, uZen, 1. - exp(-max(d.y, 0.) * uSkyK));
  float s = max(dot(d, uSun), 0.);
  return c + uSunC * uGlow * (pow(s, 5.) * .035 + pow(s, 40.) * .09);
}
vec3 sky(vec3 d, float lod) {
  vec3 c = skyBase(d);
  if (uStars > 0. && d.y > 0. && lod < 1.) {
    float r = fract(sin(dot(floor(d * 190.), vec3(12.98, 78.23, 37.71))) * 43758.5);
    vec3 f = fract(d * 190.) - .5;
    c += step(.9965, r) * smoothstep(.45, .0, length(f)) * (.5 + .5 * sin(uTime * (1. + r * 3.) + r * 90.)) * vec3(.8, .9, 1.) * 1.6 * smoothstep(0., .2, d.y);
  }
  if (uAur > 0. && d.y > .03) {
    vec3 a = vec3(0.);
    vec2 b = d.xz / (d.y + .16);
    for (int i = 0; i < 9; i++) {
      float f = float(i) / 9.;
      vec2 p = b * (1. + f * .55);
      float w = textureLod(uNoise, p * .018 + vec2(uTime * .0016, .2), lod).r, l = 1. - abs(w - .5) * (15. + 7. * f);
      if (l > 0.) a += l * l * mix(vec3(.05, .95, .5), vec3(.32, .16, .75), f * 1.1) * (1. - f) * (.45 + .9 * textureLod(uNoise, vec2(p.x * .11 + p.y * .05, uTime * .01), lod).r);
    }
    c += a * uAur * .42 * smoothstep(.02, .12, d.y);
  }
  if (d.y > .005) {
    vec2 p = d.xz / (d.y + .1) * .034 + uTime * .0011;
    float n = textureLod(uNoise, p, lod).r * .62 + textureLod(uNoise, p * 2.7 + .3, lod).r * .27 + textureLod(uNoise, p * 7.1, lod).r * .12;
    float e = smoothstep(uCov, uCov + .3, n), sh = textureLod(uNoise, p + uSun.xz * .012, lod).r;
    vec3 cc = mix(uClA, uClB, clamp(e * .75 + (sh - .5) * .8, 0., 1.));
    cc += uSunC * uGlow * pow(max(dot(d, uSun), 0.), 8.) * .12 * (1. - e * .7);
    c = mix(c, cc, e * .9 * smoothstep(.005, .16, d.y));
  }
  return c;
}
vec3 wpos(vec2 u, float d) { vec4 p = uIP * vec4(u * 2. - 1., d * 2. - 1., 1.); return (uCW * vec4(p.xyz / p.w, 1.)).xyz; }
float vz(float d) { return uNearZ * uFarZ / (uFarZ - d * (uFarZ - uNearZ)); }
vec2 slope(vec2 p) { return texture2D(uNoise, p).gb - .5; }

void main() {
  float d = texture2D(tD, vU).r;
  vec3 P = wpos(vU, d), rd = normalize(wpos(vU, .5) - uCam), col;
  bool isSky = d > .99999;
  float tS = isSky ? 4000. : distance(P, uCam), dist = tS, ao = 1.;
  #ifdef AO
    vec2 h = 1.5 / uRes;
    ao = .25 * (texture2D(tAO, vU + h * vec2(1., .3)).r + texture2D(tAO, vU + h * vec2(-.3, 1.)).r + texture2D(tAO, vU + h * vec2(-1., -.3)).r + texture2D(tAO, vU + h * vec2(.3, -1.)).r);
  #endif
  col = isSky ? sky(rd, 0.) : texture2D(tC, vU).rgb * ao;

  float tw = (uW - uCam.y) / rd.y;
  if (rd.y < 0. && tw > 0. && tw < min(tS, 3000.)) {
    vec3 X = uCam + rd * tw;
    float far = smoothstep(20., 260., tw);
    vec2 g = slope(X.xz * .017 + uTime * vec2(.004, .006)) * .7 + slope(X.xz * .049 - uTime * vec2(.011, .007)) * .75 + slope(X.zx * .13 + uTime * vec2(.017, -.021)) * .55;
    #ifdef HQ
      g += slope(X.xz * .41 + uTime * vec2(-.05, .04)) * .4 * (1. - far);
    #endif
    g *= uChop * mix(.42, .3, far);

    float rip = 0.;
    for (int i = 0; i < 6; i++) {
      vec4 r = uRip[i];
      if (r.w <= 0.) continue;
      vec2 v = X.xz - r.xy;
      float l = length(v) + 1e-3, w = l - r.z * 3.2, k = r.w * exp(-w * w * 7.) * max(0., 1. - r.z * .6);
      g += v / l * k * sin(w * 9.) * 1.3;
      rip += k * smoothstep(.0, .6, 1. - abs(w) * 3.);
    }
    vec3 n = normalize(vec3(-g.x, 1., -g.y));

    // What is under the surface
    vec2 ru = clamp(vU + (uVP * vec4(n.x, 0., n.z, 0.)).xy * .035 / (1. + tw * .03), .002, .998);
    float rdp = texture2D(tD, ru).r;
    vec3 Q = wpos(ru, rdp);
    if (Q.y > uW - .02 && rdp < .99999) { ru = vU; Q = P; rdp = d; }
    float th = rdp > .99999 ? 60. : distance(Q, X), vd = isSky ? 20. : max(uW - P.y, 0.), sunUp = max(uSun.y, .08);
    vec3 scat = uDeep * (.55 + .6 * sunUp) * (1. + .6 * pow(max(dot(rd, -reflect(-uSun, vec3(0., 1., 0.))), 0.), 2.));
    vec3 under = mix(scat, texture2D(tC, ru).rgb, rdp > .99999 ? vec3(0.) : exp(-uAbs * th * 1.15));
    under += uDeep * .9 * smoothstep(3., 0., vd) * exp(-th * .25) * .5;

    // Reflection
    vec3 R = reflect(rd, n);
    R = normalize(vec3(R.x, abs(R.y) + .01, R.z));
    vec3 rf = sky(R, 2.);
    #ifdef SSR
      if (tw < 90.) {
        float st = .35, ti = .25;
        for (int i = 0; i < 14; i++) {
          ti += st;
          st *= 1.32;
          vec4 c4 = uVP * vec4(X + R * ti, 1.);
          vec2 s = c4.xy / c4.w * .5 + .5;
          if (s.x < 0. || s.x > 1. || s.y > 1. || s.y < 0.) break;
          float sd = texture2D(tD, s).r, dz = c4.w - vz(sd);
          if (dz > 0. && dz < st * 1.6 + .4 && sd < .99999) {
            if (wpos(s, sd).y < uW) break;
            rf = mix(rf, texture2D(tC, s).rgb, smoothstep(0., .08, min(min(s.x, 1. - s.x), 1. - s.y)) * .9);
            break;
          }
        }
      }
    #endif
    float fr = min(.02 + .98 * pow(1. - max(dot(n, -rd), 0.), 5.), .86);
    col = mix(under, rf, fr);
    float hs = max(dot(normalize(uSun - rd), n), 0.);
    col += uSunC * (pow(hs, 700.) * 5. + pow(hs, 120.) * .22) * (uStars > 0. ? .5 : 1.);

    // Foam: rings around rock from the shore map, a seam against anything that floats
    vec2 su = (X.xz - uShB.xy) * uShB.zw;
    float sh = 1.;
    if (su.x > 0. && su.x < 1. && su.y > 0. && su.y < 1.) {
      vec4 s4 = texture2D(uShore, su);
      float l = clamp(uLvl, 0., 2.999);
      sh = l < 1. ? mix(s4.r, s4.g, l) : l < 2. ? mix(s4.g, s4.b, l - 1.) : mix(s4.b, s4.a, l - 2.);
    }
    float fn = texture2D(uNoise, X.xz * .085 + uTime * .008).r, ff = texture2D(uNoise, X.xz * .34 - uTime * .013).r, brk = smoothstep(.34, .62, ff * .62 + fn * .42);
    float ring = smoothstep(.45, .95, sin((sh * 2.6 - uTime * .16 + fn * .55) * 6.283)) * pow(1. - sh, 2.2) * 1.25;
    float edge = 1. - smoothstep(.02, .13 + .12 * fn, sh);
    float seam = isSky ? 0. : 1. - smoothstep(.0, .38 + .3 * fn, vd);
    float cap = smoothstep(.62, .8, texture2D(uNoise, X.xz * vec2(.012, .02) + uTime * .006).r * .55 + fn * .5) * (uChop > 1.4 ? 1. : .1) * (1. - far * .6);
    float foam = clamp(edge * (.35 + brk) + ring * brk + seam * (.45 + .6 * brk) + cap * brk * .8 + rip * 1.3, 0., 1.);
    vec3 fc = (uSunC * sunUp * .24 + skyBase(vec3(0., 1., 0.)) * .42 + uHor * .2) * .95;
    fc = mix(fc, vec3(dot(fc, vec3(.3, .6, .1))), .55);
    col = mix(col, fc, foam * .88);
    dist = tw;
  }

  if (dist < 3900.) {
    float f = 1. - exp(-pow(dist * uFog, 1.25));
    vec3 W = uCam + rd * dist;
    f = clamp(f * (1. + .5 * exp(-max(W.y - uW, 0.) * .09)), 0., 1.);
    col = mix(col, mix(skyBase(vec3(rd.x, max(rd.y, 0.) * .4 + .02, rd.z)), uHor, .35), f);
  }

  // The lighthouse beam: nearest approach of the view ray to the light's own line, both ways
  if (uBeam > 0.) {
    vec3 o = uBeamP.xyz - uCam;
    float b = dot(rd, uBeamD), den = 1. - b * b;
    for (int k = 0; k < 2; k++) {
      vec3 D = uBeamD * (k == 0 ? 1. : -1.);
      float bb = dot(rd, D), s = max((bb * dot(o, rd) - dot(o, D)) / max(den, 1e-3), 0.);
      float t = clamp(dot(o + D * s, rd), 0., dist), dd = length(o + D * s - rd * t), w = .45 + s * .055;
      col += vec3(1., .84, .56) * uBeam * exp(-dd * dd / (w * w)) * exp(-s * .05) * .2 / (sqrt(den) + .35);
    }
  }
  gl_FragColor = vec4(max(col, 0.), 1.);
}`;

const DOWN_FS = `
varying vec2 vU;
uniform sampler2D tC;
uniform vec2 uPx;
uniform float uTh;
void main() {
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i < 2 ? -1. : 1., (i == 0 || i == 2) ? -1. : 1.);
    vec3 s = min(texture2D(tC, vU + o * uPx).rgb, vec3(6.));
    if (uTh > 0.) { float l = max(s.r, max(s.g, s.b)); s *= smoothstep(uTh, uTh * 2.2, l) / (1. + l * .08); }
    c += s;
  }
  gl_FragColor = vec4(c * .25, 1.);
}`;
const UP_FS = `
varying vec2 vU;
uniform sampler2D tC, tB;
uniform vec2 uPx;
void main() {
  vec3 c = texture2D(tC, vU).rgb * 4.;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i < 2 ? -1. : 1., (i == 0 || i == 2) ? -1. : 1.);
    c += texture2D(tC, vU + o * uPx).rgb;
    c += texture2D(tC, vU + vec2(o.x, 0.) * uPx * step(0., o.x * o.y)).rgb + texture2D(tC, vU + vec2(0., o.y) * uPx * step(0., -o.x * o.y)).rgb;
  }
  gl_FragColor = vec4(c / 16. * .95 + texture2D(tB, vU).rgb, 1.);
}`;

// AgX curve with a little more contrast and colour, then rain and a trace of grain against banding
const TONE_FS = `
varying vec2 vU;
uniform sampler2D tC, tB, uNoise;
uniform float uExp, uTime, uRain;
uniform vec3 uWarm;
uniform vec2 uRes;
vec3 film(vec3 v) {
  const mat3 a = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 b = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  v = clamp((log2(max(a * v, 1e-6)) + 12.47393) / 16.5, 0., 1.);
  vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232;
  v = pow(max(v, 0.), vec3(1.42));
  float l = dot(v, vec3(.2126, .7152, .0722));
  return clamp(b * (l + (v - l) * 1.4), 0., 1.);
}
void main() {
  vec3 c = texture2D(tC, vU).rgb + texture2D(tB, vU).rgb * .12;
  vec2 q = vU - .5;
  c = film(c * (1. - dot(q, q) * .26) * uExp * uWarm);
  if (uRain > 0.) {
    float r = 0.;
    for (int i = 0; i < 3; i++) {
      float s = 1. + float(i) * .7;
      vec2 p = vec2(vU.x * uRes.x / uRes.y, vU.y) * s;
      p.x += p.y * .12;
      r += smoothstep(.8, .93, texture2D(uNoise, vec2(p.x * 5.5 + float(i) * .37, p.y * .16 + uTime * (1.25 + float(i) * .2))).a) * .2 / s;
    }
    c += r * vec3(.55, .62, .68) * uRain;
  }
  c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .012;
  gl_FragColor = vec4(c, dot(c, vec3(.299, .587, .114)));
}`;

const FXAA_FS = `
varying vec2 vU;
uniform sampler2D tC;
uniform vec2 uPx;
void main() {
  vec4 m = texture2D(tC, vU);
  float nw = texture2D(tC, vU - uPx).a, ne = texture2D(tC, vU + vec2(1., -1.) * uPx).a;
  float sw = texture2D(tC, vU + vec2(-1., 1.) * uPx).a, se = texture2D(tC, vU + uPx).a;
  float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(.03, hi * .09)) { gl_FragColor = vec4(m.rgb, 1.); return; }
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float rm = 1. / (min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * .03125, .0078));
  dir = clamp(dir * rm, -8., 8.) * uPx;
  vec3 a = .5 * (texture2D(tC, vU + dir * (1. / 3. - .5)).rgb + texture2D(tC, vU + dir * (2. / 3. - .5)).rgb);
  vec3 b = a * .5 + .25 * (texture2D(tC, vU - dir * .5).rgb + texture2D(tC, vU + dir * .5).rgb);
  float lb = dot(b, vec3(.299, .587, .114));
  gl_FragColor = vec4(lb < lo || lb > hi ? a : b, 1.);
}`;

export class Gfx {
  constructor(canvas) {
    const r = (this.r = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    }));
    r.toneMapping = THREE.NoToneMapping;
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = false;
    U.uNoise.value = noiseTexture();

    this.scene = new THREE.Scene();
    this.fx = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(52, 1, 0.25, 900);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.range = 27;
    const s = this.sun.shadow,
      c = s.camera;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048);
    s.bias = -0.0006;
    s.normalBias = 0.05;
    c.left = c.bottom = -this.range;
    c.right = c.top = this.range;
    c.near = 1;
    c.far = 150;
    c.updateProjectionMatrix();

    this.quad = new THREE.Mesh(new THREE.BufferGeometry(), null);
    this.quad.frustumCulled = false;
    this.quad.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    this.quad.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.qs = new THREE.Scene();
    this.qs.add(this.quad);
    this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const v = value => ({ value }),
      px = () => v(new V2()),
      m = () => v(new THREE.Matrix4()),
      white = () => v(C('#fff'));
    this.pAO = pass(AO_FS, { tD: v(null), uIP: m(), uPx: px(), uP1: v(1) });
    this.sea = {
      tC: v(null),
      tD: v(null),
      tAO: v(null),
      uNoise: U.uNoise,
      uShore: v(null),
      uIP: m(),
      uCW: m(),
      uVP: m(),
      uCam: v(new V3()),
      uSun: U.uSun,
      uSunC: white(),
      uHor: white(),
      uZen: white(),
      uClA: white(),
      uClB: white(),
      uDeep: white(),
      uAbs: v(new V3()),
      uShB: v(new V4(0, 0, 1, 1)),
      uRes: px(),
      uTime: U.uTime,
      uW: U.uWater,
      uSkyK: v(3),
      uGlow: v(1),
      uCov: v(0.5),
      uFog: v(0.005),
      uStars: v(0),
      uAur: v(0),
      uNearZ: v(0.25),
      uFarZ: v(900),
      uLvl: v(0),
      uChop: v(1),
      uRip: v([0, 1, 2, 3, 4, 5].map(() => new V4())),
      uBeam: v(0),
      uBeamP: v(new V4()),
      uBeamD: v(new V3(1, 0, 0)),
    };
    this.pSea = {};
    this.pDown = pass(DOWN_FS, { tC: v(null), uPx: px(), uTh: v(0) });
    this.pUp = pass(UP_FS, { tC: v(null), tB: v(null), uPx: px() });
    this.pTone = pass(TONE_FS, {
      tC: v(null),
      tB: v(null),
      uNoise: U.uNoise,
      uExp: v(1),
      uTime: U.uTime,
      uRain: v(0),
      uWarm: v(new V3(1, 1, 1)),
      uRes: px(),
    });
    this.pAA = pass(FXAA_FS, { tC: v(null), uPx: px() });
    this.level = 2;
    this.ripI = 0;
    this.rt = null;
  }

  // Detail: 0 low, 1 medium, 2 high
  setDetail(l) {
    if (l === this.level && this.rt) return;
    this.level = l;
    const m = [1024, 1536, 2048][Math.min(l, 2)],
      s = this.sun.shadow;
    if (s.mapSize.x !== m) {
      s.mapSize.set(m, m);
      s.map?.dispose();
      s.map = null;
    }
  }
  seaPass() {
    const l = this.level;
    return (this.pSea[l] ??= pass(SEA_FS, this.sea, {
      ...(l >= 1 ? { AO: 1, SSR: 1 } : {}),
      ...(l >= 2 ? { HQ: 1 } : {}),
    }));
  }
  size(w, h) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.r.setPixelRatio(1);
    this.r.setSize(w, h, false);
    if (this.rt) for (const t of this.rt.all) t.dispose();
    const base = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    };
    const make = (a, b, o) =>
      new THREE.WebGLRenderTarget(Math.max(1, a | 0), Math.max(1, b | 0), { ...base, ...o });
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
      byte = { type: THREE.UnsignedByteType };
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    const R = (this.rt = {
      scene: make(w, h, { depthBuffer: true, depthTexture }),
      sea: make(w, h),
      ao: make(w / 2, h / 2, byte),
      ldr: make(w, h, byte),
      down: [4, 8, 16, 32].map(k => make(w / k, h / k)),
      up: [4, 8, 16].map(k => make(w / k, h / k)),
    });
    R.all = [R.scene, R.sea, R.ao, R.ldr, ...R.down, ...R.up];
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  env(name) {
    const e = (this.e = ENV[name]),
      u = this.sea,
      t = this.pTone.uniforms;
    U.uSun.value.set(...e.sun).normalize();
    this.sun.color.set(e.sunCol);
    this.sun.intensity = e.sunI;
    this.hemi.color.set(e.sky);
    this.hemi.groundColor.set(e.gnd);
    this.hemi.intensity = e.hemi;
    u.uSunC.value.set(e.sunCol).multiplyScalar(e.sunI);
    u.uHor.value.set(e.hor);
    u.uZen.value.set(e.zen);
    u.uClA.value.set(e.cloud);
    u.uClB.value.set(e.cloudD);
    u.uDeep.value.set(e.deep);
    u.uAbs.value.set(...e.abs);
    u.uSkyK.value = e.skyK;
    u.uGlow.value = e.glow;
    u.uCov.value = e.cov;
    u.uFog.value = e.fog;
    u.uStars.value = e.stars ?? 0;
    u.uAur.value = e.aurora ?? 0;
    u.uChop.value = e.chop ?? 1;
    u.uBeam.value = e.beam ?? 0;
    U.uGA.value.set(e.grassA);
    U.uGB.value.set(e.grassB);
    U.uCaus.value = e.sunI / 3.4;
    U.uWind.value = e.chop ? 2.4 : 1;
    t.uExp.value = e.exp;
    t.uRain.value = e.rain ?? 0;
    t.uWarm.value.set(...e.warm);
  }
  ripple(x, z, k = 1) {
    this.sea.uRip.value[(this.ripI = (this.ripI + 1) % 6)].set(x, z, 0, k);
  }

  // Shadows follow the bird in whole texels so their edges do not crawl
  aim(x, y, z) {
    const s = this.sun,
      d = U.uSun.value,
      k = (this.range * 2) / s.shadow.mapSize.x,
      f = new V3(x, y, z);
    const right = new V3(0, 1, 0).cross(d).normalize(),
      up = d.clone().cross(right),
      a = f.dot(right),
      b = f.dot(up);
    f.addScaledVector(right, Math.round(a / k) * k - a).addScaledVector(up, Math.round(b / k) * k - b);
    s.target.position.copy(f);
    s.position.copy(f).addScaledVector(d, 70);
    s.target.updateMatrixWorld();
  }
  draw(m, target) {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    this.r.render(this.qs, this.qc);
  }

  render(dt) {
    const { r, rt: R, cam, sea: u } = this;
    if (!R) return;
    for (const v of u.uRip.value)
      if (v.w > 0) {
        v.z += dt;
        if (v.z > 1.7) v.w = 0;
      }
    r.info.reset();
    cam.updateMatrixWorld();
    r.setRenderTarget(R.scene);
    r.setClearColor(0, 1);
    r.clear();
    r.render(this.scene, cam);
    u.tC.value = R.scene.texture;
    u.tD.value = R.scene.depthTexture;
    u.tAO.value = R.ao.texture;
    u.uIP.value.copy(cam.projectionMatrixInverse);
    u.uCW.value.copy(cam.matrixWorld);
    u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    u.uRes.value.set(this.w, this.h);
    if (this.level >= 1) {
      const a = this.pAO.uniforms;
      a.tD.value = R.scene.depthTexture;
      a.uIP.value.copy(cam.projectionMatrixInverse);
      a.uPx.value.set(2 / this.w, 2 / this.h);
      a.uP1.value = cam.projectionMatrix.elements[0] * 0.5;
      this.draw(this.pAO, R.ao);
    }
    this.draw(this.seaPass(), R.sea);
    if (this.fx.children.length) r.render(this.fx, cam);

    // Bloom: four steps down, three back up
    const D = this.pDown.uniforms,
      P = this.pUp.uniforms;
    let src = R.sea;
    R.down.forEach((t, i) => {
      const k = i ? 0.5 : 1;
      D.tC.value = src.texture;
      D.uTh.value = i ? 0 : 1.05;
      D.uPx.value.set(k / src.width, k / src.height);
      this.draw(this.pDown, t);
      src = t;
    });
    for (let i = 2; i >= 0; i--) {
      P.tC.value = src.texture;
      P.tB.value = R.down[i].texture;
      P.uPx.value.set(1 / src.width, 1 / src.height);
      this.draw(this.pUp, R.up[i]);
      src = R.up[i];
    }
    const T = this.pTone.uniforms;
    T.tC.value = R.sea.texture;
    T.tB.value = src.texture;
    T.uRes.value.set(this.w, this.h);
    this.draw(this.pTone, R.ldr);
    this.pAA.uniforms.tC.value = R.ldr.texture;
    this.pAA.uniforms.uPx.value.set(1 / this.w, 1 / this.h);
    this.draw(this.pAA, null);
  }
}

export { THREE, V2, V3, V4, C };
