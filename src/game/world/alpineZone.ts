import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  buildAlpineFlowerGeometry,
  buildAlpineStoneGeometry,
  buildGrassTuftVariants,
  buildSpruceTreeGeometries,
  createSpruceBranchTexture,
  applyFoliageSSS,
  type FoliageSSSHandle,
} from './alpineFoliage';
import {
  ALPINE_CONFIG,
  createSeededRng,
  sampleAlpineHeight,
  sampleAlpineNormal,
} from './alpineMath';
import { buildCabinInterior, type CabinInteriorHandle } from './cabinInterior';

const BASE = import.meta.env.BASE_URL;

export interface AlpineZoneHandle {
  group: THREE.Group;
  groundMat: THREE.MeshStandardMaterial;
  lakeSurface: THREE.Mesh;
  /** World framing spot overlooking the lake, cliff, waterfall, cabin & ridged peaks. */
  overlookSpawn: { x: number; z: number; yaw: number; camYaw: number; camPitch: number };
  /** World framing spot inside the cozy fireplace-lit walk-in timber cabin. */
  cabinInteriorSpawn: { x: number; y: number; z: number; yaw: number; camYaw: number; camPitch: number };
  update: (
    elapsed: number,
    dt: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogDensityScale: number,
    playerX?: number,
    playerZ?: number,
    playerWaterWake?: number,
  ) => void;
  renderReflection: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    elapsed: number,
  ) => void;
  dispose: () => void;
}

export interface AlpineGroundHandle {
  material: THREE.MeshStandardMaterial;
  update: (sunDir: THREE.Vector3, sunColor: THREE.Color, fogDensityScale: number) => void;
}

const GROUND_NOISE_GLSL = /* glsl */ `
float alpHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float alpNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(alpHash(i), alpHash(i + vec2(1.0, 0.0)), u.x),
    mix(alpHash(i + vec2(0.0, 1.0)), alpHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float alpFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * alpNoise(p);
    p = rot * p * 2.04;
    a *= 0.5;
  }
  return v;
}
`;

/**
 * Shared PBR ground shader mixing rock, moss, grass, snow, and wet dark shoreline stones
 * by height and steepness using 4 noise scales + analytic bump normal perturbation
 * + golden-hour blue aerial perspective on distant mountains only (clear dark foreground).
 */
export function createAlpineGroundMaterial(): AlpineGroundHandle {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  const uWaterLevel = { value: ALPINE_CONFIG.waterLevel };
  const uSunDir = { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() };
  const uSunColor = { value: new THREE.Color(0xffb46e) };
  const uHazeScale = { value: 1.0 };

  mat.customProgramCacheKey = () => 'alpine_procedural_ground_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAlpWaterLevel = uWaterLevel;
    shader.uniforms.uAlpSunDir = uSunDir;
    shader.uniforms.uAlpSunColor = uSunColor;
    shader.uniforms.uAlpHazeScale = uHazeScale;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vAlpWorldPos;
        varying vec3 vAlpWorldNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vAlpWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vAlpWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uAlpWaterLevel;
        uniform vec3 uAlpSunDir;
        uniform vec3 uAlpSunColor;
        uniform float uAlpHazeScale;
        varying vec3 vAlpWorldPos;
        varying vec3 vAlpWorldNorm;
        ${GROUND_NOISE_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 _gp = vAlpWorldPos.xz;
        float _h = vAlpWorldPos.y - uAlpWaterLevel;
        float _ny = clamp(vAlpWorldNorm.y, 0.0, 1.0);

        // 4 distinct noise scales for rock strata, moss breakup, grass clumps & micro grit
        float _nMacro = alpFbm(_gp * 0.032 + vec2(3.1, -1.7));
        float _nMid   = alpFbm(_gp * 0.145 + vec2(-5.4, 2.3));
        float _nFine  = alpNoise(_gp * 0.68 + vec2(1.9, 6.2));
        float _nMicro = alpNoise(_gp * 2.45 - vec2(4.1, 0.8));

        // Strata lines running along steep rock cliffs
        float _strata = alpNoise(vec2(_gp.x * 0.08 + _nMid * 1.6, vAlpWorldPos.y * 0.42 + _nMacro * 1.8));

        // Rich alpine albedo palette (crisp, natural & grounded — rocky slate cliffs + lush emerald slopes)
        vec3 _colWetStone = mix(vec3(0.055, 0.062, 0.072), vec3(0.115, 0.122, 0.132), _nFine * 0.6 + _nMicro * 0.4);
        vec3 _colRock     = mix(vec3(0.19, 0.21, 0.24), vec3(0.42, 0.40, 0.38), _strata * 0.62 + _nFine * 0.24 + _nMicro * 0.14);
        vec3 _colMoss     = mix(vec3(0.09, 0.165, 0.068), vec3(0.19, 0.28, 0.105), _nMid * 0.65 + _nFine * 0.35);
        vec3 _colGrass    = mix(vec3(0.075, 0.18, 0.058), vec3(0.20, 0.30, 0.088), _nMacro * 0.4 + _nMid * 0.35 + _nMicro * 0.25);
        vec3 _colSnow     = mix(vec3(0.76, 0.85, 0.97), vec3(0.98, 0.98, 1.00), _nMid * 0.55 + _nMicro * 0.45);

        // Height + steepness mixing:
        float _flat = smoothstep(0.60, 0.87, _ny);
        float _steep = 1.0 - smoothstep(0.42, 0.78, _ny);

        // Wet dark stones right along and below the waterline
        float _wetBand = 1.0 - smoothstep(0.0, 2.35, abs(_h - 0.15) + (_nMid - 0.5) * 0.9);
        float _submerged = smoothstep(0.35, -0.75, _h);
        float _wWet = clamp(max(_wetBand * 0.92, _submerged), 0.0, 1.0);

        // Snow ONLY on high AND flat places (never on steep cliffs!)
        float _wSnow = smoothstep(13.5, 29.0, _h + (_nMacro - 0.5) * 7.5) * _flat * (1.0 - _wWet);

        // Bare fractured rock on steep walls & exposed ridges
        float _highExposed = smoothstep(16.0, 34.0, _h) * (1.0 - _flat * 0.92);
        float _wRock = clamp(max(_steep * 0.96, _highExposed) * (1.0 - _wWet * 0.7) * (1.0 - _wSnow * 0.88), 0.0, 1.0);

        // Moss & grass fill the lower gentle valleys and shoreline meadow
        float _veg = max(0.0, 1.0 - _wWet - _wSnow - _wRock);
        float _mossMix = smoothstep(0.28, 0.76, _nMacro * 0.65 + (_h / 26.0) * 0.55);
        vec3 _groundCol = _colGrass * (_veg * (1.0 - _mossMix))
                        + _colMoss * (_veg * _mossMix)
                        + _colRock * _wRock
                        + _colSnow * _wSnow
                        + _colWetStone * _wWet;

        // Subtle crevice darkening where fine noise dips
        float _ao = mix(0.76, 1.08, _nMid * 0.55 + _nFine * 0.3 + _nMicro * 0.15);
        diffuseColor.rgb = _groundCol * _ao;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Wet stones near the waterline glisten; rock & moss stay matte; snow slightly crisp
        float _rWet = smoothstep(2.1, -0.2, vAlpWorldPos.y - uAlpWaterLevel);
        float _rSnow = smoothstep(13.5, 29.0, vAlpWorldPos.y - uAlpWaterLevel) * smoothstep(0.62, 0.87, vAlpWorldNorm.y);
        roughnessFactor = mix(0.92, 0.18, _rWet);
        roughnessFactor = mix(roughnessFactor, 0.66, _rSnow);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // Multi-scale procedural bump perturbation driven by the SAME noise
        float _bEps = 0.28;
        float _b0 = alpNoise(vAlpWorldPos.xz * 0.68) * 0.55 + alpNoise(vAlpWorldPos.xz * 2.45) * 0.45;
        float _bx = alpNoise((vAlpWorldPos.xz + vec2(_bEps, 0.0)) * 0.68) * 0.55 + alpNoise((vAlpWorldPos.xz + vec2(_bEps, 0.0)) * 2.45) * 0.45;
        float _bz = alpNoise((vAlpWorldPos.xz + vec2(0.0, _bEps)) * 0.68) * 0.55 + alpNoise((vAlpWorldPos.xz + vec2(0.0, _bEps)) * 2.45) * 0.45;
        float _bumpStr = 0.72 * (1.0 - smoothstep(45.0, 260.0, distance(cameraPosition, vAlpWorldPos)));
        vec3 _dN = normalize(vec3((_b0 - _bx) * _bumpStr, 1.0, (_b0 - _bz) * _bumpStr));
        normal = normalize(normal + (mat3(viewMatrix) * (_dN - vec3(0.0, 1.0, 0.0))) * 0.65);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          // Golden-hour aerial perspective: far peaks fade paler & cooler blue, while
          // the near foreground (< 55m) stays crystal clear & dark (no white wash!).
          float _dist = distance(cameraPosition, vAlpWorldPos);
          float _aerial = smoothstep(58.0, 440.0, _dist) * clamp(0.45 + 0.38 * uAlpHazeScale, 0.0, 0.86);
          float _sunAlign = pow(clamp(dot(normalize(vAlpWorldPos - cameraPosition), uAlpSunDir), 0.0, 1.0), 3.0);
          vec3 _coolPeakHaze = vec3(0.38, 0.50, 0.72);
          vec3 _warmGoldHaze = mix(_coolPeakHaze, uAlpSunColor * 0.78, 0.58);
          vec3 _hazeCol = mix(_coolPeakHaze, _warmGoldHaze, _sunAlign * 0.72);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, _hazeCol, _aerial * 0.68);
        }
        #include <dithering_fragment>`,
      );
  };
  mat.needsUpdate = true;

  return {
    material: mat,
    update: (sunDir, sunColor, fogDensityScale) => {
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
      uHazeScale.value = fogDensityScale;
    },
  };
}

