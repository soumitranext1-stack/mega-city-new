import * as THREE from 'three';
import { ROAD_HALF_WIDTH, TRAFFIC_LOOPS } from './districts';

// ---------------------------------------------------------------------------
// 1. Deterministic Layered Noise (JS + matching GLSL for cars & trees)
// ---------------------------------------------------------------------------

function fract(x: number): number {
  return x - Math.floor(x);
}

/** Deterministic 2D hash in [0, 1). */
export function hash2(x: number, y: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
}

/** Smooth periodic 2D value noise (repeats seamlessly every `period` units when period > 0). */
export function valueNoise2(x: number, y: number, period = 0): number {
  let ix0 = Math.floor(x);
  let iy0 = Math.floor(y);
  const fx = x - ix0;
  const fy = y - iy0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  let ix1 = ix0 + 1;
  let iy1 = iy0 + 1;
  if (period > 0) {
    ix0 = ((ix0 % period) + period) % period;
    iy0 = ((iy0 % period) + period) % period;
    ix1 = ((ix1 % period) + period) % period;
    iy1 = ((iy1 % period) + period) % period;
  }

  const a = hash2(ix0, iy0);
  const b = hash2(ix1, iy0);
  const c = hash2(ix0, iy1);
  const d = hash2(ix1, iy1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** 4-octave layered fBm noise in [0, 1], optionally tileable at `basePeriod`. */
export function fbm2(x: number, y: number, octaves = 4, basePeriod = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * freq, y * freq, basePeriod > 0 ? basePeriod * freq : 0);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Shared GLSL snippet matching the JS layered fBm noise so snow patches on
 * cars, trees, and terrain share the exact same organic character.
 */
export const SNOW_NOISE_GLSL = /* glsl */ `
float snowHash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float snowValueNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = snowHash2(i);
  float b = snowHash2(i + vec2(1.0, 0.0));
  float c = snowHash2(i + vec2(0.0, 1.0));
  float d = snowHash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float snowFbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * snowValueNoise2(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}
`;

// ---------------------------------------------------------------------------
// 2. Shared Snow PBR Texture Pack (Layered Color, Fine-Grain Normal, Ice/Snow Roughness)
// ---------------------------------------------------------------------------

export interface SnowTexturePack {
  /** Layered noise snow albedo: sunlit crisp white ridges to cool blue-grey troughs */
  colorMap: THREE.DataTexture;
  /** Fine crystalline grain + subtle wind ripple normal map so low evening light catches it */
  normalMap: THREE.DataTexture;
  /** Noise-driven roughness: ice patches ~0.20, loose snow ~0.90 */
  roughnessMap: THREE.DataTexture;
  /** Road surface snow/ice variation maps */
  roadColorMap: THREE.DataTexture;
  roadRoughnessMap: THREE.DataTexture;
  roadNormalMap: THREE.DataTexture;
  /** Dual-wheel pressed tyre-tread strip maps (aligned along +Z/+V lane direction) */
  tyreTrackColorAO: THREE.DataTexture;
  tyreTrackNormal: THREE.DataTexture;
  tyreTrackRoughness: THREE.DataTexture;
  /** Soft blue-grey ambient occlusion contact textures (never pure black!) */
  carContactAO: THREE.CanvasTexture;
  treeContactAO: THREE.CanvasTexture;
  dispose: () => void;
}

function buildNormalFromHeight(heights: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const hL = heights[y * size + xm];
      const hR = heights[y * size + xp];
      const hD = heights[ym * size + x];
      const hU = heights[yp * size + x];
      let nx = (hL - hR) * strength;
      let ny = (hD - hU) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * size + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function configureTileableDataTex(
  data: Uint8Array,
  size: number,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/** Smoothly maps x in [edge0, edge1] to [0, 1]. */
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates soft blue-grey ambient occlusion contact texture (never black!).
 */
function makeBlueGreyRadialAO(size: number, shape: 'car' | 'tree'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  if (shape === 'car') {
    // Soft blue-grey rounded AO under chassis (deeper slate-blue core, NEVER black!)
    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, size * 0.10, cx, cy, size * 0.49);
    grad.addColorStop(0.0, 'rgba(60, 84, 124, 0.86)');
    grad.addColorStop(0.45, 'rgba(78, 104, 144, 0.62)');
    grad.addColorStop(0.76, 'rgba(104, 130, 168, 0.28)');
    grad.addColorStop(1.0, 'rgba(122, 148, 184, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  } else {
    // Soft blue-grey circular contact AO around tree base / root collar
    const grad = ctx.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.49);
    grad.addColorStop(0.0, 'rgba(68, 92, 132, 0.82)');
    grad.addColorStop(0.35, 'rgba(88, 114, 152, 0.54)');
    grad.addColorStop(0.70, 'rgba(110, 136, 174, 0.24)');
    grad.addColorStop(1.0, 'rgba(126, 150, 186, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates all procedural snow, ice, fine-grain normal, roughness (ice 0.2 / snow 0.9),
 * pressed dual-wheel tyre-tread normal/AO/roughness strips, and soft blue-grey contact AO maps.
 */
export function createSnowTexturePack(maxAnisotropy: number): SnowTexturePack {
  const S = 256; // Fast, crisp, seamless & light on SwiftShader CPU memory

  // --- A. General Snow Ground / Plaza / Lawn Maps ---
  const snowColor = new Uint8Array(S * S * 4);
  const snowRough = new Uint8Array(S * S * 4);
  const snowHeights = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const i = y * S + x;

      // Macro layered drifts & wind ripples (tileable)
      const drift = fbm2(u * 4, v * 4, 4, 4);
      const ridge = fbm2(u * 8 + drift * 0.65, v * 8 - drift * 0.45, 3, 8);
      // Recognizable wind-scoured glaze ice puddles (~0.18 roughness catching the evening sky!)
      const iceMask = smoothstep(0.50, 0.60, fbm2(u * 2 + 11.4, v * 2 + 5.7, 3, 2));
      // Fine crystalline grain for low-angle evening light sparkle
      const grain = hash2(x * 1.13, y * 1.37) * 0.65 + valueNoise2(u * 64, v * 64, 64) * 0.35;
      const sparkle = grain > 0.90 ? (grain - 0.90) * 4.2 : 0;

      // Height for normal map: broad smooth drifts + crisp fine snow grain (mirror-smooth on ice)
      snowHeights[i] =
        drift * 0.58 +
        ridge * 0.32 +
        (1 - iceMask * 0.92) * (grain * 0.32 + sparkle * 0.28);

      // Albedo color: crisp winter white-blue snow (#eef5ff ridges, #bfd1ea cool hollows, glassy slate-blue ice)
      const lum = 0.72 + drift * 0.20 + ridge * 0.08 + sparkle * 0.06;
      const r = Math.min(255, Math.round((0.76 * (1 - lum) + 0.98 * lum - iceMask * 0.22) * 255));
      const g = Math.min(255, Math.round((0.84 * (1 - lum) + 0.99 * lum - iceMask * 0.14) * 255));
      const b = Math.min(255, Math.round((0.95 * (1 - lum) + 1.0 * lum - iceMask * 0.03) * 255));

      const p = i * 4;
      snowColor[p] = r;
      snowColor[p + 1] = g;
      snowColor[p + 2] = b;
      snowColor[p + 3] = 255;

      // Roughness map (Prompt 3): loose snow = 0.90, icy patches = 0.20!
      const rough = 0.90 * (1 - iceMask) + 0.20 * iceMask;
      const rb = Math.round(Math.max(0.18, Math.min(0.95, rough)) * 255);
      snowRough[p] = rb;
      snowRough[p + 1] = rb;
      snowRough[p + 2] = rb;
      snowRough[p + 3] = 255;
    }
  }
  const snowNormalData = buildNormalFromHeight(snowHeights, S, 4.1);

  // --- B. Road Packed Snow & Glazed Ice Maps ---
  const roadColor = new Uint8Array(S * S * 4);
  const roadRough = new Uint8Array(S * S * 4);
  const roadHeights = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const i = y * S + x;

      // Subtle lateral plowed-edge snow depth (U = 0 or 1 is near curbs, U = 0.5 is centerline)
      const edgeSnow = smoothstep(0.28, 0.5, Math.abs(u - 0.5));
      const macro = fbm2(u * 4 + 3.2, v * 6 + 1.9, 4, 6);
      const streak = fbm2(u * 6, v * 2 + 8.1, 3, 6);
      // Icy sheen streaks along the driving lanes (U ≈ 0.25 and 0.75)
      const laneBand = Math.exp(-Math.pow((Math.abs(u - 0.5) - 0.24) / 0.14, 2));
      const iceMask = smoothstep(0.46, 0.68, streak * 0.68 + laneBand * 0.42 - edgeSnow * 0.55);
      const grain = hash2(x * 1.41 + 9.3, y * 1.07 + 4.1) * 0.65 + valueNoise2(u * 64, v * 64, 64) * 0.35;

      roadHeights[i] =
        edgeSnow * 0.65 +
        macro * 0.35 +
        (1 - iceMask * 0.85) * grain * 0.22;

      // Slightly cooler packed snow-slate color so crisp bright snowbanks & lanes pop cleanly!
      const snowMix = Math.min(1, 0.45 + edgeSnow * 0.48 + macro * 0.22 - iceMask * 0.28);
      const r = Math.round((0.52 * (1 - snowMix) + 0.86 * snowMix) * 255);
      const g = Math.round((0.60 * (1 - snowMix) + 0.90 * snowMix) * 255);
      const b = Math.round((0.72 * (1 - snowMix) + 0.97 * snowMix) * 255);

      const p = i * 4;
      roadColor[p] = r;
      roadColor[p + 1] = g;
      roadColor[p + 2] = b;
      roadColor[p + 3] = 255;

      // Roughness: glaze ice streaks ~0.20, loose shoulder snow ~0.90
      const rough = 0.9 * (1 - iceMask) + 0.2 * iceMask;
      const rb = Math.round(Math.max(0.18, Math.min(0.95, rough)) * 255);
      roadRough[p] = rb;
      roadRough[p + 1] = rb;
      roadRough[p + 2] = rb;
      roadRough[p + 3] = 255;
    }
  }
  const roadNormalData = buildNormalFromHeight(roadHeights, S, 3.2);

  // --- C. Dual-Wheel Pressed Tyre-Tread Strip (U across 3.0m lane, V along travel direction) ---
  const T = 256;
  const trackColorAO = new Uint8Array(T * T * 4);
  const trackRough = new Uint8Array(T * T * 4);
  const trackHeights = new Float32Array(T * T);

  for (let y = 0; y < T; y++) {
    const v = y / T;
    for (let x = 0; x < T; x++) {
      const u = x / T;
      const i = y * T + x;

      // Two parallel tyre ruts centered at U = 0.21 and U = 0.79 (≈ 1.74m wheel track on 3.0m ribbon)
      const dLeft = Math.abs(u - 0.21);
      const dRight = Math.abs(u - 0.79);
      const dRut = Math.min(dLeft, dRight);

      // Inside pressed rut width (~0.10 UV = ~0.30m wide)
      const inRut = 1 - smoothstep(0.068, 0.112, dRut);
      // Raised snow lip pushed out immediately outside each tyre edge
      const lip = Math.exp(-Math.pow((dRut - 0.125) / 0.032, 2));
      // Soft outer blend alpha so ribbon edges vanish seamlessly into the snowy road
      const edgeFade = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.92, u);

      // Smooth chevron/block tyre tread pattern stamped along V inside both wheel ruts (anti-aliased at grazing angles)
      const localU = dLeft < dRight ? (u - 0.21) / 0.095 : (u - 0.79) / 0.095;
      const chevronV = v * 16.0 + Math.abs(localU) * 1.15;
      const lugWave = Math.sin(chevronV * Math.PI * 2);
      const centerGroove = Math.exp(-Math.pow(localU / 0.22, 2));
      const shoulderBlocks = Math.abs(localU) > 0.24 ? smoothstep(-0.35, 0.35, lugWave) : 0.45;
      const treadRelief = inRut * (0.34 * shoulderBlocks - 0.28 * centerGroove);

      // Fine snow grain outside ruts
      const grain = hash2(x * 1.27 + 2.1, y * 1.03 + 7.7) * 0.65 + valueNoise2(u * 48, v * 48, 48) * 0.35;
      const macroSnow = fbm2(u * 6, v * 6, 3, 6);

      // Height: depressed ruts (-0.56), raised snow lips (+0.26), chevron tread marks inside
      trackHeights[i] =
        -inRut * 0.56 +
        treadRelief * 0.30 +
        lip * 0.26 +
        (1 - inRut) * (grain * 0.16 + macroSnow * 0.08);

      // Color & Soft Blue-Grey AO (Prompt 4: NEVER black! Soft slate blue-grey #557098 inside pressed ruts)
      const treadDark = inRut * (0.70 + (1 - shoulderBlocks) * 0.22 + centerGroove * 0.18);
      const aoR = Math.round((0.94 * (1 - treadDark) + 0.34 * treadDark + lip * 0.05) * 255);
      const aoG = Math.round((0.96 * (1 - treadDark) + 0.45 * treadDark + lip * 0.05) * 255);
      const aoB = Math.round((1.00 * (1 - treadDark) + 0.64 * treadDark + lip * 0.03) * 255);
      const alpha = Math.round(
        edgeFade * Math.min(0.92, inRut * 0.88 + lip * 0.45 + (1 - inRut) * 0.06) * 255,
      );

      const p = i * 4;
      trackColorAO[p] = Math.min(255, aoR);
      trackColorAO[p + 1] = Math.min(255, aoG);
      trackColorAO[p + 2] = Math.min(255, aoB);
      trackColorAO[p + 3] = alpha;

      // Roughness inside pressed ruts = glossy packed ice (~0.20–0.28); outside = loose snow (~0.90)
      const rough = 0.9 * (1 - inRut) + (0.20 + (1 - shoulderBlocks) * 0.08) * inRut;
      const rb = Math.round(Math.max(0.18, Math.min(0.94, rough)) * 255);
      trackRough[p] = rb;
      trackRough[p + 1] = rb;
      trackRough[p + 2] = rb;
      trackRough[p + 3] = 255;
    }
  }
  const trackNormalData = buildNormalFromHeight(trackHeights, T, 4.4);

  const colorMap = configureTileableDataTex(snowColor, S, true, maxAnisotropy, 1, 1);
  const normalMap = configureTileableDataTex(snowNormalData, S, false, maxAnisotropy, 1, 1);
  const roughnessMap = configureTileableDataTex(snowRough, S, false, maxAnisotropy, 1, 1);
  const roadColorMap = configureTileableDataTex(roadColor, S, true, maxAnisotropy, 1, 24);
  const roadRoughnessMap = configureTileableDataTex(roadRough, S, false, maxAnisotropy, 1, 24);
  const roadNormalMap = configureTileableDataTex(roadNormalData, S, false, maxAnisotropy, 1, 24);
  const tyreTrackColorAO = configureTileableDataTex(trackColorAO, T, true, maxAnisotropy, 1, 1);
  const tyreTrackNormal = configureTileableDataTex(trackNormalData, T, false, maxAnisotropy, 1, 1);
  const tyreTrackRoughness = configureTileableDataTex(trackRough, T, false, maxAnisotropy, 1, 1);
  const carContactAO = makeBlueGreyRadialAO(256, 'car');
  const treeContactAO = makeBlueGreyRadialAO(256, 'tree');

  return {
    colorMap,
    normalMap,
    roughnessMap,
    roadColorMap,
    roadRoughnessMap,
    roadNormalMap,
    tyreTrackColorAO,
    tyreTrackNormal,
    tyreTrackRoughness,
    carContactAO,
    treeContactAO,
    dispose: () => {
      colorMap.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
      roadColorMap.dispose();
      roadRoughnessMap.dispose();
      roadNormalMap.dispose();
      tyreTrackColorAO.dispose();
      tyreTrackNormal.dispose();
      tyreTrackRoughness.dispose();
      carContactAO.dispose();
      treeContactAO.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Shared World-Space Layered-Noise Snow Patch Shader (Cars, Trees, Bark)
// ---------------------------------------------------------------------------

export interface SnowPatchOptions {
  /** Unique cache key suffix so Three.js compiles separate variants cleanly */
  cacheKey: string;
  /** World-space noise frequency (higher = smaller patches) */
  noiseScale?: number;
  /** Minimum upward normal component before snow starts settling */
  normalThreshold?: number;
  /** Maximum blend strength of snow color on top surfaces */
  strength?: number;
  /** Use abs(worldNormal.y) flipped by gl_FrontFacing for DoubleSide leaf sprays */
  isFoliage?: boolean;
  /** Snow patch roughness (default 0.90 — loose snow) */
  snowRoughness?: number;
}

const _sharedFoliageSunDir = { value: new THREE.Vector3(0.42, 0.24, -0.88).normalize() };
const _sharedFoliageSunColor = { value: new THREE.Color(0xffb978) };

/** Updates sun direction & color for backlit leaf translucency on all city tree canopies. */
export function updateFoliageSunUniforms(sunDir: THREE.Vector3, sunColor: THREE.Color): void {
  _sharedFoliageSunDir.value.copy(sunDir).normalize();
  _sharedFoliageSunColor.value.copy(sunColor);
}

/**
 * Injects layered-noise snow patches AND (when isFoliage=true) warm backlit
 * yellow-green leaf translucency (Skill 5) so sunlight glows softly through leaves.
 */
export function applySnowPatchShader(
  mat: THREE.MeshStandardMaterial,
  opts: SnowPatchOptions,
): void {
  const scale = opts.noiseScale ?? 0.92;
  const normThresh = opts.normalThreshold ?? 0.36;
  const strength = opts.strength ?? 0.88;
  const snowRough = opts.snowRoughness ?? 0.9;
  const isFoliage = opts.isFoliage ?? false;

  mat.customProgramCacheKey = () => `snow_patch_${opts.cacheKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowScale = { value: scale };
    shader.uniforms.uSnowThreshold = { value: normThresh };
    shader.uniforms.uSnowStrength = { value: strength };
    shader.uniforms.uSnowRough = { value: snowRough };
    if (isFoliage) {
      shader.uniforms.uLeafSunDir = _sharedFoliageSunDir;
      shader.uniforms.uLeafSunColor = _sharedFoliageSunColor;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
#ifdef USE_INSTANCING
  vec4 _snowWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vec3 _snowWn = mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal;
#else
  vec4 _snowWp = modelMatrix * vec4(transformed, 1.0);
  vec3 _snowWn = mat3(modelMatrix) * objectNormal;
#endif
vSnowWorldPos = _snowWp.xyz;
vSnowWorldNorm = normalize(_snowWn);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSnowScale;
uniform float uSnowThreshold;
uniform float uSnowStrength;
uniform float uSnowRough;
${isFoliage ? 'uniform vec3 uLeafSunDir;\nuniform vec3 uLeafSunColor;' : ''}
varying vec3 vSnowWorldPos;
varying vec3 vSnowWorldNorm;
${SNOW_NOISE_GLSL}`,
      )
      // Smooth snow patch mask vs exposed glossy ice patches on flat stone/plaza surfaces
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float _snF = snowFbm2(vSnowWorldPos.xz * uSnowScale + vec2(vSnowWorldPos.y * 0.42, -vSnowWorldPos.y * 0.28));
vec3 _snN = normalize(vSnowWorldNorm);
${isFoliage ? 'float _snUp = clamp(abs(_snN.y) * 0.85 + 0.28, 0.0, 1.0);' : 'float _snUp = _snN.y;'}
float _snMask = smoothstep(uSnowThreshold, uSnowThreshold + 0.32, _snUp + (_snF - 0.42) * 0.94);
${isFoliage ? '_snMask *= smoothstep(0.46, 0.78, _snF) * uSnowStrength * 0.68;' : '_snMask *= uSnowStrength;'}
vec3 _snCol = mix(vec3(0.76, 0.85, 0.96), vec3(0.97, 0.99, 1.00), smoothstep(0.32, 0.76, _snF));
diffuseColor.rgb = mix(diffuseColor.rgb, _snCol, _snMask);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, uSnowRough, clamp(_snMask, 0.0, 1.0));`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.0, clamp(_snMask, 0.0, 1.0));`,
      );

    if (isFoliage) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `{
  vec3 _lfV = normalize(cameraPosition - vSnowWorldPos);
  vec3 _lfN = normalize(vSnowWorldNorm);
  // Warm yellow-green backlit translucency where sun shines behind tree crowns
  vec3 _lfLight = normalize(uLeafSunDir + _lfN * 0.35);
  float _lfBack = pow(clamp(dot(-_lfV, _lfLight), 0.0, 1.0), 2.1);
  float _lfWrap = clamp((dot(_lfN, uLeafSunDir) + 0.48) / 1.48, 0.0, 1.0) * 0.42;
  vec3 _lfTint = diffuseColor.rgb * vec3(1.28, 1.38, 0.62) * (uLeafSunColor * 0.85 + vec3(0.18));
  float _lfMask = 1.0 - clamp(_snMask * 0.85, 0.0, 0.85);
  gl_FragColor.rgb += _lfTint * (_lfBack * 0.85 + _lfWrap * 0.35) * _lfMask;
}
#include <dithering_fragment>`,
      );
    }
  };
  mat.needsUpdate = true;
}

