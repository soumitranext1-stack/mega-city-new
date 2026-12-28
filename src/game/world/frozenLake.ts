import * as THREE from 'three';
import { SNOW_NOISE_GLSL } from './snow';

export interface FrozenLakeHandle {
  group: THREE.Group;
  surface: THREE.Mesh;
  /** World center & approximate oval radii so colliders/paths can avoid or border the lake cleanly */
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  /** Updates the planar reflection render target by rendering the scene from below the ice surface. */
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

/**
 * Creates a real planar-reflection frozen lake surrounded by a low dressed granite rim.
 * Renders the inverted scene from below the ice plane into an offscreen WebGLRenderTarget,
 * then blends the mirror reflection via physical Fresnel (stronger at low viewing angles),
 * layered with procedural white ice cracks and thin patches of loose powdery snow.
 */
export function createFrozenLake(opts: {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  rimMat: THREE.Material;
  maxAnisotropy: number;
  isSoftwareGl: boolean;
}): FrozenLakeHandle {
  const { cx, cz, rx, rz, y, rimMat, isSoftwareGl } = opts;
  const group = new THREE.Group();
  group.name = 'frozen_mirror_lake';

  // Planar reflection render target (renders scene mirrored from below the ice plane)
  const rtW = isSoftwareGl ? 384 : 640;
  const rtH = isSoftwareGl ? 216 : 360;
  const reflRT = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
  });

  // Dedicated mirror camera mirrored across the horizontal plane y = lakeY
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

  // Organic scalloped oval lake outline (natural shape, sits flush on civic park plaza)
  const shape = new THREE.Shape();
  const segs = 48;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wobble =
      1.0 +
      Math.sin(a * 3.0 + 0.4) * 0.07 +
      Math.cos(a * 5.0 - 0.9) * 0.035;
    const px = Math.cos(a) * rx * wobble;
    const py = Math.sin(a) * rz * wobble;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  const iceGeo = new THREE.ShapeGeometry(shape, 1);
  iceGeo.rotateX(-Math.PI * 0.5);

  // Granite stone lip bordering the frozen lake shoreline
  const rimShape = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wobble =
      1.0 +
      Math.sin(a * 3.0 + 0.4) * 0.07 +
      Math.cos(a * 5.0 - 0.9) * 0.035;
    const px = Math.cos(a) * (rx * wobble + 0.65);
    const py = Math.sin(a) * (rz * wobble + 0.65);
    if (i === 0) rimShape.moveTo(px, py);
    else rimShape.lineTo(px, py);
  }
  const holePath = new THREE.Path();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wobble =
      1.0 +
      Math.sin(a * 3.0 + 0.4) * 0.07 +
      Math.cos(a * 5.0 - 0.9) * 0.035;
    const px = Math.cos(a) * (rx * wobble - 0.12);
    const py = Math.sin(a) * (rz * wobble - 0.12);
    if (i === 0) holePath.moveTo(px, py);
    else holePath.lineTo(px, py);
  }
  rimShape.holes.push(holePath);
  const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.06,
    bevelSegments: 2,
    curveSegments: 1,
  });
  rimGeo.rotateX(-Math.PI * 0.5);
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.position.set(cx, y - 0.14, cz);
  rimMesh.receiveShadow = true;
  rimMesh.castShadow = !isSoftwareGl;
  group.add(rimMesh);

  // Frozen mirror ice ShaderMaterial: planar reflection + Fresnel + white cracks + thin snow patches
  const iceMat = new THREE.ShaderMaterial({
    uniforms: {
      tReflection: { value: reflRT.texture },
      uTextureMatrix: { value: textureMatrix },
      uSunDir: { value: new THREE.Vector3(0.42, 0.16, -0.92).normalize() },
      uSunColor: { value: new THREE.Color(0xffaa68) },
      uTime: { value: 0 },
      uLakeCenter: { value: new THREE.Vector2(cx, cz) },
      uLakeRadii: { value: new THREE.Vector2(rx, rz) },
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
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      uniform vec2 uLakeCenter;
      uniform vec2 uLakeRadii;
      varying vec4 vReflUv;
      varying vec3 vWorldPos;

      ${SNOW_NOISE_GLSL}

      // Cheap seamless Voronoi edge distance for crisp branching white ice cracks
      vec2 crackHash(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      float iceCrackDist(vec2 p) {
        vec2 n = floor(p);
        vec2 f = fract(p);
        float md = 8.0;
        vec2 mr = vec2(0.0);
        vec2 mg = vec2(0.0);
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = crackHash(n + g);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) {
              md = d;
              mr = r;
              mg = g;
            }
          }
        }
        float edge = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = crackHash(n + g);
            vec2 r = g + o - f;
            if (dot(mg - g, mg - g) > 0.001) {
              edge = min(edge, dot(0.5 * (mr + r), normalize(r - mr)));
            }
          }
        }
        return edge;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(viewDir.y, 0.0, 1.0);

        // Deep frozen glacial ice base color (darker cold teal-blue under clear ice)
        float depthNoise = snowFbm2(p * 0.22);
        vec3 deepIce = mix(vec3(0.08, 0.17, 0.29), vec3(0.16, 0.30, 0.45), depthNoise);

        // Subtle micro-ripple distortion on the planar reflection so ice feels real, never sterile CG
        float warpX = (snowFbm2(p * 0.72 + vec2(3.1, 1.7)) - 0.5) * 0.008;
        float warpY = (snowFbm2(p * 0.72 + vec2(-2.4, 5.2)) - 0.5) * 0.008;
        vec2 projUv = vReflUv.xy / max(0.0001, vReflUv.w);
        projUv = clamp(projUv + vec2(warpX, warpY), vec2(0.002), vec2(0.998));
        vec3 reflCol = texture2D(tReflection, projUv).rgb;

        // Organic jagged white pressure cracks (heavily domain-warped & clustered, never a regular grid!)
        float cWarpX = (snowFbm2(p * 0.48 + vec2(1.9, -2.7)) - 0.5) * 1.15;
        float cWarpY = (snowFbm2(p * 0.48 + vec2(-5.3, 4.1)) - 0.5) * 1.15;
        vec2 cp = p + vec2(cWarpX, cWarpY);
        float cCluster = smoothstep(0.32, 0.72, snowFbm2(p * 0.24 + vec2(8.7, 3.1)));
        float c1 = iceCrackDist(cp * 0.34);
        float c2 = iceCrackDist(cp * 0.88 + vec2(4.3, -1.9));
        float crackMajor = (1.0 - smoothstep(0.0, 0.022, c1)) * smoothstep(0.18, 0.55, cCluster);
        float crackMinor = (1.0 - smoothstep(0.0, 0.015, c2)) * 0.45 * cCluster;
        float crackMask = clamp(crackMajor + crackMinor, 0.0, 1.0);
        // Delicate trapped air glow along major fractures
        float crackHalo = (1.0 - smoothstep(0.015, 0.075, c1)) * 0.22 * smoothstep(0.22, 0.62, cCluster);

        // Thin wind-blown loose snow patches drifting organically near shoreline & across ice
        vec2 rel = (p - uLakeCenter) / uLakeRadii;
        float edgeDist = length(rel);
        float shoreNoise = snowFbm2(p * 0.42 + vec2(2.1, -6.3));
        float shoreBias = smoothstep(0.62, 1.05, edgeDist + (shoreNoise - 0.5) * 0.38);
        float snowNoise = snowFbm2(p * 0.33 + vec2(7.3, -4.1));
        float snowFine = snowFbm2(p * 1.9 + vec2(1.2, 3.4));
        float snowMask = smoothstep(0.58, 0.78, snowNoise * 0.72 + shoreBias * 0.52 + (snowFine - 0.5) * 0.22);

        // Physical Fresnel blend: mirror reflection is MUCH stronger at low viewing angles!
        float fresnel = 0.20 + 0.78 * pow(1.0 - ndv, 2.5);
        // Cracks & snow patches break up and soften mirror reflection locally
        fresnel *= (1.0 - snowMask * 0.88) * (1.0 - crackMask * 0.48);

        vec3 iceCol = mix(deepIce, reflCol, clamp(fresnel, 0.08, 0.96));
        // Subtle blue-white frosted air glow inside cracks
        iceCol = mix(iceCol, vec3(0.76, 0.86, 0.97), crackHalo * (1.0 - snowMask));
        iceCol = mix(iceCol, vec3(0.95, 0.97, 1.00), crackMask * 0.82);

        // Crisp evening sun specular streak on clear mirror ice
        vec3 halfV = normalize(uSunDir + viewDir);
        float spec = pow(max(halfV.y, 0.0), 220.0) * (1.0 - snowMask) * (1.0 - crackMask * 0.5);
        iceCol += uSunColor * spec * 1.15;

        // Thin matte loose snow patches lit gently by cool blue sky + warm low sun
        float sunWrap = clamp((0.35 + uSunDir.y) * 0.9, 0.2, 1.0);
        vec3 snowCol = mix(vec3(0.74, 0.82, 0.94), vec3(0.98, 0.90, 0.87), sunWrap * 0.45);
        iceCol = mix(iceCol, snowCol, snowMask * 0.82);

        gl_FragColor = vec4(iceCol, 1.0);
      }
    `,
    depthWrite: true,
    transparent: false,
  });

  const surface = new THREE.Mesh(iceGeo, iceMat);
  surface.position.set(cx, y, cz);
  surface.name = 'frozen_lake_surface';
  surface.receiveShadow = true;
  group.add(surface);

  // Guard against recursive reflection render
  let renderingRefl = false;

  const renderReflection = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    elapsed: number,
  ): void => {
    if (renderingRefl) return;
    iceMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    iceMat.uniforms.uSunColor.value.copy(sunColor);
    iceMat.uniforms.uTime.value = elapsed;

    // Only skip reflection render if lake is below camera or very far away
    camera.getWorldPosition(_camPos);
    if (_camPos.y < y + 0.05) return;
    const distSq = (_camPos.x - cx) * (_camPos.x - cx) + (_camPos.z - cz) * (_camPos.z - cz);
    if (distSq > 165 * 165) return;

    renderingRefl = true;
    surface.visible = false;

    // Mirror camera position & look target across the horizontal ice plane y = lakeY
    // Keeping upright up=(0,1,0) avoids winding/culling inversions; textureMatrix maps exact UVs
    camera.getWorldDirection(_lookDir);
    _target.copy(_camPos).add(_lookDir);

    _reflPos.set(_camPos.x, 2 * y - _camPos.y, _camPos.z);
    _reflTarget.set(_target.x, 2 * y - _target.y, _target.z);

    reflCam.fov = camera.fov;
    reflCam.aspect = camera.aspect;
    reflCam.near = camera.near;
    reflCam.far = camera.far;
    reflCam.position.copy(_reflPos);
    reflCam.up.set(0, 1, 0);
    reflCam.lookAt(_reflTarget);
    reflCam.updateMatrixWorld(true);
    reflCam.updateProjectionMatrix();

    // Update projective texture matrix BEFORE applying oblique near-plane clipping
    textureMatrix.copy(biasMatrix);
    textureMatrix.multiply(reflCam.projectionMatrix);
    textureMatrix.multiply(reflCam.matrixWorldInverse);

    // Oblique near clipping plane at y = lakeY - 0.01 so sidewalk/ground slabs below the ice
    // never block the mirrored camera from seeing the sky, towers, trees, and cars above!
    _clipPlane.set(new THREE.Vector3(0, 1, 0), -(y - 0.01));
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

    surface.visible = true;
    renderingRefl = false;
  };

  return {
    group,
    surface,
    cx,
    cz,
    rx,
    rz,
    y,
    renderReflection,
    dispose: () => {
      reflRT.dispose();
      iceGeo.dispose();
      rimGeo.dispose();
      iceMat.dispose();
    },
  };
}