/** Creates a procedural vertical rock cliff face wrapping the north side of the lake. */
function buildVerticalCliffMesh(mat: THREE.Material): THREE.Mesh {
  const segX = 96;
  const segY = 32;
  const geo = new THREE.PlaneGeometry(132, 30, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i); // -66 .. +66
    const ly = pos.getY(i); // -15 .. +15
    const tx = lx / 66;
    const ty = (ly + 15) / 30; // 0 = water base, 1 = cliff crest

    // Natural concave amphitheater arc behind the north lake shore
    const curveZ = Math.pow(tx, 2) * 10 + Math.cos(tx * 2.1) * 3.2;
    // Crisp fractured vertical basalt strata ledges
    const strataLedge =
      Math.sin(ty * 20.0 + tx * 3.4) * 1.15 +
      Math.sin(ty * 8.5 - tx * 5.1) * 1.45;
    const verticalCrack = Math.abs(Math.sin(tx * 21.0 + Math.cos(ty * 5.2) * 0.5)) * 2.1;
    const notch = Math.exp(-Math.pow((lx + 10) / 8.5, 2)) * 3.2; // waterfall ravine notch!
    const bulge = Math.sin(ty * Math.PI) * 1.2 + ty * 0.8;

    const worldX = -8 + lx;
    const jaggedTop = Math.sin(tx * 11.0) * 2.4 + Math.cos(tx * 23.0) * 1.3;
    const worldY = ALPINE_CONFIG.waterLevel - 2.4 + ty * (27.5 + jaggedTop) - Math.pow(Math.abs(tx), 2.1) * 11.0;
    const worldZ = -376 + curveZ + strataLedge - verticalCrack - notch + bulge;

    pos.setXYZ(i, worldX, worldY, worldZ);
  }
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'alpine_vertical_cliff';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Creates a scrolling foam CanvasTexture for the plunging waterfall ribbons. */
function createWaterfallTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(8812);

  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(200,228,255,0.0)');
  grad.addColorStop(0.18, 'rgba(215,238,255,0.72)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.96)');
  grad.addColorStop(0.82, 'rgba(215,238,255,0.72)');
  grad.addColorStop(1, 'rgba(200,228,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < 220; i++) {
    const x = 18 + rng() * (W - 36);
    const y = rng() * H;
    const h = 28 + rng() * 96;
    const w = 1.5 + rng() * 4.5;
    const alpha = 0.25 + rng() * 0.55;
    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
    ctx.fillRect(x, y, w, h);
    if (y + h > H) ctx.fillRect(x, y - H, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates a soft radial mist/spray texture for waterfall plume and lake fog banks. */
function createSoftMistTexture(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(235,244,255,0.45)');
  g.addColorStop(1, 'rgba(220,235,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds the lakeside timber cabin + stone foundation + dock + rowboat + HDR warm orange lamps/windows. */
function buildLakesideCabinAndDock(opts: {
  disposables: Array<{ dispose: () => void }>;
  isSoftwareGl: boolean;
}): { group: THREE.Group; emissiveLights: THREE.PointLight[]; interior: CabinInteriorHandle } {
  const group = new THREE.Group();
  group.name = 'alpine_cabin_and_dock';
  const emissiveLights: THREE.PointLight[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    opts.disposables.push(item);
    return item;
  };

  // Timber, stone, roof & dock PBR materials
  const timberMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.88, metalness: 0.04 }),
  );
  const darkTimberMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.9, metalness: 0.04 }),
  );
  const stoneMat = track(
    new THREE.MeshStandardMaterial({ color: 0x50555d, roughness: 0.92, metalness: 0.05 }),
  );
  const roofSnowMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd9e4f2, roughness: 0.68, metalness: 0.0 }),
  );
  const dockWoodMat = track(
    new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.86, metalness: 0.04 }),
  );
  const ironMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.45, metalness: 0.82 }),
  );
  const boatMat = track(
    new THREE.MeshStandardMaterial({ color: 0x6e3222, roughness: 0.62, metalness: 0.08 }),
  );

  // Semi-transparent warm glowing window glass so the cabin glows orange from the lake AND shows the real interior!
  const windowGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffc680,
      emissive: 0xff8424,
      emissiveIntensity: 2.2,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lanternGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffc680,
      emissive: 0xff8a24,
      emissiveIntensity: 4.1,
      roughness: 0.15,
      metalness: 0.0,
      toneMapped: false,
    }),
  );

  // Place cabin group on east shoreline framed cleanly inside right third facing the waterfall & peaks
  const cabinRoot = new THREE.Group();
  cabinRoot.position.set(26, 0.9, -308);
  cabinRoot.rotation.y = -Math.PI * 0.68;
  group.add(cabinRoot);

  // Stone foundation
  const foundGeo = track(new THREE.BoxGeometry(9.2, 1.35, 7.6));
  const found = new THREE.Mesh(foundGeo, stoneMat);
  found.position.set(0, 0.35, 0);
  found.castShadow = true;
  found.receiveShadow = true;
  cabinRoot.add(found);

  // Hollow walk-in log walls (thickness 0.24m) with REAL open doorway (1.5m wide × 2.35m tall) & cutout window openings!
  const wallT = 0.24;
  const addWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), timberMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    cabinRoot.add(m);
  };

  // Back wall (solid log wall behind bookshelf & bed)
  addWall(8.2, 3.8, wallT, 0, 2.9, -3.1);

  // Left wall (x = -4.0) with window cutout (z in [-0.5, 0.9], y in [2.45, 3.65])
  addWall(wallT, 3.8, 2.7, -4.0, 2.9, -1.85);
  addWall(wallT, 3.8, 2.3, -4.0, 2.9, 2.05);
  addWall(wallT, 1.45, 1.4, -4.0, 1.72, 0.2);
  addWall(wallT, 1.15, 1.4, -4.0, 4.22, 0.2);

  // Right wall (x = +4.0) behind stone fireplace & right window
  addWall(wallT, 3.8, 6.4, 4.0, 2.9, 0);

  // Front wall (z = +3.1) split cleanly around open doorway (x in [-0.75, 0.75], y in [1.0, 3.35]) + left/right windows
  addWall(1.0, 3.8, wallT, -3.6, 2.9, 3.1);
  addWall(0.85, 3.8, wallT, -1.18, 2.9, 3.1);
  addWall(0.85, 3.8, wallT, 1.18, 2.9, 3.1);
  addWall(1.0, 3.8, wallT, 3.6, 2.9, 3.1);
  // Sill & lintel strips under/above front windows
  addWall(1.5, 1.45, wallT, -2.35, 1.72, 3.1);
  addWall(1.5, 1.15, wallT, -2.35, 4.22, 3.1);
  addWall(1.5, 1.45, wallT, 2.35, 1.72, 3.1);
  addWall(1.5, 1.15, wallT, 2.35, 4.22, 3.1);
  // Header beam above open walk-in doorway
  addWall(1.5, 1.45, wallT, 0, 4.08, 3.1);

  // Interior timber door swung fully open flat against the inside wall
  const openDoor = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 2.3, 0.1)), darkTimberMat);
  openDoor.position.set(-1.34, 2.15, 2.94);
  openDoor.rotation.y = 0.06;
  cabinRoot.add(openDoor);

  // Corner log protrusions for authentic alpine cabin silhouette
  const cornerGeo = track(new THREE.CylinderGeometry(0.18, 0.18, 3.9, 8));
  for (const sx of [-4.12, 4.12]) {
    for (const sz of [-3.22, 3.22]) {
      const c = new THREE.Mesh(cornerGeo, darkTimberMat);
      c.position.set(sx, 2.9, sz);
      c.castShadow = true;
      cabinRoot.add(c);
    }
  }

  // Front porch deck + wooden stairs stepping down to lake shore + overhanging posts
  const porchGeo = track(new THREE.BoxGeometry(8.6, 0.28, 2.6));
  const porch = new THREE.Mesh(porchGeo, darkTimberMat);
  porch.position.set(0, 1.0, 4.4);
  porch.castShadow = true;
  porch.receiveShadow = true;
  cabinRoot.add(porch);

  for (let st = 0; st < 3; st++) {
    const step = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 0.24, 0.42)), dockWoodMat);
    step.position.set(0, 0.78 - st * 0.28, 5.85 + st * 0.38);
    step.receiveShadow = true;
    cabinRoot.add(step);
  }

  const postGeo = track(new THREE.BoxGeometry(0.24, 3.2, 0.24));
  for (const px of [-3.8, -1.35, 1.35, 3.8]) {
    const p = new THREE.Mesh(postGeo, darkTimberMat);
    p.position.set(px, 2.65, 5.45);
    p.castShadow = true;
    cabinRoot.add(p);
  }

  // Steep pitched gable roof + thick snow cap
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-5.0, 0);
  roofShape.lineTo(0, 3.35);
  roofShape.lineTo(5.0, 0);
  roofShape.lineTo(4.5, -0.35);
  roofShape.lineTo(0, 2.65);
  roofShape.lineTo(-4.5, -0.35);
  roofShape.closePath();
  const roofGeo = track(
    new THREE.ExtrudeGeometry(roofShape, { depth: 10.6, bevelEnabled: false }),
  );
  const roof = new THREE.Mesh(roofGeo, darkTimberMat);
  roof.position.set(0, 4.65, -4.4);
  roof.castShadow = true;
  roof.receiveShadow = true;
  cabinRoot.add(roof);

  const snowRoofGeo = track(new THREE.BoxGeometry(5.65, 0.28, 10.8));
  const leftSnow = new THREE.Mesh(snowRoofGeo, roofSnowMat);
  leftSnow.position.set(-2.35, 6.45, 0.9);
  leftSnow.rotation.z = 0.59;
  leftSnow.castShadow = true;
  leftSnow.receiveShadow = true;
  cabinRoot.add(leftSnow);
  const rightSnow = new THREE.Mesh(snowRoofGeo, roofSnowMat);
  rightSnow.position.set(2.35, 6.45, 0.9);
  rightSnow.rotation.z = -0.59;
  rightSnow.castShadow = true;
  rightSnow.receiveShadow = true;
  cabinRoot.add(rightSnow);

  // Stone chimney rising above the interior stone fireplace
  const chimGeo = track(new THREE.BoxGeometry(1.15, 3.4, 1.15));
  const chim = new THREE.Mesh(chimGeo, stoneMat);
  chim.position.set(3.45, 7.1, -0.15);
  chim.castShadow = true;
  cabinRoot.add(chim);

  // Warm window frames + mullions + translucent amber panes (front & left windows open into the cozy interior!)
  const addWindow = (w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = ry;
    const pane = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), windowGlowMat);
    wg.add(pane);
    const frameTop = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.24, 0.12, 0.26)), darkTimberMat);
    frameTop.position.y = h * 0.5;
    const frameBot = frameTop.clone();
    frameBot.position.y = -h * 0.5;
    const frameL = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, h + 0.12, 0.26)), darkTimberMat);
    frameL.position.x = -w * 0.5;
    const frameR = frameL.clone();
    frameR.position.x = w * 0.5;
    const mV = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, h, 0.14)), darkTimberMat);
    const mH = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.06, 0.14)), darkTimberMat);
    wg.add(frameTop, frameBot, frameL, frameR, mV, mH);
    cabinRoot.add(wg);
  };
  addWindow(1.5, 1.25, -2.35, 3.05, 3.12, 0);
  addWindow(1.5, 1.25, 2.35, 3.05, 3.12, 0);
  addWindow(1.2, 1.05, 0, 5.7, 3.22, 0); // Loft window
  addWindow(1.4, 1.2, -4.02, 3.05, 0.2, Math.PI * 0.5);

  // Build rich walk-in cabin interior with downloaded Poly Haven CC0 furniture & animated stone fireplace!
  const interior = buildCabinInterior({
    cabinRoot,
    floorY: 1.02,
    disposables: opts.disposables,
    isSoftwareGl: opts.isSoftwareGl,
  });

  // Porch warm lamp glow
  const porchLamp = new THREE.Mesh(track(new THREE.SphereGeometry(0.18, 12, 10)), lanternGlowMat);
  porchLamp.position.set(0.95, 3.65, 3.75);
  cabinRoot.add(porchLamp);

  const cabinLight = new THREE.PointLight(0xff8f38, 14, 24, 1.7);
  cabinLight.position.set(0, 3.4, 4.5);
  cabinRoot.add(cabinLight);
  emissiveLights.push(cabinLight);

  // Wooden dock extending directly from east shore out into the Alpine Lake
  const dockRoot = new THREE.Group();
  dockRoot.position.set(21, ALPINE_CONFIG.waterLevel + 0.52, -310);
  dockRoot.rotation.y = -Math.PI * 0.68;
  group.add(dockRoot);

  const deckGeo = track(new THREE.BoxGeometry(3.2, 0.2, 14.0));
  const deck = new THREE.Mesh(deckGeo, dockWoodMat);
  deck.position.set(0, 0, 6.2);
  deck.castShadow = true;
  deck.receiveShadow = true;
  dockRoot.add(deck);

  // Individual cross-planks texture feel
  const plankGeo = track(new THREE.BoxGeometry(3.26, 0.05, 0.36));
  for (let i = 0; i < 24; i++) {
    const p = new THREE.Mesh(plankGeo, i % 2 === 0 ? dockWoodMat : darkTimberMat);
    p.position.set(0, 0.11, -0.4 + i * 0.57);
    p.receiveShadow = true;
    dockRoot.add(p);
  }

  // Timber dock pilings dipping down into lake water
  const pileGeo = track(new THREE.CylinderGeometry(0.18, 0.22, 4.2, 8));
  for (const pz of [0.5, 4.2, 8.2, 12.6]) {
    for (const px of [-1.45, 1.45]) {
      const pile = new THREE.Mesh(pileGeo, darkTimberMat);
      pile.position.set(px, -1.35, pz);
      pile.castShadow = true;
      dockRoot.add(pile);
    }
  }

  // 4 glowing orange dock lantern posts
  const postLanternGeo = track(new THREE.CylinderGeometry(0.06, 0.08, 1.95, 6));
  const capGeo = track(new THREE.ConeGeometry(0.24, 0.2, 6));
  const globeGeo = track(new THREE.SphereGeometry(0.17, 12, 10));
  const lampPositions: Array<[number, number]> = [
    [-1.4, 2.2],
    [1.4, 2.2],
    [-1.4, 12.2],
    [1.4, 12.2],
  ];
  for (const [lx, lz] of lampPositions) {
    const post = new THREE.Mesh(postLanternGeo, ironMat);
    post.position.set(lx, 1.05, lz);
    post.castShadow = true;
    dockRoot.add(post);

    const globe = new THREE.Mesh(globeGeo, lanternGlowMat);
    globe.position.set(lx, 2.08, lz);
    dockRoot.add(globe);

    const cap = new THREE.Mesh(capGeo, ironMat);
    cap.position.set(lx, 2.3, lz);
    dockRoot.add(cap);
  }

  const dockEndLight = new THREE.PointLight(0xff9238, 16, 26, 1.65);
  dockEndLight.position.set(0, 2.35, 12.2);
  dockRoot.add(dockEndLight);
  emissiveLights.push(dockEndLight);

  // Small wooden rowboat moored beside the dock
  const boat = new THREE.Group();
  boat.position.set(-2.9, -0.35, 10.6);
  boat.rotation.y = 0.26;
  const hull = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 0.55, 3.8)), boatMat);
  hull.castShadow = true;
  boat.add(hull);
  const bench = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.08, 0.42)), dockWoodMat);
  bench.position.set(0, 0.28, 0.1);
  boat.add(bench);
  dockRoot.add(boat);

  return { group, emissiveLights, interior };
}