/**
 * Procedural Parallax Occlusion Mapping (POM) for realistic asphalt cracks & potholes (Skill 4).
 * Ray-marches a world-space cellular crack + pothole height field so every fissure shows
 * real 3D recessed depth, self-shadowed crack walls, and shifted edges as the camera moves.
 */
export function applyAsphaltPomShader(
  mat: THREE.MeshStandardMaterial,
  opts: { cacheKey: string; isSoftwareGl?: boolean; snowEdgeMix?: number },
): void {
  const isSw = Boolean(opts.isSoftwareGl);
  const steps = isSw ? 1 : 6;
  const snowEdgeMix = opts.snowEdgeMix ?? 0.25;

  mat.customProgramCacheKey = () => `asphalt_pom_${opts.cacheKey}_${isSw ? 'sw' : 'gpu'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPomSnowMix = { value: snowEdgeMix };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vPomWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vPomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uPomSnowMix;
varying vec3 vPomWorldPos;

vec2 _pomHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// Voronoi edge distance -> sharp branching asphalt tar cracks + recessed potholes
float _pomHeight(vec2 wp) {
  vec2 q = wp * 0.44;
  vec2 ip = floor(q);
  vec2 fp = fract(q);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = _pomHash2(ip + g);
      vec2 r = g + o - fp;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  float warp = sin(wp.x * 2.1 + wp.y * 1.4) * 0.025 + cos(wp.y * 3.3 - wp.x * 1.9) * 0.018;
  float crack = 1.0 - smoothstep(0.014, 0.075, edge + warp);

  // Lightweight analytic micro-fissure branch along primary crack edges (avoids nested Voronoi loops!)
  float fineNoise = abs(sin(wp.x * 7.3 + cos(wp.y * 5.1) * 1.6) * cos(wp.y * 6.7 - sin(wp.x * 4.3) * 1.4));
  float fineCrack = crack * (1.0 - smoothstep(0.04, 0.22, fineNoise)) * 0.42;

  // Pothole depressions in sparse pockets
  float potCell = _pomHash2(floor(wp * 0.16) + 7.3).x;
  vec2 potLocal = fract(wp * 0.16) - 0.5;
  float potDist = length(potLocal * vec2(1.0, 1.35));
  float pothole = step(0.84, potCell) * (1.0 - smoothstep(0.08, 0.22, potDist));

  return clamp(1.0 - crack * 0.85 - fineCrack * 0.55 - pothole * 0.72, 0.0, 1.0);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 _pomView = normalize(cameraPosition - vPomWorldPos);
float _pomDist = length(cameraPosition - vPomWorldPos);
float _pomActive = 1.0 - smoothstep(24.0, 58.0, _pomDist);
vec2 _pomUv = vPomWorldPos.xz;
float _pomDepthVal = 1.0;
if (_pomActive > 0.01) {
  ${isSw ? `
  _pomDepthVal = mix(1.0, _pomHeight(_pomUv), _pomActive);
  ` : `
  float _pScale = 0.085 * _pomActive;
  vec2 _pDir = _pomView.xz / max(0.28, abs(_pomView.y));
  vec2 _pStep = -_pDir * (_pScale / float(${steps}));
  float _layerD = 1.0;
  vec2 _cur = _pomUv;
  float _h = _pomHeight(_cur);
  for (int i = 0; i < ${steps}; i++) {
    if (_layerD <= _h) break;
    _cur += _pStep;
    _h = _pomHeight(_cur);
    _layerD -= 1.0 / float(${steps});
  }
  _pomDepthVal = mix(1.0, _h, _pomActive);
  _pomUv = _cur;
  `}
}
float _crackAO = smoothstep(0.08, 0.92, _pomDepthVal);
vec3 _asphaltTone = vec3(0.21, 0.22, 0.25) + 0.045 * sin(_pomUv.x * 11.0 + _pomUv.y * 9.0);
diffuseColor.rgb = mix(_asphaltTone, diffuseColor.rgb, uPomSnowMix);
diffuseColor.rgb *= mix(0.24, 1.02, _crackAO);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float _pRough = mix(0.28, 0.78, smoothstep(0.15, 0.85, _pomDepthVal));
roughnessFactor = mix(roughnessFactor, _pRough, (1.0 - uPomSnowMix * 0.45) * _pomActive + (1.0 - _crackAO) * 0.85);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
${isSw ? '' : `
if (_pomActive > 0.06) {
  float _e = 0.036;
  float _hC = _pomHeight(_pomUv);
  float _hR = _pomHeight(_pomUv + vec2(_e, 0.0));
  float _hU = _pomHeight(_pomUv + vec2(0.0, _e));
  vec3 _pomN = normalize(vec3((_hC - _hR) * 2.8, (_hC - _hU) * 2.8, 1.0));
  normal = normalize(mix(normal, _pomN, 0.62 * _pomActive));
}`}`,
      );
  };
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// 4. Sculpted Lumpy Plowed Snowbanks Along Roads (with Blue-Grey Base AO)
// ---------------------------------------------------------------------------

