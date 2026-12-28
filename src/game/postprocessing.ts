import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export interface FilmPipeline {
  composer: EffectComposer;
  sceneRT: THREE.WebGLRenderTarget;
  depthTexture: THREE.DepthTexture;
  bloomPass: UnrealBloomPass;
  motionPass: ShaderPass;
  gradePass: ShaderPass;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  updateMotion: (
    camera: THREE.PerspectiveCamera,
    sharpWorldPos: THREE.Vector3 | null,
    elapsed: number,
    exposure: number,
    motionStrength?: number,
  ) => void;
  render: () => void;
  dispose: () => void;
}

/**
 * Per-pixel velocity motion blur ShaderPass (Prompt 11).
 * Reconstructs world position from the dedicated sceneRT DepthTexture (zero feedback loop!),
 * reprojects into the previous frame's clip space to get exact pixel velocity, and keeps
 * the lead subject sharp while the road, trees, and skyline streak cleanly along their path.
 */
const VelocityMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uInvViewProj: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uSharpCenter: { value: new THREE.Vector2(0.5, 0.52) },
    uStrength: { value: 0.35 },
    uMaxBlur: { value: 0.024 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uInvViewProj;
    uniform mat4 uPrevViewProj;
    uniform vec2 uSharpCenter;
    uniform float uStrength;
    uniform float uMaxBlur;
    varying vec2 vUv;

    void main() {
      if (uStrength < 0.01) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      float depth = texture2D(tDepth, vUv).x;
      vec4 ndc = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 worldPos = uInvViewProj * ndc;
      worldPos /= max(0.0001, worldPos.w);

      vec4 prevClip = uPrevViewProj * worldPos;
      vec2 prevUv = (prevClip.xy / max(0.0001, prevClip.w)) * 0.5 + 0.5;
      vec2 vel = (vUv - prevUv) * uStrength;

      // Keep the lead subject (player / lead car focus window) razor sharp!
      float focusDist = length((vUv - uSharpCenter) * vec2(1.15, 1.0));
      float sharpMask = smoothstep(0.09, 0.28, focusDist);
      vel *= sharpMask;

      float speed = length(vel);
      if (speed < 0.00065) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      if (speed > uMaxBlur) {
        vel = normalize(vel) * uMaxBlur;
      }

      // 8-tap directional velocity blur centered along the frame-to-frame path
      vec3 sum = vec3(0.0);
      float total = 0.0;
      for (int i = 0; i < 8; i++) {
        float t = (float(i) / 7.0) - 0.5;
        vec2 suv = clamp(vUv + vel * t, vec2(0.001), vec2(0.999));
        float w = 1.0 - abs(t) * 0.85;
        sum += texture2D(tDiffuse, suv).rgb * w;
        total += w;
      }
      gl_FragColor = vec4(sum / total, 1.0);
    }
  `,
};

/**
 * Film Color Grade + ACES Filmic Tonemap + Split Tone + Soft Vignette + Fine Grain (Prompt 12).
 * Runs once in display-referred output after Bloom and Motion Blur (no extra OutputPass!).
 */
const FilmColorGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 0.96 },
    uTime: { value: 0 },
    uGrainAmount: { value: 0.020 },
    uVignetteStrength: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure;
    uniform float uTime;
    uniform float uGrainAmount;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    vec3 acesFilm(vec3 x) {
      float a = 2.51;
      float b = 0.03;
      float c = 2.43;
      float d = 0.59;
      float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float filmHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123);
    }

    void main() {
      vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;
      // 1. ACES Filmic tone mapping
      vec3 col = acesFilm(hdr);

      // 2. Split-tone grade: cool blue shadows, warm golden-rose highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.88, 0.95, 1.12);
      vec3 highTint = vec3(1.08, 0.97, 0.89);
      vec3 gradeTint = mix(shadowTint, highTint, smoothstep(0.16, 0.76, luma));
      col *= gradeTint;

      // 3. Gentle film S-curve contrast & light saturation polish
      vec3 sCurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, sCurve, 0.25);
      float gLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(gLuma), col, 1.10);

      // 4. Soft optical vignette
      vec2 vc = (vUv - 0.5) * vec2(1.18, 1.0);
      float vig = 1.0 - smoothstep(0.45, 0.96, length(vc)) * uVignetteStrength;
      col *= vig;

      // 5. Convert linear -> sRGB display space
      col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));

      // 6. Fine 35mm film grain (subtly stronger in midtones/shadows)
      float grain = (filmHash(gl_FragCoord.xy + fract(uTime * 7.31) * 100.0) - 0.5);
      float grainMask = 1.0 - smoothstep(0.65, 1.0, luma) * 0.45;
      col = clamp(col + grain * uGrainAmount * grainMask, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Builds the full filmic post-processing stack with ZERO WebGL2 feedback loops:
 * sceneRT (HDR color + dedicated DepthTexture) -> TexturePass -> Half-res Light Bloom
 * -> Per-Pixel Velocity Motion Blur (reads sceneRT.depthTexture safely!) -> Film Color Grade.
 */
export function createFilmPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): FilmPipeline {
  const dpr = renderer.getPixelRatio();
  const rw = Math.max(1, Math.floor(width * dpr));
  const rh = Math.max(1, Math.floor(height * dpr));

  // Dedicated scene target owning the DepthTexture (never bound as a composer ping-pong buffer!)
  const depthTexture = new THREE.DepthTexture(rw, rh);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;

  const sceneRT = new THREE.WebGLRenderTarget(rw, rh, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    depthTexture,
  });

  // Plain depthless HDR ping-pong target for EffectComposer so tDepth never collides with writeBuffer
  const composerRT = new THREE.WebGLRenderTarget(rw, rh, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });

  const composer = new EffectComposer(renderer, composerRT);
  const copyPass = new TexturePass(sceneRT.texture);
  composer.addPass(copyPass);

  // Delicate selective bloom (half resolution) targeting ONLY bright HDR emissive windows/lamps
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
    0.16,
    0.35,
    1.32,
  );
  composer.addPass(bloomPass);

  // Per-pixel velocity motion blur keeping lead car/player sharp
  const motionPass = new ShaderPass(VelocityMotionBlurShader);
  motionPass.uniforms.tDepth.value = depthTexture;
  composer.addPass(motionPass);

  // Filmic color grade + vignette + fine grain + ACES + sRGB output
  const gradePass = new ShaderPass(FilmColorGradeShader);
  gradePass.renderToScreen = true;
  composer.addPass(gradePass);

  const prevViewProj = new THREE.Matrix4();
  const currViewProj = new THREE.Matrix4();
  const invViewProj = new THREE.Matrix4();
  const projVec = new THREE.Vector3();
  let hasPrevMatrix = false;

  return {
    composer,
    sceneRT,
    depthTexture,
    bloomPass,
    motionPass,
    gradePass,
    setSize: (w: number, h: number, pixelRatio: number) => {
      const nextW = Math.max(1, Math.floor(w * pixelRatio));
      const nextH = Math.max(1, Math.floor(h * pixelRatio));
      sceneRT.setSize(nextW, nextH);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
      bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    },
    updateMotion: (cam, sharpWorldPos, elapsed, exposure, motionStrength = 0.35) => {
      cam.updateMatrixWorld();
      currViewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      invViewProj.copy(currViewProj).invert();

      if (!hasPrevMatrix) {
        prevViewProj.copy(currViewProj);
        hasPrevMatrix = true;
      }

      motionPass.uniforms.uInvViewProj.value.copy(invViewProj);
      motionPass.uniforms.uPrevViewProj.value.copy(prevViewProj);
      motionPass.uniforms.uStrength.value = motionStrength;

      if (sharpWorldPos) {
        projVec.copy(sharpWorldPos).project(cam);
        motionPass.uniforms.uSharpCenter.value.set(
          THREE.MathUtils.clamp(projVec.x * 0.5 + 0.5, 0.15, 0.85),
          THREE.MathUtils.clamp(projVec.y * 0.5 + 0.5, 0.15, 0.85),
        );
      } else {
        motionPass.uniforms.uSharpCenter.value.set(0.5, 0.5);
      }

      gradePass.uniforms.uTime.value = elapsed;
      gradePass.uniforms.uExposure.value = exposure;

      prevViewProj.copy(currViewProj);
    },
    render: () => {
      // 1. Render main scene in linear HDR with depth buffer into dedicated sceneRT
      const prevTarget = renderer.getRenderTarget();
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(prevTarget);

      // 2. Run bloom -> motion blur -> film color grade over depthless composer ping-pong targets
      composer.render();
    },
    dispose: () => {
      depthTexture.dispose();
      sceneRT.dispose();
      composerRT.dispose();
      bloomPass.dispose();
      composer.dispose();
    },
  };
}

