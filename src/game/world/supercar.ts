import * as THREE from 'three';
import { type CityMaterials } from '../materials';
import { buildHeadlightBeams } from './volumetricLight';

export interface SupercarBuildResult {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  halfW: number;
  halfL: number;
  reflectiveMaterials: THREE.MeshPhysicalMaterial[];
}

export interface CarReflectionProbe {
  envMap: THREE.Texture | null;
  update: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    pos: THREE.Vector3,
    hiddenObjects: THREE.Object3D[],
    force?: boolean,
  ) => void;
  dispose: () => void;
}

const flakePaintCache = new Map<number, THREE.MeshPhysicalMaterial>();

/**
 * Procedural metallic micro-flake clearcoat paint shader (Skill 2).
 * Perturbs surface normals with high-frequency glittering metal flakes beneath
 * a glossy clearcoat layer so sunlight sparks realistically across curved fenders.
 */
function applyClearcoatFlakeShader(
  mat: THREE.MeshPhysicalMaterial,
  cacheKey: string,
): void {
  mat.customProgramCacheKey = () => `supercar_flake_${cacheKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFlakeObjPos;
varying vec3 vFlakeWorldNorm;
varying vec3 vFlakeWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vFlakeObjPos = transformed;
#ifdef USE_INSTANCING
  vec4 _flWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vFlakeWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#else
  vec4 _flWp = modelMatrix * vec4(transformed, 1.0);
  vFlakeWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
#endif
vFlakeWorldPos = _flWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFlakeObjPos;
varying vec3 vFlakeWorldNorm;
varying vec3 vFlakeWorldPos;

float _flHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

vec3 _flCellRand(vec3 cell) {
  return vec3(
    _flHash(cell),
    _flHash(cell + vec3(13.7, 5.3, 19.1)),
    _flHash(cell + vec3(7.1, 23.9, 3.7))
  ) * 2.0 - 1.0;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
// High-frequency metallic flake cells in object space (sticks to car as it drives!)
vec3 _flCell = floor(vFlakeObjPos * 145.0);
vec3 _flJitter = _flCellRand(_flCell);
float _flDensity = smoothstep(0.32, 0.96, abs(_flJitter.x));
float _flGlint = 0.0;
{
  vec3 _fv = normalize(cameraPosition - vFlakeWorldPos);
  vec3 _fn = normalize(vFlakeWorldNorm + _flJitter * 0.38);
  float _fFres = pow(1.0 - max(dot(normalize(vFlakeWorldNorm), _fv), 0.0), 2.8);
  // Subtle micro-flake glint when viewing curved fenders at grazing/specular angles
  _flGlint = _flDensity * (0.35 + 0.65 * _fFres) * smoothstep(0.55, 0.98, abs(_flJitter.y));
  roughnessFactor = clamp(roughnessFactor - _flGlint * 0.08, 0.06, 1.0);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 _nCell = floor(vFlakeObjPos * 145.0);
  vec3 _nJit = _flCellRand(_nCell);
  float _nMask = step(0.45, abs(_nJit.z));
  // Tiny tilted metallic flake normal perturbation underneath the smooth clearcoat
  normal = normalize(normal + _nJit * (0.065 * _nMask));
}`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  vec3 _spV = normalize(cameraPosition - vFlakeWorldPos);
  vec3 _spN = normalize(vFlakeWorldNorm);
  vec3 _spCell = floor(vFlakeObjPos * 145.0);
  vec3 _spRand = _flCellRand(_spCell);
  vec3 _spFlakeN = normalize(_spN + _spRand * 0.42);
  // Sparkle catch against dominant sky/sun highlight direction
  vec3 _spHalf = normalize(_spV + normalize(vec3(0.42, 0.45, -0.78)));
  float _spark = pow(max(dot(_spFlakeN, _spHalf), 0.0), 42.0);
  float _cellOn = smoothstep(0.28, 0.95, abs(_spRand.x));
  gl_FragColor.rgb += (diffuseColor.rgb * 1.05 + vec3(0.24)) * _spark * _cellOn * 0.22;
}
#include <dithering_fragment>`,
      );
  };
  mat.needsUpdate = true;
}

export function getSupercarPaintMaterial(
  paintHex: number,
  uniqueInstance = false,
): THREE.MeshPhysicalMaterial {
  if (!uniqueInstance) {
    const cached = flakePaintCache.get(paintHex);
    if (cached) return cached;
  }
  const mat = new THREE.MeshPhysicalMaterial({
    color: paintHex,
    metalness: 0.72,
    roughness: 0.22,
    clearcoat: 0.92,
    clearcoatRoughness: 0.11,
    reflectivity: 0.9,
    envMapIntensity: 1.18,
  });
  applyClearcoatFlakeShader(
    mat,
    uniqueInstance ? `${paintHex.toString(16)}_hero` : paintHex.toString(16),
  );
  if (!uniqueInstance) {
    flakePaintCache.set(paintHex, mat);
  }
  return mat;
}

