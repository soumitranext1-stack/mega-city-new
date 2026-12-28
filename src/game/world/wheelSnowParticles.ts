import * as THREE from 'three';

export interface WheelEmitterState {
  x: number;
  y: number;
  z: number;
  /** World forward unit vector */
  fx: number;
  fz: number;
  /** Car speed (m/s) */
  speed: number;
}

/**
 * Dual-layer GPU particle system for car wheel snow spray (Prompt 9):
 * - 2,400 tiny crystalline snow grains kicked backward/upward with crisp gravity & air drag.
 * - 180 soft billowing mist puffs that hang lazily in the cold evening air before settling.
 * Uses flat typed-array pools with zero per-frame allocations.
 */
export class WheelSnowSystem {
  readonly group = new THREE.Group();

  private readonly maxGrains: number;
  private readonly grainGeo: THREE.BufferGeometry;
  private readonly grainMat: THREE.ShaderMaterial;
  private readonly grainPos: Float32Array;
  private readonly grainVel: Float32Array;
  private readonly grainLife: Float32Array;
  private readonly grainMaxLife: Float32Array;
  private readonly grainSize: Float32Array;
  private grainCursor = 0;

  private readonly maxMist: number;
  private readonly mistGeo: THREE.BufferGeometry;
  private readonly mistMat: THREE.ShaderMaterial;
  private readonly mistPos: Float32Array;
  private readonly mistVel: Float32Array;
  private readonly mistLife: Float32Array;
  private readonly mistMaxLife: Float32Array;
  private readonly mistSize: Float32Array;
  private mistCursor = 0;

  private grainAccum = 0;
  private mistAccum = 0;
  private rngState = 133791;

