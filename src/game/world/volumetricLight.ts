import * as THREE from 'three';

/**
 * Shared volumetric cold-air headlight beam material (Prompt 10).
 * Uses soft Fresnel edge falloff and smooth distance fade so light cones look atmospheric,
 * never hard-edged polygons.
 */
export function createHeadlightBeamMaterial(intensity = 0.24): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xffe7b8) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        // vUv.y = 1 near lamp lens, 0 at far cone tip
        float distFade = pow(clamp(vUv.y, 0.0, 1.0), 1.65);
        float tipClip = smoothstep(0.0, 0.14, vUv.y);
        vec3 vd = normalize(vViewPos);
        float edgeSoft = pow(abs(dot(normalize(vNormalV), vd)), 1.9);
        float dust = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 1.4 + vUv.x * 12.56);
        float alpha = distFade * tipClip * edgeSoft * uIntensity * dust;
        gl_FragColor = vec4(uColor * (1.1 + 0.4 * vUv.y), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/**
 * Builds a pair of visible volumetric headlight beams extending forward (+Z) from a car's lenses.
 */
export function buildHeadlightBeams(
  beamMat: THREE.ShaderMaterial,
  halfWidth: number,
  lensY: number,
  frontZ: number,
  length = 11.5,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'headlight_beams';

  const geo = new THREE.CylinderGeometry(0.14, 1.95, length, 16, 1, true);
  // Orient apex (radius 0.14, v=1) at z=0 and flare wide end (v=0) forward along +Z
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, 0, length * 0.5);

  for (const sx of [-halfWidth, halfWidth]) {
    const cone = new THREE.Mesh(geo, beamMat);
    cone.position.set(sx, lensY, frontZ);
    cone.rotation.x = 0.085; // Pitch slightly down onto the snowy road
    cone.renderOrder = 5;
    grp.add(cone);
  }
  return grp;
}

export interface VolumetricAtmosphere {
  group: THREE.Group;
  update: (
    elapsed: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    hazeScale?: number,
    sunShaftScale?: number,
  ) => void;
  dispose: () => void;
}

/**
 * Creates ground-hugging cold-air haze layers (thicker near y=0) AND angled volumetric
 * sun-shaft sheets where dark tree-trunk & branch silhouettes cut right through the low sunlight.
 */
export function createVolumetricAtmosphere(): VolumetricAtmosphere {
  const group = new THREE.Group();
  group.name = 'volumetric_atmosphere';

  // --- 1. Ground-hugging Cold-Air Haze Planes (thicker near the road, airy above) ---
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() },
      uSunColor: { value: new THREE.Color(0xffb58a) },
      uHazeCool: { value: new THREE.Color(0x9fb8db) },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vLayer;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vLayer = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uHazeCool;
      uniform float uOpacity;
      varying vec3 vWorldPos;
      varying float vLayer;

      float hHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float hNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hHash(i), hHash(i + vec2(1.0, 0.0)), u.x),
          mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Thicker near ground (y=0.45 -> dense, y=3.6 -> wispy)
        float heightAtten = exp(-vLayer * 0.62);
        vec3 toFrag = vWorldPos - cameraPosition;
        float dist = length(toFrag);
        float nearFade = smoothstep(8.0, 28.0, dist);
        float farFade = 1.0 - smoothstep(140.0, 260.0, dist);

        vec2 p = vWorldPos.xz * 0.045 + vec2(uTime * 0.015, -uTime * 0.008);
        float drift = hNoise(p) * 0.65 + hNoise(p * 2.2 + 3.7) * 0.35;

        // Forward Mie scatter when looking toward the low warm evening sun
        float scatter = pow(max(dot(normalize(toFrag), uSunDir), 0.0), 3.0);
        vec3 col = mix(uHazeCool, uSunColor, 0.22 + scatter * 0.68);
        float alpha = heightAtten * nearFade * farFade * (0.036 + drift * 0.044) * (1.0 + scatter * 0.42) * uOpacity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.34));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const hazeGeo = new THREE.PlaneGeometry(340, 340);
  hazeGeo.rotateX(-Math.PI * 0.5);
  const heights = [0.45, 1.15, 2.05, 3.25];
  for (const hy of heights) {
    const plane = new THREE.Mesh(hazeGeo, hazeMat);
    plane.position.y = hy;
    plane.renderOrder = 3;
    group.add(plane);
  }

  // --- 2. Volumetric Sun Shafts with Tree Shadows Cutting Right Through the Light ---
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunColor: { value: new THREE.Color(0xffb47d) },
      uOpacity: { value: 0.16 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;

      void main() {
        // Soft vertical & horizontal fade so volumetric cards never show hard edges
        float horiz = sin(vUv.x * 3.14159265);
        float vert = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float facing = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 0.65);

        // Tree branch / trunk shadow cutouts slicing cleanly through the glowing sun beam!
        float rays1 = smoothstep(0.28, 0.72, sin(vUv.x * 32.0 + vUv.y * 1.4 + uTime * 0.08) * 0.5 + 0.5);
        float rays2 = smoothstep(0.20, 0.80, sin(vUv.x * 68.0 - 1.2) * 0.5 + 0.5);
        float treeShadowCutout = 0.22 + 0.78 * (rays1 * 0.68 + rays2 * 0.32);

        float alpha = horiz * vert * facing * treeShadowCutout * uOpacity;
        gl_FragColor = vec4(uSunColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  // Position angled light-shaft sheets cutting between plaza/east boulevard trees & towers along sun direction
  const shaftGeo = new THREE.PlaneGeometry(36, 17);
  const shaftSpots: Array<[number, number, number]> = [
    [16, 5.2, -24],
    [34, 5.4, -14],
    [52, 5.4, -8],
    [52, 5.4, 18],
    [-10, 5.2, -24],
    [0, 5.6, 8],
    [22, 5.4, 14],
  ];
  const shaftMeshes: THREE.Mesh[] = [];
  for (const [sx, sy, sz] of shaftSpots) {
    const m = new THREE.Mesh(shaftGeo, shaftMat);
    m.position.set(sx, sy, sz);
    m.renderOrder = 4;
    group.add(m);
    shaftMeshes.push(m);
  }

  return {
    group,
    update: (elapsed, sunDir, sunColor, hazeScale = 1.0, sunShaftScale = 1.0) => {
      hazeMat.uniforms.uTime.value = elapsed;
      hazeMat.uniforms.uSunDir.value.copy(sunDir).normalize();
      hazeMat.uniforms.uSunColor.value.copy(sunColor);
      hazeMat.uniforms.uOpacity.value = Math.max(0, Math.min(3.5, hazeScale));
      shaftMat.uniforms.uTime.value = elapsed;
      shaftMat.uniforms.uSunColor.value.copy(sunColor);
      shaftMat.uniforms.uOpacity.value = 0.22 * Math.max(0, Math.min(1.8, sunShaftScale));

      // Keep angled shafts aligned along the evening sun's horizontal azimuth
      const yaw = Math.atan2(sunDir.x, sunDir.z);
      for (const m of shaftMeshes) {
        m.rotation.set(0, yaw + Math.PI * 0.5, 0.26);
      }
    },
    dispose: () => {
      hazeGeo.dispose();
      hazeMat.dispose();
      shaftGeo.dispose();
      shaftMat.dispose();
    },
  };
}
