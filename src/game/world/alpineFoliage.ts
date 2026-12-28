import * as THREE from 'three';
import { createSeededRng } from './alpineMath';

/**
 * Draws ONE detailed spruce branch on an HTML5 canvas with woody twig, side branchlets,
 * and hundreds of individual tapered needles on a transparent alpha background.
 * Used as an alpha-cutout card across ~25 stacked rings per tree — ZERO cones!
 */
export function createSpruceBranchTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  const rng = createSeededRng(42071);

  // Helper to draw a cluster of individual radiating spruce needles along a sub-twig
  const drawNeedlesAlong = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    count: number,
    needleLen: number,
    baseHue: string,
    tipHue: string,
  ) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const segAngle = Math.atan2(dy, dx);
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (0.48 + rng() * 0.56) * side;
      const ang = segAngle + spread;
      const len = needleLen * (0.68 + rng() * 0.45) * (1.0 - t * 0.34);
      const ex = px + Math.cos(ang) * len;
      const ey = py + Math.sin(ang) * len;

      ctx.strokeStyle = t > 0.62 || rng() > 0.65 ? tipHue : baseHue;
      ctx.lineWidth = 2.0 + rng() * 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
  };

  // Central woody branch stem running from base-center (W/2, H-18) toward tip (W/2, 22)
  ctx.strokeStyle = '#3a2b1d';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.5, H - 14);
  ctx.quadraticCurveTo(W * 0.5 + 8, H * 0.5, W * 0.5, 24);
  ctx.stroke();

  // 14 pairs of angled side branchlets tapering cleanly toward the tip
  const pairs = 14;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const yBase = H - 36 - t * (H - 86);
    const maxSpan = (1.0 - Math.pow(t, 1.15)) * 185 + 22;

    for (const side of [-1, 1]) {
      const jitter = 0.86 + rng() * 0.28;
      const endX = W * 0.5 + side * maxSpan * jitter;
      const endY = yBase - (38 + (1 - t) * 44) * (0.85 + rng() * 0.3);

      // Sub-twig stem
      ctx.strokeStyle = '#473423';
      ctx.lineWidth = Math.max(2, 5 * (1 - t * 0.65));
      ctx.beginPath();
      ctx.moveTo(W * 0.5, yBase);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      // Secondary shoots off each side branchlet for lush layered spruce silhouette
      const subCount = Math.max(2, Math.round(4 * (1 - t * 0.5)));
      for (let s = 1; s <= subCount; s++) {
        const st = s / (subCount + 0.5);
        const sx = W * 0.5 + (endX - W * 0.5) * st;
        const sy = yBase + (endY - yBase) * st;
        const slen = (maxSpan * 0.38) * (1 - st * 0.35);
        const sAng = Math.atan2(endY - yBase, endX - W * 0.5) + side * -0.58;
        const sex = sx + Math.cos(sAng) * slen;
        const sey = sy + Math.sin(sAng) * slen;
        drawNeedlesAlong(sx, sy, sex, sey, 14, 24, '#1b3b24', '#396839');
      }

      // Main dense needle sprays (hundreds of individual needles per branch!)
      const nCount = Math.max(18, Math.round(34 * (1 - t * 0.35)));
      drawNeedlesAlong(W * 0.5, yBase, endX, endY, nCount, 28, '#1e4628', '#488246');
      drawNeedlesAlong(W * 0.5, yBase, endX, endY, Math.round(nCount * 0.65), 22, '#2d5e35', '#649a54');
    }
  }

  // Crown tip needle burst along upper central stem
  drawNeedlesAlong(W * 0.5, H * 0.45, W * 0.5, 16, 46, 26, '#265330', '#6ba259');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Merges simple indexed/non-indexed BufferGeometries with position, normal, and uv attributes. */
function mergeSimpleGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) totalVerts += g.attributes.position.count;

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);

  let vOffset = 0;
  for (const g of nonIndexed) {
    const pAttr = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const nAttr = g.attributes.normal;
    const uAttr = g.attributes.uv;
    for (let i = 0; i < pAttr.count; i++) {
      const pi = (vOffset + i) * 3;
      pos[pi] = pAttr.getX(i);
      pos[pi + 1] = pAttr.getY(i);
      pos[pi + 2] = pAttr.getZ(i);
      norm[pi] = nAttr.getX(i);
      norm[pi + 1] = nAttr.getY(i);
      norm[pi + 2] = nAttr.getZ(i);
      if (uAttr) {
        const ui = (vOffset + i) * 2;
        uv[ui] = uAttr.getX(i);
        uv[ui + 1] = uAttr.getY(i);
      }
    }
    vOffset += pAttr.count;
    if (g !== geos[geos.indexOf(g)]) g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

/**
 * Builds the spruce tree's alpha-cut branch canopy from **25 stacked rings** of
 * radiating curved branch cards tapering shorter toward the top (ZERO cones!).
 * Returns separate trunk and branch BufferGeometries for InstancedMesh rendering.
 */
export function buildSpruceTreeGeometries(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const rng = createSeededRng(9931);
  const height = 11.6;

  // Tapered bark trunk seated cleanly at y = 0
  const trunkGeo = new THREE.CylinderGeometry(0.08, 0.34, height * 0.94, 7, 4);
  trunkGeo.translate(0, height * 0.47, 0);

  // 25 rings of alpha-cut spruce branch cards radiating around the trunk
  const rings = 25;
  const branchParts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scaleVec = new THREE.Vector3();
  const posVec = new THREE.Vector3();

  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1); // 0 = bottom ring, 1 = crown spire
    const y = 1.65 + t * (height - 2.05);
    const radiusScale = Math.pow(1.0 - t * 0.88, 0.85);
    const cardLen = (0.8 + radiusScale * 3.15) * (0.9 + rng() * 0.2);
    const cardW = cardLen * 0.72;
    const count = t > 0.8 ? 3 : t > 0.45 ? 4 : 5;
    const ringTwist = r * 1.18 + rng() * 0.45;
    // Lower boughs droop slightly under gravity; upper shoots tilt gently upward
    const pitchBase = Math.PI * 0.5 + (0.28 - t * 0.56);

    for (let b = 0; b < count; b++) {
      const yaw = ringTwist + (b / count) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      // Slightly arched 2-segment card for organic 3D droop instead of flat cardboard
      const card = new THREE.PlaneGeometry(cardW, cardLen, 1, 2);
      const cp = card.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < cp.count; i++) {
        const ly = cp.getY(i) + cardLen * 0.5; // shift pivot to branch base at trunk
        const frac = Math.max(0, Math.min(1, ly / cardLen));
        cp.setY(i, ly);
        // Subtle natural droop curve toward outer tip (clamped >= 0 to prevent NaN from float noise!)
        cp.setZ(i, -Math.pow(frac, 1.8) * cardLen * (0.18 - t * 0.12));
      }
      card.computeVertexNormals();

      euler.set(pitchBase + (rng() - 0.5) * 0.14, yaw, (rng() - 0.5) * 0.18, 'YXZ');
      quat.setFromEuler(euler);
      posVec.set(Math.sin(yaw) * 0.12, y, Math.cos(yaw) * 0.12);
      scaleVec.set(1, 1, 1);
      mat4.compose(posVec, quat, scaleVec);
      card.applyMatrix4(mat4);
      branchParts.push(card);
    }
  }

  const foliageGeo = mergeSimpleGeos(branchParts);
  for (const g of branchParts) g.dispose();
  return { trunkGeo, foliageGeo };
}

/**
 * Builds 4 distinct grass tuft variants (each composed of curved crossing blade wedges)
 * suitable for 10,000+ InstancedMesh copies with per-instance rotation, scale & tint.
 */
export function buildGrassTuftVariants(): THREE.BufferGeometry[] {
  const variants: THREE.BufferGeometry[] = [];
  for (let v = 0; v < 4; v++) {
    const rng = createSeededRng(1700 + v * 313);
    const bladeCount = 5 + (v % 2);
    const parts: THREE.BufferGeometry[] = [];
    for (let b = 0; b < bladeCount; b++) {
      // Realistic natural meadow grass height (13–24 cm) and slender tapered blades
      const h = (0.13 + v * 0.025) * (0.78 + rng() * 0.42);
      const w = 0.026 + (v % 2) * 0.009;
      const g = new THREE.BufferGeometry();
      const lean = 0.035 + rng() * 0.065;
      // Curved 2-segment tapered grass blade (6 verts, 2 tris + tip tri)
      const verts = new Float32Array([
        -w * 0.5, 0, 0,
        w * 0.5, 0, 0,
        -w * 0.30, h * 0.55, lean * 0.38,
        w * 0.5, 0, 0,
        w * 0.30, h * 0.55, lean * 0.38,
        -w * 0.30, h * 0.55, lean * 0.38,
        -w * 0.30, h * 0.55, lean * 0.38,
        w * 0.30, h * 0.55, lean * 0.38,
        0, h, lean,
      ]);
      const norms = new Float32Array([
        0, 0.35, 0.94, 0, 0.35, 0.94, 0, 0.5, 0.86,
        0, 0.35, 0.94, 0, 0.5, 0.86, 0, 0.5, 0.86,
        0, 0.5, 0.86, 0, 0.5, 0.86, 0, 0.72, 0.69,
      ]);
      const uvs = new Float32Array([
        0, 0, 1, 0, 0.15, 0.55,
        1, 0, 0.85, 0.55, 0.15, 0.55,
        0.15, 0.55, 0.85, 0.55, 0.5, 1,
      ]);
      g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      g.rotateY((b / bladeCount) * Math.PI * 2 + rng() * 0.45);
      g.translate((rng() - 0.5) * 0.08, 0, (rng() - 0.5) * 0.08);
      parts.push(g);
    }
    variants.push(mergeSimpleGeos(parts));
    for (const p of parts) p.dispose();
  }
  return variants;
}