/**
 * Builds displaced, lumpy plowed snowbanks along both curbs of the main boulevards,
 * leaving clean gaps at all intersections & crosswalks so cars and pedestrians stay unobstructed.
 */
export function buildSnowBanksAlongRoads(
  roadLines: readonly number[],
  swH: number,
  snowMat: THREE.MeshStandardMaterial,
  getChunk: (x: number, z: number) => THREE.Group,
): THREE.BufferGeometry[] {
  const bankGeos: THREE.BufferGeometry[] = [];
  const halfRoad = ROAD_HALF_WIDTH;

  const isNearIntersection = (coord: number): boolean =>
    Math.abs(Math.abs(coord) - 56) < 12.2 ||
    Math.abs(Math.abs(coord) - 136) < 12.2 ||
    Math.abs(Math.abs(coord) - 216) < 12.2;

  const addBankStrip = (
    cx: number,
    cz: number,
    length: number,
    alongZ: boolean,
    outwardSign: number,
    seed: number,
  ) => {
    const segLen = Math.max(24, Math.round(length / 1.15));
    const segW = 8;
    const width = 2.45;
    const geo = new THREE.PlaneGeometry(width, length, segW, segLen);
    geo.rotateX(-Math.PI * 0.5);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lxBase = pos.getX(i); // across bank [-width/2, width/2]
      const lz = pos.getZ(i); // along bank [-length/2, length/2]
      const wx = alongZ ? cx + lxBase : cx + lz;
      const wz = alongZ ? cz + lz : cz + lxBase;

      // Organic lateral meander & irregular plowed mound width so banks never read like straight tubes!
      const alongCoord = alongZ ? wz : wx;
      const edgeNoise = fbm2(alongCoord * 0.16 + seed, seed * 0.7, 3);
      const widthScale = 0.62 + edgeNoise * 0.68;
      const meander = (fbm2(alongCoord * 0.11 - seed * 0.4, 3.3, 3) - 0.5) * 0.55;
      const lx = lxBase * widthScale + meander;
      pos.setX(i, lx);

      // Physical meter-scaled UVs so snow grain normal map stays crisp instead of stretching!
      uv.setXY(i, (lxBase + width * 0.5) * 0.42, (lz + length * 0.5) * 0.18);

      // Smooth rounded profile across width & tapered ends
      const uNorm = lxBase / (width * 0.5); // -1..1
      const vNorm = lz / (length * 0.5); // -1..1
      const crossProfile = Math.max(0, 1 - uNorm * uNorm);
      const endTaper = smoothstep(1.0, 0.80, Math.abs(vNorm));

      // Asymmetric lumpy plowed piles with real mound peaks & shoved dips
      const asym = 1 + outwardSign * uNorm * 0.28;
      const mound = fbm2(alongCoord * 0.22 + seed, seed * 1.3, 3);
      const n1 = fbm2(wx * 0.46 + seed, wz * 0.46 - seed, 4);
      const n2 = fbm2(wx * 1.15 - 3.1, wz * 1.15 + 4.7, 3);
      const lump = 0.14 + mound * 0.58 + n1 * 0.44 + (n2 - 0.35) * 0.34;
      const h = Math.pow(crossProfile, 0.72) * endTaper * Math.max(0.06, lump) * asym;

      pos.setY(i, Math.max(-0.02, h));

      // Soft blue-grey AO along the lower skirt & recessed folds (NEVER black!)
      const ao = smoothstep(0.0, 0.42, h);
      const foldAO = 0.82 + n2 * 0.20;
      const colorVar = (0.86 + n1 * 0.16) * foldAO;
      colors[i * 3] = Math.min(1, (0.46 * (1 - ao) + 0.94 * ao) * colorVar);
      colors[i * 3 + 1] = Math.min(1, (0.56 * (1 - ao) + 0.97 * ao) * colorVar);
      colors[i * 3 + 2] = Math.min(1, (0.74 * (1 - ao) + 1.0 * ao) * colorVar);
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    uv.needsUpdate = true;
    geo.computeVertexNormals();
    bankGeos.push(geo);

    const mesh = new THREE.Mesh(geo, snowMat);
    mesh.position.set(cx, 0.015 + (swH * 0.22), cz);
    if (!alongZ) {
      mesh.rotation.y = Math.PI * 0.5;
    }
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    getChunk(cx, cz).add(mesh);
  };

  // Build continuous plowed snowbank segments between intersections along ±56 and ±136 roads
  const spanRanges: Array<[number, number]> = [
    [-122, -69],
    [-42, 42],
    [69, 122],
  ];

  let seed = 1.7;
  for (const road of roadLines) {
    for (const [start, end] of spanRanges) {
      const len = end - start;
      const mid = (start + end) * 0.5;
      if (isNearIntersection(mid)) continue;
      for (const side of [-1, 1]) {
        const edgeOffset = side * (halfRoad - 0.55);
        // NS boulevard curbs
        addBankStrip(road + edgeOffset, mid, len, true, side, seed);
        seed += 4.3;
        // EW boulevard curbs
        addBankStrip(mid, road + edgeOffset, len, false, side, seed);
        seed += 3.9;
      }
    }
  }

  return bankGeos;
}