/** Creates a shared multi-spoke alloy wheel with wide performance tire and colored brake caliper. */
function buildPerformanceWheel(
  wheelR: number,
  tireW: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  caliperMat: THREE.Material,
  accentColor: number,
): THREE.Mesh {
  const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, tireW, 20);
  tireGeo.rotateZ(Math.PI * 0.5);
  const wheel = new THREE.Mesh(tireGeo, tireMat);
  wheel.castShadow = true;

  // Slightly recessed barrel + inner rotor
  const barrelGeo = new THREE.CylinderGeometry(wheelR * 0.68, wheelR * 0.68, tireW + 0.015, 16);
  barrelGeo.rotateZ(Math.PI * 0.5);
  const barrelMat = new THREE.MeshStandardMaterial({
    color: 0x1e222a,
    metalness: 0.85,
    roughness: 0.35,
  });
  wheel.add(new THREE.Mesh(barrelGeo, barrelMat));

  // Disc brake rotor
  const rotorGeo = new THREE.CylinderGeometry(wheelR * 0.50, wheelR * 0.50, tireW * 0.35, 14);
  rotorGeo.rotateZ(Math.PI * 0.5);
  const rotor = new THREE.Mesh(rotorGeo, rimMat);
  wheel.add(rotor);

  // Outer forged alloy lip ring
  const lipGeo = new THREE.TorusGeometry(wheelR * 0.65, 0.022, 8, 20);
  lipGeo.rotateY(Math.PI * 0.5);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = side * (tireW * 0.44);
    wheel.add(lip);
  }

  // 10-spoke split Y-design alloy spokes (5 twin pairs)
  const spokeGeo = new THREE.BoxGeometry(0.032, wheelR * 0.58, 0.032);
  for (let i = 0; i < 5; i++) {
    const baseAng = (i / 5) * Math.PI * 2;
    for (const spread of [-0.14, 0.14]) {
      const ang = baseAng + spread;
      for (const side of [-1, 1]) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        spoke.position.set(
          side * (tireW * 0.36),
          Math.cos(ang) * wheelR * 0.34,
          Math.sin(ang) * wheelR * 0.34,
        );
        spoke.rotation.x = ang;
        wheel.add(spoke);
      }
    }
  }

  // Center-lock anodized cap matching body accent
  const capGeo = new THREE.CylinderGeometry(wheelR * 0.16, wheelR * 0.16, tireW + 0.038, 12);
  capGeo.rotateZ(Math.PI * 0.5);
  const capMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.78,
    roughness: 0.25,
  });
  wheel.add(new THREE.Mesh(capGeo, capMat));

  // Painted brake caliper tucked behind spokes (attached via parent non-rotating mount instead if desired; subtle on hub)
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(tireW * 0.48, 0.16, 0.10), caliperMat);
  caliper.position.set(0, 0.04, -wheelR * 0.44);
  caliper.name = 'caliper';
  wheel.add(caliper);

  return wheel;
}

/**
 * Procedural sleek mid-engine supercar builder (Skill 1 — original Mega City styling, zero brand logos).
 * Built with sculpted ExtrudeGeometry chassis profile, carbon aero splitter/skirts/diffuser,
 * wraparound glass canopy, sharp LED DRL headlights, full-width rear LED taillight bar,
 * twin chrome exhaust pipes, and multi-spoke alloy wheels with yellow brake calipers.
 */