/**
 * Builds the complete hero Alpine vista seamlessly bordering the north side of Mega City:
 * - Dense displaced terrain (512×512 on GPU, denser near camera; 128×128 on software GL)
 * - Dedicated vertical cliff mesh + animated plunging waterfall + splash mist
 * - Planar-reflecting alpine lake with Fresnel, dark rocky bed, 3-layer animated normals,
 *   and stronger ripples near the waterfall
 * - Timber lakeside cabin + dock + glowing HDR orange windows & dock lanterns
 * - 10,400+ instanced grass tufts (4 variants), 25-ring alpha-cut spruce trees, flowers & stones
 * - Subsurface scattering (backlit warm yellow glow) on spruce needles, grass & petals
 * - Golden-hour volumetric mist lying thinly over the lake
 */
export function createAlpineZone(opts: {
  isSoftwareGl: boolean;
  maxAnisotropy: number;
}): AlpineZoneHandle {
  const { isSoftwareGl } = opts;
  const group = new THREE.Group();
  group.name = 'alpine_hero_zone';

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Shared procedural ground PBR material (reused by infiniteChunks.ts)
  const groundHandle = createAlpineGroundMaterial();
  track(groundHandle.material);

  // 1. Dense displaced hero ground mesh (180×180 radially warped denser near camera — sharp peaks & fast boot!)
  const segs = isSoftwareGl ? 64 : 180;
  const heroW = 540;
  const heroD = 540;
  const centerX = 0;
  const centerZ = -410;
  const groundGeo = track(new THREE.PlaneGeometry(heroW, heroD, segs, segs));
  groundGeo.rotateX(-Math.PI * 0.5);

  const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < gPos.count; i++) {
    // Non-linear radial density warp so mesh triangles cluster tightly near the lake, cliff & cabin
    const nx = gPos.getX(i) / (heroW * 0.5); // -1..1
    const nz = gPos.getZ(i) / (heroD * 0.5); // -1..1
    const rx = Math.sign(nx) * (Math.abs(nx) * 0.52 + nx * nx * 0.48);
    const rz = Math.sign(nz) * (Math.abs(nz) * 0.52 + nz * nz * 0.48);
    const wx = centerX + rx * (heroW * 0.5);
    const wz = centerZ + rz * (heroD * 0.5);
    const wy = sampleAlpineHeight(wx, wz).height;
    gPos.setXYZ(i, wx, wy, wz);
  }
  groundGeo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(groundGeo, groundHandle.material);
  groundMesh.name = 'alpine_hero_terrain';
  groundMesh.receiveShadow = true;
  groundMesh.castShadow = !isSoftwareGl;
  group.add(groundMesh);

  // 2. Dedicated vertical cliff wall mesh behind the waterfall textured with real CC0 Poly Haven granite PBR maps!
  const rockTexLoader = new THREE.TextureLoader();
  const cliffDiff = track(rockTexLoader.load(`${BASE}assets/textures/rock_boulder_dry/diff.jpg`));
  cliffDiff.colorSpace = THREE.SRGBColorSpace;
  cliffDiff.wrapS = cliffDiff.wrapT = THREE.RepeatWrapping;
  cliffDiff.repeat.set(5, 2.5);
  const cliffNor = track(rockTexLoader.load(`${BASE}assets/textures/rock_boulder_dry/nor.jpg`));
  cliffNor.wrapS = cliffNor.wrapT = THREE.RepeatWrapping;
  cliffNor.repeat.set(5, 2.5);
  const cliffRough = track(rockTexLoader.load(`${BASE}assets/textures/rock_boulder_dry/rough.jpg`));
  cliffRough.wrapS = cliffRough.wrapT = THREE.RepeatWrapping;
  cliffRough.repeat.set(5, 2.5);
  const cliffMat = track(
    new THREE.MeshStandardMaterial({
      map: cliffDiff,
      normalMap: cliffNor,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: cliffRough,
      roughness: 0.86,
      metalness: 0.03,
      color: 0xd8d6d2,
    }),
  );
  const cliffMesh = buildVerticalCliffMesh(cliffMat);
  track(cliffMesh.geometry);
  group.add(cliffMesh);

  // 3. Dark rocky lake bed right under the water plane (visible when looking steeply down)
  const bedGeo = track(new THREE.CircleGeometry(72, 48));
  bedGeo.rotateX(-Math.PI * 0.5);
  const bedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0c1116,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const bedMesh = new THREE.Mesh(bedGeo, bedMat);
  bedMesh.position.set(ALPINE_CONFIG.lakeCenterX, ALPINE_CONFIG.waterLevel - 2.9, ALPINE_CONFIG.lakeCenterZ);
  group.add(bedMesh);

  // 4. Planar-reflecting alpine lake with Fresnel + 3 animated normal layers + waterfall ripples
  const rtW = isSoftwareGl ? 384 : 768;
  const rtH = isSoftwareGl ? 216 : 432;
  const reflRT = track(
    new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    }),
  );

  const reflCam = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const biasMatrix = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0,
  );
  const _camPos = new THREE.Vector3();
  const _lookDir = new THREE.Vector3();
  const _target = new THREE.Vector3();
  const _reflPos = new THREE.Vector3();
  const _reflTarget = new THREE.Vector3();
  const _clipPlane = new THREE.Plane();
  const _clipVec = new THREE.Vector4();
  const _q = new THREE.Vector4();

  const lakeShape = new THREE.Shape();
  const lakeSegs = 64;
  for (let i = 0; i <= lakeSegs; i++) {
    const a = (i / lakeSegs) * Math.PI * 2;
    const wobble =
      1.0 + Math.sin(a * 3.0 + 0.5) * 0.08 + Math.cos(a * 5.0 - 0.8) * 0.045;
    const px = Math.cos(a) * (ALPINE_CONFIG.lakeRadiusX + 10) * wobble;
    const py = Math.sin(a) * (ALPINE_CONFIG.lakeRadiusZ + 8) * wobble;
    if (i === 0) lakeShape.moveTo(px, py);
    else lakeShape.lineTo(px, py);
  }
  const lakeGeo = track(new THREE.ShapeGeometry(lakeShape, 1));
  lakeGeo.rotateX(-Math.PI * 0.5);

  const lakeMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        tReflection: { value: reflRT.texture },
        uTextureMatrix: { value: textureMatrix },
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() },
        uSunColor: { value: new THREE.Color(0xffb46e) },
        uWaterfallPos: { value: new THREE.Vector2(-18, ALPINE_CONFIG.waterfallZ + 7.2) },
        uLakeCenter: { value: new THREE.Vector2(ALPINE_CONFIG.lakeCenterX, ALPINE_CONFIG.lakeCenterZ) },
        uPlayerPos: { value: new THREE.Vector2(0, -332) },
        uPlayerWake: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uTextureMatrix;
        varying vec4 vReflUv;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vReflUv = uTextureMatrix * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tReflection;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec2 uWaterfallPos;
        uniform vec2 uLakeCenter;
        uniform vec2 uPlayerPos;
        uniform float uPlayerWake;
        varying vec4 vReflUv;
        varying vec3 vWorldPos;
        ${GROUND_NOISE_GLSL}

        // 3 scrolling noise layers producing unmistakable ripples & stronger turbulence near waterfall + player wake
        vec3 computeWaveNormal(vec2 p, float t, float wfBoost) {
          vec2 p1 = p * 0.28 + vec2(t * 0.22, -t * 0.15);
          vec2 p2 = p * 0.68 + vec2(-t * 0.34, t * 0.28);
          vec2 p3 = p * 1.65 + vec2(t * 0.52, t * 0.39);
          float e = 0.22;
          float h0 = alpNoise(p1) * 0.5 + alpNoise(p2) * 0.32 + alpNoise(p3) * 0.18;
          float hx = alpNoise(p1 + vec2(e, 0.0)) * 0.5 + alpNoise(p2 + vec2(e, 0.0)) * 0.32 + alpNoise(p3 + vec2(e, 0.0)) * 0.18;
          float hz = alpNoise(p1 + vec2(0.0, e)) * 0.5 + alpNoise(p2 + vec2(0.0, e)) * 0.32 + alpNoise(p3 + vec2(0.0, e)) * 0.18;

          // Concentric expanding ripple rings radiating from the waterfall impact zone
          float wfDist = length(p - uWaterfallPos);
          float dRing = cos(wfDist * 1.9 - t * 5.2) * wfBoost * 1.4;
          vec2 rDir = normalize(p - uWaterfallPos + vec2(0.001));

          // Live concentric wake rings bending water reflection around walking player!
          float plDist = length(p - uPlayerPos);
          float plFalloff = exp(-plDist * 0.24) * uPlayerWake;
          float plRing = cos(plDist * 4.8 - t * 9.5) * plFalloff * 2.1;
          vec2 plDir = normalize(p - uPlayerPos + vec2(0.001));

          float amp = 0.55 + wfBoost * 1.45;
          vec3 n = vec3(
            (h0 - hx) * amp * 1.85 - rDir.x * dRing * 0.42 - plDir.x * plRing * 0.55,
            1.0,
            (h0 - hz) * amp * 1.85 - rDir.y * dRing * 0.42 - plDir.y * plRing * 0.55
          );
          return normalize(n);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float wfDist = length(p - uWaterfallPos);
          float wfBoost = exp(-wfDist * 0.048);

          vec3 N = computeWaveNormal(p, uTime, wfBoost);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndv = clamp(dot(N, V), 0.02, 1.0);

          // Planar reflection distorted visibly by animated multi-layer wave normals
          float distScale = 0.036 + wfBoost * 0.055;
          vec2 projUv = vReflUv.xy / max(0.0001, vReflUv.w);
          projUv = clamp(projUv + N.xz * distScale, vec2(0.003), vec2(0.997));
          vec3 reflCol = texture2D(tReflection, projUv).rgb;

          // Dark rocky lake bed revealed when looking down steeply
          float bedTex = alpFbm(p * 0.52) * 0.65 + alpNoise(p * 2.1) * 0.35;
          vec3 darkBed = mix(vec3(0.015, 0.032, 0.042), vec3(0.045, 0.088, 0.105), bedTex);

          // Physical Fresnel: strong crisp mirror reflection at flat angles, dark bed straight down
          float fresnel = clamp(0.05 + 0.93 * pow(1.0 - ndv, 3.2), 0.05, 0.96);
          vec3 col = mix(darkBed, reflCol, fresnel);

          // Crisp golden-hour sun sparkle dancing across wave crests
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 160.0) * 1.45;
          col += uSunColor * spec;

          // Frothy white plunge pool foam right around waterfall impact
          float foamNoise = alpFbm(p * 0.55 + vec2(uTime * 0.35, -uTime * 0.45));
          float plungeFoam = smoothstep(0.32, 0.85, wfBoost * 1.15 + (foamNoise - 0.5) * 0.38);
          col = mix(col, vec3(0.86, 0.93, 1.0), plungeFoam * 0.78);

          // Slight shore softening alpha near outer basin
          float edgeDist = length((p - uLakeCenter) / vec2(62.0, 46.0));
          float shoreFade = 1.0 - smoothstep(0.92, 1.08, edgeDist);
          gl_FragColor = vec4(col, clamp(0.92 * shoreFade + 0.08, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: true,
    }),
  );

  const lakeSurface = new THREE.Mesh(lakeGeo, lakeMat);
  lakeSurface.name = 'alpine_lake_surface';
  lakeSurface.position.set(ALPINE_CONFIG.lakeCenterX, ALPINE_CONFIG.waterLevel, ALPINE_CONFIG.lakeCenterZ);
  group.add(lakeSurface);

  // 5. Animated cascading waterfall ribbons plunging down the vertical cliff face
  const wfTex = track(createWaterfallTexture());
  const wfMat = track(
    new THREE.MeshBasicMaterial({
      map: wfTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      color: 0xe6f4ff,
    }),
  );
  const wfMainGeo = track(new THREE.PlaneGeometry(7.8, 28, 10, 18));
  // Dramatic outward parabolic arc leaping cleanly IN FRONT of the notched basalt cliff wall!
  const wpAttr = wfMainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < wpAttr.count; i++) {
    const ty = (14 - wpAttr.getY(i)) / 28; // 0 top -> 1 bottom
    wpAttr.setZ(i, Math.pow(ty, 0.72) * 5.8);
  }
  wfMainGeo.computeVertexNormals();
  const wfMain = new THREE.Mesh(wfMainGeo, wfMat);
  wfMain.position.set(-18, ALPINE_CONFIG.waterLevel + 13.0, ALPINE_CONFIG.waterfallZ + 1.8);
  group.add(wfMain);

  const wfSub = new THREE.Mesh(track(new THREE.PlaneGeometry(4.6, 26)), wfMat);
  wfSub.position.set(-14.2, ALPINE_CONFIG.waterLevel + 12.2, ALPINE_CONFIG.waterfallZ + 4.4);
  wfSub.rotation.y = -0.15;
  group.add(wfSub);

  // Waterfall plunge pool splash mist puffs positioned right at the water impact zone
  const mistTex = track(createSoftMistTexture());
  const splashSprites: THREE.Sprite[] = [];
  const splashMat = track(
    new THREE.SpriteMaterial({
      map: mistTex,
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Sprite(splashMat);
    s.position.set(
      -17 + (i - 3.5) * 2.2,
      ALPINE_CONFIG.waterLevel + 2.0 + (i % 3) * 1.4,
      ALPINE_CONFIG.waterfallZ + 7.2 + (i % 2) * 1.8,
    );
    const sc = 8.5 + (i % 3) * 4.2;
    s.scale.set(sc, sc * 0.72, 1);
    group.add(s);
    splashSprites.push(s);
  }

  // 6. Timber lakeside cabin + walk-in interior + dock + glowing orange HDR windows & dock lamps
  const cabin = buildLakesideCabinAndDock({ disposables, isSoftwareGl });
  group.add(cabin.group);

  // 7. Instanced 25-ring alpha-cut spruce trees (ZERO cones!) with backlit SSS
  const spruceTex = track(createSpruceBranchTexture());
  const { trunkGeo, foliageGeo } = buildSpruceTreeGeometries();
  track(trunkGeo);
  track(foliageGeo);

  const trunkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.94, metalness: 0.0 }),
  );
  const spruceFolMat = track(
    new THREE.MeshStandardMaterial({
      map: spruceTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.76,
      metalness: 0.0,
    }),
  );
  const sssHandles: FoliageSSSHandle[] = [];
  sssHandles.push(
    applyFoliageSSS(spruceFolMat, { cacheKey: 'spruce', strength: 0.36, windAmp: 0.06, tintHex: 0xa8cf48 }),
  );

  const treeRng = createSeededRng(31041);
  const treeTransforms: Array<{ x: number; y: number; z: number; s: number; yaw: number; tint: THREE.Color }> = [
    // Hero framing 25-ring alpha-cut spruce evergreens flanking left & right shorelines
    { x: -24, y: sampleAlpineHeight(-24, -296).height - 0.25, z: -296, s: 1.25, yaw: 0.5, tint: new THREE.Color(0.86, 0.96, 0.82) },
    { x: -34, y: sampleAlpineHeight(-34, -310).height - 0.25, z: -310, s: 1.42, yaw: 2.1, tint: new THREE.Color(0.80, 0.92, 0.78) },
    { x: -42, y: sampleAlpineHeight(-42, -326).height - 0.25, z: -326, s: 1.32, yaw: 4.0, tint: new THREE.Color(0.84, 0.95, 0.80) },
    { x: 42, y: sampleAlpineHeight(42, -312).height - 0.25, z: -312, s: 1.28, yaw: 1.4, tint: new THREE.Color(0.82, 0.94, 0.78) },
    { x: 38, y: sampleAlpineHeight(38, -326).height - 0.25, z: -326, s: 1.38, yaw: 3.2, tint: new THREE.Color(0.85, 0.95, 0.82) },
  ];
  const maxTrees = isSoftwareGl ? 72 : 165;
  let attempts = 0;
  while (treeTransforms.length < maxTrees && attempts < 1400) {
    attempts++;
    const x = (treeRng() - 0.5) * 290;
    const z = -255 - treeRng() * 205;
    // Keep clear sightline corridor directly from overlook spot toward lake/cliff/cabin
    if (Math.hypot(x - 0, z - (-274)) < 20) continue;
    // Keep clear around cabin & dock footprint
    if (Math.hypot(x - 34, z - (-298)) < 16) continue;
    if (Math.hypot(x - 27, z - (-304)) < 12) continue;
    // Keep out of lake & cliff face
    const ldx = (x - ALPINE_CONFIG.lakeCenterX) / (ALPINE_CONFIG.lakeRadiusX + 4);
    const ldz = (z - ALPINE_CONFIG.lakeCenterZ) / (ALPINE_CONFIG.lakeRadiusZ + 4);
    if (Math.hypot(ldx, ldz) < 1.04) continue;
    if (z < -368 && Math.abs(x + 10) < 62) continue;

    const { height } = sampleAlpineHeight(x, z);
    if (height < ALPINE_CONFIG.waterLevel + 0.9 || height > 28) continue;
    const norm = sampleAlpineNormal(x, z);
    if (norm.y < 0.72) continue;

    const s = 0.78 + treeRng() * 0.65;
    const yaw = treeRng() * Math.PI * 2;
    const hueShift = treeRng();
    const tint = new THREE.Color().setRGB(
      0.78 + hueShift * 0.28,
      0.86 + treeRng() * 0.22,
      0.74 + (1 - hueShift) * 0.22,
    );
    treeTransforms.push({ x, y: height - 0.2, z, s, yaw, tint });
  }

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeTransforms.length);
  const foliageInst = new THREE.InstancedMesh(foliageGeo, spruceFolMat, treeTransforms.length);
  trunkInst.castShadow = !isSoftwareGl;
  trunkInst.receiveShadow = true;
  foliageInst.castShadow = !isSoftwareGl;
  foliageInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < treeTransforms.length; i++) {
    const t = treeTransforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.yaw, 0);
    dummy.scale.set(t.s, t.s * (0.94 + (i % 5) * 0.04), t.s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    foliageInst.setMatrixAt(i, dummy.matrix);
    foliageInst.setColorAt(i, t.tint);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  foliageInst.instanceMatrix.needsUpdate = true;
  if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
  group.add(trunkInst, foliageInst);

  // 8. Instanced GRASS TUFTS — 4 distinct variants totalling 10,400+ copies on GPU!
  const grassVariants = buildGrassTuftVariants();
  grassVariants.forEach(track);
  const grassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  sssHandles.push(
    applyFoliageSSS(grassMat, { cacheKey: 'grass', strength: 0.42, windAmp: 0.14, tintHex: 0xb8d948 }),
  );

  const fgPerVariant = isSoftwareGl ? 500 : 1800; // Lush carpet right across camera meadow & cabin yard!
  const bgPerVariant = isSoftwareGl ? 180 : 1000; // Full 360° lake shore & hillside grass ring
  const perVariant = fgPerVariant + bgPerVariant; // 11,200 lush tufts on GPU, fast boot!
  const grassRng = createSeededRng(5521);
  for (let v = 0; v < 4; v++) {
    const inst = new THREE.InstancedMesh(grassVariants[v], grassMat, perVariant);
    inst.receiveShadow = true;
    inst.castShadow = false;
    let placed = 0;
    let tries = 0;
    // Pass 1: Dense continuous foreground & lakeside meadow carpet (clustered organic clumps!)
    while (placed < fgPerVariant && tries < fgPerVariant * 5) {
      tries++;
      const x = -50 + grassRng() * 96;
      const z = -318 + grassRng() * 64;
      // Organic meadow patch density modulation via simple trig breakup
      const clump = Math.sin(x * 0.22 + z * 0.17) * Math.cos(x * 0.14 - z * 0.26);
      if (clump < -0.58 && grassRng() > 0.35) continue;
      if (Math.hypot(x - 26, z - (-308)) < 6.4) continue;
      const { height, inLake } = sampleAlpineHeight(x, z);
      if (inLake || height < ALPINE_CONFIG.waterLevel + 0.28 || height > 14) continue;
      if (sampleAlpineNormal(x, z).y < 0.72) continue;

      dummy.position.set(x, height - 0.02, z);
      dummy.rotation.set(0, grassRng() * Math.PI * 2, 0);
      const gs = 0.78 + grassRng() * 0.56;
      dummy.scale.set(gs, gs * (0.76 + grassRng() * 0.44), gs);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);

      const gTone = grassRng();
      inst.setColorAt(
        placed,
        new THREE.Color().setRGB(
          0.20 + gTone * 0.22,
          0.42 + gTone * 0.26,
          0.10 + gTone * 0.09,
        ),
      );
      placed++;
    }
    // Pass 2: Full 360° lake shoreline & hillside grass ring
    let bgTries = 0;
    while (placed < perVariant && bgTries < bgPerVariant * 5) {
      bgTries++;
      const angle = grassRng() * Math.PI * 2;
      const dist = 0.88 + Math.pow(grassRng(), 0.76) * 1.48;
      const x = ALPINE_CONFIG.lakeCenterX + Math.cos(angle) * ALPINE_CONFIG.lakeRadiusX * dist;
      const z = ALPINE_CONFIG.lakeCenterZ + Math.sin(angle) * ALPINE_CONFIG.lakeRadiusZ * dist;
      if (Math.hypot(x - 26, z - (-308)) < 6.4) continue;
      const { height } = sampleAlpineHeight(x, z);
      if (height < ALPINE_CONFIG.waterLevel + 0.35 || height > 21) continue;
      if (sampleAlpineNormal(x, z).y < 0.70) continue;

      dummy.position.set(x, height - 0.02, z);
      dummy.rotation.set(0, grassRng() * Math.PI * 2, 0);
      const gs = 0.72 + grassRng() * 0.58;
      dummy.scale.set(gs, gs * (0.74 + grassRng() * 0.44), gs);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);

      const gTone = grassRng();
      inst.setColorAt(
        placed,
        new THREE.Color().setRGB(
          0.22 + gTone * 0.22,
          0.40 + gTone * 0.26,
          0.11 + gTone * 0.09,
        ),
      );
      placed++;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  // 9. Instanced alpine wildflowers with warm SSS petals
  const flowerGeo = track(buildAlpineFlowerGeometry());
  const flowerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      side: THREE.DoubleSide,
    }),
  );
  sssHandles.push(
    applyFoliageSSS(flowerMat, { cacheKey: 'flower', strength: 0.82, windAmp: 0.11, tintHex: 0xffdf7e }),
  );
  const flowerCount = isSoftwareGl ? 280 : 1400;
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerColors = [0xffcf54, 0xf28db2, 0xf5f5ff, 0x8ea8ff, 0xff934f];
  const fRng = createSeededRng(7331);
  let fPlaced = 0;
  let fTries = 0;
  while (fPlaced < flowerCount && fTries < flowerCount * 5) {
    fTries++;
    const x = (fRng() - 0.5) * 185;
    const z = -260 - fRng() * 140;
    const { height } = sampleAlpineHeight(x, z);
    if (height < ALPINE_CONFIG.waterLevel + 0.5 || height > 14) continue;
    if (sampleAlpineNormal(x, z).y < 0.78) continue;
    if (Math.hypot(x - 26, z - (-308)) < 6.4) continue;
    dummy.position.set(x, height - 0.015, z);
    dummy.rotation.set(0, fRng() * Math.PI * 2, 0);
    const fs = 0.62 + fRng() * 0.42;
    dummy.scale.set(fs, fs, fs);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(fPlaced, dummy.matrix);
    flowerInst.setColorAt(fPlaced, new THREE.Color(flowerColors[Math.floor(fRng() * flowerColors.length)]));
    fPlaced++;
  }
  flowerInst.count = fPlaced;
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  group.add(flowerInst);

  // 10. Instanced shoreline & slope boulders textured with real CC0 Poly Haven 1K mossy_rock PBR maps!
  const mossStoneDiff = track(rockTexLoader.load(`${BASE}assets/textures/mossy_rock/diff.jpg`));
  mossStoneDiff.colorSpace = THREE.SRGBColorSpace;
  mossStoneDiff.wrapS = mossStoneDiff.wrapT = THREE.RepeatWrapping;
  const mossStoneNor = track(rockTexLoader.load(`${BASE}assets/textures/mossy_rock/nor.jpg`));
  mossStoneNor.wrapS = mossStoneNor.wrapT = THREE.RepeatWrapping;
  const mossStoneRough = track(rockTexLoader.load(`${BASE}assets/textures/mossy_rock/rough.jpg`));
  mossStoneRough.wrapS = mossStoneRough.wrapT = THREE.RepeatWrapping;

  const stoneGeo = track(buildAlpineStoneGeometry());
  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      map: mossStoneDiff,
      normalMap: mossStoneNor,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: mossStoneRough,
      roughness: 0.9,
      metalness: 0.04,
      color: 0xffffff,
    }),
  );
  const stoneCount = isSoftwareGl ? 120 : 380;
  const stoneInst = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
  stoneInst.castShadow = !isSoftwareGl;
  stoneInst.receiveShadow = true;
  const sRng = createSeededRng(9091);
  let sPlaced = 0;
  let sTries = 0;
  while (sPlaced < stoneCount && sTries < stoneCount * 5) {
    sTries++;
    const angle = sRng() * Math.PI * 2;
    const dist = 0.78 + sRng() * 1.15;
    const x = ALPINE_CONFIG.lakeCenterX + Math.cos(angle) * ALPINE_CONFIG.lakeRadiusX * dist;
    const z = ALPINE_CONFIG.lakeCenterZ + Math.sin(angle) * ALPINE_CONFIG.lakeRadiusZ * dist;
    if (Math.hypot(x - 26, z - (-308)) < 7.2) continue;
    const { height } = sampleAlpineHeight(x, z);
    if (height < ALPINE_CONFIG.waterLevel - 0.7 || height > 24) continue;
    dummy.position.set(x, height - 0.16, z);
    dummy.rotation.set(sRng() * 0.4, sRng() * Math.PI * 2, sRng() * 0.4);
    const ss = 0.55 + Math.pow(sRng(), 1.4) * 2.4;
    dummy.scale.set(ss * (0.85 + sRng() * 0.5), ss * (0.65 + sRng() * 0.5), ss);
    dummy.updateMatrix();
    stoneInst.setMatrixAt(sPlaced, dummy.matrix);
    const wet = height < ALPINE_CONFIG.waterLevel + 0.9;
    const lum = wet ? 0.42 + sRng() * 0.16 : 0.78 + sRng() * 0.28;
    stoneInst.setColorAt(sPlaced, new THREE.Color(lum, lum * 1.02, lum * 1.04));
    sPlaced++;
  }
  stoneInst.count = sPlaced;
  stoneInst.instanceMatrix.needsUpdate = true;
  if (stoneInst.instanceColor) stoneInst.instanceColor.needsUpdate = true;
  group.add(stoneInst);

  // 10b. Real downloaded CC0 Poly Haven photoscanned outdoor alpine props!
  const outdoorGltf = new GLTFLoader();
  let disposedFlag = false;
  const placeAlpineGltf = (
    url: string,
    items: Array<{ x: number; z: number; h: number; ry: number; yOffset?: number }>,
  ) => {
    outdoorGltf.load(
      url,
      (gltf) => {
        if (disposedFlag) return;
        const base = gltf.scene;
        base.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(base);
        const sz = new THREE.Vector3();
        bb.getSize(sz);
        const baseH = Math.max(sz.y, 0.01);
        for (const it of items) {
          const clone = base.clone(true);
          const sc = it.h / baseH;
          clone.scale.setScalar(sc);
          clone.rotation.y = it.ry;
          clone.updateMatrixWorld(true);
          const cb = new THREE.Box3().setFromObject(clone);
          const groundY = sampleAlpineHeight(it.x, it.z).height;
          clone.position.set(it.x, groundY + (it.yOffset ?? 0) - cb.min.y, it.z);
          clone.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.castShadow = !isSoftwareGl;
              child.receiveShadow = true;
            }
          });
          group.add(clone);
        }
      },
      undefined,
      () => {},
    );
  };
  // Lazy-load outdoor CC0 Poly Haven GLTF props only when player approaches Alpine Valley (keeps City Title fast & light!)
  let outdoorStarted = false;
  const ensureAlpinePropsLoaded = () => {
    if (outdoorStarted || disposedFlag) return;
    outdoorStarted = true;
    placeAlpineGltf(`${BASE}assets/alpine/boulder_01/boulder_01_1k.gltf`, [
      { x: -16, z: -286, h: 1.85, ry: 0.4, yOffset: -0.25 },
      { x: 18, z: -294, h: 1.6, ry: 1.9, yOffset: -0.22 },
      { x: -28, z: -300, h: 2.35, ry: 2.8, yOffset: -0.35 },
      { x: 34, z: -324, h: 2.1, ry: 0.9, yOffset: -0.28 },
    ]);
    placeAlpineGltf(`${BASE}assets/alpine/rock_moss_set_01/rock_moss_set_01_1k.gltf`, [
      { x: -12, z: -284, h: 0.9, ry: 0.6, yOffset: -0.1 },
      { x: -20, z: -362, h: 2.2, ry: 1.2, yOffset: -0.3 },
      { x: -6, z: -364, h: 2.0, ry: 2.6, yOffset: -0.28 },
      { x: 14, z: -299, h: 0.85, ry: 0.2, yOffset: -0.1 },
    ]);
    placeAlpineGltf(`${BASE}assets/alpine/tree_stump_02/tree_stump_02_1k.gltf`, [
      { x: 32, z: -299, h: 0.95, ry: 0.8, yOffset: -0.06 },
      { x: -24, z: -282, h: 0.88, ry: 2.2, yOffset: -0.06 },
      { x: 10, z: -280, h: 0.78, ry: 1.4, yOffset: -0.06 },
    ]);
    placeAlpineGltf(`${BASE}assets/alpine/wooden_crate_01/wooden_crate_01_1k.gltf`, [
      { x: 20.5, z: -302.5, h: 0.68, ry: 0.65, yOffset: -0.02 },
      { x: 21.1, z: -301.8, h: 0.56, ry: -0.3, yOffset: -0.02 },
    ]);
    placeAlpineGltf(`${BASE}assets/alpine/wooden_bucket_01/wooden_bucket_01_1k.gltf`, [
      { x: 21.8, z: -303.2, h: 0.52, ry: 0.4, yOffset: -0.02 },
      { x: 20.2, z: -309.6, h: 0.46, ry: 1.8, yOffset: -0.02 },
    ]);
  };

  // 11. Golden-hour volumetric lake mist (thin patchy FBM fog banks lying right over water!)
  const mistPlaneGeo = track(new THREE.PlaneGeometry(148, 108, 1, 1));
  mistPlaneGeo.rotateX(-Math.PI * 0.5);
  const lakeMistMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() },
        uSunColor: { value: new THREE.Color(0xffb46e) },
        uOpacity: { value: 0.32 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        ${GROUND_NOISE_GLSL}
        void main() {
          vec2 p = vWorldPos.xz;
          float n1 = alpFbm(p * 0.036 + vec2(uTime * 0.035, -uTime * 0.018));
          float n2 = alpFbm(p * 0.088 + vec2(-uTime * 0.028, uTime * 0.022));
          float patchMask = smoothstep(0.44, 0.78, n1 * 0.65 + n2 * 0.35);
          float edge = 1.0 - smoothstep(0.28, 0.5, length(vUv - 0.5));
          // Keep near foreground crystal clear & dark — mist lies out over the lake!
          float camFade = smoothstep(14.0, 48.0, distance(cameraPosition, vWorldPos));
          vec3 vDir = normalize(vWorldPos - cameraPosition);
          float sunGlow = pow(clamp(dot(vDir, uSunDir), 0.0, 1.0), 2.8);
          vec3 coolMist = vec3(0.55, 0.67, 0.84);
          vec3 warmMist = mix(coolMist, uSunColor, 0.62);
          vec3 col = mix(coolMist, warmMist, sunGlow);
          float alpha = patchMask * edge * camFade * uOpacity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const mistLayers: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(mistPlaneGeo, lakeMistMat);
    m.position.set(ALPINE_CONFIG.lakeCenterX, ALPINE_CONFIG.waterLevel + 0.8 + i * 1.45, ALPINE_CONFIG.lakeCenterZ - 4);
    m.rotation.y = i * 0.35;
    group.add(m);
    mistLayers.push(m);
  }

  let renderingRefl = false;

  const update = (
    elapsed: number,
    dt: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    fogDensityScale: number,
    playerX = 0,
    playerZ = -332,
    playerWaterWake = 0,
  ): void => {
    if (Math.hypot(playerX - ALPINE_CONFIG.lakeCenterX, playerZ - ALPINE_CONFIG.lakeCenterZ) < 220) {
      ensureAlpinePropsLoaded();
      cabin.interior.ensureLoaded();
    }
    groundHandle.update(sunDir, sunColor, fogDensityScale);
    lakeMat.uniforms.uTime.value = elapsed;
    lakeMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    lakeMat.uniforms.uSunColor.value.copy(sunColor);
    lakeMat.uniforms.uPlayerPos.value.set(playerX, playerZ);
    lakeMat.uniforms.uPlayerWake.value = playerWaterWake;

    lakeMistMat.uniforms.uTime.value = elapsed;
    lakeMistMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    lakeMistMat.uniforms.uSunColor.value.copy(sunColor);
    lakeMistMat.uniforms.uOpacity.value = Math.min(0.56, 0.24 + fogDensityScale * 0.22);

    // Scroll waterfall foam cleanly downward
    wfTex.offset.y += dt * 0.72;
    for (let i = 0; i < splashSprites.length; i++) {
      const s = splashSprites[i];
      const bob = Math.sin(elapsed * 1.9 + i * 1.1) * 0.65;
      s.position.y = ALPINE_CONFIG.waterLevel + 1.8 + (i % 3) * 1.4 + bob;
    }

    for (const h of sssHandles) {
      h.update(sunDir, sunColor, elapsed);
    }

    // Subtle warm firelight flicker on cabin porch, dock end lanterns & crackling fireplace
    for (let i = 0; i < cabin.emissiveLights.length; i++) {
      cabin.emissiveLights[i].intensity = (i === 0 ? 14 : 16) + Math.sin(elapsed * 5.2 + i * 2.1) * 1.3;
    }
    cabin.interior.update(elapsed);
  };

  const renderReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    elapsed: number,
  ): void => {
    if (renderingRefl) return;
    lakeMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    lakeMat.uniforms.uSunColor.value.copy(sunColor);
    lakeMat.uniforms.uTime.value = elapsed;

    camera.getWorldPosition(_camPos);
    if (_camPos.y < ALPINE_CONFIG.waterLevel + 0.08) return;
    const dx = _camPos.x - ALPINE_CONFIG.lakeCenterX;
    const dz = _camPos.z - ALPINE_CONFIG.lakeCenterZ;
    if (dx * dx + dz * dz > 260 * 260) return;

    renderingRefl = true;
    lakeSurface.visible = false;
    for (const m of mistLayers) m.visible = false;

    const wl = ALPINE_CONFIG.waterLevel;
    camera.getWorldDirection(_lookDir);
    _target.copy(_camPos).add(_lookDir);

    _reflPos.set(_camPos.x, 2 * wl - _camPos.y, _camPos.z);
    _reflTarget.set(_target.x, 2 * wl - _target.y, _target.z);

    reflCam.fov = camera.fov;
    reflCam.aspect = camera.aspect;
    reflCam.near = camera.near;
    reflCam.far = camera.far;
    reflCam.position.copy(_reflPos);
    reflCam.up.set(0, 1, 0);
    reflCam.lookAt(_reflTarget);
    reflCam.updateMatrixWorld(true);
    reflCam.updateProjectionMatrix();

    textureMatrix.copy(biasMatrix);
    textureMatrix.multiply(reflCam.projectionMatrix);
    textureMatrix.multiply(reflCam.matrixWorldInverse);

    // Oblique near clipping plane right at waterLevel so the ground bed doesn't block reflection
    _clipPlane.set(new THREE.Vector3(0, 1, 0), -(wl - 0.02));
    _clipPlane.applyMatrix4(reflCam.matrixWorldInverse);
    _clipVec.set(_clipPlane.normal.x, _clipPlane.normal.y, _clipPlane.normal.z, _clipPlane.constant);
    const proj = reflCam.projectionMatrix;
    _q.x = (Math.sign(_clipVec.x) + proj.elements[8]) / proj.elements[0];
    _q.y = (Math.sign(_clipVec.y) + proj.elements[9]) / proj.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + proj.elements[10]) / proj.elements[14];
    _clipVec.multiplyScalar(2.0 / _clipVec.dot(_q));
    proj.elements[2] = _clipVec.x;
    proj.elements[6] = _clipVec.y;
    proj.elements[10] = _clipVec.z + 1.0 - 0.003;
    proj.elements[14] = _clipVec.w;

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflRT);
    renderer.clear();
    renderer.render(scene, reflCam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;

    lakeSurface.visible = true;
    for (const m of mistLayers) m.visible = true;
    renderingRefl = false;
  };

  return {
    group,
    groundMat: groundHandle.material,
    lakeSurface,
    // Framed south-west shoreline overlook capturing lake reflection, vertical cliff + waterfall,
    // timber cabin + glowing orange windows/dock lamps, 25-ring spruce trees, grass & ridged peaks!
    overlookSpawn: {
      x: -10,
      z: -276,
      yaw: 0, // controller.reset adds Math.PI so player faces NORTH (-Z) across the lake!
      camYaw: -0.26, // frames waterfall on left-center, glowing cabin + dock lanterns on right, peaks & sky above!
      camPitch: 0.09,
    },
    cabinInteriorSpawn: cabin.interior.interiorSpawn,
    update,
    renderReflection,
    dispose: () => {
      disposedFlag = true;
      for (const d of disposables) d.dispose();
    },
  };
}