  constructor(maxGrains = 2400, maxMist = 180) {
    this.group.name = 'wheel_snow_particles';
    this.maxGrains = maxGrains;
    this.maxMist = maxMist;

    // --- 1. Tiny Crystalline Snow Grains ---
    this.grainPos = new Float32Array(maxGrains * 3);
    this.grainVel = new Float32Array(maxGrains * 3);
    this.grainLife = new Float32Array(maxGrains);
    this.grainMaxLife = new Float32Array(maxGrains);
    this.grainSize = new Float32Array(maxGrains);
    for (let i = 0; i < maxGrains; i++) {
      this.grainPos[i * 3 + 1] = -99;
      this.grainMaxLife[i] = 1;
    }

    this.grainGeo = new THREE.BufferGeometry();
    this.grainGeo.setAttribute('position', new THREE.BufferAttribute(this.grainPos, 3));
    this.grainGeo.setAttribute('aLife', new THREE.BufferAttribute(this.grainLife, 1));
    this.grainGeo.setAttribute('aMaxLife', new THREE.BufferAttribute(this.grainMaxLife, 1));
    this.grainGeo.setAttribute('aSize', new THREE.BufferAttribute(this.grainSize, 1));

    this.grainMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorCool: { value: new THREE.Color(0xdbe9fa) },
        uColorWarm: { value: new THREE.Color(0xffd6c2) },
        uPixelRatio: { value: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aMaxLife;
        attribute float aSize;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vAge;
        void main() {
          float alive = step(0.001, aLife);
          vAge = clamp(1.0 - aLife / max(0.001, aMaxLife), 0.0, 1.0);
          vAlpha = alive * sin(vAge * 3.14159265) * 0.92;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (180.0 / max(1.0, -mv.z)), 1.5, 9.0) * alive;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorCool;
        uniform vec3 uColorWarm;
        varying float vAlpha;
        varying float vAge;
        void main() {
          if (vAlpha < 0.01) discard;
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float core = 1.0 - smoothstep(0.0, 1.0, d);
          vec3 col = mix(uColorWarm, uColorCool, clamp(vAge * 0.9, 0.0, 1.0));
          gl_FragColor = vec4(col, core * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const grainPoints = new THREE.Points(this.grainGeo, this.grainMat);
    grainPoints.frustumCulled = false;
    grainPoints.renderOrder = 4;
    this.group.add(grainPoints);

    // --- 2. Soft Billowing Mist Puffs ---
    this.mistPos = new Float32Array(maxMist * 3);
    this.mistVel = new Float32Array(maxMist * 3);
    this.mistLife = new Float32Array(maxMist);
    this.mistMaxLife = new Float32Array(maxMist);
    this.mistSize = new Float32Array(maxMist);
    for (let i = 0; i < maxMist; i++) {
      this.mistPos[i * 3 + 1] = -99;
      this.mistMaxLife[i] = 1;
    }

    this.mistGeo = new THREE.BufferGeometry();
    this.mistGeo.setAttribute('position', new THREE.BufferAttribute(this.mistPos, 3));
    this.mistGeo.setAttribute('aLife', new THREE.BufferAttribute(this.mistLife, 1));
    this.mistGeo.setAttribute('aMaxLife', new THREE.BufferAttribute(this.mistMaxLife, 1));
    this.mistGeo.setAttribute('aSize', new THREE.BufferAttribute(this.mistSize, 1));

    this.mistMat = new THREE.ShaderMaterial({
      uniforms: {
        uTint: { value: new THREE.Color(0xcad8ea) },
        uWarmRim: { value: new THREE.Color(0xffe0b8) },
        uSunDir: { value: new THREE.Vector3(0.42, 0.24, -0.88).normalize() },
        uPixelRatio: { value: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aMaxLife;
        attribute float aSize;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vAge;
        void main() {
          float alive = step(0.001, aLife);
          vAge = clamp(1.0 - aLife / max(0.001, aMaxLife), 0.0, 1.0);
          float fadeIn = smoothstep(0.0, 0.10, vAge);
          float fadeOut = 1.0 - smoothstep(0.38, 1.0, vAge);
          vAlpha = alive * fadeIn * fadeOut * 0.40;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Volumetric tire smoke expands rapidly and billows behind rear tires
          float grow = aSize * (0.78 + vAge * 1.65);
          gl_PointSize = clamp(grow * uPixelRatio * (290.0 / max(1.0, -mv.z)), 8.0, 148.0) * alive;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint;
        uniform vec3 uWarmRim;
        uniform vec3 uSunDir;
        varying float vAlpha;
        varying float vAge;
        void main() {
          if (vAlpha < 0.005) discard;
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          // Soft multi-lobe volumetric puff silhouette + directional sun/shade split
          float domeZ = sqrt(max(0.0, 1.0 - d * d));
          vec3 puffN = normalize(vec3(c.x * 2.0, -c.y * 2.0, domeZ));
          float sunLit = clamp(dot(puffN, normalize(vec3(uSunDir.x, 0.65, 0.42))) * 0.5 + 0.5, 0.0, 1.0);
          float lobe = 0.85 + 0.15 * sin(c.x * 16.0 + vAge * 3.0) * cos(c.y * 14.0 - vAge * 2.5);
          float soft = pow(1.0 - d, 1.45) * lobe;
          vec3 col = mix(uTint * 0.78, uWarmRim * 1.12, smoothstep(0.18, 0.88, sunLit));
          gl_FragColor = vec4(col, clamp(soft * vAlpha, 0.0, 0.55));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const mistPoints = new THREE.Points(this.mistGeo, this.mistMat);
    mistPoints.frustumCulled = false;
    mistPoints.renderOrder = 3;
    this.group.add(mistPoints);
  }

  /** Syncs volumetric tire smoke warm sunward rim & cool shaded side with live sun lighting. */
  setSunLighting(sunDir: THREE.Vector3, sunColor: THREE.Color): void {
    this.mistMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.mistMat.uniforms.uWarmRim.value.copy(sunColor).lerp(new THREE.Color(0xfff5ea), 0.35);
    this.grainMat.uniforms.uColorWarm.value.copy(sunColor).lerp(new THREE.Color(0xffffff), 0.42);
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private spawnGrain(w: WheelEmitterState): void {
    const i = this.grainCursor;
    this.grainCursor = (this.grainCursor + 1) % this.maxGrains;
    const rx = -w.fz;
    const rz = w.fx;
    const sideSpread = (this.rand() - 0.5) * 0.36;
    this.grainPos[i * 3] = w.x + rx * sideSpread - w.fx * (0.1 + this.rand() * 0.25);
    this.grainPos[i * 3 + 1] = w.y + 0.05 + this.rand() * 0.22;
    this.grainPos[i * 3 + 2] = w.z + rz * sideSpread - w.fz * (0.1 + this.rand() * 0.25);

    const kick = w.speed * (0.38 + this.rand() * 0.58);
    const fan = (this.rand() - 0.5) * (1.2 + w.speed * 0.14);
    const lift = 1.45 + this.rand() * (1.8 + w.speed * 0.18);
    this.grainVel[i * 3] = -w.fx * kick + rx * fan;
    this.grainVel[i * 3 + 1] = lift;
    this.grainVel[i * 3 + 2] = -w.fz * kick + rz * fan;

    const life = 0.75 + this.rand() * 1.15;
    this.grainLife[i] = life;
    this.grainMaxLife[i] = life;
    this.grainSize[i] = 0.16 + this.rand() * 0.26;
  }

  private spawnMist(w: WheelEmitterState): void {
    const i = this.mistCursor;
    this.mistCursor = (this.mistCursor + 1) % this.maxMist;
    const rx = -w.fz;
    const rz = w.fx;
    const sideSpread = (this.rand() - 0.5) * 0.48;
    this.mistPos[i * 3] = w.x + rx * sideSpread - w.fx * 0.45;
    this.mistPos[i * 3 + 1] = w.y + 0.24 + this.rand() * 0.25;
    this.mistPos[i * 3 + 2] = w.z + rz * sideSpread - w.fz * 0.45;

    const kick = w.speed * (0.16 + this.rand() * 0.24);
    const fan = (this.rand() - 0.5) * 0.95;
    this.mistVel[i * 3] = -w.fx * kick + rx * fan;
    this.mistVel[i * 3 + 1] = 0.65 + this.rand() * 0.85;
    this.mistVel[i * 3 + 2] = -w.fz * kick + rz * fan;

    const life = 1.9 + this.rand() * 1.8;
    this.mistLife[i] = life;
    this.mistMaxLife[i] = life;
    this.mistSize[i] = 1.15 + this.rand() * 1.35;
  }

  /** Pre-warms snow plumes immediately so moving traffic throws rich rooster-tails from frame 1. */
  prewarm(wheels: readonly WheelEmitterState[]): void {
    for (let s = 0; s < 18; s++) {
      this.update(0.06, wheels);
    }
  }

  update(dt: number, wheels: readonly WheelEmitterState[]): void {
    // 1. Emit snow grains & mist puffs proportional to wheel ground speed
    const grainDrag = Math.exp(-1.65 * dt);
    const mistDrag = Math.exp(-2.85 * dt);
    const grainGravity = -7.6;
    const mistGravity = -0.35;

    let movingWheels = 0;
    for (let i = 0; i < wheels.length; i++) {
      if (wheels[i].speed > 0.6) movingWheels++;
    }

    if (movingWheels > 0) {
      // Target rich rooster-tails across active moving wheels without starving CPU
      this.grainAccum += dt * Math.min(480, movingWheels * 11.5);
      while (this.grainAccum >= 1) {
        this.grainAccum -= 1;
        const w = wheels[Math.floor(this.rand() * wheels.length)];
        if (w.speed > 0.6) this.spawnGrain(w);
      }
      this.mistAccum += dt * Math.min(72, movingWheels * 1.85);
      while (this.mistAccum >= 1) {
        this.mistAccum -= 1;
        const w = wheels[Math.floor(this.rand() * wheels.length)];
        if (w.speed > 0.8) this.spawnMist(w);
      }
    }

    // 2. Step grain physics (gravity + air drag + soft ground clamp)
    for (let i = 0; i < this.maxGrains; i++) {
      const life = this.grainLife[i];
      if (life <= 0) continue;
      const nextLife = life - dt;
      this.grainLife[i] = nextLife > 0 ? nextLife : 0;
      if (nextLife <= 0) {
        this.grainPos[i * 3 + 1] = -99;
        continue;
      }
      const p3 = i * 3;
      this.grainVel[p3] *= grainDrag;
      this.grainVel[p3 + 1] = (this.grainVel[p3 + 1] + grainGravity * dt) * grainDrag;
      this.grainVel[p3 + 2] *= grainDrag;

      this.grainPos[p3] += this.grainVel[p3] * dt;
      this.grainPos[p3 + 1] += this.grainVel[p3 + 1] * dt;
      this.grainPos[p3 + 2] += this.grainVel[p3 + 2] * dt;
      if (this.grainPos[p3 + 1] < 0.03) {
        this.grainPos[p3 + 1] = 0.03;
        this.grainVel[p3] *= 0.45;
        this.grainVel[p3 + 2] *= 0.45;
        this.grainVel[p3 + 1] = 0;
      }
    }

    // 3. Step mist puff physics (buoyancy hang + strong air drag)
    for (let i = 0; i < this.maxMist; i++) {
      const life = this.mistLife[i];
      if (life <= 0) continue;
      const nextLife = life - dt;
      this.mistLife[i] = nextLife > 0 ? nextLife : 0;
      if (nextLife <= 0) {
        this.mistPos[i * 3 + 1] = -99;
        continue;
      }
      const p3 = i * 3;
      this.mistVel[p3] *= mistDrag;
      this.mistVel[p3 + 1] = (this.mistVel[p3 + 1] + mistGravity * dt) * mistDrag;
      this.mistVel[p3 + 2] *= mistDrag;

      this.mistPos[p3] += this.mistVel[p3] * dt;
      this.mistPos[p3 + 1] += this.mistVel[p3 + 1] * dt;
      this.mistPos[p3 + 2] += this.mistVel[p3 + 2] * dt;
      if (this.mistPos[p3 + 1] < 0.14) this.mistPos[p3 + 1] = 0.14;
    }

    (this.grainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.grainGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.grainGeo.attributes.aMaxLife as THREE.BufferAttribute).needsUpdate = true;
    (this.grainGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;

    (this.mistGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.mistGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.mistGeo.attributes.aMaxLife as THREE.BufferAttribute).needsUpdate = true;
    (this.mistGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.grainGeo.dispose();
    this.grainMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
  }
}