export function buildProceduralSupercar(
  mats: CityMaterials,
  paintHex: number,
  opts?: {
    beamMat?: THREE.ShaderMaterial;
    uniqueMaterial?: boolean;
    caliperHex?: number;
  },
): SupercarBuildResult {
  const g = new THREE.Group();
  g.name = 'procedural_supercar';

  const bodyMat = getSupercarPaintMaterial(paintHex, opts?.uniqueMaterial ?? false);
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.46,
    metalness: 0.35,
    envMapIntensity: 0.85,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1018,
    metalness: 0.92,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdfe6ef,
    metalness: 0.98,
    roughness: 0.12,
    envMapIntensity: 1.85,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: opts?.caliperHex ?? 0xf4c418,
    metalness: 0.42,
    roughness: 0.28,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff2820,
    emissive: 0xff160d,
    emissiveIntensity: 1.45,
    roughness: 0.16,
  });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xf4f8ff,
    emissiveIntensity: 1.15,
    roughness: 0.15,
  });

  const length = 4.62;
  const width = 2.02;
  const wheelR = 0.355;

  // Soft blue-grey ground contact AO shadow directly beneath the wide stance
  const contactAO = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 1.55, length + 1.45),
    mats.contactShadow,
  );
  contactAO.rotation.x = -Math.PI * 0.5;
  contactAO.position.y = 0.038;
  contactAO.renderOrder = 2;
  g.add(contactAO);

  // --- 1. Sculpted Aerodynamic Body Silhouette (+Z front, -Z rear) ---
  // Draw side profile in XY where X = +Z forward coordinate, Y = vertical height
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.22, 0.26); // rear lower bumper
  bodyShape.lineTo(2.24, 0.22); // low front splitter lip
  bodyShape.quadraticCurveTo(2.34, 0.34, 2.26, 0.52); // sculpted nose cone
  bodyShape.quadraticCurveTo(1.78, 0.72, 1.15, 0.80); // raked hood & front fender crown
  bodyShape.quadraticCurveTo(0.45, 0.84, -0.45, 0.86); // waist beltline
  bodyShape.quadraticCurveTo(-1.45, 0.90, -2.06, 0.82); // muscular rear haunch deck
  bodyShape.quadraticCurveTo(-2.28, 0.76, -2.26, 0.50); // vertical rear tail fascia
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: width - 0.24,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.09,
    bevelSegments: 4,
    curveSegments: 16,
  });
  bodyGeo.translate(0, 0, -(width - 0.24) * 0.5);
  // Rotate so shape's +X aligns with vehicle forward (+Z)
  bodyGeo.rotateY(-Math.PI * 0.5);
  const mainBody = new THREE.Mesh(bodyGeo, bodyMat);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Sculpted wide rear fender flares
  const haunchGeo = new THREE.BoxGeometry(0.24, 0.34, 1.65);
  for (const sx of [-1, 1]) {
    const haunch = new THREE.Mesh(haunchGeo, bodyMat);
    haunch.position.set(sx * (width * 0.46), 0.68, -1.18);
    haunch.rotation.z = sx * -0.14;
    haunch.castShadow = true;
    g.add(haunch);
  }

  // --- 2. Teardrop Wraparound Glass Cockpit Canopy ---
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-1.38, 0.78);
  canopyShape.quadraticCurveTo(-0.78, 1.18, -0.05, 1.22);
  canopyShape.quadraticCurveTo(0.55, 1.22, 1.05, 0.76);
  canopyShape.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 1.24,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 14,
  });
  canopyGeo.translate(0, 0, -0.62);
  canopyGeo.rotateY(-Math.PI * 0.5);
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.castShadow = true;
  g.add(canopy);

  // Body-color roof spine / rear engine louvers arch
  const roofSpine = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.09, 1.12), bodyMat);
  roofSpine.position.set(0, 1.22, -0.18);
  g.add(roofSpine);
  for (let i = 0; i < 4; i++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.03, 0.10), carbonMat);
    louver.position.set(0, 0.96 - i * 0.035, -0.95 - i * 0.24);
    louver.rotation.x = 0.22;
    g.add(louver);
  }

  // --- 3. Carbon Fiber Front Splitter, Side Skirts, Intakes & Rear Diffuser ---
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.07, 0.58), carbonMat);
  splitter.position.set(0, 0.18, length * 0.45);
  splitter.castShadow = true;
  g.add(splitter);

  // Side rocker skirts & sculpted intake scoops
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 2.24), carbonMat);
    skirt.position.set(sx * (width * 0.49), 0.22, -0.05);
    g.add(skirt);

    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.58), carbonMat);
    intake.position.set(sx * (width * 0.50 + 0.01), 0.62, -0.58);
    intake.rotation.x = 0.12;
    g.add(intake);

    // Front lower bumper vents
    const fVent = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.20, 0.14), carbonMat);
    fVent.position.set(sx * 0.56, 0.34, length * 0.48);
    g.add(fVent);

    // Sleek wing mirror pods
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.08), carbonMat);
    stalk.position.set(sx * 0.88, 0.84, 0.56);
    g.add(stalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 0.14), bodyMat);
    mirror.position.set(sx * 0.98, 0.86, 0.54);
    g.add(mirror);
  }

  // Aggressive rear carbon diffuser + 4 vertical aero strakes
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.28, 0.32), carbonMat);
  diffuser.position.set(0, 0.27, -length * 0.48);
  g.add(diffuser);
  for (const fx of [-0.62, -0.22, 0.22, 0.62]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.36), carbonMat);
    fin.position.set(fx, 0.26, -length * 0.49);
    g.add(fin);
  }

  // Subtle ducktail carbon lip spoiler across rear deck
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(width - 0.26, 0.055, 0.22), carbonMat);
  spoiler.position.set(0, 0.88, -length * 0.44);
  spoiler.rotation.x = 0.22;
  g.add(spoiler);

  // --- 4. Full-Width Glowing LED Rear Taillight Bar & Twin Chrome Exhausts ---
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.28, 0.075, 0.08), taillightMat);
  tailBar.position.set(0, 0.74, -length * 0.49 - 0.04);
  g.add(tailBar);

  // Twin oversized chrome exhaust tips with dark hollow cores
  const tipGeo = new THREE.CylinderGeometry(0.105, 0.115, 0.22, 16);
  tipGeo.rotateX(Math.PI * 0.5);
  const coreGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.23, 14);
  coreGeo.rotateX(Math.PI * 0.5);
  for (const ex of [-0.42, 0.42]) {
    const tip = new THREE.Mesh(tipGeo, chromeMat);
    tip.position.set(ex, 0.32, -length * 0.50);
    g.add(tip);
    const core = new THREE.Mesh(coreGeo, carbonMat);
    core.position.set(ex, 0.32, -length * 0.505);
    g.add(core);
  }

  // --- 5. Angular White LED Headlight Blades (+Z front) & Optional Volumetric Beams ---
  for (const sx of [-1, 1]) {
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.10), drlMat);
    drl.position.set(sx * 0.64, 0.58, length * 0.46);
    drl.rotation.y = sx * -0.28;
    drl.rotation.z = sx * -0.14;
    g.add(drl);
  }
  if (opts?.beamMat) {
    g.add(buildHeadlightBeams(opts.beamMat, 0.64, 0.56, length * 0.49, 12.5));
  }

  // --- 6. Four Forged Multi-Spoke Alloy Wheels with Performance Tires & Calipers ---
  const wheels: THREE.Mesh[] = [];
  const xOff = width * 0.46;
  const zFront = 1.38;
  const zRear = -1.36;
  for (const sx of [-1, 1]) {
    for (const sz of [zRear, zFront]) {
      const tireW = sz < 0 ? 0.34 : 0.28;
      const wMesh = buildPerformanceWheel(
        wheelR,
        tireW,
        mats.tireRubber,
        chromeMat,
        caliperMat,
        paintHex,
      );
      wMesh.position.set(sx * xOff, wheelR, sz);
      g.add(wMesh);
      wheels.push(wMesh);
    }
  }

  return {
    group: g,
    wheels,
    halfW: width * 0.5 + 0.08,
    halfL: length * 0.5 + 0.12,
    reflectiveMaterials: [bodyMat, glassMat],
  };
}