// ---------------------------------------------------------------------------
// 5. Continuous Dual-Wheel Tyre-Track Ribbons Along Every Traffic Loop Lane
// ---------------------------------------------------------------------------

/**
 * Places pressed tyre-tread ribbons (normal map + soft blue-grey AO + glossy icy ruts)
 * strictly along every active driving lane defined in `TRAFFIC_LOOPS`.
 */
export function buildTyreTrackRibbons(
  pack: SnowTexturePack,
  root: THREE.Group,
): { meshes: THREE.Mesh[]; materials: THREE.Material[]; geometries: THREE.BufferGeometry[] } {
  const meshes: THREE.Mesh[] = [];
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const seenSegments = new Set<string>();

  for (const loop of TRAFFIC_LOOPS) {
    const pts = loop.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;

      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const segKey = `${Math.round(mx)}_${Math.round(mz)}_${Math.round(len)}`;
      if (seenSegments.has(segKey)) continue;
      seenSegments.add(segKey);

      const repeatV = Math.max(2, len / 6.5);
      const colorAO = pack.tyreTrackColorAO.clone();
      colorAO.repeat.set(1, repeatV);
      colorAO.needsUpdate = true;

      const normal = pack.tyreTrackNormal.clone();
      normal.repeat.set(1, repeatV);
      normal.needsUpdate = true;

      const rough = pack.tyreTrackRoughness.clone();
      rough.repeat.set(1, repeatV);
      rough.needsUpdate = true;

      const mat = new THREE.MeshStandardMaterial({
        map: colorAO,
        normalMap: normal,
        normalScale: new THREE.Vector2(1.25, 1.25),
        roughnessMap: rough,
        roughness: 1.0, // Driven by roughnessMap: glossy packed ruts ~0.22, matte loose snow ~0.90
        metalness: 0.05,
        transparent: true,
        depthWrite: false,
        envMapIntensity: 1.45,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      materials.push(mat);

      const geo = new THREE.PlaneGeometry(2.9, len + 2.4);
      geo.rotateX(-Math.PI * 0.5);
      geometries.push(geo);

      const mesh = new THREE.Mesh(geo, mat);
      const isAlongX = Math.abs(dx) > Math.abs(dz);
      // Slight elevation separation prevents Z-fighting at perpendicular lane crossings
      mesh.position.set(mx, isAlongX ? 0.044 : 0.042, mz);
      mesh.rotation.y = Math.atan2(dx, dz);
      mesh.receiveShadow = true;
      root.add(mesh);
      meshes.push(mesh);
    }
  }

  return { meshes, materials, geometries };
}

// ---------------------------------------------------------------------------
// 6. Contact-Hardening PCSS Soft Shadows (Prompt 6)
// ---------------------------------------------------------------------------

let pcssInstalled = false;

/**
 * Upgrades Three.js r188's `SHADOWMAP_TYPE_PCF` `getShadow()` shader chunk with
 * a blocker-distance-estimated contact-hardening Vogel-disk penumbra filter:
 * shadows stay crisp near object contact (tyre/trunk base) and grow progressively
 * softer the further they stretch across the snowy road.
 * Safe & idempotent; must be called before creating MeshStandard/Physical materials.
 */
export function installPcssShadows(): void {
  if (pcssInstalled) return;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!chunk.includes('vogelDiskSample( 0, 5, phi )')) return;

  const oldBlock = `				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				vec2 radius = shadowRadius * texelSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;`;

  const newBlock = `				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				// Estimate relative blocker distance using stepped depth offsets on the comparison sampler
				float nearHit = texture( shadowMap, vec3( shadowCoord.xy, max( 0.0, shadowCoord.z - 0.008 ) ) );
				float midHit  = texture( shadowMap, vec3( shadowCoord.xy, max( 0.0, shadowCoord.z - 0.035 ) ) );
				float farHit  = texture( shadowMap, vec3( shadowCoord.xy, max( 0.0, shadowCoord.z - 0.095 ) ) );
				float blockerDist = clamp( ( 1.0 - nearHit ) * 0.22 + midHit * 0.42 + farHit * 0.52, 0.0, 1.0 );
				// Razor-crisp penumbra at contact (~0.42x) -> silky soft edge far across the road (~4.8x)
				vec2 radius = shadowRadius * mix( 0.42, 4.8, blockerDist ) * texelSize;
				float sum = 0.0;
				for ( int i = 0; i < 12; i ++ ) {
					sum += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 12, phi ) * radius, shadowCoord.z ) );
				}
				shadow = sum * ( 1.0 / 12.0 );`;

  if (chunk.includes(oldBlock)) {
    THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(oldBlock, newBlock);
    pcssInstalled = true;
  }
}