/** Builds a delicate compact alpine wildflower cluster (5 tilted petals seated on a slender stem). */
export function buildAlpineFlowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.006, 0.009, 0.15, 4);
  stem.translate(0, 0.075, 0);
  parts.push(stem);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const petal = new THREE.PlaneGeometry(0.042, 0.068);
    petal.translate(0, 0.034, 0);
    petal.rotateX(-1.12);
    petal.rotateY(a);
    petal.translate(0, 0.15, 0);
    parts.push(petal);
  }
  const merged = mergeSimpleGeos(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Builds an angular rock boulder seated with flattened base at y = 0. */
export function buildAlpineStoneGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.65, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = 0.78 + Math.abs(Math.sin(vx * 3.1 + vy * 2.3 + vz * 1.9)) * 0.38;
    pos.setXYZ(i, vx * n * 1.18, Math.max(-0.12, vy * n * 0.68), vz * n);
  }
  geo.translate(0, 0.1, 0);
  geo.computeVertexNormals();
  return geo;
}

export interface FoliageSSSHandle {
  update: (sunDir: THREE.Vector3, sunColor: THREE.Color, time: number) => void;
}

/**
 * Injects warm yellow-green **Subsurface Scattering (SSS)** + subtle wind sway
 * into spruce branch, grass tuft, and flower materials so leaves glow when
 * backlit by the sun!
 */
export function applyFoliageSSS(
  mat: THREE.MeshStandardMaterial,
  opts: {
    cacheKey: string;
    strength?: number;
    windAmp?: number;
    tintHex?: number;
  },
): FoliageSSSHandle {
  const uSunDir = { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() };
  const uSunColor = { value: new THREE.Color(0xffbd72) };
  const uTime = { value: 0 };
  const uStrength = { value: opts.strength ?? 0.68 };
  const uWindAmp = { value: opts.windAmp ?? 0.08 };
  const uSssTint = { value: new THREE.Color(opts.tintHex ?? 0xd8f05b) }; // slightly yellower glow

  mat.customProgramCacheKey = () => `alpine_sss_${opts.cacheKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFssSunDir = uSunDir;
    shader.uniforms.uFssSunColor = uSunColor;
    shader.uniforms.uFssTime = uTime;
    shader.uniforms.uFssStrength = uStrength;
    shader.uniforms.uFssWind = uWindAmp;
    shader.uniforms.uFssTint = uSssTint;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFssTime;
        uniform float uFssWind;
        varying vec3 vFssWorldPos;
        varying float vFssTip;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFssTip = clamp(position.y, 0.0, 1.0);
        if (uFssWind > 0.001) {
          #ifdef USE_INSTANCING
            vec3 _wpInst = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float _phase = _wpInst.x * 0.27 + _wpInst.z * 0.21;
          #else
            float _phase = 0.0;
          #endif
          float _sway = sin(uFssTime * 1.65 + _phase) * uFssWind * vFssTip;
          transformed.x += _sway;
          transformed.z += _sway * 0.45;
        }`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vFssWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vFssWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uFssSunDir;
        uniform vec3 uFssSunColor;
        uniform float uFssStrength;
        uniform vec3 uFssTint;
        varying vec3 vFssWorldPos;
        varying float vFssTip;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          vec3 _viewDir = normalize(cameraPosition - vFssWorldPos);
          // Backlit translucency: strongest when looking toward the sun behind leaves/grass/petals!
          float _backLit = pow(clamp(dot(_viewDir, -uFssSunDir), 0.0, 1.0), 2.35);
          float _wrap = clamp((dot(normalize(vNormal), uFssSunDir) + 0.4) * 0.7, 0.0, 1.0);
          float _glow = (_backLit * 0.92 + _wrap * 0.16) * (0.45 + 0.55 * vFssTip) * uFssStrength;
          vec3 _sssCol = mix(uFssTint, uFssSunColor * uFssTint, 0.52);
          gl_FragColor.rgb += _sssCol * _glow;
        }
        #include <dithering_fragment>`,
      );
  };
  mat.needsUpdate = true;

  return {
    update: (sunDir, sunColor, time) => {
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
      uTime.value = time;
    },
  };
}