/**
 * Live CubeCamera dynamic reflection probe (Skill 3).
 * Captures the surrounding Mega City buildings, sky, clouds, trees & traffic into
 * a mipmapped cube map so hero supercars mirror the world around them cleanly.
 */
export function createCarReflectionProbe(
  isSoftwareGl: boolean,
  isWebGL2 = true,
): CarReflectionProbe {
  if (isSoftwareGl || !isWebGL2) {
    return {
      envMap: null,
      update: () => {},
      dispose: () => {},
    };
  }
  let cubeRT: THREE.WebGLCubeRenderTarget | null = null;
  let cubeCam: THREE.CubeCamera | null = null;
  try {
    cubeRT = new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
    });
    cubeCam = new THREE.CubeCamera(0.45, 360, cubeRT);
  } catch {
    cubeRT?.dispose();
    return {
      envMap: null,
      update: () => {},
      dispose: () => {},
    };
  }
  let frameCounter = 0;
  let capturedOnce = false;
  let failed = false;

  return {
    envMap: cubeRT.texture,
    update: (renderer, scene, pos, hiddenObjects, force = false) => {
      if (failed || !cubeCam || !cubeRT) return;
      frameCounter++;
      // Defer initial capture slightly so Frame 1 paints immediately with zero boot stall
      if (!force && frameCounter < 4) return;
      if (!force && capturedOnce && frameCounter % 18 !== 0) return;

      const prevVis = hiddenObjects.map((o) => o.visible);
      for (let i = 0; i < hiddenObjects.length; i++) hiddenObjects[i].visible = false;
      const prevTarget = renderer.getRenderTarget();
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      try {
        renderer.shadowMap.autoUpdate = false;
        cubeCam.position.set(pos.x, pos.y + 0.85, pos.z);
        cubeCam.update(renderer, scene);
        capturedOnce = true;
      } catch {
        failed = true;
      } finally {
        renderer.shadowMap.autoUpdate = prevShadowAuto;
        renderer.setRenderTarget(prevTarget);
        for (let i = 0; i < hiddenObjects.length; i++) hiddenObjects[i].visible = prevVis[i];
      }
    },
    dispose: () => {
      cubeRT?.dispose();
    },
  };
}