// ---------------------------------------------------------------------------
// 7. Subsurface Scattering for Translucent Warm-Pink Snowbank Tops (Prompt 8)
// ---------------------------------------------------------------------------

export interface SnowSSSHandle {
  update: (sunDir: THREE.Vector3, sunColor: THREE.Color) => void;
}

/**
 * Patches a snowbank MeshStandardMaterial so low warm evening sunlight passes
 * through the thin upper ridges (glowing warm rose-pink from inside) and wraps
 * softly past the shadow terminator edge.
 */
export function applySnowSSS(mat: THREE.MeshStandardMaterial): SnowSSSHandle {
  const uSunDir = { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() };
  const uSunColor = { value: new THREE.Color(0xffaa68) };

  mat.customProgramCacheKey = () => 'snow_bank_sss_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSssSunDir = uSunDir;
    shader.uniforms.uSssSunColor = uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vBankThin;
        varying vec3 vSssWorldPos;
        varying vec3 vSssWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Higher crests of plowed banks are thinner & catch backlit sunset glow
        vBankThin = smoothstep(0.14, 0.68, position.y);
        vec4 sssWp = modelMatrix * vec4(transformed, 1.0);
        vSssWorldPos = sssWp.xyz;
        vSssWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSssSunDir;
        uniform vec3 uSssSunColor;
        varying float vBankThin;
        varying vec3 vSssWorldPos;
        varying vec3 vSssWorldNormal;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          vec3 sssN = normalize(vSssWorldNormal);
          vec3 sssV = normalize(cameraPosition - vSssWorldPos);
          // Backlit subsurface scattering through thin snowbank crests
          vec3 sssLight = normalize(uSssSunDir + sssN * 0.42);
          float backGlow = pow(clamp(dot(-sssV, sssLight), 0.0, 1.0), 2.3);
          float grazing = pow(1.0 - clamp(abs(dot(sssN, sssV)), 0.0, 1.0), 1.6);
          // Wrapped diffuse light wrapping past the shadow terminator edge
          float wrapTerm = clamp((dot(sssN, uSssSunDir) + 0.56) / 1.56, 0.0, 1.0);
          float shadowWrap = smoothstep(0.0, 0.65, wrapTerm) * (1.0 - clamp(dot(sssN, uSssSunDir), 0.0, 1.0));
          vec3 pinkGlow = mix(vec3(1.0, 0.40, 0.54), uSssSunColor * vec3(1.08, 0.68, 0.76), 0.36);
          float crestMask = clamp(vBankThin * 0.96 + grazing * 0.40, 0.0, 1.25);
          gl_FragColor.rgb += pinkGlow * (backGlow * 0.72 + shadowWrap * 0.28) * crestMask;
        }
        #include <dithering_fragment>`,
      );
  };
  mat.needsUpdate = true;

  return {
    update: (sunDir, sunColor) => {
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
    },
  };
}

